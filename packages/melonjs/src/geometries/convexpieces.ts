import { Polygon, type PolygonVertices, polygonPool } from "./polygon.ts";

/**
 * The most vertices a piece may have. Box2D (and so the planck adapter) takes
 * no more than 12 to a polygon and reduces a bigger one without saying so, so
 * a piece stops growing there and every backend gets it exactly.
 * @ignore
 * @internal
 */
const MAX_PIECE_VERTICES = 12;

/**
 * Twice the signed area of the triangle (a, b, c): positive when it turns one
 * way, negative the other, zero when the points are in a line.
 * @ignore
 * @internal
 */
function cross(
	points: Polygon["points"],
	a: number,
	b: number,
	c: number,
): number {
	const pa = points[a];
	const pb = points[b];
	const pc = points[c];
	return (pb.x - pa.x) * (pc.y - pa.y) - (pb.y - pa.y) * (pc.x - pa.x);
}

/**
 * Split a concave polygon into convex pieces, for collision tests that only
 * work on convex shapes.
 *
 * The polygon is triangulated (earcut, through {@link Polygon#getIndices}),
 * then neighbouring triangles are merged for as long as the result stays
 * convex (Hertel and Mehlhorn), so an L-shape gives 2 pieces rather than 4
 * triangles. Each piece:
 * - shares the polygon's `pos`, its points being a subset of the polygon's;
 * - keeps the polygon's per-shape settings (`collisionType`, `collisionMask`,
 *   `isTrigger`, `isActive`);
 * - names the polygon it came from in `_sourcePolygon`.
 *
 * The caller decides when to split: a convex polygon needs no pieces.
 * @param polygon - the concave polygon to split
 * @returns its convex pieces, which together cover it exactly
 * @ignore
 * @internal
 */
export function convexPieces(polygon: Polygon): Polygon[] {
	const points = polygon.points;
	const indices = polygon.getIndices();

	// the pieces, as vertex index lists, all turning the same way; a triangle
	// with no area adds nothing and is left out
	const pieces: number[][] = [];
	for (let t = 0; t < indices.length; t += 3) {
		const a = indices[t];
		const b = indices[t + 1];
		const c = indices[t + 2];
		const turn = cross(points, a, b, c);
		if (turn > 0) {
			pieces.push([a, b, c]);
		} else if (turn < 0) {
			pieces.push([a, c, b]);
		}
	}

	// each piece starts as its own group; a merge points one at the other
	const owner = pieces.map((_piece, i) => {
		return i;
	});
	const find = (i: number) => {
		let root = i;
		while (owner[root] !== root) {
			root = owner[root];
		}
		owner[i] = root;
		return root;
	};

	// the diagonals: an edge two triangles share
	const n = points.length;
	const edgeOwners = new Map<number, number[]>();
	pieces.forEach((piece, i) => {
		for (let k = 0; k < 3; k++) {
			const u = piece[k];
			const v = piece[(k + 1) % 3];
			const key = Math.min(u, v) * n + Math.max(u, v);
			const list = edgeOwners.get(key);
			if (list === undefined) {
				edgeOwners.set(key, [i]);
			} else {
				list.push(i);
			}
		}
	});

	for (const [key, shared] of edgeOwners) {
		if (shared.length !== 2) {
			// an outline edge, or a degenerate one
			continue;
		}
		const first = find(shared[0]);
		const second = find(shared[1]);
		if (first === second) {
			continue;
		}
		const p1 = pieces[first];
		const p2 = pieces[second];
		const lo = Math.floor(key / n);
		const hi = key % n;
		// the shared edge runs u -> v in one piece and v -> u in the other
		const i = p1.findIndex((vertex, k) => {
			const next = p1[(k + 1) % p1.length];
			return (vertex === lo && next === hi) || (vertex === hi && next === lo);
		});
		if (i === -1) {
			continue;
		}
		const u = p1[i];
		const v = p1[(i + 1) % p1.length];
		const j = p2.findIndex((vertex, k) => {
			return vertex === v && p2[(k + 1) % p2.length] === u;
		});
		if (j === -1) {
			continue;
		}
		if (p1.length + p2.length - 2 > MAX_PIECE_VERTICES) {
			continue;
		}
		// p1 from v round to u, then p2 from after u round to before v
		const merged: number[] = [];
		for (let k = 1; k <= p1.length; k++) {
			merged.push(p1[(i + k) % p1.length]);
		}
		for (let k = 2; k < p2.length; k++) {
			merged.push(p2[(j + k) % p2.length]);
		}
		// only the two ends of the removed edge can stop turning the same way
		const m = merged.length;
		const atU = p1.length - 1;
		const atV = 0;
		if (
			cross(
				points,
				merged[(atU - 1 + m) % m],
				merged[atU],
				merged[(atU + 1) % m],
			) < 0 ||
			cross(
				points,
				merged[(atV - 1 + m) % m],
				merged[atV],
				merged[(atV + 1) % m],
			) < 0
		) {
			continue;
		}
		pieces[first] = merged;
		owner[second] = first;
	}

	// the pieces turn as the polygon does
	let area = 0;
	for (let k = 0, prev = n - 1; k < n; prev = k++) {
		area += points[prev].x * points[k].y - points[k].x * points[prev].y;
	}

	const out: Polygon[] = [];
	pieces.forEach((piece, i) => {
		if (find(i) !== i) {
			return;
		}
		const ordered = area < 0 ? piece.slice().reverse() : piece;
		const flat: number[] = [];
		for (const vertex of ordered) {
			flat.push(points[vertex].x, points[vertex].y);
		}
		const part = polygonPool.get(
			polygon.pos.x,
			polygon.pos.y,
			flat as PolygonVertices,
		);
		// the polygon's settings, and none of a pooled piece's previous owner
		if (polygon.collisionType === undefined) {
			delete part.collisionType;
		} else {
			part.collisionType = polygon.collisionType;
		}
		if (polygon.collisionMask === undefined) {
			delete part.collisionMask;
		} else {
			part.collisionMask = polygon.collisionMask;
		}
		if (polygon.isTrigger === undefined) {
			delete part.isTrigger;
		} else {
			part.isTrigger = polygon.isTrigger;
		}
		if (polygon.isActive === undefined) {
			delete part.isActive;
		} else {
			part.isActive = polygon.isActive;
		}
		part._sourcePolygon = polygon;
		out.push(part);
	});
	return out;
}

/**
 * A shape list with every concave polygon in it replaced by its convex pieces
 * ({@link convexPieces}), in place, so the shapes after it keep their order.
 * @param shapes - a body's shapes
 * @returns the same list when nothing in it is concave, a new one otherwise
 * @ignore
 * @internal
 */
export function splitConcaveShapes<T>(shapes: T[]): (T | Polygon)[] {
	const isConcave = (shape: T) => {
		return shape instanceof Polygon && shape.isConvex() === false;
	};
	if (!shapes.some(isConcave)) {
		return shapes;
	}
	return shapes.flatMap((shape): (T | Polygon)[] => {
		return isConcave(shape) ? convexPieces(shape as Polygon) : [shape];
	});
}
