/**
 * `Ellipse.transform()` read a scale and a turn out of the matrix and applied
 * them to the ellipse's own radii and angle. That is the right ellipse only
 * for one that is not rotated yet, or for a scale that is the same both ways:
 *
 * - mirrored, a rotated ellipse kept leaning to the same side.
 * - stretched along x, an ellipse turned a quarter grew along y.
 * - a skew was dropped.
 *
 * A matrix always turns an ellipse into another ellipse, so the result is
 * compared here with the outline of the first one, put through the matrix
 * point by point.
 */
import { describe, expect, it } from "vitest";
import { Ellipse, Matrix2d, Polygon, Vector2d } from "../src/index.js";

const DEG = Math.PI / 180;

/** the outline of an ellipse, as points around its center */
const outline = (e, segments = 720) => {
	const points = [];
	for (let i = 0; i < segments; i++) {
		const a = (i / segments) * 2 * Math.PI;
		const x = e.radiusV.x * Math.cos(a);
		const y = e.radiusV.y * Math.sin(a);
		points.push(
			new Vector2d(
				x * Math.cos(e.angle) - y * Math.sin(e.angle),
				x * Math.sin(e.angle) + y * Math.cos(e.angle),
			),
		);
	}
	return points;
};

const matrices = {
	identity: () => {
		return new Matrix2d();
	},
	"a uniform scale": () => {
		return new Matrix2d().scale(2);
	},
	"a scale along x": () => {
		return new Matrix2d().scale(3, 1);
	},
	"a scale along y": () => {
		return new Matrix2d().scale(1, 0.25);
	},
	"a mirror along x": () => {
		return new Matrix2d().scale(-1, 1);
	},
	"a mirror along y": () => {
		return new Matrix2d().scale(1, -1);
	},
	"a turn": () => {
		return new Matrix2d().rotate(40 * DEG);
	},
	"a turn, then a scale": () => {
		return new Matrix2d().scale(2, 0.5).rotate(25 * DEG);
	},
	"a scale, then a turn": () => {
		return new Matrix2d().rotate(25 * DEG).scale(2, 0.5);
	},
	"a skew": () => {
		return new Matrix2d(1, 0, 0.8, 1, 0, 0);
	},
	"an isometric projection": () => {
		return new Matrix2d().scale(Math.SQRT2, Math.SQRT1_2).rotate(45 * DEG);
	},
	"a mirror, a skew and a move": () => {
		return new Matrix2d(-1, 0.3, 0.6, 1.5, 30, -12);
	},
};

describe("Ellipse : transform", () => {
	for (const [name, matrix] of Object.entries(matrices)) {
		it.each([0, 30, 90, 135, -20])(
			`${name}, on an ellipse turned by %i degrees`,
			(degrees) => {
				const m = matrix();
				const e = new Ellipse(10, 20, 100, 40).rotate(degrees * DEG);
				// the same outline as a polygon, whose points go through the matrix
				const reference = new Polygon(10, 20, outline(e)).transform(m);
				e.transform(m);

				const bounds = e.getBounds();
				const expected = reference.getBounds();
				for (const side of ["left", "right", "top", "bottom"]) {
					expect(bounds[side]).toBeCloseTo(expected[side], 1);
				}
				// every point of the outline is on the ellipse
				const { x, y } = e.pos;
				for (const p of reference.points) {
					const dx = reference.pos.x + p.x - x;
					const dy = reference.pos.y + p.y - y;
					expect(e.contains(x + dx * 0.999, y + dy * 0.999)).toBe(true);
					expect(e.contains(x + dx * 1.001, y + dy * 1.001)).toBe(false);
				}
			},
		);
	}

	it("a mirror makes a rotated ellipse lean the other way", () => {
		const e = new Ellipse(0, 0, 40, 10).rotate(30 * DEG);
		expect(e.contains(15, 15 * Math.tan(30 * DEG))).toBe(true);
		e.transform(new Matrix2d().scale(-1, 1));
		expect(e.contains(15, 15 * Math.tan(30 * DEG))).toBe(false);
		expect(e.contains(-15, 15 * Math.tan(30 * DEG))).toBe(true);
	});

	it("a scale along x widens an ellipse turned a quarter", () => {
		const e = new Ellipse(0, 0, 40, 10).rotate(90 * DEG);
		e.transform(new Matrix2d().scale(3, 1));
		expect(e.getBounds().width).toBeCloseTo(30, 4);
		expect(e.getBounds().height).toBeCloseTo(40, 4);
	});

	it("keeps each radius on its own axis", () => {
		// taller than wide: x stays the short one
		const e = new Ellipse(0, 0, 20, 60);
		e.transform(new Matrix2d().scale(2, 1));
		expect(e.radiusV.x).toBe(20);
		expect(e.radiusV.y).toBe(30);
		expect(e.radius).toBe(30);
		expect(e.angle).toBe(0);
		e.transform(new Matrix2d().rotate(30 * DEG));
		expect(e.radiusV.x).toBeCloseTo(20, 4);
		expect(e.radiusV.y).toBeCloseTo(30, 4);
		expect(e.angle).toBeCloseTo(30 * DEG, 6);
	});

	it("a circle stays a circle when turned and mirrored", () => {
		const e = new Ellipse(5, 5, 50, 50);
		e.transform(new Matrix2d().rotate(33 * DEG).scale(-2, 2));
		expect(e.radiusV.x).toBeCloseTo(50, 4);
		expect(e.radiusV.y).toBeCloseTo(50, 4);
	});

	it("a matrix and its inverse give the ellipse back", () => {
		const m = new Matrix2d(-1, 0.3, 0.6, 1.5, 30, -12);
		const e = new Ellipse(10, 20, 100, 40).rotate(30 * DEG);
		const before = outline(e);
		e.transform(m);
		e.pos.set(10, 20);
		e.transform(new Matrix2d(-1, 0.3, 0.6, 1.5, 0, 0).invert());
		for (const p of before) {
			expect(e.contains(10 + p.x * 0.999, 20 + p.y * 0.999)).toBe(true);
			expect(e.contains(10 + p.x * 1.001, 20 + p.y * 1.001)).toBe(false);
		}
	});
});
