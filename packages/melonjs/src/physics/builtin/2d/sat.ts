/*
 * Separating Axis Theorem implementation, based on the SAT.js library by Jim Riecken <jimr@jimr.ca>
 * Available under the MIT License - https://github.com/jriecken/sat-js
 */

import type { Ellipse } from "../../../geometries/ellipse.ts";
import type { Polygon } from "../../../geometries/polygon.ts";
import type { Vector2d } from "../../../math/vector2d.ts";
import type Renderable from "../../../renderable/renderable.js";
import type ResponseObject from "../../response.js";

/**
 * What an anchor offset is read from: a renderable, or what stands for one
 * (a renderable that says nothing of `applyAnchorTransform` takes its anchor).
 */
interface Anchored {
	applyAnchorTransform?: boolean;
	width: number;
	height: number;
	anchorPoint: { x: number; y: number };
}

/**
 * Constants for Vornoi regions
 * @ignore
 * @internal
 */
const LEFT_VORNOI_REGION = -1;

/**
 * Constants for Vornoi regions
 * @ignore
 * @internal
 */
const MIDDLE_VORNOI_REGION = 0;

/**
 * Constants for Vornoi regions
 * @ignore
 * @internal
 */
const RIGHT_VORNOI_REGION = 1;

/**
 * A pool of arrays of numbers used in calculations to avoid allocating memory.
 * @ignore
 * @internal
 */
const T_ARRAYS: number[][] = [];
for (let a = 0; a < 5; a++) {
	T_ARRAYS.push([]);
}
/**
 * Stack index for the T_ARRAYS pool. Points to the next available slot.
 * @ignore
 * @internal
 */
let T_ARRAYS_IDX = 5;

/**
 * Flattens the specified array of points onto a unit vector axis,
 * resulting in a one dimensional range of the minimum and
 * maximum value on that axis.
 * @ignore
 * @internal
 * @param points - The points to flatten.
 * @param normal - The unit vector axis to flatten on.
 * @param result - An array.  After calling this function,
 *   result[0] will be the minimum value,
 *   result[1] will be the maximum value.
 */
function flattenPointsOn(
	points: Vector2d[],
	normal: Vector2d,
	result: number[],
) {
	let min = Number.MAX_VALUE;
	let max = -Number.MAX_VALUE;
	const len = points.length;
	for (let i = 0; i < len; i++) {
		// The magnitude of the projection of the point onto the normal
		const dot = points[i].dot(normal);
		if (dot < min) {
			min = dot;
		}
		if (dot > max) {
			max = dot;
		}
	}
	result[0] = min;
	result[1] = max;
}

/**
 * Check whether two convex polygons are separated by the specified
 * axis (must be a unit vector).
 * @ignore
 * @internal
 * @param dx - From the first polygon to the second: along x.
 * @param dy - Along y.
 * @param aPoints - The points in the first polygon.
 * @param bPoints - The points in the second polygon.
 * @param axis - The axis (unit sized) to test against.  The points of both polygons
 *   will be projected onto this axis.
 * @param response - A Response object (optional) which will be populated
 *   if the axis is not a separating axis.
 * @returns true if it is a separating axis, false otherwise.  If false,
 *   and a response is passed in, information about how much overlap and
 *   the direction of the overlap will be populated.
 */
