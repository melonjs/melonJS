import { Box3d, MIN_FOOTPRINT } from "../../../geometries/box3d.ts";
import { Ellipse } from "../../../geometries/ellipse.ts";
import { warnOnce } from "../../../lang/console.js";
import {
	testEllipseEllipse,
	testEllipsePolygon,
	testPolygonEllipse,
	testPolygonPolygon,
} from "../2d/sat.js";
import { absCenter, releaseCenters, writeContact } from "./contact3d.js";
import { resolveRoundMesh } from "./trimesh-resolve.js";

/**
 * @import {Capsule3d} from "../../../geometries/capsule3d.ts";
 * @import {Sphere} from "../../../geometries/sphere.ts";
 * @import {Polygon} from "../../../geometries/polygon.ts";
 * @import {Ellipse} from "../../../geometries/ellipse.ts";
 * @import {TriangleMesh3d} from "../../../geometries/trianglemesh3d.ts";
 * @import Renderable from "../../../renderable/renderable.js";
 */

/**
 * Check whether two axis-aligned 3D boxes collide.
 *
 * This is the only narrowphase in the engine that can produce a **Z**
 * pushback. The separating-axis set of two AABBs is just the three world axes,
 * so there is no projection loop: penetration on each axis is
 * `(halfA + halfB) - |centerDelta|`, a non-positive value on any axis means
 * separated, and the minimum translation vector is the axis with the smallest
 * positive penetration.
 *
 * The MTV is a single axis, so exactly one of `overlapN.x`, `overlapN.y` and
 * `overlapNZ` comes back non-zero — see {@link ResponseObject#overlapNZ}. When
 * that axis is Z the 2D fields stay at zero, which is what makes a legacy 2D
 * `onCollision` handler safely inert on a depth-only contact rather than
 * wrong.
 * @ignore
 * @internal
 * @param {Renderable} a - a reference to the object A.
 * @param {Box3d} boxA - a reference to the object A Box3d to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {Box3d} boxB - a reference to the object B Box3d to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 */
export function testBox3dBox3d(a, boxA, b, boxB, response) {
	const ca = absCenter(a, boxA);
	const cb = absCenter(b, boxB);
	const dx = cb[0] - ca[0];
	const dy = cb[1] - ca[1];
	const dz = cb[2] - ca[2];
	releaseCenters(2);

	const ha = boxA.halfExtents;
	const hb = boxB.halfExtents;

	const px = ha.x + hb.x - Math.abs(dx);
	if (px <= 0) {
		return false;
	}
	const py = ha.y + hb.y - Math.abs(dy);
	if (py <= 0) {
		return false;
	}
	const pz = ha.z + hb.z - Math.abs(dz);
	if (pz <= 0) {
		return false;
	}

	if (response) {
		response.a = a;
		response.b = b;

		// Smallest positive penetration wins, which is what pushes a body
		// resting on a floor straight up: it has barely sunk along Y and
		// overlaps the floor's whole width along X. An exact tie between two
		// axes has no better answer than a deterministic one, and resolves
		// X → Y → Z.
		if (px <= py && px <= pz) {
			// `dx === 0` (perfectly concentric on this axis) has no
			// meaningful side, so bias to +1 rather than emitting a zero
			// normal, which would make the push-out a no-op and leave the
			// pair overlapping forever.
			const n = dx < 0 ? -1 : 1;
			response.overlap = px;
			response.overlapN.set(n, 0);
			response.overlapV.set(n * px, 0);
			response.overlapNZ = 0;
			response.overlapZ = 0;
		} else if (py <= pz) {
			const n = dy < 0 ? -1 : 1;
			response.overlap = py;
			response.overlapN.set(0, n);
			response.overlapV.set(0, n * py);
			response.overlapNZ = 0;
			response.overlapZ = 0;
		} else {
			const n = dz < 0 ? -1 : 1;
			response.overlap = pz;
			response.overlapN.set(0, 0);
			response.overlapV.set(0, 0);
			response.overlapNZ = n;
			response.overlapZ = n * pz;
		}

		response.aInB =
			ha.x <= hb.x &&
			ha.y <= hb.y &&
			ha.z <= hb.z &&
			Math.abs(dx) <= hb.x - ha.x &&
			Math.abs(dy) <= hb.y - ha.y &&
			Math.abs(dz) <= hb.z - ha.z;
		response.bInA =
			hb.x <= ha.x &&
			hb.y <= ha.y &&
			hb.z <= ha.z &&
			Math.abs(dx) <= ha.x - hb.x &&
			Math.abs(dy) <= ha.y - hb.y &&
			Math.abs(dz) <= ha.z - hb.z;
	}

	return true;
}

