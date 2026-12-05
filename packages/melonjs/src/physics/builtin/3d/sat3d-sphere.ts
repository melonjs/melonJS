import type { Box3d } from "../../../geometries/box3d.ts";
import { MIN_FOOTPRINT } from "../../../geometries/box3d.ts";
import { Ellipse } from "../../../geometries/ellipse.ts";
import type { Polygon } from "../../../geometries/polygon.ts";
import type { Sphere } from "../../../geometries/sphere.ts";
import type Renderable from "../../../renderable/renderable.js";
import type ResponseObject from "../../response.js";
import {
	testEllipseEllipse,
	testEllipsePolygon,
	testPolygonEllipse,
} from "../2d/sat.ts";
import { absCenter, mirrored, releaseCenters, writeContact } from "./shared.ts";

/**
 * The tests of a {@link Sphere}: against another, against a {@link Box3d},
 * and against a planar shape. Every pair test of shapes with depth is
 * exported from `sat3d.ts`.
 */

/**
 * Check whether two {@link Sphere} shapes collide.
 *
 * The simplest test there is — centres closer than the sum of the radii —
 * and the only 3D shape that needs no orientation, which is why it is the
 * one to reach for when the things being tested tumble or sit on a curved
 * surface.
 * @param a - a reference to the object A.
 * @param sphereA - a reference to the object A Sphere to be tested
 * @param b - a reference to the object B.
 * @param sphereB - a reference to the object B Sphere to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 */
export function testSphereSphere(
	a: Renderable,
	sphereA: Sphere,
	b: Renderable,
	sphereB: Sphere,
	response?: ResponseObject,
): boolean {
	const ca = absCenter(a, sphereA);
	const cb = absCenter(b, sphereB);
	const dx = cb[0] - ca[0];
	const dy = cb[1] - ca[1];
	const dz = cb[2] - ca[2];
	releaseCenters(2);

	// negative radii behave as their absolute value, matching
	// `Sphere.overlaps` and `Sphere.contains`
	const ra = Math.abs(sphereA.radius);
	const rb = Math.abs(sphereB.radius);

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
			// concentric: there is no meaningful direction, so pick one
			// rather than emitting a zero normal, which would make the
			// push-out a no-op and leave the pair overlapping forever
			writeContact(response, 1, 0, 0, reach);
		}
		response.aInB = ra <= rb && dist <= rb - ra;
		response.bInA = rb <= ra && dist <= ra - rb;
	}

	return true;
}

/**
 * Check whether a {@link Sphere} collides with a {@link Box3d}.
 *
 * Against the closest point on the box, which is the centre clamped to the
 * box's extents. That point is the centre itself when the sphere is INSIDE
 * the box, leaving no direction to separate along, so that case falls back
 * to the least-penetrated face, which is the rule {@link testBox3dBox3d}
 * uses throughout, down to resolving an exact tie X → Y → Z.
 * @param a - a reference to the object A.
 * @param sphereA - a reference to the object A Sphere to be tested
 * @param b - a reference to the object B.
 * @param boxB - a reference to the object B Box3d to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 */
