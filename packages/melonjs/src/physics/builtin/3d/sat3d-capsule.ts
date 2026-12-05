import { Box3d } from "../../../geometries/box3d.ts";
import type { Capsule3d } from "../../../geometries/capsule3d.ts";
import type { Ellipse } from "../../../geometries/ellipse.ts";
import type { Polygon } from "../../../geometries/polygon.ts";
import type { Sphere } from "../../../geometries/sphere.ts";
import type Renderable from "../../../renderable/renderable.js";
import type ResponseObject from "../../response.js";
import {
	testBox3dEllipse,
	testBox3dPolygon,
	testEllipseBox3d,
	testPolygonBox3d,
} from "./sat3d-box.ts";
import { absCenter, mirrored, releaseCenters, writeContact } from "./shared.ts";

/**
 * The tests of an upright {@link Capsule3d}: against another, a
 * {@link Sphere}, a {@link Box3d} and a planar shape. Every pair test of
 * shapes with depth is exported from `sat3d.ts`.
 */

/**
 * The distance left between two intervals of one axis, signed from the first
 * to the second: `0` when they overlap, since any point they share is as
 * close as two points get on that axis.
 *
 * This is the whole of what an upright capsule adds to a sphere. Its axis is
 * a vertical segment, so against anything measured on the world axes the
 * closest point of that segment is found on Y alone: an interval, where the
 * sphere has a point.
 * @param centerA - the middle of the first interval
 * @param halfA - half its length
 * @param centerB - the middle of the second interval
 * @param halfB - half its length
 * @returns the gap from the first to the second, `0` when they overlap
 * @ignore
 * @internal
 */
function intervalGap(
	centerA: number,
	halfA: number,
	centerB: number,
	halfB: number,
): number {
	const d = centerB - centerA;
	const reach = halfA + halfB;
	if (d > reach) {
		return d - reach;
	}
	if (d < -reach) {
		return d + reach;
	}
	return 0;
}

