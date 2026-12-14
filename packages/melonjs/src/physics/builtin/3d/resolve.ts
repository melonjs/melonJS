import type { Capsule3d } from "../../../geometries/capsule3d.ts";
import { treeOf } from "../../../geometries/meshtree.ts";
import type { Sphere } from "../../../geometries/sphere.ts";
import type { TriangleMesh3d } from "../../../geometries/trianglemesh3d.ts";
import { EPSILON } from "../../../math/math.ts";
import type { Vector3d } from "../../../math/vector3d.ts";
import type Renderable from "../../../renderable/renderable.js";
import type ResponseObject from "../../response.js";
import { pushContactNormal } from "../../response.js";
import {
	collectContacts,
	contacts,
	DEPTH,
	IS_FLOOR,
	MAX_CONTACTS,
	NORMAL_X,
	NORMAL_Y,
	NORMAL_Z,
	ON_RIM,
	reaches,
	STRIDE,
	TRIANGLE,
	travel,
} from "./contacts.ts";
import { absCenter, releaseCenters, writeContact } from "./shared.ts";

/**
 * A sphere or an upright capsule against a static {@link TriangleMesh3d}: a
 * character on a level.
 *
 * A level is one body, so the broadphase says nothing about which part of it
 * a character is near; and it is one shape pair, where a character in a
 * corner touches the floor and two walls at once. So this narrowphase does
 * what the rest of the built-in leaves to the pipeline:
 *
 * - a tree of boxes over the triangles (a bounding volume hierarchy), built
 *   once per mesh, gives the few a body is near;
 * - each of those gives its own contact, and the body is moved out of them
 *   over a few passes, deepest first, each depth measured again after the
 *   contacts before it, which is what lets a floor and two walls settle
 *   without one pushing the body back into another;
 * - the pair is still reported as one push-out, the sum of those moves, with
 *   beside it whether one of the contacts was a floor and the directions the
 *   body was stopped along (see {@link ResponseObject#grounded}).
 *
 * The tree is the mesh's own (`geometries/meshtree.ts`, which a ray goes
 * down too), the contacts are in `contacts.ts`, measured from the closest points
 * of `geometries/closest3d.ts`, and the tests of each pair of shapes, which
 * call {@link resolveRoundMesh}, in `sat3d-mesh.ts`.
 *
 * A contact is a floor when its normal is within 45° of up, and a floor moves
 * the body straight up rather than along its normal: gravity then never turns
 * into a drift down a slope, and a body walking into a slope climbs it.
 *
 * A steeper face that leans back from the body is a bank. What the body
 * walked into it this step is undone level, as against a wall, and only what
 * is left along its normal: a body is stopped at the foot of a bank and does
 * not walk up it, and one that lands on a bank is held by it and slides down.
 */

/** how many times a body is moved out of the triangles it touches */
const PASSES = 4;
/** the most directions reported for one pair */
const MAX_NORMALS = 6;

// the order to resolve them in, deepest first
const _order = new Uint8Array(MAX_CONTACTS);
// the directions the body was stopped along, from the mesh to the body
const _normals = new Float64Array(MAX_NORMALS * 3);

/**
 * Keep one of the directions a body was stopped along, in `_normals`, unless
 * it is already there or there is no room left.
 * @param count - how many are kept so far
 * @param nx - the direction, from the mesh to the body
 * @param ny - the direction, from the mesh to the body
 * @param nz - the direction, from the mesh to the body
 * @returns how many are kept now
 * @ignore
 */
function noteNormal(count: number, nx: number, ny: number, nz: number) {
	for (let n = 0; n < count; n++) {
		if (
			_normals[n * 3] * nx +
				_normals[n * 3 + 1] * ny +
				_normals[n * 3 + 2] * nz >
			0.999
		) {
			return count;
		}
	}
	if (count < MAX_NORMALS) {
		_normals[count * 3] = nx;
		_normals[count * 3 + 1] = ny;
		_normals[count * 3 + 2] = nz;
		return count + 1;
	}
	return count;
}

// the body the detector has set down on a mesh, and that mesh's body: the
// two renderables, for the one test that follows (see `standOn`)
const _standing: { a: Renderable | null; b: Renderable | null } = {
	a: null,
	b: null,
};

/**
 * Say that a body has just been set down on the floor of a mesh, for the
 * test of that pair that follows; `standOn(null, null)` takes it back.
 *
 * The detector keeps a body on the floor going down a slope by moving it
 * down onto it ({@link Detector#keepOnFloor}), once all of its pairs are
 * known. The pair is then measured here as any other, and this is how it
 * comes out as a floor under the body: the move leaves the two touching,
 * which is no overlap to find.
 * @param a - the body's renderable
 * @param b - the mesh's renderable
 * @ignore
 */
export function standOn(a: Renderable | null, b: Renderable | null) {
	_standing.a = a;
	_standing.b = b;
}

