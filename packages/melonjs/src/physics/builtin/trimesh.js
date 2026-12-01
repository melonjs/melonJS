import { rayTriangle } from "../../geometries/ray3d.ts";
import { boundsOfVertices } from "../../geometries/trianglemesh3d.ts";
import { warnOnce } from "../../lang/console.js";
import { clamp } from "../../math/math.ts";
import { Vector3d } from "../../math/vector3d.ts";
import { AABB3d } from "../broadphase/aabb3d.ts";
import { pushContactNormal } from "../response.js";
import {
	absCenter,
	FLOOR_NORMAL_UP,
	mirrored,
	testBox3dBox3d,
	testBox3dEllipse,
	testBox3dPolygon,
	testEllipseBox3d,
	testPolygonBox3d,
	writeContact,
} from "./sat3d.js";

/**
 * @import {Box3d} from "../../geometries/box3d.ts";
 * @import {Capsule3d} from "../../geometries/capsule3d.ts";
 * @import {Sphere} from "../../geometries/sphere.ts";
 * @import {TriangleMesh3d} from "../../geometries/trianglemesh3d.ts";
 * @import Renderable from "../../renderable/renderable.js";
 */

/**
 * A sphere or an upright capsule against a static {@link TriangleMesh3d}: a
 * character on a level.
 *
 * A level is one body, so the broadphase says nothing about which part of it
 * a character is near; and it is one shape pair, where a character in a
 * corner touches the floor and two walls at once. So this narrowphase does
 * what the rest of the built-in leaves to the pipeline:
 *
 * - a uniform grid of the triangles, built once per mesh, gives the few a body
 *   is near;
 * - each of those gives its own contact, and the body is moved out of them
 *   over a few passes, deepest first, each depth measured again after the
 *   contacts before it, which is what lets a floor and two walls settle
 *   without one pushing the body back into another;
 * - the pair is still reported as one push-out, the sum of those moves, with
 *   beside it whether one of the contacts was a floor and the directions the
 *   body was stopped along (see {@link ResponseObject#grounded}).
 *
 * A contact is a floor when its normal is within 45° of up, and a floor moves
 * the body straight up rather than along its normal: gravity then never turns
 * into a drift down a slope, and a body walking into a slope climbs it.
 *
 * A steeper face that leans back from the body is a bank. What the body
 * walked into it this step is undone level, as against a wall, and only what
 * is left along its normal: a body is stopped at the foot of a bank and does
 * not walk up it, and one that lands on a bank is held by it and slides down.
 *
 * A triangle stops a body from its front only, the side its vertices run
 * round `(v1 - v0) × (v2 - v0)` towards (the other for a shape baked from a
 * mirrored model), unless the mesh says otherwise
 * ({@link TriangleMesh3d#backFaceCollision}).
 */

/** the most cells along one axis of a mesh's grid */
const GRID_MAX = 64;
/** how many times a body is moved out of the triangles it touches */
const PASSES = 4;
/** the most contacts kept in one pass: the deepest */
const MAX_CONTACTS = 32;
/** a depth below which a contact needs no move */
const EPSILON = 1e-6;
/** the most directions reported for one pair */
const MAX_NORMALS = 6;

// scratch for the bounds a grid is made over, and no offset to add to them
const _gridBounds = new AABB3d();
const _origin = new Vector3d();

/** the grid of each mesh, built the first time a body comes near */
const _grids = new WeakMap();

/**
 * The grid of a mesh: for each cell, the triangles whose bounds reach it.
 * Built once, and again if the mesh is given other vertices or indices:
 * another array, that is. The check is of which array it is, not of what is
 * in it (comparing the numbers would cost what building costs), so numbers
 * written into the same array leave the grid as it was, with its normals
 * and its bounds: see {@link TriangleMesh3d#vertices}, which says so.
 * @param {TriangleMesh3d} mesh - the mesh
 * @returns {object} its grid
 * @ignore
 */