function isSeparatingAxis(
	dx: number,
	dy: number,
	aPoints: Vector2d[],
	bPoints: Vector2d[],
	axis: Vector2d,
	response?: ResponseObject,
): boolean {
	const rangeA = T_ARRAYS[--T_ARRAYS_IDX];
	const rangeB = T_ARRAYS[--T_ARRAYS_IDX];
	// The magnitude of the offset between the two polygons
	const projectedOffset = dx * axis.x + dy * axis.y;

	// Project the polygons onto the axis.
	flattenPointsOn(aPoints, axis, rangeA);
	flattenPointsOn(bPoints, axis, rangeB);
	// Move B's range to its position relative to A.
	rangeB[0] += projectedOffset;
	rangeB[1] += projectedOffset;
	// Check if there is a gap. If there is, this is a separating axis and we can stop
	if (rangeA[0] > rangeB[1] || rangeB[0] > rangeA[1]) {
		T_ARRAYS_IDX += 2;
		return true;
	}

	// This is not a separating axis. If we're calculating a response, calculate the overlap.
	if (response) {
		let overlap;
		// A starts further left than B
		if (rangeA[0] < rangeB[0]) {
			response.aInB = false;
			// A ends before B does. We have to pull A out of B
			if (rangeA[1] < rangeB[1]) {
				overlap = rangeA[1] - rangeB[0];
				response.bInA = false;
				// B is fully inside A.  Pick the shortest way out.
			} else {
				const option1 = rangeA[1] - rangeB[0];
				const option2 = rangeB[1] - rangeA[0];
				overlap = option1 < option2 ? option1 : -option2;
			}
			// B starts further left than A
		} else {
			response.bInA = false;
			// B ends before A ends. We have to push A out of B
			if (rangeA[1] > rangeB[1]) {
				overlap = rangeA[0] - rangeB[1];
				response.aInB = false;
				// A is fully inside B.  Pick the shortest way out.
			} else {
				const option11 = rangeA[1] - rangeB[0];
				const option22 = rangeB[1] - rangeA[0];
				overlap = option11 < option22 ? option11 : -option22;
			}
		}

		// If this is the smallest amount of overlap we've seen so far, set it as the minimum overlap.
		const absOverlap = Math.abs(overlap);
		if (absOverlap < response.overlap) {
			response.overlap = absOverlap;
			response.overlapN.copy(axis);
			if (overlap < 0) {
				response.overlapN.negateSelf();
			}
		}
	}
	T_ARRAYS_IDX += 2;
	return false;
}

/**
 * Calculates which Vornoi region a point is on a line segment. <br>
 * It is assumed that both the line and the point are relative to `(0,0)`<br>
 * <pre>
 *             |       (0)      |
 *      (-1)  [S]--------------[E]  (1)
 *             |       (0)      |
 * </pre>
 * @ignore
 * @internal
 * @param lineX - The line segment, from `(0,0)`: its x
 * @param lineY - its y
 * @param pointX - The point: its x
 * @param pointY - its y
 * @returns LEFT_VORNOI_REGION (-1) if it is the left region,
 *          MIDDLE_VORNOI_REGION (0) if it is the middle region,
 *          RIGHT_VORNOI_REGION (1) if it is the right region.
 */
function vornoiRegion(
	lineX: number,
	lineY: number,
	pointX: number,
	pointY: number,
): number {
	const len2 = lineX * lineX + lineY * lineY;
	const dp = pointX * lineX + pointY * lineY;
	if (dp < 0) {
		// If the point is beyond the start of the line, it is in the
		// left vornoi region.
		return LEFT_VORNOI_REGION;
	} else if (dp > len2) {
		// If the point is beyond the end of the line, it is in the
		// right vornoi region.
		return RIGHT_VORNOI_REGION;
	} else {
		// Otherwise, it's in the middle one.
		return MIDDLE_VORNOI_REGION;
	}
}

/**
 * How far a renderable's drawn frame sits from its `pos`, per axis.
 *
 * `anchorPoint` moves where a renderable DRAWS: `updateBounds()` shifts its
 * bounds by `-size * anchorPoint` and `preDraw` shifts its pixels by the same
 * amount. Collision shapes have to be measured from that same corner, or the
 * hitbox ends up somewhere the artwork is not.
 *
 * Zero whenever the anchor is (0, 0) — which is what `Entity` and Tiled
 * objects set — so every legacy path is bit-for-bit unchanged.
 *
 * Also zero when the renderable opts out of the offset altogether via
 * `applyAnchorTransform === false`, which is the flag `preDraw` itself reads:
 * a {@link GLTFModel}, and a {@link Mesh} on the `Camera3d` world-space path,
 * place themselves by their own transform and draw at `pos` with no anchor
 * shift at all. Reading the anchor for those moved their shapes off the model
 * by half its bounds box, and because a scene sizes that box per node, two
 * objects that overlap on screen were pushed apart by DIFFERENT amounts and
 * stopped colliding entirely.
 *
 * Guarded on `Number.isFinite` exactly as `preDraw` is: a `Container`'s
 * default size is `Infinity`, and `Infinity * 0` is `NaN`, which would poison
 * every position derived from it.
 * @param r - the renderable
 * @returns the x offset to subtract
 * @ignore
 */
