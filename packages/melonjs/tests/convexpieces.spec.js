import { describe, expect, it } from "vitest";
import {
	convexPieces,
	splitConcaveShapes,
} from "../src/geometries/convexpieces.ts";
import { polygonPool } from "../src/geometries/polygon.ts";
import { Ellipse, Polygon, Rect } from "../src/index.js";
import issue186 from "./earcut/fixtures/issue186.json";

// signed area (twice), positive one way round, negative the other
const signedArea = (points) => {
	let a = 0;
	for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
		a += points[j].x * points[i].y - points[i].x * points[j].y;
	}
	return a;
};
const area = (points) => {
	return Math.abs(signedArea(points)) / 2;
};
const poly = (...xy) => {
	const pts = [];
	for (let i = 0; i < xy.length; i += 2) {
		pts.push({ x: xy[i], y: xy[i + 1] });
	}
	return new Polygon(0, 0, pts);
};
// every piece convex, no bigger than Box2D takes, and together exactly the
// polygon: same area, and every corner one of the polygon's
const expectExactCover = (polygon, pieces) => {
	let covered = 0;
	for (const piece of pieces) {
		expect(piece.isConvex()).toBe(true);
		expect(piece.points.length).toBeGreaterThanOrEqual(3);
		expect(piece.points.length).toBeLessThanOrEqual(12);
		for (const p of piece.points) {
			expect(
				polygon.points.some((q) => {
					return q.x === p.x && q.y === p.y;
				}),
			).toBe(true);
		}
		covered += area(piece.points);
	}
	expect(covered).toBeCloseTo(area(polygon.points), 6);
};

const L = () => {
	return poly(0, 0, 100, 0, 100, 50, 50, 50, 50, 100, 0, 100);
};
const U = () => {
	return poly(0, 0, 20, 0, 20, 80, 100, 80, 100, 0, 120, 0, 120, 100, 0, 100);
};