/**
 * Check whether two upright {@link Capsule3d} shapes collide.
 *
 * Two parallel segments: the closest pair of points share a height wherever
 * the two straight parts overlap in Y, and are the two nearest ends otherwise.
 * From there it is {@link testSphereSphere}, on those two points.
 * @param a - a reference to the object A.
 * @param capsuleA - a reference to the object A Capsule3d to be tested
 * @param b - a reference to the object B.
 * @param capsuleB - a reference to the object B Capsule3d to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testCapsule3dCapsule3d(
	a: Renderable,
	capsuleA: Capsule3d,
	b: Renderable,
	capsuleB: Capsule3d,
	response?: ResponseObject,
): boolean {
	const ca = absCenter(a, capsuleA);
	const cb = absCenter(b, capsuleB);
	const dx = cb[0] - ca[0];
	const dz = cb[2] - ca[2];
	// the height of each axis' middle
	const ay = ca[1];
	const by = cb[1];
	releaseCenters(2);
	const ra = Math.abs(capsuleA.radius);
	const rb = Math.abs(capsuleB.radius);
	const sa = capsuleA.halfSegment;
	const sb = capsuleB.halfSegment;

	const dy = intervalGap(ay, sa, by, sb);
	const distSq = dx * dx + dy * dy + dz * dz;
	const reach = ra + rb;
	if (distSq > reach * reach) {
		return false;
	}

	if (response) {
		response.a = a;
		response.b = b;
		const dist = Math.sqrt(distSq);
		if (dist > 0) {
			writeContact(response, dx / dist, dy / dist, dz / dist, reach - dist);
		} else {
			// one axis on the other: no direction to part along, so pick
			// one, as two concentric spheres do
			writeContact(response, 1, 0, 0, reach);
		}
		// one is inside the other when the end of its axis that reaches
		// furthest is within the other's axis by the difference of the radii
		const side = dx * dx + dz * dz;
		const up = Math.abs(by - ay);
		const pastB = Math.max(up + sa - sb, 0);
		const pastA = Math.max(up + sb - sa, 0);
		response.aInB = ra <= rb && Math.sqrt(side + pastB * pastB) <= rb - ra;
		response.bInA = rb <= ra && Math.sqrt(side + pastA * pastA) <= ra - rb;
	}

	return true;
}

/**
 * Check whether an upright {@link Capsule3d} collides with a {@link Sphere}.
 *
 * The sphere's centre against the closest point of the capsule's axis, which
 * is the centre's own height clamped to the straight part.
 * @param a - a reference to the object A.
 * @param capsuleA - a reference to the object A Capsule3d to be tested
 * @param b - a reference to the object B.
 * @param sphereB - a reference to the object B Sphere to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testCapsule3dSphere(
	a: Renderable,
	capsuleA: Capsule3d,
	b: Renderable,
	sphereB: Sphere,
	response?: ResponseObject,
): boolean {
	const ca = absCenter(a, capsuleA);
	const cb = absCenter(b, sphereB);
	const dx = cb[0] - ca[0];
	const dz = cb[2] - ca[2];
	// the height of the axis' middle, and of the sphere's centre
	const ay = ca[1];
	const by = cb[1];
	releaseCenters(2);
	const ra = Math.abs(capsuleA.radius);
	const rb = Math.abs(sphereB.radius);
	const sa = capsuleA.halfSegment;

	const dy = intervalGap(ay, sa, by, 0);
	const distSq = dx * dx + dy * dy + dz * dz;
	const reach = ra + rb;
	if (distSq > reach * reach) {
		return false;
	}

	if (response) {
		response.a = a;
		response.b = b;
		const dist = Math.sqrt(distSq);
		if (dist > 0) {
			writeContact(response, dx / dist, dy / dist, dz / dist, reach - dist);
		} else {
			// the sphere's centre on the capsule's axis
			writeContact(response, 1, 0, 0, reach);
		}
		// the capsule is inside the sphere when both its ends are
		const side = dx * dx + dz * dz;
		const far = Math.abs(by - ay) + sa;
		response.aInB = ra <= rb && Math.sqrt(side + far * far) <= rb - ra;
		response.bInA = rb <= ra && dist <= ra - rb;
	}

	return true;
}

/**
 * Sphere-first form of {@link testCapsule3dSphere}.
 * @param a - a reference to the object A.
 * @param sphereA - a reference to the object A Sphere to be tested
 * @param b - a reference to the object B.
 * @param capsuleB - a reference to the object B Capsule3d to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testSphereCapsule3d(
	a: Renderable,
	sphereA: Sphere,
	b: Renderable,
	capsuleB: Capsule3d,
	response?: ResponseObject,
): boolean {
	return mirrored(testCapsule3dSphere, a, sphereA, b, capsuleB, response);
}

/**
 * Check whether an upright {@link Capsule3d} collides with a {@link Box3d}.
 *
 * Neither turns, so the closest points are found one world axis at a time,
 * as for {@link testSphereBox3d}: the capsule's axis is a point on X and Z,
 * clamped into the box, and an interval on Y, against the box's own. An axis
 * that passes through the box leaves no direction to part along, so that case
 * goes out through the least-penetrated face, with the same X → Y → Z tie
 * rule as the other box tests.
 * @param a - a reference to the object A.
 * @param capsuleA - a reference to the object A Capsule3d to be tested
 * @param b - a reference to the object B.
 * @param boxB - a reference to the object B Box3d to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testCapsule3dBox3d(
	a: Renderable,
	capsuleA: Capsule3d,
	b: Renderable,
	boxB: Box3d,
	response?: ResponseObject,
): boolean {
	// the capsule's axis relative to the box centre
	const cc = absCenter(a, capsuleA);
	const cb = absCenter(b, boxB);
	const dx = cc[0] - cb[0];
	const dy = cc[1] - cb[1];
	const dz = cc[2] - cb[2];
	// the height of the axis' middle, and of the box's centre
	const ay = cc[1];
	const by = cb[1];
	releaseCenters(2);
	const r = Math.abs(capsuleA.radius);
	const s = capsuleA.halfSegment;
	const h = boxB.halfExtents;

	// from the box to the axis, per axis: what is left once the axis's point
	// (X, Z) or interval (Y) is brought as close to the box as it goes
	const ox = dx - Math.max(-h.x, Math.min(h.x, dx));
	const oy = -intervalGap(ay, s, by, h.y);
	const oz = dz - Math.max(-h.z, Math.min(h.z, dz));
	const distSq = ox * ox + oy * oy + oz * oz;
	if (distSq > r * r) {
		return false;
	}

	if (response) {
		response.a = a;
		response.b = b;
		if (distSq > 0) {
			// the axis is outside the box: part along the line between the
			// closest points, pointing from the capsule toward the box
			const dist = Math.sqrt(distSq);
			writeContact(response, -ox / dist, -oy / dist, -oz / dist, r - dist);
		} else {
			// the axis passes through it: out through the nearest face
			const px = h.x - Math.abs(dx);
			const py = h.y + s - Math.abs(dy);
			const pz = h.z - Math.abs(dz);
			if (px <= py && px <= pz) {
				writeContact(response, dx < 0 ? 1 : -1, 0, 0, px + r);
			} else if (py <= pz) {
				writeContact(response, 0, dy < 0 ? 1 : -1, 0, py + r);
			} else {
				writeContact(response, 0, 0, dz < 0 ? 1 : -1, pz + r);
			}
		}
		response.aInB =
			Math.abs(dx) + r <= h.x &&
			Math.abs(dy) + s + r <= h.y &&
			Math.abs(dz) + r <= h.z;
		// a box is inside a capsule when its furthest corner is: that
		// corner against the axis, its height clamped to the straight part
		const fx = Math.abs(dx) + h.x;
		const fy = Math.max(Math.abs(dy) + h.y - s, 0);
		const fz = Math.abs(dz) + h.z;
		response.bInA = fx * fx + fy * fy + fz * fz <= r * r;
	}

	return true;
}

/**
 * Box-first form of {@link testCapsule3dBox3d}.
 * @param a - a reference to the object A.
 * @param boxA - a reference to the object A Box3d to be tested
 * @param b - a reference to the object B.
 * @param capsuleB - a reference to the object B Capsule3d to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testBox3dCapsule3d(
	a: Renderable,
	boxA: Box3d,
	b: Renderable,
	capsuleB: Capsule3d,
	response?: ResponseObject,
): boolean {
	return mirrored(testCapsule3dBox3d, a, boxA, b, capsuleB, response);
}

/**
 * The bounding box of a capsule, for the tests against a planar shape: one
 * scratch box rewritten per call, as `_footprint` is for a sphere.
 *
 * A planar shape has no depth, so those pairs reduce to the 2D test on the
 * capsule's XY outline, and that outline is taken as its bounding rectangle:
 * what the capsule collided as against a Tiled collision layer when the
 * built-in physics stored its bounding box, kept as it was.
 * @ignore
 * @internal
 */