export function anchorOffsetX(r: Anchored): number {
	return r.applyAnchorTransform !== false && Number.isFinite(r.width)
		? r.width * r.anchorPoint.x
		: 0;
}

/**
 * The y half of {@link anchorOffsetX}.
 * @param r - the renderable
 * @returns the y offset to subtract
 * @ignore
 */
export function anchorOffsetY(r: Anchored): number {
	return r.applyAnchorTransform !== false && Number.isFinite(r.height)
		? r.height * r.anchorPoint.y
		: 0;
}

/**
 * Checks whether polygons collide.
 * @ignore
 * @internal
 * @param a - a reference to the object A.
 * @param polyA - a reference to the object A Polygon to be tested
 * @param b - a reference to the object B.
 * @param polyB - a reference to the object B Polygon to be tested
 * @param response - Response object (optional) that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 */
export function testPolygonPolygon(
	a: Renderable,
	polyA: Polygon,
	b: Renderable,
	polyB: Polygon,
	response?: ResponseObject,
): boolean {
	// specific point for
	const aPoints = polyA.points;
	const aNormals = polyA.edgeNormals;
	const aLen = aNormals.length;
	const bPoints = polyB.points;
	const bNormals = polyB.edgeNormals;
	const bLen = bNormals.length;
	// The absolute position of each shape, measured from its renderable's
	// drawn frame, not its `pos`. As numbers, not in vectors from the pool:
	// a number written into a field of an object costs an allocation of its
	// own each time it is not a whole number, and this runs for every pair.
	const ancA = a.ancestor.getAbsolutePosition();
	const ax = a.pos.x + ancA.x + polyA.pos.x - anchorOffsetX(a);
	const ay = a.pos.y + ancA.y + polyA.pos.y - anchorOffsetY(a);
	const ancB = b.ancestor.getAbsolutePosition();
	const bx = b.pos.x + ancB.x + polyB.pos.x - anchorOffsetX(b);
	const by = b.pos.y + ancB.y + polyB.pos.y - anchorOffsetY(b);
	// B relative to A
	const dx = bx - ax;
	const dy = by - ay;

	// If any of the edge normals of A is a separating axis, no intersection.
	for (let i = 0; i < aLen; i++) {
		if (isSeparatingAxis(dx, dy, aPoints, bPoints, aNormals[i], response)) {
			return false;
		}
	}

	// If any of the edge normals of B is a separating axis, no intersection.
	for (let i = 0; i < bLen; i++) {
		if (isSeparatingAxis(dx, dy, aPoints, bPoints, bNormals[i], response)) {
			return false;
		}
	}

	// Since none of the edge normals of A or B are a separating axis, there is an intersection
	// and we've already calculated the smallest overlap (in isSeparatingAxis).  Calculate the
	// final overlap vector.
	if (response) {
		response.a = a;
		response.b = b;
		response.overlapV.copy(response.overlapN).scale(response.overlap);
	}
	return true;
}

/**
 * Check if two Ellipse collide.
 * @ignore
 * @internal
 * @param a - a reference to the object A.
 * @param ellipseA - a reference to the object A Ellipse to be tested
 * @param b - a reference to the object B.
 * @param ellipseB - a reference to the object B Ellipse to be tested
 * @param response - Response object (optional) that will be populated if
 *   the circles intersect.
 * @returns true if the circles intersect, false if they don't.
 */
