import {
	axisPoint,
	closestAxisEdge,
	closestOnTriangle,
	closestPoint,
	edgePoint,
} from "../../../geometries/closest3d.ts";
import { type MeshTree, trianglesInBox } from "../../../geometries/meshtree.ts";
import { rayTriangle } from "../../../geometries/ray3d.ts";
import { EPSILON, lerp } from "../../../math/math.ts";
import { FLOOR_NORMAL_UP } from "./shared.ts";

/**
 * The contacts of a round body (a sphere, or an upright capsule) with the
 * triangles of a mesh it is near: one for each triangle it touches, or went
 * through this step.
 *
 * A triangle stops a body from its front only, the side its vertices run
 * round `(v1 - v0) × (v2 - v0)` towards (the other for a shape baked from a
 * mirrored model), unless the mesh says otherwise
 * ({@link TriangleMesh3d#backFaceCollision}).
 */

/** the most contacts kept in one pass: the deepest */
export const MAX_CONTACTS = 32;

// The contacts of one pass, `STRIDE` numbers each, and where each of those
// numbers is in a contact:
export const STRIDE = 10;
/** the contact's normal, from the mesh to the body: its x, then y and z */
export const NORMAL_X = 0;
export const NORMAL_Y = 1;
export const NORMAL_Z = 2;
/** how far the body is in */
export const DEPTH = 3;
/** 1 when the contact is a floor */
export const IS_FLOOR = 4;
/** the point of the triangle that is touched: its x, then y and z */
export const POINT_X = 5;
export const POINT_Y = 6;
export const POINT_Z = 7;
/** which triangle */
export const TRIANGLE = 8;
/** 1 when that point is on the triangle's rim */
export const ON_RIM = 9;
export const contacts = new Float64Array(MAX_CONTACTS * STRIDE);
let _found = 0;
// which of the contacts are the rim of a triangle inside a surface
const _inner = new Uint8Array(MAX_CONTACTS);

// how far the body moved this step, in the mesh's space: its velocity, the
// built-in moving a body by its velocity once a step
export const travel = [0, 0, 0];

/**
 * Keep a contact, in place of the shallowest when there is no room left.
 *
 * Of two as deep, the one of the triangle first in the mesh is the deeper:
 * the contacts kept are then the same whatever order the triangles are
 * tried in, which is the order the mesh's tree hands them in.
 * @ignore
 */
function keepContact(
	nx: number,
	ny: number,
	nz: number,
	depth: number,
	qx: number,
	qy: number,
	qz: number,
	triangle: number,
	onRim: boolean,
) {
	let slot = _found;
	if (slot === MAX_CONTACTS) {
		slot = 0;
		for (let i = 1; i < MAX_CONTACTS; i++) {
			const d = contacts[i * STRIDE + DEPTH];
			const least = contacts[slot * STRIDE + DEPTH];
			if (
				d < least ||
				(d === least &&
					contacts[i * STRIDE + TRIANGLE] > contacts[slot * STRIDE + TRIANGLE])
			) {
				slot = i;
			}
		}
		const least = contacts[slot * STRIDE + DEPTH];
		if (
			least > depth ||
			(least === depth && contacts[slot * STRIDE + TRIANGLE] < triangle)
		) {
			return;
		}
	} else {
		_found++;
	}
	const o = slot * STRIDE;
	contacts[o + NORMAL_X] = nx;
	contacts[o + NORMAL_Y] = ny;
	contacts[o + NORMAL_Z] = nz;
	contacts[o + DEPTH] = depth;
	// up is -Y
	contacts[o + IS_FLOOR] = -ny >= FLOOR_NORMAL_UP ? 1 : 0;
	contacts[o + POINT_X] = qx;
	contacts[o + POINT_Y] = qy;
	contacts[o + POINT_Z] = qz;
	contacts[o + TRIANGLE] = triangle;
	contacts[o + ON_RIM] = onRim ? 1 : 0;
}

/**
 * Leave out the contacts that are only the rim of a triangle inside a
 * surface.
 *
 * A level is triangles side by side, and a body resting on one is also
 * within reach of the edge it shares with the next. That edge gives a
 * contact of its own, leaning away from it, as if it stuck out of the floor:
 * moved out of both, a body crossing a flat floor is nudged sideways at
 * every seam. So a contact on the rim of a triangle is dropped when the
 * point it touches is also a point of another triangle the body touches at
 * least as deeply: that one already says what the surface is there.
 *
 * Every contact is weighed against all of those found before any is let
 * go, so that which ones go does not depend on the order they were found in.
 * @param tree - the mesh's tree
 * @ignore
 */
