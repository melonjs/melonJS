/**
 * `renderer.path2D` has the methods of the browser's `Path2D`, and the WebGL
 * and WebGPU renderers draw `moveTo()`, `arcTo()`, `quadraticCurveTo()`... with
 * it, where the Canvas renderer hands them to the browser. The two disagreed:
 *
 * - a curve or an `arcTo()` right after a `moveTo()` started from the last
 *   point drawn, not from where the pen had gone: a hole whose outline starts
 *   with a curve was torn open towards the outer outline.
 * - `arcTo()` rounded a corner to the right only. To the left it put the arc on
 *   the far side of the corner, and where there is no corner it wrote `NaN`.
 * - `ellipse()` over part of a turn came back to where it had started.
 * - `arc()` and `ellipse()` took any angles more than a turn apart for a whole
 *   turn, also when they lie against the direction of the arc.
 * - `roundRect()` left the pen on its outline, not on the rectangle's corner.
 */
import { describe, expect, it } from "vitest";
import EnginePath from "../src/geometries/path2d.ts";

const SIZE = 140;
const canvas = document.createElement("canvas");
canvas.width = SIZE;
canvas.height = SIZE;
const ctx = canvas.getContext("2d", { willReadFrequently: true });
ctx.lineWidth = 3;
// a closed corner and an open one look the same, and only the outline counts
ctx.lineJoin = "round";
ctx.lineCap = "round";

/** the engine's path as a browser path, put together as CanvasRenderer does */
const replay = ({ points, subPaths }) => {
	const path = new Path2D();
	points.forEach((point, i) => {
		if (i === 0 || subPaths.includes(i)) {
			path.moveTo(point.x, point.y);
		} else {
			path.lineTo(point.x, point.y);
		}
	});
	return path;
};

const draw = (path, method) => {
	ctx.clearRect(0, 0, SIZE, SIZE);
	ctx[method](path);
	return ctx.getImageData(0, 0, SIZE, SIZE).data;
};

/**
 * How many pixels are covered by the one path and not by the other. A pixel on
 * an edge is covered in part, and by up to half of it differently, as the
 * browser flattens its curves its own way.
 */
const difference = (calls) => {
	const engine = new EnginePath();
	engine.arcResolution = 0.5;
	const native = new Path2D();
	for (const [method, ...args] of calls) {
		engine[method](...args);
		native[method](...args);
	}
	const replayed = replay(engine);
	let count = 0;
	for (const method of ["stroke", "fill"]) {
		const expected = draw(native, method);
		const actual = draw(replayed, method);
		for (let i = 3; i < expected.length; i += 4) {
			if (Math.abs(expected[i] - actual[i]) > 160) {
				count++;
			}
		}
	}
	return count;
};

/** a repeatable random number generator */
const generator = (seed) => {
	return () => {
		seed = (seed * 1103515245 + 12345) % 2147483648;
		return seed / 2147483648;
	};
};

/** the methods that leave something to close */
const DRAWS = /^(?:lineTo|arc|ellipse)|CurveTo$/;

/** single pixels where two lines meet; a line that is missing is dozens */
const TOLERANCE = 10;

const LINE = [
	["moveTo", 20, 25],
	["lineTo", 100, 40],
	["lineTo", 60, 110],
];

describe("Path2D draws what the browser's does", () => {
	const starts = {
		"after a moveTo": [["moveTo", 20, 25]],
		"after a line": LINE,
		"after a line and a moveTo": [...LINE, ["moveTo", 45, 60]],
		"after a closed path": [...LINE, ["closePath"]],
	};
	const calls = {
		quadraticCurveTo: ["quadraticCurveTo", 100, 20, 120, 90],
		bezierCurveTo: ["bezierCurveTo", 10, 120, 120, 130, 110, 60],
		"arcTo, a turn to the right": ["arcTo", 110, 80, 40, 125, 12],
		"arcTo, a turn to the left": ["arcTo", 110, 80, 125, 10, 12],
		"arcTo, a sharp corner": ["arcTo", 110, 80, 45, 70, 8],
		"arcTo, radius 0": ["arcTo", 110, 80, 40, 125, 0],
		"arcTo, three points in line": ["arcTo", 60, 55, 100, 85, 12],
		"arcTo, one point twice": ["arcTo", 110, 80, 110, 80, 12],
		"arc over part of a turn": ["arc", 80, 80, 30, 0.5, 2.5],
		"arc over part of a turn, anticlockwise": ["arc", 80, 80, 30, 0.5, 2, true],
		"arc past a turn": ["arc", 80, 80, 30, 0.5, 8],
		"arc back over more than a turn": ["arc", 80, 80, 30, 5, -6.5],
		"arc of nothing": ["arc", 80, 80, 30, 1, 1],
		"ellipse over part of a turn": ["ellipse", 80, 80, 40, 20, 0.4, 0.5, 2.5],
		"ellipse, anticlockwise": ["ellipse", 80, 80, 40, 20, 0.4, 0.5, 2, true],
		"ellipse, a whole turn": ["ellipse", 80, 80, 40, 20, 0.4, 0, 2 * Math.PI],
		rect: ["rect", 50, 70, 60, 40],
		roundRect: ["roundRect", 50, 70, 60, 40, 12],
	};
	for (const [start, before] of Object.entries(starts)) {
		it.each(Object.entries(calls))(`%s, ${start}`, (_, call) => {
			// and a line from where the call leaves the pen
			const calls = [...before, call, ["lineTo", 15, 130]];
			expect(difference(calls)).toBeLessThan(TOLERANCE);
		});
	}

	it("over random paths", () => {
		const random = generator(2024);
		const between = (min, max) => {
			return Math.round((min + random() * (max - min)) * 10) / 10;
		};
		const point = () => {
			return [between(5, 135), between(5, 135)];
		};
		const angles = () => {
			return [between(-8, 8), between(-8, 8), random() < 0.5];
		};
		const methods = {
			moveTo: point,
			lineTo: point,
			quadraticCurveTo: () => {
				return [...point(), ...point()];
			},
			bezierCurveTo: () => {
				return [...point(), ...point(), ...point()];
			},
			arcTo: () => {
				return [...point(), ...point(), between(0, 15)];
			},
			arc: () => {
				return [...point(), between(1, 40), ...angles()];
			},
			ellipse: () => {
				const radii = [between(1, 40), between(1, 40)];
				return [...point(), ...radii, between(-4, 4), ...angles()];
			},
			rect: () => {
				return [...point(), between(-50, 50), between(-50, 50)];
			},
			roundRect: () => {
				const size = [between(1, 60), between(1, 60)];
				return [...point(), ...size, between(0, 40)];
			},
			closePath: () => {
				return [];
			},
		};
		const names = Object.keys(methods);
		for (let i = 0; i < 300; i++) {
			const calls = [["moveTo", ...point()]];
			for (let j = 0; j < 5; j++) {
				let name = names[Math.floor(random() * names.length)];
				// with nothing drawn since the pen was put down, the browser marks
				// a closed path with a dot
				if (name === "closePath" && !DRAWS.test(calls.at(-1)[0])) {
					name = "lineTo";
				}
				calls.push([name, ...methods[name]()]);
			}
			expect(difference(calls), JSON.stringify(calls)).toBeLessThan(TOLERANCE);
		}
	});
});