export function testEllipseEllipse(
	a: Renderable,
	ellipseA: Ellipse,
	b: Renderable,
	ellipseB: Ellipse,
	response?: ResponseObject,
): boolean {
	const isCircleA = ellipseA.radiusV.x === ellipseA.radiusV.y;
	const isCircleB = ellipseB.radiusV.x === ellipseB.radiusV.y;

	// If either shape is a true ellipse (not a circle), use polygon approximation
	if (!isCircleA || !isCircleB) {
		if (!isCircleA && !isCircleB) {
			// both are ellipses: convert both to polygons
			return testPolygonPolygon(
				a,
				ellipseA.toPolygon(),
				b,
				ellipseB.toPolygon(),
				response,
			);
		} else if (!isCircleA) {
			// A is ellipse, B is circle
			return testPolygonEllipse(a, ellipseA.toPolygon(), b, ellipseB, response);
		} else {
			// A is circle, B is ellipse
			return testEllipsePolygon(a, ellipseA, b, ellipseB.toPolygon(), response);
		}
	}

	// Fast path: both are circles
	// Check if the distance between the centers of the two
	// circles is greater than their combined radius. We need the absolute
	// position of B relative to A — both sides resolve their world position
	// via ancestor.getAbsolutePosition(), so A's offset must be subtracted
	// too, not added. (The bug was invisible when ancestor.absPos == 0, e.g.
	// the level was the same size as the viewport; it manifests as missed
	// circle collisions whenever the container is shifted, such as TMX
	// auto-centering on a wider viewport.)
	// (as numbers, not in a vector from the pool: see `testPolygonPolygon`)
	const ancB = b.ancestor.getAbsolutePosition();
	let dx = b.pos.x + ancB.x + ellipseB.pos.x - a.pos.x;
	let dy = b.pos.y + ancB.y + ellipseB.pos.y - a.pos.y;
	const ancA = a.ancestor.getAbsolutePosition();
	dx = dx - ancA.x - ellipseA.pos.x;
	dy = dy - ancA.y - ellipseA.pos.y;
	// B's drawn-frame offset comes off, A's goes back on: this vector is
	// B relative to A, so the two corrections have opposite signs
	dx -= anchorOffsetX(b) - anchorOffsetX(a);
	dy -= anchorOffsetY(b) - anchorOffsetY(a);
	const radiusA = ellipseA.radius;
	const radiusB = ellipseB.radius;
	const totalRadius = radiusA + radiusB;
	const totalRadiusSq = totalRadius * totalRadius;
	const distanceSq = dx * dx + dy * dy;
	// If the distance is bigger than the combined radius, they don't intersect.
	if (distanceSq > totalRadiusSq) {
		return false;
	}
	// They intersect.  If we're calculating a response, calculate the overlap.
	if (response) {
		const dist = Math.sqrt(distanceSq);
		response.a = a;
		response.b = b;
		response.overlap = totalRadius - dist;
		// the direction from A to B, of length 1 (any, for two circles on
		// the same centre, which have none)
		const length = dist || 1;
		response.overlapN.set(dx / length, dy / length);
		response.overlapV.copy(response.overlapN).scale(response.overlap);
		response.aInB = radiusA <= radiusB && dist <= radiusB - radiusA;
		response.bInA = radiusB <= radiusA && dist <= radiusA - radiusB;
	}
	return true;
}

/**
 * Whether an edge of a polygon has no length: its two points are the same.
 * @ignore
 * @internal
 * @param edge - the edge
 * @returns true if it goes nowhere
 */
function isEmptyEdge(edge: Vector2d): boolean {
	return edge.x === 0 && edge.y === 0;
}

/**
 * Check if a polygon and an ellipse collide.
 * @ignore
 * @internal
 * @param a - a reference to the object A.
 * @param polyA - a reference to the object A Polygon to be tested
 * @param b - a reference to the object B.
 * @param ellipseB - a reference to the object B Ellipse to be tested
 * @param response - Response object (optional) that will be populated if they intersect.
 * @returns true if they intersect, false if they don't.
 */