function dropInnerRims(tree: MeshTree) {
	const v = tree.vertices;
	const idx = tree.indices;
	for (let i = 0; i < _found; i++) {
		const o = i * STRIDE;
		let inner = false;
		if (contacts[o + ON_RIM] === 1) {
			for (let j = 0; j < _found && !inner; j++) {
				const p = j * STRIDE;
				const deeper = contacts[p + DEPTH] - contacts[o + DEPTH];
				// as deep, to within a rounding; of two that touch the same
				// point equally (a seam met head on), the one of the triangle
				// first in the mesh stays
				if (
					j === i ||
					deeper < -1e-9 ||
					(deeper <= 1e-9 && contacts[p + TRIANGLE] > contacts[o + TRIANGLE])
				) {
					continue;
				}
				const t = contacts[p + TRIANGLE];
				closestOnTriangle(
					contacts[o + POINT_X],
					contacts[o + POINT_Y],
					contacts[o + POINT_Z],
					v,
					idx[t * 3] * 3,
					idx[t * 3 + 1] * 3,
					idx[t * 3 + 2] * 3,
				);
				const dx = contacts[o + POINT_X] - closestPoint[0];
				const dy = contacts[o + POINT_Y] - closestPoint[1];
				const dz = contacts[o + POINT_Z] - closestPoint[2];
				inner = dx * dx + dy * dy + dz * dz <= 1e-8;
			}
		}
		_inner[i] = inner ? 1 : 0;
	}
	let kept = 0;
	for (let i = 0; i < _found; i++) {
		if (_inner[i] === 0) {
			if (kept !== i) {
				contacts.copyWithin(kept * STRIDE, i * STRIDE, (i + 1) * STRIDE);
			}
			kept++;
		}
	}
	_found = kept;
}

/**
 * The contact of a body with one triangle, kept if there is one.
 *
 * `half` is half the length of the body's axis: `0` for a sphere, whose axis
 * is its centre.
 * @ignore
 */
function contactWithTriangle(
	tree: MeshTree,
	t: number,
	twoSided: boolean,
	cx: number,
	cy: number,
	cz: number,
	radius: number,
	half: number,
) {
	const v = tree.vertices;
	const idx = tree.indices;
	const a = idx[t * 3] * 3;
	const b = idx[t * 3 + 1] * 3;
	const c = idx[t * 3 + 2] * 3;
	const tnx = tree.normals[t * 3];
	const tny = tree.normals[t * 3 + 1];
	const tnz = tree.normals[t * 3 + 2];

	// which side of the triangle the body's centre is on: a triangle stops a
	// body from its front
	const side =
		(cx - v[a]) * tnx + (cy - v[a + 1]) * tny + (cz - v[a + 2]) * tnz;
	// Through it this very step. A body moving further in a step than its
	// centre stands off a surface is on the other side of it before it has
	// ever touched it: behind a triangle that only stops what is in front,
	// which would let it fall through the floor, or on the far side of one
	// that stops both ways, which would push it on through. Where its
	// centre was a step ago says so, and it is put back out by the way it
	// came in. The centre's path has to cross the triangle itself: a body
	// that only fell past its edge went through nothing.
	const before = side - (travel[0] * tnx + travel[1] * tny + travel[2] * tnz);
	if (before * side < 0 && (twoSided || before > 0)) {
		const crossed = rayTriangle(
			cx - travel[0],
			cy - travel[1],
			cz - travel[2],
			travel[0],
			travel[1],
			travel[2],
			v[a],
			v[a + 1],
			v[a + 2],
			v[b],
			v[b + 1],
			v[b + 2],
			v[c],
			v[c + 1],
			v[c + 2],
		);
		if (crossed !== null && crossed <= 1) {
			// out of the side it was on
			const was = before > 0 ? 1 : -1;
			keepContact(
				tnx * was,
				tny * was,
				tnz * was,
				radius + Math.abs(side),
				cx - travel[0] * (1 - crossed),
				cy - travel[1] * (1 - crossed),
				cz - travel[2] * (1 - crossed),
				t,
				false,
			);
			return;
		}
	}
	if (side < 0 && !twoSided) {
		// behind it: a triangle stops a body from its front
		return;
	}
	const facing = side < 0 ? -1 : 1;

	// the point of the axis closest to the triangle, and the triangle's
	const sx = cx;
	let sy = cy;
	const sz = cz;
	// whether that point is on the triangle's rim
	let onRim;
	// (a straight part shorter than this is none: a sphere)
	if (half > EPSILON) {
		const y0 = cy - half;
		const y1 = cy + half;
		// the axis through the triangle: the body is moved out by its
		// radius and by how far the end behind the triangle has gone
		const d0 = side - half * tny;
		const d1 = side + half * tny;
		if (d0 * d1 < 0) {
			const k = d0 / (d0 - d1);
			const py = lerp(y0, y1, k);
			closestOnTriangle(cx, py, cz, v, a, b, c);
			const ex = cx - closestPoint[0];
			const ey = py - closestPoint[1];
			const ez = cz - closestPoint[2];
			if (ex * ex + ey * ey + ez * ez < 1e-12) {
				const behind = facing > 0 ? -Math.min(d0, d1) : Math.max(d0, d1);
				keepContact(
					tnx * facing,
					tny * facing,
					tnz * facing,
					radius + behind,
					closestPoint[0],
					closestPoint[1],
					closestPoint[2],
					t,
					false,
				);
				return;
			}
		}
		// otherwise the closest of: each end against the triangle, and the
		// axis against each edge
		let rim = closestOnTriangle(cx, y0, cz, v, a, b, c);
		let best =
			(cx - closestPoint[0]) ** 2 +
			(y0 - closestPoint[1]) ** 2 +
			(cz - closestPoint[2]) ** 2;
		sy = y0;
		let qx = closestPoint[0];
		let qy = closestPoint[1];
		let qz = closestPoint[2];
		const rimAtEnd = closestOnTriangle(cx, y1, cz, v, a, b, c);
		let d =
			(cx - closestPoint[0]) ** 2 +
			(y1 - closestPoint[1]) ** 2 +
			(cz - closestPoint[2]) ** 2;
		if (d < best) {
			best = d;
			sy = y1;
			qx = closestPoint[0];
			qy = closestPoint[1];
			qz = closestPoint[2];
			rim = rimAtEnd;
		}
		for (let edge = 0; edge < 3; edge++) {
			const p = edge === 0 ? a : edge === 1 ? b : c;
			const q = edge === 0 ? b : edge === 1 ? c : a;
			d = closestAxisEdge(cx, y0, y1, cz, v, p, q);
			if (d < best) {
				best = d;
				sy = axisPoint[1];
				qx = edgePoint[0];
				qy = edgePoint[1];
				qz = edgePoint[2];
				rim = true;
			}
		}
		closestPoint[0] = qx;
		closestPoint[1] = qy;
		closestPoint[2] = qz;
		onRim = rim;
	} else {
		onRim = closestOnTriangle(cx, cy, cz, v, a, b, c);
	}

	const dx = sx - closestPoint[0];
	const dy = sy - closestPoint[1];
	const dz = sz - closestPoint[2];
	const distSq = dx * dx + dy * dy + dz * dz;
	if (distSq >= radius * radius) {
		return;
	}
	if (distSq > 1e-12) {
		const dist = Math.sqrt(distSq);
		keepContact(
			dx / dist,
			dy / dist,
			dz / dist,
			radius - dist,
			closestPoint[0],
			closestPoint[1],
			closestPoint[2],
			t,
			onRim,
		);
	} else {
		// on the triangle itself: out through its face
		keepContact(
			tnx * facing,
			tny * facing,
			tnz * facing,
			radius,
			closestPoint[0],
			closestPoint[1],
			closestPoint[2],
			t,
			false,
		);
	}
}