const _capsuleBox = new Box3d(0, 0, 0, 1, 1, 1);

/**
 * Point `_capsuleBox` at a capsule's bounding box.
 * @param capsule - the capsule
 * @returns the shared box, rewritten
 * @ignore
 * @internal
 */
export function boxOfCapsule(capsule: Capsule3d): Box3d {
	return capsule.toBox3d(_capsuleBox);
}

/**
 * {@link Capsule3d} against a {@link Polygon} (so also a `Rect`, a
 * `RoundRect` and a `Line`), with the polygon unbounded along Z. See
 * {@link testSpherePolygon}, and `_capsuleBox` for the outline used.
 * @param a - renderable owning the capsule
 * @param capsuleA - the capsule
 * @param b - renderable owning the polygon
 * @param polyB - the polygon
 * @param [response] - the response to write into
 * @returns true when the two overlap
 * @ignore
 * @internal
 */
export function testCapsule3dPolygon(
	a: Renderable,
	capsuleA: Capsule3d,
	b: Renderable,
	polyB: Polygon,
	response?: ResponseObject,
): boolean {
	return testBox3dPolygon(a, boxOfCapsule(capsuleA), b, polyB, response);
}

/**
 * Planar-shape-first form of {@link testCapsule3dPolygon}.
 * @param a - renderable owning the polygon
 * @param polyA - the polygon
 * @param b - renderable owning the capsule
 * @param capsuleB - the capsule
 * @param [response] - the response to write into
 * @returns true when the two overlap
 * @ignore
 * @internal
 */
export function testPolygonCapsule3d(
	a: Renderable,
	polyA: Polygon,
	b: Renderable,
	capsuleB: Capsule3d,
	response?: ResponseObject,
): boolean {
	return testPolygonBox3d(a, polyA, b, boxOfCapsule(capsuleB), response);
}

/**
 * {@link Capsule3d} against an {@link Ellipse}, with the ellipse unbounded
 * along Z. See {@link testCapsule3dPolygon}.
 * @param a - renderable owning the capsule
 * @param capsuleA - the capsule
 * @param b - renderable owning the ellipse
 * @param ellipseB - the ellipse
 * @param [response] - the response to write into
 * @returns true when the two overlap
 * @ignore
 * @internal
 */
export function testCapsule3dEllipse(
	a: Renderable,
	capsuleA: Capsule3d,
	b: Renderable,
	ellipseB: Ellipse,
	response?: ResponseObject,
): boolean {
	return testBox3dEllipse(a, boxOfCapsule(capsuleA), b, ellipseB, response);
}

/**
 * {@link Ellipse} against a {@link Capsule3d}, with the ellipse unbounded
 * along Z. See {@link testCapsule3dPolygon}.
 * @param a - renderable owning the ellipse
 * @param ellipseA - the ellipse
 * @param b - renderable owning the capsule
 * @param capsuleB - the capsule
 * @param [response] - the response to write into
 * @returns true when the two overlap
 * @ignore
 * @internal
 */
export function testEllipseCapsule3d(
	a: Renderable,
	ellipseA: Ellipse,
	b: Renderable,
	capsuleB: Capsule3d,
	response?: ResponseObject,
): boolean {
	return testEllipseBox3d(a, ellipseA, b, boxOfCapsule(capsuleB), response);
}