export function testPolygonEllipse(
	a: Renderable,
	polyA: Polygon,
	b: Renderable,
	ellipseB: Ellipse,
	response?: ResponseObject,
): boolean {
	// If the ellipse is not a circle, convert to polygon and use polygon-polygon test
	if (ellipseB.radiusV.x !== ellipseB.radiusV.y) {
		return testPolygonPolygon(a, polyA, b, ellipseB.toPolygon(), response);
	}

	// Fast path: ellipse is a circle
	// Get the position of the circle relative to the polygon. Both A and B
	// resolve their world position via ancestor.getAbsolutePosition(), so
	// A's ancestor offset must be subtracted (matches the polygon/polygon
	// path which builds absolute positions). The previous `+a.ancestor.abs`
	// was masked whenever the level container was at the origin, but missed
	// every circle-vs-polygon collision once the container was shifted (TMX
	// auto-centering on a wider viewport, manually translated containers).
	//
	// (worked out on plain numbers, like the polygon test above: a number
	// written into a vector is one more thing for the garbage collector)
	const absB = b.ancestor.getAbsolutePosition();
	let cx = b.pos.x + absB.x + ellipseB.pos.x - a.pos.x;
	let cy = b.pos.y + absB.y + ellipseB.pos.y - a.pos.y;
	const absA = a.ancestor.getAbsolutePosition();
	cx = cx - absA.x - polyA.pos.x;
	cy = cy - absA.y - polyA.pos.y;
	// as above: relative vector, so the two offsets subtract
	cx -= anchorOffsetX(b) - anchorOffsetX(a);
	cy -= anchorOffsetY(b) - anchorOffsetY(a);
	const radius = ellipseB.radius;
	const radius2 = radius * radius;
	const points = polyA.points;
	const edges = polyA.edges;
	const len = edges.length;
	let dist;
	// whether it has a side at all: with none, all its points are the same
	let hasSide = false;

	// For each edge in the polygon:
	for (let i = 0; i < len; i++) {
		// two points at the same place, as when the last one closes the
		// polygon on the first, have no edge between them: it has no side for
		// the circle to be on, and is not the neighbor of the ones around it
		if (isEmptyEdge(edges[i])) {
			continue;
		}
		let next = i === len - 1 ? 0 : i + 1;
		while (isEmptyEdge(edges[next])) {
			next = next === len - 1 ? 0 : next + 1;
		}
		let prev = i === 0 ? len - 1 : i - 1;
		while (isEmptyEdge(edges[prev])) {
			prev = prev === 0 ? len - 1 : prev - 1;
		}
		hasSide = true;
		let overlap = 0;
		// the direction of this edge's overlap, when it has one (the circle
		// may be in the wrong Vornoi region)
		let hasNormal = false;
		let nx = 0;
		let ny = 0;

		// Get the edge.
		let ex = edges[i].x;
		let ey = edges[i].y;
		// Calculate the center of the circle relative to the starting point of the edge.
		let px = cx - points[i].x;
		let py = cy - points[i].y;

		// If the distance between the center of the circle and the point
		// is bigger than the radius, the polygon is definitely not fully in
		// the circle.
		if (response && px * px + py * py > radius2) {
			response.aInB = false;
		}

		// Calculate which Vornoi region the center of the circle is in.
		let region = vornoiRegion(ex, ey, px, py);
		let inRegion = true;
		// If it's the left region:
		if (region === LEFT_VORNOI_REGION) {
			if (len > 1) {
				// We need to make sure we're in the RIGHT_VORNOI_REGION of the previous edge.
				ex = edges[prev].x;
				ey = edges[prev].y;
				// Calculate the center of the circle relative the starting point of the previous edge
				region = vornoiRegion(ex, ey, cx - points[prev].x, cy - points[prev].y);
				if (region !== RIGHT_VORNOI_REGION) {
					inRegion = false;
				}
			}

			if (inRegion) {
				// It's in the region we want.  Check if the circle intersects the point.
				dist = Math.sqrt(px * px + py * py);
				if (dist > radius) {
					// No intersection
					return false;
				} else if (response) {
					// It intersects, calculate the overlap.
					response.bInA = false;
					nx = px / (dist || 1);
					ny = py / (dist || 1);
					hasNormal = true;
					overlap = radius - dist;
				}
			}
			// If it's the right region:
		} else if (region === RIGHT_VORNOI_REGION) {
			if (len > 1) {
				// We need to make sure we're in the left region on the next edge
				ex = edges[next].x;
				ey = edges[next].y;
				// Calculate the center of the circle relative to the starting point of the next edge.
				px = cx - points[next].x;
				py = cy - points[next].y;
				region = vornoiRegion(ex, ey, px, py);
				if (region !== LEFT_VORNOI_REGION) {
					inRegion = false;
				}
			}

			if (inRegion) {
				// It's in the region we want.  Check if the circle intersects the point.
				dist = Math.sqrt(px * px + py * py);
				if (dist > radius) {
					// No intersection
					return false;
				} else if (response) {
					// It intersects, calculate the overlap.
					response.bInA = false;
					nx = px / (dist || 1);
					ny = py / (dist || 1);
					hasNormal = true;
					overlap = radius - dist;
				}
			}
			// Otherwise, it's the middle region:
		} else {
			// Need to check if the circle is intersecting the edge,
			// Get the normal.
			const normal = polyA.edgeNormals[i];
			// Find the perpendicular distance between the center of the
			// circle and the edge.
			dist = px * normal.x + py * normal.y;
			const distAbs = Math.abs(dist);
			// If the circle is on the outside of the edge, there is no intersection.
			if ((len === 1 || dist > 0) && distAbs > radius) {
				// No intersection
				return false;
			} else if (response) {
				// It intersects, calculate the overlap.
				nx = normal.x;
				ny = normal.y;
				hasNormal = true;
				overlap = radius - dist;
				// If the center of the circle is on the outside of the edge, or part of the
				// circle is on the outside, the circle is not fully inside the polygon.
				if (dist >= 0 || overlap < 2 * radius) {
					response.bInA = false;
				}
			}
		}

		// If this is the smallest overlap we've seen, keep it.
		if (
			hasNormal &&
			response &&
			Math.abs(overlap) < Math.abs(response.overlap)
		) {
			response.overlap = overlap;
			response.overlapN.set(nx, ny);
		}
	}

	// a shape with no side, as a line whose two ends meet, is a point: the
	// circle is over it, or it is not
	if (!hasSide) {
		const px = cx - points[0].x;
		const py = cy - points[0].y;
		dist = Math.sqrt(px * px + py * py);
		if (dist > radius) {
			return false;
		} else if (response) {
			response.bInA = false;
			response.overlap = radius - dist;
			response.overlapN.set(px / (dist || 1), py / (dist || 1));
		}
	}

	// Calculate the final overlap vector - based on the smallest overlap.
	if (response) {
		response.a = a;
		response.b = b;
		response.overlapV.copy(response.overlapN).scale(response.overlap);
	}
	return true;
}

/**
 * Check if an ellipse and a polygon collide. <br>
 * **NOTE:** This is slightly less efficient than testPolygonEllipse as it just
 * runs testPolygonEllipse and reverses the response at the end.
 * @ignore
 * @internal
 * @param a - a reference to the object A.
 * @param ellipseA - a reference to the object A Ellipse to be tested
 * @param b - a reference to the object B.
 * @param polyB - a reference to the object B Polygon to be tested
 * @param response - Response object (optional) that will be populated if
 *   they intersect.
 * @returns true if they intersect, false if they don't.
 */
export function testEllipsePolygon(
	a: Renderable,
	ellipseA: Ellipse,
	b: Renderable,
	polyB: Polygon,
	response?: ResponseObject,
): boolean {
	// Test the polygon against the circle.
	const result = testPolygonEllipse(b, polyB, a, ellipseA, response);
	if (result && response) {
		// Swap A and B in the response.
		const resa = response.a;
		const aInB = response.aInB;
		response.overlapN.negateSelf();
		response.overlapV.negateSelf();
		response.a = response.b;
		response.b = resa;
		response.aInB = response.bInA;
		response.bInA = aInB;
	}
	return result;
}
