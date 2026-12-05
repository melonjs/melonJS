import { describe, expect, it } from "vitest";
import { Ellipse, Line, Polygon, Rect, Vector2d } from "../src/index.js";
import {
	testEllipsePolygon,
	testPolygonEllipse,
} from "../src/physics/builtin/2d/sat.ts";
import ResponseObject from "../src/physics/response.js";

/**
 * A circle against a polygon, pinned: thousands of pairs, drawn from a seed,
 * give the answers they gave before the test was rewritten to work on plain
 * numbers, to the last bit. The numbers below were recorded from the version
 * that worked on pooled vectors.
 */

function random(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

// every number given to it, folded bit for bit into one 32-bit value
function folder() {
	const one = new Float64Array(1);
	const bytes = new Uint8Array(one.buffer);
	let hash = 0x811c9dc5;
	return {
		add(value) {
			// (a zero is a zero, whichever sign it carries)
			one[0] = value === 0 ? 0 : value;
			for (let i = 0; i < 8; i++) {
				hash = Math.imul(hash ^ bytes[i], 0x01000193) >>> 0;
			}
		},
		get value() {
			return hash;
		},
	};
}

// what the tests read of a renderable: where it is, what it hangs from, and
// how far its anchor moves its shapes
function body(next) {
	const anchored = next() < 0.5;
	const offset = new Vector2d(
		next() < 0.5 ? 0 : next() * 40 - 20,
		next() < 0.5 ? 0 : next() * 40 - 20,
	);
	return {
		pos: new Vector2d(next() * 120 - 60, next() * 120 - 60),
		width: anchored ? 10 + next() * 40 : 0,
		height: anchored ? 10 + next() * 40 : 0,
		anchorPoint: new Vector2d(anchored ? 0.5 : 0, anchored ? 0.5 : 0),
		ancestor: {
			getAbsolutePosition() {
				return offset;
			},
		},
	};
}

function polygon(next) {
	const kind = Math.floor(next() * 4);
	const x = next() * 20 - 10;
	const y = next() * 20 - 10;
	if (kind === 0) {
		return new Rect(x, y, 8 + next() * 60, 8 + next() * 60);
	}
	if (kind === 1) {
		return new Polygon(x, y, [
			new Vector2d(0, 0),
			new Vector2d(20 + next() * 40, 0),
			new Vector2d(next() * 30, 20 + next() * 40),
		]);
	}
	if (kind === 2) {
		// a regular shape of five to eight sides
		const sides = 5 + Math.floor(next() * 4);
		const size = 10 + next() * 30;
		const points = [];
		for (let i = 0; i < sides; i++) {
			const angle = (i / sides) * Math.PI * 2;
			points.push(new Vector2d(Math.cos(angle) * size, Math.sin(angle) * size));
		}
		return new Polygon(x, y, points);
	}
	return new Line(x, y, [
		new Vector2d(0, 0),
		new Vector2d(next() * 80 - 40, next() * 80 - 40),
	]);
}

function run(seed, count, reversed, withResponse) {
	const next = random(seed);
	const fold = folder();
	const response = new ResponseObject();
	let hits = 0;
	let inside = 0;
	for (let i = 0; i < count; i++) {
		const a = body(next);
		const b = body(next);
		const poly = polygon(next);
		const size = 6 + next() * 50;
		const circle = new Ellipse(next() * 10 - 5, next() * 10 - 5, size, size);
		response.clear();
		const out = withResponse ? response : undefined;
		const hit = reversed
			? testEllipsePolygon(b, circle, a, poly, out)
			: testPolygonEllipse(a, poly, b, circle, out);
		fold.add(hit ? 1 : 0);
		if (hit) {
			hits++;
			if (withResponse) {
				fold.add(response.overlap);
				fold.add(response.overlapN.x);
				fold.add(response.overlapN.y);
				fold.add(response.overlapV.x);
				fold.add(response.overlapV.y);
				fold.add(response.aInB ? 1 : 0);
				fold.add(response.bInA ? 1 : 0);
				// the two bodies, in the order they were given
				fold.add(response.a === (reversed ? b : a) ? 1 : 0);
				fold.add(response.b === (reversed ? a : b) ? 1 : 0);
				if (response.aInB || response.bInA) {
					inside++;
				}
			}
		}
	}
	return { hits, inside, pin: fold.value };
}

describe("a circle against a polygon, pinned", () => {
	it("a polygon against a circle answers as it did", () => {
		expect(run(101, 4000, false, true)).toEqual(PINS.polygonCircle);
	});

	it("a circle against a polygon answers as it did", () => {
		expect(run(202, 4000, true, true)).toEqual(PINS.circlePolygon);
	});

	it("asked without a response, it finds the same pairs", () => {
		const asked = run(101, 4000, false, false);
		expect(asked.hits).toBe(PINS.polygonCircle.hits);
		expect(asked).toEqual(PINS.noResponse);
	});

	it("answers the same however many times it is asked", () => {
		// (the version on pooled vectors had to give them back on every way
		// out: one that did not would have run dry within a few calls)
		for (let round = 0; round < 5; round++) {
			expect(run(101, 4000, false, true)).toEqual(PINS.polygonCircle);
		}
	});
});

const PINS = {
	polygonCircle: { hits: 656, inside: 96, pin: 223209941 },
	circlePolygon: { hits: 693, inside: 111, pin: 2564862474 },
	noResponse: { hits: 656, inside: 0, pin: 1017803877 },
};