/**
 * How far up the floor of a mesh would push a sphere or an upright capsule
 * set `reach` lower than it is: where the floor under it is, for a body that
 * has none at its feet.
 * @param a - the body's renderable
 * @param shape - its shape
 * @param b - the mesh's renderable
 * @param mesh - the mesh
 * @param reach - how far down to look
 * @returns the lift, from 0 to `reach`, or -1 with no floor there
 * @ignore
 */
export function floorWithin(
	a: Renderable,
	shape: Sphere | Capsule3d,
	b: Renderable,
	mesh: TriangleMesh3d,
	reach: number,
): number {
	const tree = treeOf(mesh);
	// the body's centre in the mesh's own space, moved down by `reach`
	const ca = absCenter(a, shape);
	const cb = absCenter(b, mesh);
	const x = ca[0] - cb[0];
	const y = ca[1] - cb[1] + reach;
	const z = ca[2] - cb[2];
	releaseCenters(2);
	const half =
		shape.type === "Capsule3d" ? (shape as Capsule3d).halfSegment : 0;
	// the way down, as a step's travel: a floor the centre goes through on
	// the way is one it is put back out of
	travel[0] = 0;
	travel[1] = reach;
	travel[2] = 0;
	const radius = Math.abs(shape.radius);
	if (!reaches(tree, x, y, z, radius, half)) {
		return -1;
	}
	const found = collectContacts(
		tree,
		mesh.backFaceCollision,
		x,
		y,
		z,
		radius,
		half,
		true,
	);
	// How far back up the floor it finds would push it. A face holds the
	// body off by its depth along the normal, whatever the body's height:
	// straight up, that is the depth over how much of the normal is up. The
	// rim of a floor (the edge of a ledge) is a point the round foot turns
	// about, and that rule says too much of it, by more the further the
	// contact leans; said of a ledge it came out over the reach, and a
	// walker stepping off a floor onto one just below it was not set down.
	// For a rim it is worked out: how far up the foot's centre has to go
	// to be its radius from that point again.
	let lift = -1;
	for (let i = 0; i < found; i++) {
		const o = i * STRIDE;
		if (contacts[o + IS_FLOOR] !== 1) {
			continue;
		}
		const ny = contacts[o + NORMAL_Y];
		const depth = contacts[o + DEPTH];
		let up = depth / -ny;
		if (contacts[o + ON_RIM] === 1) {
			// from the point to the centre: `dist` long, `-ny` of it up
			const dist = radius - depth;
			const across = dist * dist * (1 - ny * ny);
			up = Math.sqrt(Math.max(radius * radius - across, 0)) + ny * dist;
		}
		lift = Math.max(lift, up);
	}
	return lift <= reach ? lift : -1;
}

/**
 * Move a sphere or an upright capsule out of a mesh, and write the response.
 * @param a - the body's renderable
 * @param shape - its shape
 * @param half - half the length of the shape's axis (`0` for a sphere)
 * @param b - the mesh's renderable
 * @param mesh - the mesh
 * @param [response] - the response to write into
 * @returns true when the body touches the mesh
 * @ignore
 */
