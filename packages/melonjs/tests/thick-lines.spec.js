/**
 * Lines thicker than a pixel, as the WebGL and WebGPU renderers draw them: two
 * triangles for each segment, and the joins between them. Checked on the
 * triangles themselves; `gpu-shapes.spec.js` compares the pixels with Canvas.
 */
import { describe, expect, it } from "vitest";
import { Matrix3d } from "../src/index.js";
import { expandLinesToTriangles } from "../src/video/gpu/primitives.ts";

/** the triangles of a line, where the vertex shader puts them */
function trianglesOf(
	pairs,
	{
		width = 4,
		join = "miter",
		limit = 10,
		matrix = new Matrix3d(),
		capacity = 1e6,
		closed = pairs.closed ?? [],
	} = {},
) {
	const points = [];
	let pending = 0;
	let flushes = 0;
	expandLinesToTriangles(
		{
			push(x, y, z, nx, ny, color) {
				if (++pending > capacity) {
					throw new Error("written past the end of the buffer");
				}
				expect(color).toBe(7);
				points.push({
					x: x + (nx * width) / 2,
					y: y + (ny * width) / 2,
					z,
				});
			},
			isFull(count) {
				return pending + count > capacity;
			},
		},
		matrix,
		pairs,
		pairs.length,
		7,
		3,
		width,
		join,
		limit,
		closed,
		() => {
			flushes++;
			pending = 0;
		},
	);
	const triangles = [];
	for (let i = 0; i < points.length; i += 3) {
		triangles.push(points.slice(i, i + 3));
	}
	triangles.flushes = flushes;
	return triangles;
}

/** `[[x, y], …]` as the pairs of points a path is made of */
function line(points, closed = false) {
	const all = closed ? [...points, points[0]] : points;
	const pairs = all.slice(1).flatMap(([x, y], i) => {
		return [
			{ x: all[i][0], y: all[i][1] },
			{ x, y },
		];
	});
	if (closed) {
		pairs.closed = [0, pairs.length];
	}
	return pairs;
}

const cross = (a, b, p) => {
	return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
};

/** the area of the triangles, twice where two of them overlap */
const areaOf = (triangles) => {
	return triangles.reduce((sum, [a, b, c]) => {
		return sum + Math.abs(cross(a, b, c)) / 2;
	}, 0);
};

const covers = (triangles, p) => {
	return triangles.some(([a, b, c]) => {
		const sides = [cross(a, b, p), cross(b, c, p), cross(c, a, p)];
		return (
			sides.every((side) => {
				return side >= 0;
			}) ||
			sides.every((side) => {
				return side <= 0;
			})
		);
	});
};

/** how far a point is from the middle of the line */
const distanceTo = (pairs, p) => {
	let nearest = Infinity;
	for (let i = 0; i < pairs.length; i += 2) {
		const a = pairs[i];
		const dx = pairs[i + 1].x - a.x;
		const dy = pairs[i + 1].y - a.y;
		const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
		const at = Math.max(0, Math.min(1, t));
		nearest = Math.min(
			nearest,
			Math.hypot(p.x - a.x - at * dx, p.y - a.y - at * dy),
		);
	}
	return nearest;
};

const SQUARE = [
	[0, 0],
	[40, 0],
	[40, 40],
	[0, 40],
];
// 4 pixels wide, around a square of 40
const MITERED = 44 * 44 - 36 * 36;