function gridOf(mesh) {
	const cached = _grids.get(mesh);
	if (
		cached !== undefined &&
		cached.vertices === mesh.vertices &&
		cached.indices === mesh.indices &&
		cached.frontSign === mesh._frontSign
	) {
		return cached;
	}
	const frontSign = mesh._frontSign === -1 ? -1 : 1;
	const v = mesh.vertices;
	const idx = mesh.indices;
	const count = idx.length / 3;

	// each triangle's front normal; a triangle with no area has none and is
	// left out of the grid, in which the others are listed
	const normals = new Float64Array(count * 3);
	const triangles = new Uint32Array(count);
	let used = 0;
	for (let t = 0; t < count; t++) {
		const a = idx[t * 3] * 3;
		const b = idx[t * 3 + 1] * 3;
		const c = idx[t * 3 + 2] * 3;
		const e1x = v[b] - v[a];
		const e1y = v[b + 1] - v[a + 1];
		const e1z = v[b + 2] - v[a + 2];
		const e2x = v[c] - v[a];
		const e2y = v[c + 1] - v[a + 1];
		const e2z = v[c + 2] - v[a + 2];
		const nx = e1y * e2z - e1z * e2y;
		const ny = e1z * e2x - e1x * e2z;
		const nz = e1x * e2y - e1y * e2x;
		const len = Math.hypot(nx, ny, nz);
		// also false for a vertex that is not a number; and one that is
		// infinite has no place in the grid either
		if (!(len > 1e-12) || len === Infinity) {
			continue;
		}
		triangles[used++] = t;
		normals[t * 3] = (nx / len) * frontSign;
		normals[t * 3 + 1] = (ny / len) * frontSign;
		normals[t * 3 + 2] = (nz / len) * frontSign;
	}
	// the box around the mesh's vertices, which the grid divides: the one
	// its own bounds are, less the shape's offset
	const box = boundsOfVertices(v, _origin, _gridBounds);
	const minX = box.min.x;
	const minY = box.min.y;
	const minZ = box.min.z;
	const maxX = box.max.x;
	const maxY = box.max.y;
	const maxZ = box.max.z;

	// a level is a surface more than a volume: about as many cells along its
	// longest side as the square root of its triangles, so that a cell holds
	// a few of them
	const extent = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
	const along = clamp(Math.ceil(Math.sqrt(used / 2)), 1, GRID_MAX);
	const cell = extent > 0 ? extent / along : 1;
	const nx = clamp(Math.ceil((maxX - minX) / cell), 1, GRID_MAX);
	const ny = clamp(Math.ceil((maxY - minY) / cell), 1, GRID_MAX);
	const nz = clamp(Math.ceil((maxZ - minZ) / cell), 1, GRID_MAX);
	const cells = new Map();
	const grid = {
		vertices: v,
		indices: idx,
		frontSign,
		normals,
		cells,
		cell,
		minX,
		minY,
		minZ,
		maxX,
		maxY,
		maxZ,
		nx,
		ny,
		nz,
		triangles: triangles.subarray(0, used),
		// which query last saw each triangle, so one that spans several
		// cells is tested once
		seen: new Uint32Array(count),
		stamp: 0,
	};
	for (let i = 0; i < used; i++) {
		const t = triangles[i];
		const a = idx[t * 3] * 3;
		const b = idx[t * 3 + 1] * 3;
		const c = idx[t * 3 + 2] * 3;
		const x0 = cellOf(Math.min(v[a], v[b], v[c]), minX, cell, nx);
		const x1 = cellOf(Math.max(v[a], v[b], v[c]), minX, cell, nx);
		const y0 = cellOf(Math.min(v[a + 1], v[b + 1], v[c + 1]), minY, cell, ny);
		const y1 = cellOf(Math.max(v[a + 1], v[b + 1], v[c + 1]), minY, cell, ny);
		const z0 = cellOf(Math.min(v[a + 2], v[b + 2], v[c + 2]), minZ, cell, nz);
		const z1 = cellOf(Math.max(v[a + 2], v[b + 2], v[c + 2]), minZ, cell, nz);
		for (let z = z0; z <= z1; z++) {
			for (let y = y0; y <= y1; y++) {
				for (let x = x0; x <= x1; x++) {
					const key = x + nx * (y + ny * z);
					const list = cells.get(key);
					if (list === undefined) {
						cells.set(key, [t]);
					} else {
						list.push(t);
					}
				}
			}
		}
	}
	_grids.set(mesh, grid);
	return grid;
}

/**
 * The cell a coordinate falls in along one axis, kept inside the grid.
 * @ignore
 */
function cellOf(value, min, cell, count) {
	return clamp(Math.floor((value - min) / cell), 0, count - 1);
}

// the contacts of one pass, `STRIDE` numbers each: normal (from the mesh to
// the body), depth, whether it is a floor, then the point of the triangle
// that is touched, the triangle, and whether that point is on its rim
const STRIDE = 10;
const _contacts = new Float64Array(MAX_CONTACTS * STRIDE);
let _found = 0;
// the order to resolve them in, deepest first
const _order = new Uint8Array(MAX_CONTACTS);

