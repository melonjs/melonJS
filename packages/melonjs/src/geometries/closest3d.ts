import { clamp } from "../math/math.ts";

/**
 * Closest points on a triangle of a mesh, for a round shape against it: of
 * the triangle to a point, and of an upright segment (a capsule's axis) and
 * one of the triangle's edges. Each writes what it finds into a scratch of
 * this file, good until the next call, so that nothing is allocated.
 *
 * A triangle is given as the mesh's vertices (`[x, y, z, ...]`) and where its
 * corners start in them.
 */

/** the closest point of a triangle, written by {@link closestOnTriangle} */
export const closestPoint = [0, 0, 0];

/**
 * The point of a triangle closest to a point (Ericson, Real-Time Collision
 * Detection, 5.1.5), written into {@link closestPoint}.
 * @param px - the point: its x
 * @param py - its y
 * @param pz - its z
 * @param v - the mesh's vertices
 * @param a - where the triangle's first corner starts in them
 * @param b - its second
 * @param c - its third
 * @returns whether that point is on the triangle's rim: an edge or a corner
 * @ignore
 */
export function closestOnTriangle(
	px: number,
	py: number,
	pz: number,
	v: ArrayLike<number>,
	a: number,
	b: number,
	c: number,
): boolean {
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
		closestPoint[0] = ax;
		closestPoint[1] = ay;
		closestPoint[2] = az;
		return true;
	}
	const bpx = px - v[b];
	const bpy = py - v[b + 1];
	const bpz = pz - v[b + 2];
	const d3 = abx * bpx + aby * bpy + abz * bpz;
	const d4 = acx * bpx + acy * bpy + acz * bpz;
	if (d3 >= 0 && d4 <= d3) {
		closestPoint[0] = v[b];
		closestPoint[1] = v[b + 1];
		closestPoint[2] = v[b + 2];
		return true;
	}
	const vc = d1 * d4 - d3 * d2;
	if (vc <= 0 && d1 >= 0 && d3 <= 0) {
		const t = d1 / (d1 - d3);
		closestPoint[0] = ax + abx * t;
		closestPoint[1] = ay + aby * t;
		closestPoint[2] = az + abz * t;
		return true;
	}
	const cpx = px - v[c];
	const cpy = py - v[c + 1];
	const cpz = pz - v[c + 2];
	const d5 = abx * cpx + aby * cpy + abz * cpz;
	const d6 = acx * cpx + acy * cpy + acz * cpz;
	if (d6 >= 0 && d5 <= d6) {
		closestPoint[0] = v[c];
		closestPoint[1] = v[c + 1];
		closestPoint[2] = v[c + 2];
		return true;
	}
	const vb = d5 * d2 - d1 * d6;
	if (vb <= 0 && d2 >= 0 && d6 <= 0) {
		const t = d2 / (d2 - d6);
		closestPoint[0] = ax + acx * t;
		closestPoint[1] = ay + acy * t;
		closestPoint[2] = az + acz * t;
		return true;
	}
	const va = d3 * d6 - d5 * d4;
	if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
		const t = (d4 - d3) / (d4 - d3 + (d5 - d6));
		closestPoint[0] = v[b] + (v[c] - v[b]) * t;
		closestPoint[1] = v[b + 1] + (v[c + 1] - v[b + 1]) * t;
		closestPoint[2] = v[b + 2] + (v[c + 2] - v[b + 2]) * t;
		return true;
	}
	const denom = 1 / (va + vb + vc);
	const s = vb * denom;
	const t = vc * denom;
	closestPoint[0] = ax + abx * s + acx * t;
	closestPoint[1] = ay + aby * s + acy * t;
	closestPoint[2] = az + abz * s + acz * t;
	return false;
}

/** the closest point of the capsule's axis, written by {@link closestAxisEdge} */
export const axisPoint = [0, 0, 0];
/** the closest point of the triangle's edge, written by {@link closestAxisEdge} */
export const edgePoint = [0, 0, 0];

/**
 * The closest points of an upright segment (the capsule's axis, from `y0` to
 * `y1` at `x`, `z`) and of a triangle's edge, into {@link axisPoint} and
 * {@link edgePoint} (Ericson, 5.1.9, with the first segment along Y).
 *
 * Not any two segments: the first is upright, as a capsule is kept by the
 * built-in physics, which is what makes the arithmetic this short.
 * @param x - the upright segment: its x
 * @param y0 - where it starts along y
 * @param y1 - where it ends along y
 * @param z - its z
 * @param v - the mesh's vertices
 * @param a - where the edge's first corner starts in them
 * @param b - its second
 * @returns the square of the distance between the two points
 * @ignore
 */
export function closestAxisEdge(
	x: number,
	y0: number,
	y1: number,
	z: number,
	v: ArrayLike<number>,
	a: number,
	b: number,
): number {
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
	let s: number;
	let t = 0;
	// (the axis has a length: a capsule whose straight part has none is
	// tested as a sphere)
	const c = d1y * ry;
	// both tests below are relative to the lengths of the axis and of the
	// edge, so a small capsule or a small mesh is measured as a large one
	if (ee <= 1e-12 * aa) {
		// an edge with no length: a point
		s = clamp(-c / aa, 0, 1);
	} else {
		const b2 = d1y * d2y;
		const denom = aa * ee - b2 * b2;
		// not parallel to the axis
		s = denom > 1e-12 * aa * ee ? clamp((b2 * f - c * ee) / denom, 0, 1) : 0;
		t = (b2 * s + f) / ee;
		if (t < 0) {
			t = 0;
			s = clamp(-c / aa, 0, 1);
		} else if (t > 1) {
			t = 1;
			s = clamp((b2 - c) / aa, 0, 1);
		}
	}
	axisPoint[0] = x;
	axisPoint[1] = y0 + d1y * s;
	axisPoint[2] = z;
	edgePoint[0] = v[a] + d2x * t;
	edgePoint[1] = v[a + 1] + d2y * t;
	edgePoint[2] = v[a + 2] + d2z * t;
	const dx = axisPoint[0] - edgePoint[0];
	const dy = axisPoint[1] - edgePoint[1];
	const dz = axisPoint[2] - edgePoint[2];
	return dx * dx + dy * dy + dz * dz;
}