export function testSphereBox3d(
	a: Renderable,
	sphereA: Sphere,
	b: Renderable,
	boxB: Box3d,
	response?: ResponseObject,
): boolean {
	// the sphere centre relative to the box centre
	const cs = absCenter(a, sphereA);
	const cb = absCenter(b, boxB);
	const dx = cs[0] - cb[0];
	const dy = cs[1] - cb[1];
	const dz = cs[2] - cb[2];
	releaseCenters(2);
	const r = Math.abs(sphereA.radius);
	const h = boxB.halfExtents;

	// clamped into the box
	const qx = Math.max(-h.x, Math.min(h.x, dx));
	const qy = Math.max(-h.y, Math.min(h.y, dy));
	const qz = Math.max(-h.z, Math.min(h.z, dz));

	const ox = dx - qx;
	const oy = dy - qy;
	const oz = dz - qz;
	const distSq = ox * ox + oy * oy + oz * oz;
	if (distSq > r * r) {
		return false;
	}

	if (response) {
		response.a = a;
		response.b = b;
		if (distSq > 0) {
			// outside the box: separate along the line to the closest point,
			// pointing from the sphere toward the box
			const dist = Math.sqrt(distSq);
			writeContact(response, -ox / dist, -oy / dist, -oz / dist, r - dist);
		} else {
			// inside it: out through the nearest face
			const px = h.x - Math.abs(dx);
			const py = h.y - Math.abs(dy);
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
			Math.abs(dy) + r <= h.y &&
			Math.abs(dz) + r <= h.z;
		// a box is inside a sphere when its furthest corner is
		response.bInA =
			(Math.abs(dx) + h.x) ** 2 +
				(Math.abs(dy) + h.y) ** 2 +
				(Math.abs(dz) + h.z) ** 2 <=
			r * r;
	}

	return true;
}

/**
 * Box-first form of {@link testSphereBox3d}.
 *
 * The response is written from the SPHERE's point of view by the call it
 * delegates to, so the normal is flipped back afterwards — the same shape
 * the planar pairs use for their mirrored entries.
 * @param a - a reference to the object A.
 * @param boxA - a reference to the object A Box3d to be tested
 * @param b - a reference to the object B.
 * @param sphereB - a reference to the object B Sphere to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 */
export function testBox3dSphere(
	a: Renderable,
	boxA: Box3d,
	b: Renderable,
	sphereB: Sphere,
	response?: ResponseObject,
): boolean {
	return mirrored(testSphereBox3d, a, boxA, b, sphereB, response);
}

/**
 * A {@link Sphere}'s XY footprint, for the degraded mixed pairs below.
 *
 * ONE instance for the whole engine, rewritten per test rather than kept per
 * sphere. A sphere is moved by whoever owns it — directly through `pos`, not
 * only through `setShape` — so a footprint cached on the shape would need
 * invalidating on every write to it; and the narrowphase never nests, so a
 * single scratch shape is enough for every body in the world. Contrast
 * {@link Box3d}, whose footprint is a `Polygon` whose edge normals cost real
 * work to rebuild, and so is kept on the shape instead.
 * @ignore
 * @internal
 */
const _footprint = new Ellipse(0, 0, 1, 1);

/**
 * Point `_footprint` at a sphere's XY silhouette, which is a circle of the
 * sphere's own radius — exact, not an approximation, unlike a box's.
 * @param sphere - the sphere to take the footprint of
 * @returns the shared footprint, rewritten
 * @ignore
 * @internal
 */
function footprintOf(sphere: Sphere): Ellipse {
	const d = Math.abs(sphere.radius) * 2;
	// `Ellipse.setShape` normalizes a zero-size shape into `NaN` ratios, the
	// same trap `Box3d._syncFootprint` floors its edges for. A zero-radius
	// sphere is a legal body shape, so the diameter is floored here too.
	return _footprint.setShape(
		sphere.pos.x,
		sphere.pos.y,
		Math.max(d, MIN_FOOTPRINT),
		Math.max(d, MIN_FOOTPRINT),
	);
}

/**
 * {@link Sphere} against a {@link Polygon} (so also a `Rect`, a `RoundRect`
 * and a `Line`), with the polygon **unbounded along Z**.
 *
 * The same degradation `Box3d` makes against a planar shape, and for the same
 * reason: a 2D world shape has no depth to resolve against, so it is read as
 * an infinitely extruded prism of its own outline and the pair reduces to the
 * ordinary 2D test. That is what lets a sphere body collide with a Tiled
 * collision layer, which is `Polygon` and `Rectangle` shapes and nothing else.
 *
 * `overlapZ` is left at `0` by construction, since only one participant has a
 * finite depth. Note the asymmetry with a sphere-vs-sphere or sphere-vs-box
 * contact, which DOES resolve along depth: give both sides a 3D shape when
 * the depth result is what you are after.
 * @param a - renderable owning the sphere
 * @param sphereA - the sphere
 * @param b - renderable owning the polygon
 * @param polyB - the polygon
 * @param [response] - the response to write into
 * @returns true when the two overlap
 * @ignore
 * @internal
 */
export function testSpherePolygon(
	a: Renderable,
	sphereA: Sphere,
	b: Renderable,
	polyB: Polygon,
	response?: ResponseObject,
): boolean {
	return testEllipsePolygon(a, footprintOf(sphereA), b, polyB, response);
}

/**
 * Planar-shape-first form of {@link testSpherePolygon}.
 * @param a - renderable owning the polygon
 * @param polyA - the polygon
 * @param b - renderable owning the sphere
 * @param sphereB - the sphere
 * @param [response] - the response to write into
 * @returns true when the two overlap
 * @ignore
 * @internal
 */
export function testPolygonSphere(
	a: Renderable,
	polyA: Polygon,
	b: Renderable,
	sphereB: Sphere,
	response?: ResponseObject,
): boolean {
	return testPolygonEllipse(a, polyA, b, footprintOf(sphereB), response);
}

/**
 * {@link Sphere} against an {@link Ellipse}, with the ellipse unbounded along
 * Z. See {@link testSpherePolygon}.
 * @param a - renderable owning the sphere
 * @param sphereA - the sphere
 * @param b - renderable owning the ellipse
 * @param ellipseB - the ellipse
 * @param [response] - the response to write into
 * @returns true when the two overlap
 * @ignore
 * @internal
 */
export function testSphereEllipse(
	a: Renderable,
	sphereA: Sphere,
	b: Renderable,
	ellipseB: Ellipse,
	response?: ResponseObject,
): boolean {
	return testEllipseEllipse(a, footprintOf(sphereA), b, ellipseB, response);
}

/**
 * {@link Ellipse} against a {@link Sphere}, with the ellipse unbounded along
 * Z. See {@link testSpherePolygon}.
 * @param a - renderable owning the ellipse
 * @param ellipseA - the ellipse
 * @param b - renderable owning the sphere
 * @param sphereB - the sphere
 * @param [response] - the response to write into
 * @returns true when the two overlap
 * @ignore
 * @internal
 */
export function testEllipseSphere(
	a: Renderable,
	ellipseA: Ellipse,
	b: Renderable,
	sphereB: Sphere,
	response?: ResponseObject,
): boolean {
	return testEllipseEllipse(a, ellipseA, b, footprintOf(sphereB), response);
}