describe("Thick lines", () => {
	it("a segment is a rectangle, cut square at its ends", () => {
		const triangles = trianglesOf(
			line([
				[0, 0],
				[10, 0],
			]),
		); // prettier-ignore
		expect(triangles).toHaveLength(2);
		expect(areaOf(triangles)).toBeCloseTo(40);
		expect(triangles[0][0]).toEqual({ x: 0, y: 2, z: 3 });
	});

	it("a segment with no length is not drawn", () => {
		expect(
			trianglesOf(
				line([
					[5, 5],
					[5, 5],
				]),
			),
		).toHaveLength(0); // prettier-ignore
	});

	// an area is only right when nothing is missing and nothing drawn twice
	it.for([
		["miter", MITERED],
		// less a triangle in each corner
		["bevel", MITERED - 4 * 2],
		// less what a square has over a quarter of a disc
		["round", MITERED - 4 * (4 - Math.PI)],
	])("a %s join, with no gap and no overlap", ([join, area]) => {
		for (const points of [SQUARE, [...SQUARE].reverse()]) {
			const triangles = trianglesOf(line(points, true), { join });
			expect(Math.abs(areaOf(triangles) - area)).toBeLessThan(0.7);
			if (join !== "round") {
				expect(areaOf(triangles)).toBeCloseTo(area);
			}
			expect(covers(triangles, { x: -1.9, y: -1.9 })).toBe(join === "miter");
			expect(covers(triangles, { x: -1.3, y: -1.3 })).toBe(join !== "bevel");
			expect(covers(triangles, { x: -0.9, y: -0.9 })).toBe(true);
		}
	});

	it("a miter too long for its corner is cut flat", () => {
		const tipOf = (height) => {
			const spike = line([
				[0, 0],
				[100, height],
				[0, height * 2],
			]); // prettier-ignore
			return Math.max(
				...trianglesOf(spike)
					.flat()
					.map((p) => {
						return p.x;
					}),
			);
		};
		// ten line widths at most, as on Canvas
		expect(tipOf(11)).toBeGreaterThan(115);
		expect(tipOf(9)).toBeLessThan(102.1);
	});

	it("only what touches is joined", () => {
		// the two ends of an open line, then another line
		const open = [
			...line(SQUARE),
			...line([
				[60, 0],
				[80, 0],
			]),
		]; // prettier-ignore
		const triangles = trianglesOf(open);
		expect(triangles).toHaveLength(4 * 2);
		expect(covers(triangles, { x: -1, y: -1 })).toBe(false);
		expect(covers(triangles, { x: 41, y: -1 })).toBe(true);
	});

	it("a line back at its start is only joined there once closed", () => {
		const back = line([...SQUARE, SQUARE[0]]);
		const corner = { x: -1.5, y: -1.5 };
		expect(covers(trianglesOf(back), corner)).toBe(false);
		expect(covers(trianglesOf(back, { closed: [0, 8] }), corner)).toBe(true);
	});

	it("two outlines in a row are closed each on its own", () => {
		const far = SQUARE.map(([x, y]) => {
			return [x + 100, y];
		});
		const pairs = [...line(SQUARE, true), ...line(far, true)];
		const both = trianglesOf(pairs, { closed: [0, 8, 8, 16] });
		expect(areaOf(both)).toBeCloseTo(2 * MITERED);
		const second = trianglesOf(pairs, { closed: [8, 16] });
		expect(covers(second, { x: 98.5, y: -1.5 })).toBe(true);
		expect(covers(second, { x: -1.5, y: -1.5 })).toBe(false);
	});

	it("what follows a closed outline is not joined to it", () => {
		const tail = [...line(SQUARE, true), { x: 0, y: 0 }, { x: -20, y: 0 }];
		const triangles = trianglesOf(tail, { closed: [0, 8] });
		expect(areaOf(triangles)).toBeCloseTo(MITERED + 80);
	});

	it("a circle has no gap where it starts, closed or not", () => {
		const circle = Array.from({ length: 41 }, (_, i) => {
			const angle = (i * Math.PI) / 20;
			return [50 * Math.cos(angle), 50 * Math.sin(angle)];
		});
		const triangles = trianglesOf(line(circle), { width: 12, join: "round" });
		expect(triangles).toHaveLength(80);
		expect(covers(triangles, { x: 55.8, y: 0.05 })).toBe(true);
		expect(covers(triangles, { x: 55.8, y: -0.05 })).toBe(true);
	});

	it("a point given twice changes nothing", () => {
		const twice = SQUARE.flatMap((point) => {
			return [point, point];
		});
		const triangles = trianglesOf(line(twice, true));
		expect(triangles).toHaveLength(8);
		expect(areaOf(triangles)).toBeCloseTo(MITERED);
	});

	it.for(["round", "bevel", "miter"])(
		"a line that turns back on itself, %s",
		(join) => {
			const triangles = trianglesOf(
				line([
					[0, 0],
					[20, 0],
					[0, 0],
				]),
				{ join },
			); // prettier-ignore
			for (const { x, y } of triangles.flat()) {
				expect(Math.abs(y)).toBeLessThan(2.001);
				expect(x).toBeLessThan(join === "round" ? 22.001 : 20.001);
			}
			expect(covers(triangles, { x: 21.5, y: 0.1 })).toBe(join === "round");
		},
	);

	it("a curve takes no more triangles than its segments", () => {
		const circle = Array.from({ length: 60 }, (_, i) => {
			const angle = (i * Math.PI) / 30;
			return [50 * Math.cos(angle), 50 * Math.sin(angle)];
		});
		for (const join of ["round", "bevel", "miter"]) {
			const triangles = trianglesOf(line(circle, true), { join, width: 8 });
			expect(triangles).toHaveLength(120);
			// a ring of 60 sides, whole
			const sides = 60 * 100 * Math.sin(Math.PI / 60) * 8;
			expect(areaOf(triangles)).toBeCloseTo(sides);
		}
	});

	it("the joins are as wide as the line when the view is scaled", () => {
		const matrix = new Matrix3d();
		matrix.scale(3, 3);
		matrix.translate(5, 5, 0);
		const area = 124 * 124 - 116 * 116;
		const triangles = trianglesOf(line(SQUARE, true), { matrix });
		expect(areaOf(triangles)).toBeCloseTo(area, 2);
	});

	it("a full buffer is flushed between two pieces", () => {
		const whole = trianglesOf(line(SQUARE, true), { join: "round" });
		const pieces = trianglesOf(line(SQUARE, true), {
			join: "round",
			capacity: 7,
		});
		expect(whole.flushes).toBe(0);
		expect(pieces.flushes).toBeGreaterThan(4);
		expect(pieces).toEqual(expect.arrayContaining(whole));
		expect(pieces).toHaveLength(whole.length);
	});

	it("whatever its shape, a line covers what is near it, and no more", () => {
		let seed = 5;
		const random = (max) => {
			seed = (seed * 16807) % 2147483647;
			return (seed / 2147483647) * max;
		};
		for (let shape = 0; shape < 150; shape++) {
			const width = 1.5 + random(14);
			// far apart, or closer to each other than the line is wide
			const size = shape % 3 === 0 ? width : 60;
			const points = Array.from({ length: 3 + Math.floor(random(6)) }, () => {
				return [random(size), random(size)];
			});
			const pairs = line(points, true);
			const triangles = trianglesOf(pairs, { width, join: "round" });
			const wrong = [];
			for (let i = 0; i < 250; i++) {
				const p = {
					x: random(size + 2 * width) - width,
					y: random(size + 2 * width) - width,
				};
				const distance = distanceTo(pairs, p);
				if (Math.abs(distance - width / 2) > 0.15) {
					if (covers(triangles, p) !== distance < width / 2) {
						wrong.push({ shape, width, distance, ...p });
					}
				}
			}
			expect(wrong).toEqual([]);
		}
	});
});
