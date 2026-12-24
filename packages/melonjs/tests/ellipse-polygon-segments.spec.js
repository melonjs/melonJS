/**
 * `Ellipse.toPolygon(segments)` keeps the polygon it makes, and handed out the
 * first one for any number of segments, until the ellipse changed. The built-in
 * physics collides an ellipse that is not a circle as the polygon it gets here
 * (16 segments), so a game that asked for a coarser one before the first
 * collision, to draw it for example, changed what the ellipse collides as.
 */
import { describe, expect, it } from "vitest";
import { Ellipse, Rect, Renderable, Vector2d } from "../src/index.js";
import {
	testEllipseEllipse,
	testPolygonEllipse,
} from "../src/physics/builtin/2d/sat.ts";

// a renderable at the origin, in a container at the origin
const atOrigin = () => {
	const r = new Renderable(0, 0, 0, 0);
	r.anchorPoint.set(0, 0);
	const origin = new Vector2d(0, 0);
	r.ancestor = {
		getAbsolutePosition: () => {
			return origin;
		},
	};
	return r;
};

const area = ({ points }) => {
	let sum = 0;
	points.forEach((p, i) => {
		const q = points[(i + 1) % points.length];
		sum += p.x * q.y - q.x * p.y;
	});
	return Math.abs(sum) / 2;
};

describe("Shape : the number of segments of Ellipse.toPolygon()", () => {
	it("is the one asked for, on every call", () => {
		const e = new Ellipse(0, 0, 200, 100);
		for (const segments of [8, 32, 5, 16, 64]) {
			expect(e.toPolygon(segments).points.length).toBe(segments);
		}
		expect(e.toPolygon().points.length).toBe(16);
	});

	it("more of them come closer to the ellipse", () => {
		const e = new Ellipse(0, 0, 200, 100).rotate(0.4);
		const exact = Math.PI * 100 * 50;
		const coarse = exact - area(e.toPolygon(8));
		const fine = exact - area(e.toPolygon(64));
		expect(fine).toBeGreaterThan(0);
		expect(fine).toBeLessThan(coarse / 50);
	});

	it("the polygon is still kept while the number stays the same", () => {
		const e = new Ellipse(0, 0, 200, 100);
		expect(e.toPolygon(16)).toBe(e.toPolygon());
		const fine = e.toPolygon(32);
		expect(e.toPolygon(32)).toBe(fine);
		e.scale(2);
		expect(e.toPolygon(32)).not.toBe(fine);
	});

	it("asking for a coarse polygon does not change the collisions", () => {
		// a box inside the ellipse, but outside the diamond of 4 segments
		const box = new Rect(60, 30, 20, 15);
		const ball = new Ellipse(68, 34, 8, 8);
		const collisions = (e) => {
			return [
				testPolygonEllipse(atOrigin(), box, atOrigin(), e),
				testEllipseEllipse(atOrigin(), ball, atOrigin(), e),
			];
		};
		expect(collisions(new Ellipse(0, 0, 200, 100))).toEqual([true, true]);
		const drawn = new Ellipse(0, 0, 200, 100);
		drawn.toPolygon(4);
		expect(collisions(drawn)).toEqual([true, true]);
	});
});