describe("convexPieces", () => {
	it("splits an L into 2 convex pieces, not 4 triangles", () => {
		const l = L();
		const pieces = convexPieces(l);
		expect(pieces.length).toBe(2);
		expectExactCover(l, pieces);
	});

	it("splits a U into 3 convex pieces, not 6 triangles", () => {
		const u = U();
		const pieces = convexPieces(u);
		expect(pieces.length).toBe(3);
		expectExactCover(u, pieces);
	});

	it("gives the same pieces whichever way the polygon is wound, wound as it is", () => {
		const cw = L();
		const ccw = new Polygon(0, 0, L().points.slice().reverse());
		const a = convexPieces(cw);
		const b = convexPieces(ccw);
		expect(b.length).toBe(a.length);
		expectExactCover(ccw, b);
		for (const piece of a) {
			expect(Math.sign(signedArea(piece.points))).toBe(
				Math.sign(signedArea(cw.points)),
			);
		}
		for (const piece of b) {
			expect(Math.sign(signedArea(piece.points))).toBe(
				Math.sign(signedArea(ccw.points)),
			);
		}
	});

	it("keeps the polygon's position", () => {
		const l = L();
		l.pos.set(30, -40);
		for (const piece of convexPieces(l)) {
			expect(piece.pos.x).toBe(30);
			expect(piece.pos.y).toBe(-40);
		}
	});

	it("does not change the polygon", () => {
		const l = L();
		const before = l.points.map((p) => {
			return [p.x, p.y];
		});
		const pieces = convexPieces(l);
		expect(
			l.points.map((p) => {
				return [p.x, p.y];
			}),
		).toEqual(before);
		// and the pieces have points of their own
		for (const piece of pieces) {
			for (const p of piece.points) {
				expect(l.points.includes(p)).toBe(false);
			}
		}
	});

	it("names the polygon each piece came from", () => {
		const u = U();
		for (const piece of convexPieces(u)) {
			expect(piece._sourcePolygon).toBe(u);
		}
		expect(u._sourcePolygon).toBeUndefined();
	});

	it("gives every piece the polygon's collision settings", () => {
		const u = U();
		u.collisionType = 4;
		u.collisionMask = 8;
		u.isTrigger = true;
		u.isActive = false;
		for (const piece of convexPieces(u)) {
			expect(piece.collisionType).toBe(4);
			expect(piece.collisionMask).toBe(8);
			expect(piece.isTrigger).toBe(true);
			expect(piece.isActive).toBe(false);
		}
	});

	it("does not pass on a recycled piece's settings or polygon", () => {
		// a piece of a trigger goes back to the pool...
		const first = U();
		first.collisionType = 4;
		first.collisionMask = 8;
		first.isTrigger = true;
		first.isActive = false;
		for (const piece of convexPieces(first)) {
			polygonPool.release(piece);
		}
		// ...and the pieces of a plain polygon must not inherit any of it
		const second = U();
		for (const piece of convexPieces(second)) {
			expect(piece._sourcePolygon).toBe(second);
			expect("collisionType" in piece).toBe(false);
			expect("collisionMask" in piece).toBe(false);
			expect("isTrigger" in piece).toBe(false);
			expect("isActive" in piece).toBe(false);
		}
		// and the pool clears the link on anything it hands out again
		const piece = convexPieces(U())[0];
		polygonPool.release(piece);
		const reused = polygonPool.get(0, 0, [0, 0, 10, 0, 10, 10]);
		expect(reused._sourcePolygon).toBeUndefined();
	});

	it("stops a piece at 12 vertices, which Box2D takes without reducing it", () => {
		// a 40-point half disc with a notch cut in its flat side: the curved
		// side alone would merge into one piece of 20 or more corners
		const pts = [];
		for (let i = 0; i <= 40; i++) {
			const t = (i / 40) * Math.PI;
			pts.push(Math.cos(t) * 100, Math.sin(t) * 100);
		}
		pts.push(-10, 0, 0, 30, 10, 0);
		const notched = poly(...pts);
		expect(notched.isConvex()).toBe(false);
		const pieces = convexPieces(notched);
		expectExactCover(notched, pieces);
		expect(
			Math.max(
				...pieces.map((p) => {
					return p.points.length;
				}),
			),
		).toBe(12);
	});

	it("covers earcut's 83-point outline (issue 186) exactly", () => {
		const outline = new Polygon(
			0,
			0,
			issue186[0].map(([x, y]) => {
				return { x, y };
			}),
		);
		expect(outline.isConvex()).toBe(false);
		expectExactCover(outline, convexPieces(outline));
	});

	it("covers random concave outlines exactly, in fewer pieces than triangles", () => {
		let seed = 1;
		const random = () => {
			seed = (seed * 16807) % 2147483647;
			return seed / 2147483647;
		};
		for (let k = 0; k < 200; k++) {
			const n = 5 + Math.floor(random() * 60);
			const xy = [];
			for (let i = 0; i < n; i++) {
				const t = (i / n) * Math.PI * 2;
				const r = 20 + random() * 80;
				xy.push(Math.round(Math.cos(t) * r), Math.round(Math.sin(t) * r));
			}
			const outline = poly(...xy);
			if (outline.isConvex() !== false) {
				continue;
			}
			const pieces = convexPieces(outline);
			expectExactCover(outline, pieces);
			expect(pieces.length).toBeLessThanOrEqual(
				outline.getIndices().length / 3,
			);
		}
	});
});

describe("splitConcaveShapes", () => {
	it("returns the same list when nothing in it is concave", () => {
		const shapes = [
			new Rect(0, 0, 10, 10),
			poly(0, 0, 10, 0, 10, 10),
			new Ellipse(0, 0, 10, 10),
		];
		expect(splitConcaveShapes(shapes)).toBe(shapes);
	});

	it("puts a concave polygon's pieces where it was, the rest in order", () => {
		const rect = new Rect(0, 0, 10, 10);
		const ellipse = new Ellipse(0, 0, 10, 10);
		const l = L();
		const shapes = [rect, l, ellipse];
		const out = splitConcaveShapes(shapes);
		expect(out).not.toBe(shapes);
		expect(shapes).toEqual([rect, l, ellipse]);
		expect(out.length).toBe(4);
		expect(out[0]).toBe(rect);
		expect(out[1]._sourcePolygon).toBe(l);
		expect(out[2]._sourcePolygon).toBe(l);
		expect(out[3]).toBe(ellipse);
	});

	it("leaves a line and a degenerate polygon alone", () => {
		const flat = poly(0, 0, 10, 0, 20, 0);
		expect(flat.isConvex()).toBe(null);
		const shapes = [flat];
		expect(splitConcaveShapes(shapes)).toBe(shapes);
	});
});