/**
 * Check whether two {@link Sphere} shapes collide.
 *
 * The simplest test there is — centres closer than the sum of the radii —
 * and the only 3D shape that needs no orientation, which is why it is the
 * one to reach for when the things being tested tumble or sit on a curved
 * surface.
 * @param {Renderable} a - a reference to the object A.
 * @param {Sphere} sphereA - a reference to the object A Sphere to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {Sphere} sphereB - a reference to the object B Sphere to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 */
export function testSphereSphere(a, sphereA, b, sphereB, response) {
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
 * @param {Renderable} a - a reference to the object A.
 * @param {Sphere} sphereA - a reference to the object A Sphere to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {Box3d} boxB - a reference to the object B Box3d to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 */
export function testSphereBox3d(a, sphereA, b, boxB, response) {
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
 * @param {Renderable} a - a reference to the object A.
 * @param {Box3d} boxA - a reference to the object A Box3d to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {Sphere} sphereB - a reference to the object B Sphere to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 */
export function testBox3dSphere(a, boxA, b, sphereB, response) {
	return mirrored(testSphereBox3d, a, boxA, b, sphereB, response);
}

/**
 * Check whether a {@link Box3d} collides with a planar shape.
 *
 * The planar shape is treated as **unbounded along Z** — an infinitely
 * extruded prism of its own outline — so the pair reduces to the ordinary 2D
 * test between the box's XY footprint and that outline, and the box's z can
 * never make it miss. See {@link Box3d} for why that is the compatible
 * reading: it is what keeps an existing 2D game's world shapes colliding
 * unchanged the moment one `Box3d` body is introduced.
 *
 * `overlapZ` is left at `0` by construction, since neither participant has a
 * finite depth to resolve against.
 * @ignore
 * @internal
 */
export function testBox3dPolygon(a, boxA, b, polyB, response) {
	return testPolygonPolygon(a, boxA._footprint, b, polyB, response);
}

/**
 * Planar-shape-first form of {@link testBox3dPolygon}.
 * @ignore
 * @internal
 */
export function testPolygonBox3d(a, polyA, b, boxB, response) {
	return testPolygonPolygon(a, polyA, b, boxB._footprint, response);
}

/**
 * {@link Box3d} against an {@link Ellipse}, with the ellipse unbounded along
 * Z. See {@link testBox3dPolygon}.
 * @ignore
 * @internal
 */
export function testBox3dEllipse(a, boxA, b, ellipseB, response) {
	return testPolygonEllipse(a, boxA._footprint, b, ellipseB, response);
}

/**
 * {@link Ellipse} against a {@link Box3d}, with the ellipse unbounded along
 * Z. See {@link testBox3dPolygon}.
 * @ignore
 * @internal
 */
export function testEllipseBox3d(a, ellipseA, b, boxB, response) {
	return testEllipsePolygon(a, ellipseA, b, boxB._footprint, response);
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
 * @param {Sphere} sphere - the sphere to take the footprint of
 * @returns {Ellipse} the shared footprint, rewritten
 * @ignore
 * @internal
 */
function footprintOf(sphere) {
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
 * @param {Renderable} a - renderable owning the sphere
 * @param {Sphere} sphereA - the sphere
 * @param {Renderable} b - renderable owning the polygon
 * @param {Polygon} polyB - the polygon
 * @param {object} [response] - the response to write into
 * @returns {boolean} true when the two overlap
 * @ignore
 * @internal
 */
export function testSpherePolygon(a, sphereA, b, polyB, response) {
	return testEllipsePolygon(a, footprintOf(sphereA), b, polyB, response);
}

/**
 * Planar-shape-first form of {@link testSpherePolygon}.
 * @param {Renderable} a - renderable owning the polygon
 * @param {Polygon} polyA - the polygon
 * @param {Renderable} b - renderable owning the sphere
 * @param {Sphere} sphereB - the sphere
 * @param {object} [response] - the response to write into
 * @returns {boolean} true when the two overlap
 * @ignore
 * @internal
 */
export function testPolygonSphere(a, polyA, b, sphereB, response) {
	return testPolygonEllipse(a, polyA, b, footprintOf(sphereB), response);
}

/**
 * {@link Sphere} against an {@link Ellipse}, with the ellipse unbounded along
 * Z. See {@link testSpherePolygon}.
 * @param {Renderable} a - renderable owning the sphere
 * @param {Sphere} sphereA - the sphere
 * @param {Renderable} b - renderable owning the ellipse
 * @param {Ellipse} ellipseB - the ellipse
 * @param {object} [response] - the response to write into
 * @returns {boolean} true when the two overlap
 * @ignore
 * @internal
 */
export function testSphereEllipse(a, sphereA, b, ellipseB, response) {
	return testEllipseEllipse(a, footprintOf(sphereA), b, ellipseB, response);
}

/**
 * {@link Ellipse} against a {@link Sphere}, with the ellipse unbounded along
 * Z. See {@link testSpherePolygon}.
 * @param {Renderable} a - renderable owning the ellipse
 * @param {Ellipse} ellipseA - the ellipse
 * @param {Renderable} b - renderable owning the sphere
 * @param {Sphere} sphereB - the sphere
 * @param {object} [response] - the response to write into
 * @returns {boolean} true when the two overlap
 * @ignore
 * @internal
 */
export function testEllipseSphere(a, ellipseA, b, sphereB, response) {
	return testEllipseEllipse(a, ellipseA, b, footprintOf(sphereB), response);
}

/**
 * The distance left between two intervals of one axis, signed from the first
 * to the second: `0` when they overlap, since any point they share is as
 * close as two points get on that axis.
 *
 * This is the whole of what an upright capsule adds to a sphere. Its axis is
 * a vertical segment, so against anything measured on the world axes the
 * closest point of that segment is found on Y alone: an interval, where the
 * sphere has a point.
 * @param {number} centerA - the middle of the first interval
 * @param {number} halfA - half its length
 * @param {number} centerB - the middle of the second interval
 * @param {number} halfB - half its length
 * @returns {number} the gap from the first to the second, `0` when they overlap
 * @ignore
 * @internal
 */
function intervalGap(centerA, halfA, centerB, halfB) {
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
 * @param {Renderable} a - a reference to the object A.
 * @param {Capsule3d} capsuleA - a reference to the object A Capsule3d to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {Capsule3d} capsuleB - a reference to the object B Capsule3d to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testCapsule3dCapsule3d(a, capsuleA, b, capsuleB, response) {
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
 * @param {Renderable} a - a reference to the object A.
 * @param {Capsule3d} capsuleA - a reference to the object A Capsule3d to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {Sphere} sphereB - a reference to the object B Sphere to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testCapsule3dSphere(a, capsuleA, b, sphereB, response) {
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
 * @param {Renderable} a - a reference to the object A.
 * @param {Sphere} sphereA - a reference to the object A Sphere to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {Capsule3d} capsuleB - a reference to the object B Capsule3d to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testSphereCapsule3d(a, sphereA, b, capsuleB, response) {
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
 * @param {Renderable} a - a reference to the object A.
 * @param {Capsule3d} capsuleA - a reference to the object A Capsule3d to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {Box3d} boxB - a reference to the object B Box3d to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testCapsule3dBox3d(a, capsuleA, b, boxB, response) {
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
 * @param {Renderable} a - a reference to the object A.
 * @param {Box3d} boxA - a reference to the object A Box3d to be tested
 * @param {Renderable} b - a reference to the object B.
 * @param {Capsule3d} capsuleB - a reference to the object B Capsule3d to be tested
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function testBox3dCapsule3d(a, boxA, b, capsuleB, response) {
	return mirrored(testCapsule3dBox3d, a, boxA, b, capsuleB, response);
}

/**
 * Run a test written for (B, A) on (A, B): the response comes back from B's
 * point of view, so everything in it that has a direction is turned round.
 * That is the normal, the two "inside" flags, and the directions a body was
 * stopped along by a mesh (see {@link ResponseObject#contactNormals}), which
 * run from the first object toward the second as the normal does.
 * @param {Function} test - the test, taking the second shape first
 * @param {Renderable} a - a reference to the object A.
 * @param {object} shapeA - the shape of A
 * @param {Renderable} b - a reference to the object B.
 * @param {object} shapeB - the shape of B
 * @param {object} [response] - Response object that will be populated if they intersect.
 * @returns {boolean} true if they intersect, false if they don't.
 * @ignore
 * @internal
 */
export function mirrored(test, a, shapeA, b, shapeB, response) {
	const hit = test(b, shapeB, a, shapeA, response);
	if (hit && response) {
		response.a = a;
		response.b = b;
		writeContact(
			response,
			-response.overlapN.x,
			-response.overlapN.y,
			-response.overlapNZ,
			response.overlap,
		);
		const aInB = response.aInB;
		response.aInB = response.bInA;
		response.bInA = aInB;
		// (none for a pair without a mesh, or a response written by hand)
		const normals = response.contactNormals;
		if (normals !== undefined) {
			for (let n = 0; n < normals.length; n++) {
				normals[n].negateSelf();
			}
		}
	}
	return hit;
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
 * @param {Capsule3d} capsule - the capsule
 * @returns {Box3d} the shared box, rewritten
 * @ignore
 * @internal
 */
export function boxOfCapsule(capsule) {
	return capsule.toBox3d(_capsuleBox);
}

/**
 * {@link Capsule3d} against a {@link Polygon} (so also a `Rect`, a
 * `RoundRect` and a `Line`), with the polygon unbounded along Z. See
 * {@link testSpherePolygon}, and `_capsuleBox` for the outline used.
 * @param {Renderable} a - renderable owning the capsule
 * @param {Capsule3d} capsuleA - the capsule
 * @param {Renderable} b - renderable owning the polygon
 * @param {Polygon} polyB - the polygon
 * @param {object} [response] - the response to write into
 * @returns {boolean} true when the two overlap
 * @ignore
 * @internal
 */
export function testCapsule3dPolygon(a, capsuleA, b, polyB, response) {
	return testBox3dPolygon(a, boxOfCapsule(capsuleA), b, polyB, response);
}

/**
 * Planar-shape-first form of {@link testCapsule3dPolygon}.
 * @param {Renderable} a - renderable owning the polygon
 * @param {Polygon} polyA - the polygon
 * @param {Renderable} b - renderable owning the capsule
 * @param {Capsule3d} capsuleB - the capsule
 * @param {object} [response] - the response to write into
 * @returns {boolean} true when the two overlap
 * @ignore
 * @internal
 */
export function testPolygonCapsule3d(a, polyA, b, capsuleB, response) {
	return testPolygonBox3d(a, polyA, b, boxOfCapsule(capsuleB), response);
}

/**
 * {@link Capsule3d} against an {@link Ellipse}, with the ellipse unbounded
 * along Z. See {@link testCapsule3dPolygon}.
 * @param {Renderable} a - renderable owning the capsule
 * @param {Capsule3d} capsuleA - the capsule
 * @param {Renderable} b - renderable owning the ellipse
 * @param {Ellipse} ellipseB - the ellipse
 * @param {object} [response] - the response to write into
 * @returns {boolean} true when the two overlap
 * @ignore
 * @internal
 */
export function testCapsule3dEllipse(a, capsuleA, b, ellipseB, response) {
	return testBox3dEllipse(a, boxOfCapsule(capsuleA), b, ellipseB, response);
}

/**
 * {@link Ellipse} against a {@link Capsule3d}, with the ellipse unbounded
 * along Z. See {@link testCapsule3dPolygon}.
 * @param {Renderable} a - renderable owning the ellipse
 * @param {Ellipse} ellipseA - the ellipse
 * @param {Renderable} b - renderable owning the capsule
 * @param {Capsule3d} capsuleB - the capsule
 * @param {object} [response] - the response to write into
 * @returns {boolean} true when the two overlap
 * @ignore
 * @internal
 */
export function testEllipseCapsule3d(a, ellipseA, b, capsuleB, response) {
	return testEllipseBox3d(a, ellipseA, b, boxOfCapsule(capsuleB), response);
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
	return resolveRoundMesh(a, sphereA, 0, b, meshB, response);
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
	return resolveRoundMesh(
		a,
		capsuleA,
		capsuleA.halfSegment,
		b,
		meshB,
		response,
	);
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