/**
 * Keep a contact, in place of the shallowest when there is no room left.
 * @ignore
 */
function keepContact(nx, ny, nz, depth, qx, qy, qz, triangle, onRim) {
	let slot = _found;
	if (slot === MAX_CONTACTS) {
		slot = 0;
		for (let i = 1; i < MAX_CONTACTS; i++) {
			if (_contacts[i * STRIDE + 3] < _contacts[slot * STRIDE + 3]) {
				slot = i;
			}
		}
		if (_contacts[slot * STRIDE + 3] >= depth) {
			return;
		}
	} else {
		_found++;
	}
	const o = slot * STRIDE;
	_contacts[o] = nx;
	_contacts[o + 1] = ny;
	_contacts[o + 2] = nz;
	_contacts[o + 3] = depth;
	// up is -Y
	_contacts[o + 4] = -ny >= FLOOR_NORMAL_UP ? 1 : 0;
	_contacts[o + 5] = qx;
	_contacts[o + 6] = qy;
	_contacts[o + 7] = qz;
	_contacts[o + 8] = triangle;
	_contacts[o + 9] = onRim ? 1 : 0;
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
 * @param {object} grid - the mesh's grid
 * @ignore
 */
function dropInnerRims(grid) {
	const v = grid.vertices;
	const idx = grid.indices;
	let kept = 0;
	for (let i = 0; i < _found; i++) {
		const o = i * STRIDE;
		let inner = false;
		if (_contacts[o + 9] === 1) {
			for (let j = 0; j < _found && !inner; j++) {
				const p = j * STRIDE;
				const deeper = _contacts[p + 3] - _contacts[o + 3];
				// as deep, to within a rounding; of two that touch the same
				// point equally (a seam met head on), the first stays
				if (j === i || deeper < -1e-9 || (deeper <= 1e-9 && j > i)) {
					continue;
				}
				const t = _contacts[p + 8];
				closestOnTriangle(
					_contacts[o + 5],
					_contacts[o + 6],
					_contacts[o + 7],
					v,
					idx[t * 3] * 3,
					idx[t * 3 + 1] * 3,
					idx[t * 3 + 2] * 3,
				);
				const dx = _contacts[o + 5] - _q[0];
				const dy = _contacts[o + 6] - _q[1];
				const dz = _contacts[o + 7] - _q[2];
				inner = dx * dx + dy * dy + dz * dz <= 1e-8;
			}
		}
		if (!inner) {
			if (kept !== i) {
				_contacts.copyWithin(kept * STRIDE, o, o + STRIDE);
			}
			kept++;
		}
	}
	_found = kept;
}

// the closest point of a triangle, written by `closestOnTriangle`, and
// whether it is on the triangle's rim (an edge or a corner)
const _q = [0, 0, 0];
let _onRim = false;

/**
 * The point of a triangle closest to a point (Ericson, Real-Time Collision
 * Detection, 5.1.5), written into `_q`.
 * @ignore
 */
function closestOnTriangle(px, py, pz, v, a, b, c) {
	_onRim = true;
	const ax = v[a];
	const ay = v[a + 1];
	const az = v[a + 2];
	const abx = v[b] - ax;
	const aby = v[b + 1] - ay;
	const abz = v[b + 2] - az;
	const acx = v[c] - ax;
	const acy = v[c + 1] - ay;
	const acz = v[c + 2] - az;
	const apx = px - ax;
	const apy = py - ay;
	const apz = pz - az;
	const d1 = abx * apx + aby * apy + abz * apz;
	const d2 = acx * apx + acy * apy + acz * apz;
	if (d1 <= 0 && d2 <= 0) {
		_q[0] = ax;
		_q[1] = ay;
		_q[2] = az;
		return;
	}
	const bpx = px - v[b];
	const bpy = py - v[b + 1];
	const bpz = pz - v[b + 2];
	const d3 = abx * bpx + aby * bpy + abz * bpz;
	const d4 = acx * bpx + acy * bpy + acz * bpz;
	if (d3 >= 0 && d4 <= d3) {
		_q[0] = v[b];
		_q[1] = v[b + 1];
		_q[2] = v[b + 2];
		return;
	}
	const vc = d1 * d4 - d3 * d2;
	if (vc <= 0 && d1 >= 0 && d3 <= 0) {
		const t = d1 / (d1 - d3);
		_q[0] = ax + abx * t;
		_q[1] = ay + aby * t;
		_q[2] = az + abz * t;
		return;
	}
	const cpx = px - v[c];
	const cpy = py - v[c + 1];
	const cpz = pz - v[c + 2];
	const d5 = abx * cpx + aby * cpy + abz * cpz;
	const d6 = acx * cpx + acy * cpy + acz * cpz;
	if (d6 >= 0 && d5 <= d6) {
		_q[0] = v[c];
		_q[1] = v[c + 1];
		_q[2] = v[c + 2];
		return;
	}
	const vb = d5 * d2 - d1 * d6;
	if (vb <= 0 && d2 >= 0 && d6 <= 0) {
		const t = d2 / (d2 - d6);
		_q[0] = ax + acx * t;
		_q[1] = ay + acy * t;
		_q[2] = az + acz * t;
		return;
	}
	const va = d3 * d6 - d5 * d4;
	if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
		const t = (d4 - d3) / (d4 - d3 + (d5 - d6));
		_q[0] = v[b] + (v[c] - v[b]) * t;
		_q[1] = v[b + 1] + (v[c + 1] - v[b + 1]) * t;
		_q[2] = v[b + 2] + (v[c + 2] - v[b + 2]) * t;
		return;
	}
	_onRim = false;
	const denom = 1 / (va + vb + vc);
	const s = vb * denom;
	const t = vc * denom;
	_q[0] = ax + abx * s + acx * t;
	_q[1] = ay + aby * s + acy * t;
	_q[2] = az + abz * s + acz * t;
}