/**
 * Collect the contacts of a body at a position, in the mesh's own space.
 * `swept` is true for the position its step ended at, which `travel` led to.
 * @returns how many there are, in {@link contacts}
 * @ignore
 */
export function collectContacts(
	tree: MeshTree,
	twoSided: boolean,
	cx: number,
	cy: number,
	cz: number,
	radius: number,
	half: number,
	swept: boolean,
): number {
	_found = 0;
	const reach = radius + half;
	// The box the body is in. For the position a step ends at (`swept`), the
	// box is drawn back to where its centre set out from as well: a triangle
	// the centre has gone through this step (see `contactWithTriangle`) is
	// between the two, and beyond the body's own reach once it has travelled
	// further than that. A body that moved less than its radius set out from
	// inside its box, and looks at no more cells for this.
	const fromX = swept ? cx - travel[0] : cx;
	const fromY = swept ? cy - travel[1] : cy;
	const fromZ = swept ? cz - travel[2] : cz;
	const count = trianglesInBox(
		tree,
		Math.min(cx - radius, fromX),
		Math.min(cy - reach, fromY),
		Math.min(cz - radius, fromZ),
		Math.max(cx + radius, fromX),
		Math.max(cy + reach, fromY),
		Math.max(cz + radius, fromZ),
	);
	const near = tree.found;
	for (let i = 0; i < count; i++) {
		contactWithTriangle(tree, near[i], twoSided, cx, cy, cz, radius, half);
	}
	dropInnerRims(tree);
	return _found;
}

/**
 * Whether a body can touch a mesh at all: its box, drawn back to where its
 * centre set out from this step (see `collectContacts`), against the box
 * around the mesh's triangles. Every contact there is to find is inside
 * both, so a body beside, above or behind a level stops here, before the
 * tree; the detector's own check before the narrowphase is of bounds in X
 * and Y only.
 * @ignore
 */
export function reaches(
	tree: MeshTree,
	cx: number,
	cy: number,
	cz: number,
	radius: number,
	half: number,
): boolean {
	const reach = radius + half;
	const fromX = cx - travel[0];
	const fromY = cy - travel[1];
	const fromZ = cz - travel[2];
	return (
		Math.max(cx + radius, fromX) >= tree.minX &&
		Math.min(cx - radius, fromX) <= tree.maxX &&
		Math.max(cy + reach, fromY) >= tree.minY &&
		Math.min(cy - reach, fromY) <= tree.maxY &&
		Math.max(cz + radius, fromZ) >= tree.minZ &&
		Math.min(cz - radius, fromZ) <= tree.maxZ
	);
}
