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

	it("samples to the side: the right is above 0", () => {
		const line = new Curve2d(SQUARE, { closed: true });
		// along the top to the right, y going down: its right is below it
		const right = line.sample(30, 10);
		expect([right.x, right.y]).toEqual([30, 10]);
		const left = line.sample(150, -10);
		expect([left.x, left.y]).toEqual([110, 50]);
		expect(line.sample(-50, 10).x).toBe(10);
	});

	it("measures how far to the side a point is", () => {
		const line = new Curve2d(SQUARE, { closed: true });
		expect(line.getAside({ x: 30, y: 10 })).toBe(10);
		expect(line.getAside({ x: 112, y: 40 })).toBe(-12);
		// from the first side, whatever is nearer
		expect(line.getAside({ x: 99, y: 40 }, 50)).toBe(40);
		const bent = new Curve2d(SQUARE, { closed: true, smooth: true });
		for (let offset = 3; offset < bent.getLength(); offset += 11) {
			const place = bent.sample(offset, -7);
			expect(bent.getAside(place, offset)).toBeCloseTo(-7, 8);
		}
	});

	describe("the offset nearest a point, around another", () => {
		// there and back, 10 apart
		const HAIRPIN = [
			{ x: 0, y: 0 },
			{ x: 100, y: 0 },
			{ x: 100, y: 10 },
			{ x: 0, y: 10 },
		];

		it("keeps to the stretch it is on", () => {
			const line = new Curve2d(HAIRPIN);
			const point = { x: 40, y: 8 };
			expect(line.getClosestOffset(point)).toBe(170);
			expect(line.getClosestOffset(point, 35, 20)).toBe(40);
			// no further than its reach
			expect(line.getClosestOffset(point, 10, 20)).toBe(30);
			expect(line.getClosestOffset(point, 75, 20)).toBe(55);
			expect(line.getClosestOffset(point, 35, 0)).toBe(35);
			// all of it without one
			expect(line.getClosestOffset(point, 35)).toBe(170);
		});

		it("stays between the ends of an open one", () => {
			const line = new Curve2d(HAIRPIN);
			expect(line.getClosestOffset({ x: -20, y: 0 }, 5, 50)).toBe(0);
			expect(line.getClosestOffset({ x: -20, y: 10 }, 205, 50)).toBe(210);
			expect(line.getClosestOffset({ x: 5, y: 0 }, -500, 10)).toBe(0);
		});

		it("counts on from lap to lap, and back", () => {
			const line = new Curve2d(SQUARE, { closed: true, smooth: true });
			const length = line.getLength();
			for (const step of [9, -9]) {
				let progress = 0;
				for (let i = 1; i < 150; i++) {
					const place = line.sample(i * step, 3);
					progress = line.getClosestOffset(place, progress, 25);
					expect(Math.abs(progress - i * step)).toBeLessThan(4);
				}
				expect(Math.abs(progress)).toBeGreaterThan(2.5 * length);
			}
		});

		it("finds what the whole search does, on the lap it is given", () => {
			const line = new Curve2d(SQUARE, { closed: true, smooth: true });
			const length = line.getLength();
			for (let i = 0; i < 60; i++) {
				const point = { x: (i * 37) % 140, y: (i * 53) % 130 };
				const anywhere = line.getClosestOffset(point);
				const near = 5 * length + i * 7;
				const around = line.getClosestOffset(point, near);
				expect(Math.abs(around - near)).toBeLessThan(length / 2 + 1e-6);
				expect(line.sample(around).distance(point)).toBeCloseTo(
					line.sample(anywhere).distance(point),
					6,
				);
			}
		});
	});

	it("writes into the vector it is given", () => {
		const out = new Vector2d();
		const line = new Curve2d(SQUARE);
		expect(line.sample(20, 0, out)).toBe(out);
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

	it("its side is level with the ground", () => {
		// away from the camera and up: the right is the right of the screen
		const ramp = new Curve3d([
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: -30, z: 40 },
		]);
		const place = ramp.sample(25, 10);
		expect([place.x, place.y, place.z]).toEqual([10, -15, 20]);
		// the height does not count
		expect(ramp.getAside({ x: -8, y: -100, z: 20 })).toBeCloseTo(-8, 10);
		const across = new Curve3d([
			{ x: 0, y: 0, z: 0 },
			{ x: 100, y: 0, z: 0 },
		]);
		expect(across.sample(50, 10).z).toBe(-10);
		expect(across.getAside({ x: 50, y: 0, z: 10 })).toBe(-10);
	});

	it("has no side where it goes straight up", () => {
		const lift = new Curve3d([
			{ x: 5, y: 0, z: 0 },
			{ x: 5, y: -100, z: 0 },
		]);
		const place = lift.sample(50, 10);
		expect([place.x, place.y, place.z]).toEqual([5, -50, 0]);
		expect(lift.getAside({ x: 30, y: -50, z: 0 })).toBe(0);
	});

	it("keeps under a bridge, or on it", () => {
		const road = new Curve3d(EIGHT);
		const point = { x: 0, y: -30, z: 0 };
		expect(road.getClosestOffset(point)).toBeGreaterThan(200);
		expect(road.getClosestOffset(point, 90, 40)).toBe(100);
	});

	it("writes into the vector it is given", () => {
		const out = new Vector3d();
		const road = new Curve3d(EIGHT, { closed: true, smooth: true });
		expect(road.sample(20, 0, out)).toBe(out);
		expect(road.sampleDirection(20, out)).toBe(out);
		expect(out.length()).toBeCloseTo(1, 10);
	});
});