// the closest points of the capsule's axis and of a triangle's edge, written
// by `closestAxisEdge`: on the axis, then on the edge
const _s = [0, 0, 0];
const _e = [0, 0, 0];

/**
 * The closest points of an upright segment (the capsule's axis, from `y0` to
 * `y1` at `x`, `z`) and of a triangle's edge, into `_s` and `_e`; returns the
 * square of the distance between them (Ericson, 5.1.9, with the first
 * segment along Y).
 * @ignore
 */
function closestAxisEdge(x, y0, y1, z, v, a, b) {
	const d1y = y1 - y0;
	const d2x = v[b] - v[a];
	const d2y = v[b + 1] - v[a + 1];
	const d2z = v[b + 2] - v[a + 2];
	const rx = x - v[a];
	const ry = y0 - v[a + 1];
	const rz = z - v[a + 2];
	const aa = d1y * d1y;
	const ee = d2x * d2x + d2y * d2y + d2z * d2z;
	const f = d2x * rx + d2y * ry + d2z * rz;
	let s;
	let t = 0;
	// (the axis has a length: a capsule whose straight part has none is
	// tested as a sphere)
	const c = d1y * ry;
	if (ee <= 1e-12) {
		// an edge with no length: a point
		s = clamp(-c / aa, 0, 1);
	} else {
		const b2 = d1y * d2y;
		const denom = aa * ee - b2 * b2;
		s = denom > 1e-12 ? clamp((b2 * f - c * ee) / denom, 0, 1) : 0;
		t = (b2 * s + f) / ee;
		if (t < 0) {
			t = 0;
			s = clamp(-c / aa, 0, 1);
		} else if (t > 1) {
			t = 1;
			s = clamp((b2 - c) / aa, 0, 1);
		}
	}
	_s[0] = x;
	_s[1] = y0 + d1y * s;
	_s[2] = z;
	_e[0] = v[a] + d2x * t;
	_e[1] = v[a + 1] + d2y * t;
	_e[2] = v[a + 2] + d2z * t;
	const dx = _s[0] - _e[0];
	const dy = _s[1] - _e[1];
	const dz = _s[2] - _e[2];
	return dx * dx + dy * dy + dz * dz;
}

/**
 * The contact of a body with one triangle, kept if there is one.
 *
 * `half` is half the length of the body's axis: `0` for a sphere, whose axis
 * is its centre.
 * @ignore
 */
