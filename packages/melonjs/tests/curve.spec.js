import { describe, expect, it } from "vitest";
import Path2D from "../src/geometries/path2d.ts";
import { Curve2d, Curve3d, Vector2d, Vector3d } from "../src/index.js";

const SQUARE = [
	{ x: 0, y: 0 },
	{ x: 100, y: 0 },
	{ x: 100, y: 100 },
	{ x: 0, y: 100 },
];

describe("Curve2d", () => {
	it("measures an open and a closed line", () => {
		expect(new Curve2d(SQUARE).getLength()).toBe(300);
		expect(new Curve2d(SQUARE, { closed: true }).getLength()).toBe(400);
	});

	it("samples by distance, whatever the spacing of the points", () => {
		const line = new Curve2d([
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
			{ x: 100, y: 0 },
		]);
		for (const offset of [0, 5, 10, 55, 100]) {
			expect(line.sample(offset).x).toBeCloseTo(offset, 10);
		}
	});

	it("an open one stays at its ends, a closed one goes round", () => {
		const open = new Curve2d(SQUARE);
		expect(open.sample(-50).toString()).toBe(open.sample(0).toString());
		expect(open.sample(999).x).toBe(0);
		expect(open.sample(999).y).toBe(100);
		const closed = new Curve2d(SQUARE, { closed: true });
		// 50 before the start is half way up the last side
		expect(closed.sample(-50).x).toBe(0);
		expect(closed.sample(-50).y).toBe(50);
		expect(closed.sample(450).x).toBe(50);
		expect(closed.sample(450).y).toBe(0);
	});

	it("gives the way it goes, one unit long", () => {
		const closed = new Curve2d(SQUARE, { closed: true });
		expect(closed.sampleDirection(50).x).toBe(1);
		expect(closed.sampleDirection(150).y).toBe(1);
		expect(closed.sampleDirection(350).y).toBe(-1);
		// at a corner, the way it goes from there
		expect(closed.sampleDirection(100).y).toBe(1);
	});

	it("finds the offset nearest a point", () => {
		const closed = new Curve2d(SQUARE, { closed: true });
		expect(closed.getClosestOffset({ x: 30, y: -20 })).toBe(30);
		expect(closed.getClosestOffset({ x: 130, y: 40 })).toBe(140);
		expect(closed.getClosestOffset({ x: -10, y: 60 })).toBe(340);
		// the end of a closed line is its start, not its length
		expect(closed.getClosestOffset({ x: -1, y: -1 })).toBe(0);
		expect(new Curve2d(SQUARE).getClosestOffset({ x: -50, y: 120 })).toBe(300);
	});

	it("writes into the vector it is given", () => {
		const out = new Vector2d();
		const line = new Curve2d(SQUARE);
		expect(line.sample(20, out)).toBe(out);
		expect(out.x).toBe(20);
		expect(line.sampleDirection(20, out)).toBe(out);
		expect(out.x).toBe(1);
	});

	it("passes over points given twice, and a closing point", () => {
		const line = new Curve2d([SQUARE[0], SQUARE[0], ...SQUARE, SQUARE[0]], {
			closed: true,
		});
		expect(line.getLength()).toBe(400);
		expect(line.sampleDirection(0).x).toBe(1);
	});

	it("bends through a closing point given twice as through one", () => {
		const settings = { closed: true, smooth: true };
		const once = new Curve2d(SQUARE, settings);
		const twice = new Curve2d([...SQUARE, SQUARE[0]], settings);
		expect(twice.getLength()).toBe(once.getLength());
		for (let offset = 0; offset < once.getLength(); offset += 7) {
			expect(twice.sample(offset).distance(once.sample(offset))).toBe(0);
		}
	});

	it("a closed one is never found at its end, which is its start", () => {
		// a corner that both of its stretches are as near to, but for the
		// rounding
		for (let turn = 0; turn < 3; turn += 0.01) {
			const line = new Curve2d(
				SQUARE.map(({ x, y }) => {
					return new Vector2d(x, y).rotate(turn);
				}),
				{ closed: true },
			);
			const outside = line.sample(0).add(new Vector2d(-9, -7).rotate(turn));
			expect(line.getClosestOffset(outside)).toBeLessThan(line.getLength());
		}
	});

	it("needs two different points", () => {
		for (const points of [[], [SQUARE[0]], [SQUARE[0], SQUARE[0]]]) {
			expect(() => {
				return new Curve2d(points);
			}).toThrow("2 different points");
		}
	});

	it("does not move when its points do", () => {
		const points = [new Vector2d(0, 0), new Vector2d(100, 0)];
		const line = new Curve2d(points);
		points[1].set(0, 0);
		expect(line.getLength()).toBe(100);
	});

	it("takes the points of a Path2D", () => {
		const path = new Path2D();
		path.moveTo(0, 0);
		path.arc(0, 0, 100, 0, Math.PI);
		const line = new Curve2d(path.points);
		expect(line.getLength()).toBeGreaterThan(300);
	});

	describe("smooth", () => {
		it("goes through every point, bent between them", () => {
			const line = new Curve2d(SQUARE, { closed: true, smooth: true });
			for (const point of SQUARE) {
				const near = line.sample(line.getClosestOffset(point));
				expect(near.x).toBeCloseTo(point.x, 10);
				expect(near.y).toBeCloseTo(point.y, 10);
			}
			// longer than the square, shorter than the circle round it
			expect(line.getLength()).toBeGreaterThan(400);
			expect(line.getLength()).toBeLessThan(Math.PI * Math.SQRT2 * 100);
		});

		it("turns little by little", () => {
			const line = new Curve2d(SQUARE, { closed: true, smooth: true });
			const before = new Vector2d();
			const after = new Vector2d();
			for (let offset = 0; offset < line.getLength(); offset += 4) {
				line.sampleDirection(offset, before);
				line.sampleDirection(offset + 4, after);
				expect(before.dot(after)).toBeGreaterThan(0.95);
			}
		});

		it("an open one starts and ends on its points", () => {
			const line = new Curve2d(SQUARE, { smooth: true });
			expect(line.sample(0).x).toBeCloseTo(0, 10);
			expect(line.sample(line.getLength()).y).toBeCloseTo(100, 10);
			// two points have nothing to bend round
			const two = new Curve2d(SQUARE.slice(0, 2), { smooth: true });
			expect(two.getLength()).toBeCloseTo(100, 10);
		});
	});
});