export function resolveRoundMesh(
	a: Renderable,
	shape: Sphere | Capsule3d,
	half: number,
	b: Renderable,
	mesh: TriangleMesh3d,
	response?: ResponseObject,
): boolean {
	const tree = treeOf(mesh);
	// the body's centre in the mesh's own space
	const ca = absCenter(a, shape);
	const cb = absCenter(b, mesh);
	const x = ca[0] - cb[0];
	const y = ca[1] - cb[1];
	const z = ca[2] - cb[2];
	releaseCenters(2);
	const radius = Math.abs(shape.radius);
	const twoSided = mesh.backFaceCollision;
	// (what is read of the body: its velocity, where it has one)
	const body = a.body as
		| { vel?: { x: number; y: number }; velZ?: number }
		| undefined;
	const vel = body?.vel;
	travel[0] = vel !== undefined ? vel.x : 0;
	travel[1] = vel !== undefined ? vel.y : 0;
	travel[2] = vel !== undefined ? (body?.velZ ?? 0) : 0;

	// (a body the detector has just set down on this mesh is on it: see below)
	const standing = _standing.a === a && _standing.b === b;
	if (!standing && !reaches(tree, x, y, z, radius, half)) {
		return false;
	}
	// how far the body has been moved out so far
	let mx = 0;
	let my = 0;
	let mz = 0;
	let hit = false;
	let floor = false;
	let normalCount = 0;
	// the deepest contact of the first pass, for a body that touches and
	// needs no move
	let firstX = 0;
	let firstY = 0;
	let firstZ = 0;

	for (let pass = 0; pass < PASSES; pass++) {
		const found = collectContacts(
			tree,
			twoSided,
			x + mx,
			y + my,
			z + mz,
			radius,
			half,
			// the first is where the step ended; the others, where the
			// contacts before them moved the body to
			pass === 0,
		);
		if (found === 0) {
			break;
		}
		if (!response) {
			return true;
		}
		// deepest first; of two as deep, the one of the triangle first in the
		// mesh, so that the order does not depend on the order they were found
		for (let i = 0; i < found; i++) {
			_order[i] = i;
		}
		for (let i = 1; i < found; i++) {
			const k = _order[i];
			const depth = contacts[k * STRIDE + DEPTH];
			const triangle = contacts[k * STRIDE + TRIANGLE];
			let j = i - 1;
			while (
				j >= 0 &&
				(contacts[_order[j] * STRIDE + DEPTH] < depth ||
					(contacts[_order[j] * STRIDE + DEPTH] === depth &&
						contacts[_order[j] * STRIDE + TRIANGLE] > triangle))
			) {
				_order[j + 1] = _order[j];
				j--;
			}
			_order[j + 1] = k;
		}
		if (!hit) {
			hit = true;
			const o = _order[0] * STRIDE;
			firstX = contacts[o + NORMAL_X];
			firstY = contacts[o + NORMAL_Y];
			firstZ = contacts[o + NORMAL_Z];
		}

		// this pass's move
		let px = 0;
		let py = 0;
		let pz = 0;
		for (let i = 0; i < found; i++) {
			const o = _order[i] * STRIDE;
			const nx = contacts[o + NORMAL_X];
			const ny = contacts[o + NORMAL_Y];
			const nz = contacts[o + NORMAL_Z];
			const isFloor = contacts[o + IS_FLOOR] === 1;
			floor = floor || isFloor;
			// what is left of its depth after the contacts before it
			let depth = contacts[o + DEPTH] - (nx * px + ny * py + nz * pz);
			if (depth <= EPSILON) {
				continue;
			}
			if (isFloor) {
				// straight up, by what takes the body out along the normal
				py += depth / ny;
				normalCount = noteNormal(normalCount, 0, -1, 0);
				continue;
			}
			if (ny < 0) {
				// A bank: a face that leans back from the body, too steep to
				// be a floor. Pushed out along its normal alone, a body
				// walking into it would be lifted a little at every step and
				// keep what is left of its speed along the bank: it would
				// walk up it. So what the body walked into the bank this
				// step is undone level, as against a wall, and only what is
				// left (how far it fell onto it) along the normal, as on a
				// slope: a body is stopped at the foot of a bank, and one
				// that lands on it is held, and slides down.
				//
				// The face itself only: the rim of a step leans back from
				// the foot that meets it too, and that is how a round foot
				// rides over a kerb.
				const t = contacts[o + TRIANGLE];
				const onFace =
					Math.abs(
						nx * tree.normals[t * 3] +
							ny * tree.normals[t * 3 + 1] +
							nz * tree.normals[t * 3 + 2],
					) > 0.999;
				const level = Math.hypot(nx, nz);
				const hx = nx / level;
				const hz = nz / level;
				const into = -(travel[0] * hx + travel[2] * hz);
				if (onFace && into > EPSILON) {
					// moved back by `back`, the body is out by `back × level`
					const back = Math.min(into, depth / level);
					px += hx * back;
					pz += hz * back;
					depth -= back * level;
					normalCount = noteNormal(normalCount, hx, 0, hz);
					if (depth <= EPSILON) {
						continue;
					}
				}
			}
			px += nx * depth;
			py += ny * depth;
			pz += nz * depth;
			normalCount = noteNormal(normalCount, nx, ny, nz);
		}
		mx += px;
		my += py;
		mz += pz;
		if (px * px + py * py + pz * pz <= EPSILON * EPSILON) {
			break;
		}
	}

	// Set down on this mesh by the detector, which has just moved it there
	// (see `standOn`): on its floor, whether or not a rounding leaves the
	// two touching.
	if (response && !floor && standing) {
		floor = true;
		if (!hit) {
			hit = true;
			firstX = 0;
			firstY = -1;
			firstZ = 0;
		}
		normalCount = noteNormal(normalCount, 0, -1, 0);
	}

	// (a body that touches has a response to write into: with none, the
	// first contact found was the answer)
	if (!hit || !response) {
		return false;
	}

	response.a = a;
	response.b = b;
	const moved = Math.hypot(mx, my, mz);
	if (moved > EPSILON) {
		// the normal runs from A toward B: against the way the body leaves
		writeContact(response, -mx / moved, -my / moved, -mz / moved, moved);
	} else {
		writeContact(response, -firstX, -firstY, -firstZ, 0);
	}
	response.aInB = false;
	response.bInA = false;
	response.grounded = floor;
	// (a response written by hand may have neither the list nor its pool)
	const loose = response as {
		contactNormals?: Vector3d[];
		_normalPool?: Vector3d[];
	};
	const normals = loose.contactNormals ?? (loose.contactNormals = []);
	const pool = loose._normalPool ?? (loose._normalPool = []);
	normals.length = 0;
	for (let n = 0; n < normalCount; n++) {
		// from A toward B, as `overlapN` is
		// (`|| 0`: a plain 0, not the -0 a negated 0 is)
		pushContactNormal(
			normals,
			pool,
			-_normals[n * 3] || 0,
			-_normals[n * 3 + 1] || 0,
			-_normals[n * 3 + 2] || 0,
		);
	}
	return true;
}