function contactWithTriangle(grid, t, twoSided, cx, cy, cz, radius, half) {
	const v = grid.vertices;
	const idx = grid.indices;
	const a = idx[t * 3] * 3;
	const b = idx[t * 3 + 1] * 3;
	const c = idx[t * 3 + 2] * 3;
	const tnx = grid.normals[t * 3];
	const tny = grid.normals[t * 3 + 1];
	const tnz = grid.normals[t * 3 + 2];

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
	const before =
		side - (_travel[0] * tnx + _travel[1] * tny + _travel[2] * tnz);
	if (before * side < 0 && (twoSided || before > 0)) {
		const crossed = rayTriangle(
			cx - _travel[0],
			cy - _travel[1],
			cz - _travel[2],
			_travel[0],
			_travel[1],
			_travel[2],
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
				cx - _travel[0] * (1 - crossed),
				cy - _travel[1] * (1 - crossed),
				cz - _travel[2] * (1 - crossed),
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
			const py = y0 + (y1 - y0) * k;
			closestOnTriangle(cx, py, cz, v, a, b, c);
			const ex = cx - _q[0];
			const ey = py - _q[1];
			const ez = cz - _q[2];
			if (ex * ex + ey * ey + ez * ez < 1e-12) {
				const behind = facing > 0 ? -Math.min(d0, d1) : Math.max(d0, d1);
				keepContact(
					tnx * facing,
					tny * facing,
					tnz * facing,
					radius + behind,
					_q[0],
					_q[1],
					_q[2],
					t,
					false,
				);
				return;
			}
		}
		// otherwise the closest of: each end against the triangle, and the
		// axis against each edge
		closestOnTriangle(cx, y0, cz, v, a, b, c);
		let best = (cx - _q[0]) ** 2 + (y0 - _q[1]) ** 2 + (cz - _q[2]) ** 2;
		sy = y0;
		let qx = _q[0];
		let qy = _q[1];
		let qz = _q[2];
		let rim = _onRim;
		closestOnTriangle(cx, y1, cz, v, a, b, c);
		let d = (cx - _q[0]) ** 2 + (y1 - _q[1]) ** 2 + (cz - _q[2]) ** 2;
		if (d < best) {
			best = d;
			sy = y1;
			qx = _q[0];
			qy = _q[1];
			qz = _q[2];
			rim = _onRim;
		}
		for (let edge = 0; edge < 3; edge++) {
			const p = edge === 0 ? a : edge === 1 ? b : c;
			const q = edge === 0 ? b : edge === 1 ? c : a;
			d = closestAxisEdge(cx, y0, y1, cz, v, p, q);
			if (d < best) {
				best = d;
				sy = _s[1];
				qx = _e[0];
				qy = _e[1];
				qz = _e[2];
				rim = true;
			}
		}
		_q[0] = qx;
		_q[1] = qy;
		_q[2] = qz;
		_onRim = rim;
	} else {
		closestOnTriangle(cx, cy, cz, v, a, b, c);
	}

	const dx = sx - _q[0];
	const dy = sy - _q[1];
	const dz = sz - _q[2];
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
			_q[0],
			_q[1],
			_q[2],
			t,
			_onRim,
		);
	} else {
		// on the triangle itself: out through its face
		keepContact(
			tnx * facing,
			tny * facing,
			tnz * facing,
			radius,
			_q[0],
			_q[1],
			_q[2],
			t,
			false,
		);
	}
}

/**
 * Collect the contacts of a body at a position, in the mesh's own space.
 * `swept` is true for the position its step ended at, which `_travel` led to.
 * @ignore
 */
function collectContacts(grid, twoSided, cx, cy, cz, radius, half, swept) {
	_found = 0;
	const reach = radius + half;
	// The box the body is in. For the position a step ends at (`swept`), the
	// box is drawn back to where its centre set out from as well: a triangle
	// the centre has gone through this step (see `contactWithTriangle`) is
	// between the two, and beyond the body's own reach once it has travelled
	// further than that. A body that moved less than its radius set out from
	// inside its box, and looks at no more cells for this.
	const fromX = swept ? cx - _travel[0] : cx;
	const fromY = swept ? cy - _travel[1] : cy;
	const fromZ = swept ? cz - _travel[2] : cz;
	const x0 = cellOf(
		Math.min(cx - radius, fromX),
		grid.minX,
		grid.cell,
		grid.nx,
	);
	const x1 = cellOf(
		Math.max(cx + radius, fromX),
		grid.minX,
		grid.cell,
		grid.nx,
	);
	const y0 = cellOf(Math.min(cy - reach, fromY), grid.minY, grid.cell, grid.ny);
	const y1 = cellOf(Math.max(cy + reach, fromY), grid.minY, grid.cell, grid.ny);
	const z0 = cellOf(
		Math.min(cz - radius, fromZ),
		grid.minZ,
		grid.cell,
		grid.nz,
	);
	const z1 = cellOf(
		Math.max(cz + radius, fromZ),
		grid.minZ,
		grid.cell,
		grid.nz,
	);
	// A body that reaches over as many cells as the mesh has triangles (one
	// much larger than the level, or thrown a long way in a step) is tested
	// against each triangle once instead: the cells are mostly empty, and
	// there can be 64³ of them to walk.
	const triangles = grid.triangles;
	if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) >= triangles.length) {
		for (let i = 0; i < triangles.length; i++) {
			contactWithTriangle(
				grid,
				triangles[i],
				twoSided,
				cx,
				cy,
				cz,
				radius,
				half,
			);
		}
		dropInnerRims(grid);
		return;
	}
	// a stamp per query; back to 1 before it wraps, forgetting every mark
	if (grid.stamp === 0xffffffff) {
		grid.seen.fill(0);
		grid.stamp = 0;
	}
	const stamp = ++grid.stamp;
	for (let z = z0; z <= z1; z++) {
		for (let y = y0; y <= y1; y++) {
			for (let x = x0; x <= x1; x++) {
				const list = grid.cells.get(x + grid.nx * (y + grid.ny * z));
				if (list === undefined) {
					continue;
				}
				for (let i = 0; i < list.length; i++) {
					const t = list[i];
					if (grid.seen[t] !== stamp) {
						grid.seen[t] = stamp;
						contactWithTriangle(grid, t, twoSided, cx, cy, cz, radius, half);
					}
				}
			}
		}
	}
	dropInnerRims(grid);
}