describe("Curve3d", () => {
	// a road that passes over itself
	const EIGHT = [
		new Vector3d(-100, 0, 0),
		new Vector3d(100, 0, 0),
		new Vector3d(100, -50, 100),
		new Vector3d(0, -50, 100),
		new Vector3d(0, -50, -100),
	];

	it("measures and samples in three dimensions", () => {
		const line = new Curve3d([
			{ x: 0, y: 0, z: 0 },
			{ x: 30, y: -40, z: 0 },
			{ x: 30, y: -40, z: 100 },
		]);
		expect(line.getLength()).toBe(150);
		const place = line.sample(25);
		expect([place.x, place.y, place.z]).toEqual([15, -20, 0]);
		const ahead = line.sampleDirection(25);
		expect([ahead.x, ahead.y, ahead.z]).toEqual([0.6, -0.8, 0]);
		expect(line.sampleDirection(75).z).toBe(1);
		expect(line.closed).toBe(false);
	});

	it("tells a bridge from the road under it", () => {
		const road = new Curve3d(EIGHT);
		const under = road.getClosestOffset({ x: 0, y: -5, z: 0 });
		const over = road.getClosestOffset({ x: 0, y: -45, z: 0 });
		expect(under).toBe(100);
		expect(over).toBeGreaterThan(under + 100);
		expect(road.sample(over).y).toBe(-50);
	});

	it("writes into the vector it is given", () => {
		const out = new Vector3d();
		const road = new Curve3d(EIGHT, { closed: true, smooth: true });
		expect(road.sample(20, out)).toBe(out);
		expect(road.sampleDirection(20, out)).toBe(out);
		expect(out.length()).toBeCloseTo(1, 10);
	});
});
