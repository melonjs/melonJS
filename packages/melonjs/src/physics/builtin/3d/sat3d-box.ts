import type { Box3d } from "../../../geometries/box3d.ts";
import type { Ellipse } from "../../../geometries/ellipse.ts";
import type { Polygon } from "../../../geometries/polygon.ts";
import type Renderable from "../../../renderable/renderable.js";
import type ResponseObject from "../../response.js";
import {
	testEllipsePolygon,
	testPolygonEllipse,
	testPolygonPolygon,
} from "../2d/sat.ts";
import { absCenter, releaseCenters } from "./shared.ts";

/**
 * The tests of a {@link Box3d}: against another, and against a planar shape.
 * Every pair test of shapes with depth is exported from `sat3d.js`.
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
 * @param a - a reference to the object A.
 * @param boxA - a reference to the object A Box3d to be tested
 * @param b - a reference to the object B.
 * @param boxB - a reference to the object B Box3d to be tested
 * @param [response] - Response object that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 */
export function testBox3dBox3d(
	a: Renderable,
	boxA: Box3d,
	b: Renderable,
	boxB: Box3d,
	response?: ResponseObject,
): boolean {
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
export function testBox3dPolygon(
	a: Renderable,
	boxA: Box3d,
	b: Renderable,
	polyB: Polygon,
	response?: ResponseObject,
): boolean {
	return testPolygonPolygon(a, boxA._footprint, b, polyB, response);
}

/**
 * Planar-shape-first form of {@link testBox3dPolygon}.
 * @ignore
 * @internal
 */
export function testPolygonBox3d(
	a: Renderable,
	polyA: Polygon,
	b: Renderable,
	boxB: Box3d,
	response?: ResponseObject,
): boolean {
	return testPolygonPolygon(a, polyA, b, boxB._footprint, response);
}

/**
 * {@link Box3d} against an {@link Ellipse}, with the ellipse unbounded along
 * Z. See {@link testBox3dPolygon}.
 * @ignore
 * @internal
 */
export function testBox3dEllipse(
	a: Renderable,
	boxA: Box3d,
	b: Renderable,
	ellipseB: Ellipse,
	response?: ResponseObject,
): boolean {
	return testPolygonEllipse(a, boxA._footprint, b, ellipseB, response);
}

/**
 * {@link Ellipse} against a {@link Box3d}, with the ellipse unbounded along
 * Z. See {@link testBox3dPolygon}.
 * @ignore
 * @internal
 */
export function testEllipseBox3d(
	a: Renderable,
	ellipseA: Ellipse,
	b: Renderable,
	boxB: Box3d,
	response?: ResponseObject,
): boolean {
	return testEllipsePolygon(a, ellipseA, b, boxB._footprint, response);
}