// how far the body moved this step, in the mesh's space: its velocity, the
// built-in moving a body by its velocity once a step
const _travel = [0, 0, 0];
// module scratch for the two world positions
const _body = [0, 0, 0];
const _mesh = [0, 0, 0];
// the directions the body was stopped along, from the mesh to the body
const _normals = new Float64Array(MAX_NORMALS * 3);

/**
 * Keep one of the directions a body was stopped along, in `_normals`, unless
 * it is already there or there is no room left.
 * @param {number} count - how many are kept so far
 * @param {number} nx - the direction, from the mesh to the body
 * @param {number} ny - the direction, from the mesh to the body
 * @param {number} nz - the direction, from the mesh to the body
 * @returns {number} how many are kept now
 * @ignore
 */
function noteNormal(count, nx, ny, nz) {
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

/**
 * Whether a body can touch a mesh at all: its box, drawn back to where its
 * centre set out from this step (see `collectContacts`), against the box
 * around the mesh's triangles. Every contact there is to find is inside
 * both, so a body beside, above or behind a level stops here, before the
 * grid; the detector's own check before the narrowphase is of bounds in X
 * and Y only.
 * @ignore
 */
function reaches(grid, cx, cy, cz, radius, half) {
	const reach = radius + half;
	const fromX = cx - _travel[0];
	const fromY = cy - _travel[1];
	const fromZ = cz - _travel[2];
	return (
		Math.max(cx + radius, fromX) >= grid.minX &&
		Math.min(cx - radius, fromX) <= grid.maxX &&
		Math.max(cy + reach, fromY) >= grid.minY &&
		Math.min(cy - reach, fromY) <= grid.maxY &&
		Math.max(cz + radius, fromZ) >= grid.minZ &&
		Math.min(cz - radius, fromZ) <= grid.maxZ
	);
}

// the body the detector has set down on a mesh, and that mesh's body: the
// two renderables, for the one test that follows (see `standOn`)
const _standing = { a: null, b: null };

/**
 * Say that a body has just been set down on the floor of a mesh, for the
 * test of that pair that follows; `standOn(null, null)` takes it back.
 *
 * The detector keeps a body on the floor going down a slope by moving it
 * down onto it ({@link Detector#keepOnFloor}), once all of its pairs are
 * known. The pair is then measured here as any other, and this is how it
 * comes out as a floor under the body: the move leaves the two touching,
 * which is no overlap to find.
 * @param {Renderable|null} a - the body's renderable
 * @param {Renderable|null} b - the mesh's renderable
 * @ignore
 */
export function standOn(a, b) {
	_standing.a = a;
	_standing.b = b;
}

/**
 * How far up the floor of a mesh would push a sphere or an upright capsule
 * set `reach` lower than it is: where the floor under it is, for a body that
 * has none at its feet.
 * @param {Renderable} a - the body's renderable
 * @param {Sphere|Capsule3d} shape - its shape
 * @param {Renderable} b - the mesh's renderable
 * @param {TriangleMesh3d} mesh - the mesh
 * @param {number} reach - how far down to look
 * @returns {number} the lift, from 0 to `reach`, or -1 with no floor there
 * @ignore
 */
export function floorWithin(a, shape, b, mesh, reach) {
	const grid = gridOf(mesh);
	const ca = absCenter(a, shape, _body);
	const cb = absCenter(b, mesh, _mesh);
	const half = shape.type === "Capsule3d" ? shape.halfSegment : 0;
	// the way down, as a step's travel: a floor the centre goes through on
	// the way is one it is put back out of
	_travel[0] = 0;
	_travel[1] = reach;
	_travel[2] = 0;
	const x = ca[0] - cb[0];
	const y = ca[1] - cb[1] + reach;
	const z = ca[2] - cb[2];
	const radius = Math.abs(shape.radius);
	if (!reaches(grid, x, y, z, radius, half)) {
		return -1;
	}
	collectContacts(
		grid,
		mesh.backFaceCollision === true,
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
	for (let i = 0; i < _found; i++) {
		const o = i * STRIDE;
		if (_contacts[o + 4] !== 1) {
			continue;
		}
		const ny = _contacts[o + 1];
		const depth = _contacts[o + 3];
		let up = depth / -ny;
		if (_contacts[o + 9] === 1) {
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
 * @param {Renderable} a - the body's renderable
 * @param {Sphere|Capsule3d} shape - its shape
 * @param {number} half - half the length of the shape's axis (`0` for a sphere)
 * @param {Renderable} b - the mesh's renderable
 * @param {TriangleMesh3d} mesh - the mesh
 * @param {object} [response] - the response to write into
 * @returns {boolean} true when the body touches the mesh
 * @ignore
 */
function testRoundMesh(a, shape, half, b, mesh, response) {
	const grid = gridOf(mesh);
	const ca = absCenter(a, shape, _body);
	const cb = absCenter(b, mesh, _mesh);
	const radius = Math.abs(shape.radius);
	const twoSided = mesh.backFaceCollision === true;
	const body = a.body;
	const moving = body !== undefined && body.vel !== undefined;
	_travel[0] = moving ? body.vel.x : 0;
	_travel[1] = moving ? body.vel.y : 0;
	_travel[2] = moving ? (body.velZ ?? 0) : 0;

	// the body's centre in the mesh's own space, and how far it has been
	// moved out so far
	const x = ca[0] - cb[0];
	const y = ca[1] - cb[1];
	const z = ca[2] - cb[2];
	// (a body the detector has just set down on this mesh is on it: see below)
	const standing = _standing.a === a && _standing.b === b;
	if (!standing && !reaches(grid, x, y, z, radius, half)) {
		return false;
	}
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
		collectContacts(
			grid,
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
		if (_found === 0) {
			break;
		}
		if (!response) {
			return true;
		}
		// deepest first
		for (let i = 0; i < _found; i++) {
			_order[i] = i;
		}
		for (let i = 1; i < _found; i++) {
			const k = _order[i];
			let j = i - 1;
			while (
				j >= 0 &&
				_contacts[_order[j] * STRIDE + 3] < _contacts[k * STRIDE + 3]
			) {
				_order[j + 1] = _order[j];
				j--;
			}
			_order[j + 1] = k;
		}
		if (!hit) {
			hit = true;
			const o = _order[0] * STRIDE;
			firstX = _contacts[o];
			firstY = _contacts[o + 1];
			firstZ = _contacts[o + 2];
		}

		// this pass's move
		let px = 0;
		let py = 0;
		let pz = 0;
		for (let i = 0; i < _found; i++) {
			const o = _order[i] * STRIDE;
			const nx = _contacts[o];
			const ny = _contacts[o + 1];
			const nz = _contacts[o + 2];
			const isFloor = _contacts[o + 4] === 1;
			floor = floor || isFloor;
			// what is left of its depth after the contacts before it
			let depth = _contacts[o + 3] - (nx * px + ny * py + nz * pz);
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
				const t = _contacts[o + 8];
				const onFace =
					Math.abs(
						nx * grid.normals[t * 3] +
							ny * grid.normals[t * 3 + 1] +
							nz * grid.normals[t * 3 + 2],
					) > 0.999;
				const level = Math.hypot(nx, nz);
				const hx = nx / level;
				const hz = nz / level;
				const into = -(_travel[0] * hx + _travel[2] * hz);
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

	if (!hit) {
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
	const normals = response.contactNormals ?? (response.contactNormals = []);
	const pool = response._normalPool ?? (response._normalPool = []);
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

/**
 * Check whether a {@link Sphere} touches a {@link TriangleMesh3d}.
 * @param {Renderable} a - a reference to the object A.
 * @param {Sphere} sphereA - a reference to the object A Sphere to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {TriangleMesh3d} meshB - a reference to the object B mesh to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testSphereTriangleMesh3d(a, sphereA, b, meshB, response) {
	return testRoundMesh(a, sphereA, 0, b, meshB, response);
}

/**
 * Mesh-first form of {@link testSphereTriangleMesh3d}.
 * @ignore
 * @internal
 */
export function testTriangleMesh3dSphere(a, meshA, b, sphereB, response) {
	return mirrored(testSphereTriangleMesh3d, a, meshA, b, sphereB, response);
}

/**
 * Check whether an upright {@link Capsule3d} touches a {@link TriangleMesh3d}.
 * @param {Renderable} a - a reference to the object A.
 * @param {Capsule3d} capsuleA - a reference to the object A Capsule3d to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {TriangleMesh3d} meshB - a reference to the object B mesh to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testCapsule3dTriangleMesh3d(a, capsuleA, b, meshB, response) {
	return testRoundMesh(a, capsuleA, capsuleA.halfSegment, b, meshB, response);
}

/**
 * Mesh-first form of {@link testCapsule3dTriangleMesh3d}.
 * @ignore
 * @internal
 */
export function testTriangleMesh3dCapsule3d(a, meshA, b, capsuleB, response) {
	return mirrored(testCapsule3dTriangleMesh3d, a, meshA, b, capsuleB, response);
}

/**
 * the bounding box of each mesh, for the pairs that are not resolved exactly;
 * measured again for another `vertices` array or another `pos`, and, like the
 * grid, not for numbers written into the same array
 */
const _boxes = new WeakMap();

/**
 * The bounding box of a mesh: what it collides as against anything but a
 * sphere or a capsule, which the built-in physics resolves exactly. Said once
 * in the console, with the adapter that resolves every pair.
 * @param {TriangleMesh3d} mesh - the mesh
 * @returns {Box3d} its bounding box
 * @ignore
 */
export function boxOfMesh(mesh) {
	let cached = _boxes.get(mesh);
	if (
		cached === undefined ||
		cached.vertices !== mesh.vertices ||
		cached.x !== mesh.pos.x ||
		cached.y !== mesh.pos.y ||
		cached.z !== mesh.pos.z
	) {
		const box = mesh.toBox3d(cached?.box);
		cached = {
			box,
			vertices: mesh.vertices,
			x: mesh.pos.x,
			y: mesh.pos.y,
			z: mesh.pos.z,
		};
		_boxes.set(mesh, cached);
	}
	return cached.box;
}

/**
 * Say, once, that a pair with a mesh is resolved by the mesh's bounding box.
 * @ignore
 */
function warnBox(other) {
	warnOnce(
		`melonJS: the built-in physics resolves a TriangleMesh3d exactly against a Sphere and a Capsule3d only; against a ${other} it collides as its bounding Box3d. For every pair exact, use @melonjs/rapier3d-adapter.`,
	);
}

/** @ignore */
export function testBox3dTriangleMesh3d(a, boxA, b, meshB, response) {
	warnBox("Box3d");
	return testBox3dBox3d(a, boxA, b, boxOfMesh(meshB), response);
}

/** @ignore */
export function testTriangleMesh3dBox3d(a, meshA, b, boxB, response) {
	warnBox("Box3d");
	return testBox3dBox3d(a, boxOfMesh(meshA), b, boxB, response);
}

/** @ignore */
export function testTriangleMesh3dTriangleMesh3d(a, meshA, b, meshB, response) {
	warnBox("TriangleMesh3d");
	return testBox3dBox3d(a, boxOfMesh(meshA), b, boxOfMesh(meshB), response);
}

/** @ignore */
export function testTriangleMesh3dPolygon(a, meshA, b, polyB, response) {
	warnBox("2D shape");
	return testBox3dPolygon(a, boxOfMesh(meshA), b, polyB, response);
}

/** @ignore */
export function testPolygonTriangleMesh3d(a, polyA, b, meshB, response) {
	warnBox("2D shape");
	return testPolygonBox3d(a, polyA, b, boxOfMesh(meshB), response);
}

/** @ignore */
export function testTriangleMesh3dEllipse(a, meshA, b, ellipseB, response) {
	warnBox("2D shape");
	return testBox3dEllipse(a, boxOfMesh(meshA), b, ellipseB, response);
}

/** @ignore */
export function testEllipseTriangleMesh3d(a, ellipseA, b, meshB, response) {
	warnBox("2D shape");
	return testEllipseBox3d(a, ellipseA, b, boxOfMesh(meshB), response);
}
