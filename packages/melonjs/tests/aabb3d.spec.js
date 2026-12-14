import { describe, expect, it } from "vitest";
import { transformedBounds } from "../src/math/vertex.ts";
import { AABB3d } from "../src/physics/broadphase/aabb3d.ts";

describe("AABB3d", () => {
	it("constructs empty (min=+∞, max=-∞)", () => {
		const a = new AABB3d();
		expect(a.min.x).toBe(Infinity);
		expect(a.max.x).toBe(-Infinity);
		expect(a.isFinite()).toBe(false);
	});

	it("contains points inclusive of the boundary", () => {
		const a = new AABB3d();
		a.setMinMax(-1, -2, -3, 4, 5, 6);
		expect(a.contains(0, 0, 0)).toBe(true);
		expect(a.contains(-1, -2, -3)).toBe(true); // min corner inclusive
		expect(a.contains(4, 5, 6)).toBe(true); // max corner inclusive
		expect(a.contains(-1.0001, 0, 0)).toBe(false);
	});

	it("overlaps treats boundary touching as overlap", () => {
		const a = new AABB3d();
		a.setMinMax(0, 0, 0, 10, 10, 10);
		const b = new AABB3d();
		// shared face on +x
		b.setMinMax(10, 0, 0, 20, 10, 10);
		expect(a.overlaps(b)).toBe(true);
		// gap of one unit on +x
		b.setMinMax(11, 0, 0, 20, 10, 10);
		expect(a.overlaps(b)).toBe(false);
	});

	it("overlapsSphere clamps onto every axis", () => {
		const a = new AABB3d();
		a.setMinMax(0, 0, 0, 10, 10, 10);
		// sphere centred outside in +x
		expect(a.overlapsSphere(15, 5, 5, 4.99)).toBe(false);
		expect(a.overlapsSphere(15, 5, 5, 5)).toBe(true);
		// sphere centred deep inside
		expect(a.overlapsSphere(5, 5, 5, 0)).toBe(true);
		// sphere centred at a corner — distance 0 from box, any r works
		expect(a.overlapsSphere(0, 0, 0, 0)).toBe(true);
		// negative radius is a nonsense input but should behave like r=0
		expect(a.overlapsSphere(5, 5, 5, -1)).toBe(true);
	});

	it("addPoint folds vertices into min/max", () => {
		const a = new AABB3d();
		a.addPoint({ x: 1, y: 2, z: 3 });
		a.addPoint({ x: -4, y: -5, z: -6 });
		expect(a.min).toEqual({ x: -4, y: -5, z: -6 });
		expect(a.max).toEqual({ x: 1, y: 2, z: 3 });
	});

	it("addAABB with clear copies, without clear unions", () => {
		const a = new AABB3d();
		a.setMinMax(0, 0, 0, 1, 1, 1);
		const b = new AABB3d();
		b.setMinMax(2, 2, 2, 3, 3, 3);
		a.addAABB(b);
		expect(a.min).toEqual({ x: 0, y: 0, z: 0 });
		expect(a.max).toEqual({ x: 3, y: 3, z: 3 });
		a.addAABB(b, true);
		expect(a.min).toEqual({ x: 2, y: 2, z: 2 });
		expect(a.max).toEqual({ x: 3, y: 3, z: 3 });
	});

	it("clone is a deep copy", () => {
		const a = new AABB3d();
		a.setMinMax(1, 2, 3, 4, 5, 6);
		const b = a.clone();
		a.setMinMax(10, 20, 30, 40, 50, 60);
		expect(b.min).toEqual({ x: 1, y: 2, z: 3 });
		expect(b.max).toEqual({ x: 4, y: 5, z: 6 });
	});

	describe("fromVertices (flat-buffer bridge → transformedBounds)", () => {
		it("builds the AABB from a flat vertex buffer (no matrix = identity)", () => {
			const v = new Float32Array([-1, 2, 0, 3, -4, 5]);
			const a = new AABB3d().fromVertices(v, 2);
			expect(a.min).toEqual({ x: -1, y: -4, z: 0 });
			expect(a.max).toEqual({ x: 3, y: 2, z: 5 });
		});

		it("returns `this` for chaining", () => {
			const a = new AABB3d();
			expect(a.fromVertices(new Float32Array([0, 0, 0]), 1)).toBe(a);
		});

		it("applies a matrix (scale + translate)", () => {
			const m = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 10, 20, 30, 1];
			const a = new AABB3d().fromVertices(new Float32Array([1, 1, 1]), 1, m);
			expect(a.min).toEqual({ x: 12, y: 22, z: 32 });
			expect(a.max).toEqual({ x: 12, y: 22, z: 32 });
		});

		it("ADVERSARIAL: captures ROTATED extents (transposition catch)", () => {
			// +90° about Z: (x,y,z) → (-y, x, z)
			const m = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
			const v = new Float32Array([2, 0, 0, 0, 3, 0]); // → (0,2,0),(-3,0,0)
			const a = new AABB3d().fromVertices(v, 2, m);
			expect(a.min.x).toBeCloseTo(-3, 5);
			expect(a.min.y).toBeCloseTo(0, 5);
			expect(a.max.x).toBeCloseTo(0, 5);
			expect(a.max.y).toBeCloseTo(2, 5);
		});

		it("ADVERSARIAL: REPLACES prior bounds (does not accumulate)", () => {
			const a = new AABB3d();
			a.setMinMax(-999, -999, -999, 999, 999, 999); // stale, must be gone
			a.fromVertices(new Float32Array([1, 1, 1]), 1);
			expect(a.min).toEqual({ x: 1, y: 1, z: 1 });
			expect(a.max).toEqual({ x: 1, y: 1, z: 1 });
		});

		it("ADVERSARIAL: reads only the first `count` vertices", () => {
			const v = new Float32Array([1, 1, 1, 99, 99, 99]);
			const a = new AABB3d().fromVertices(v, 1);
			expect(a.max).toEqual({ x: 1, y: 1, z: 1 });
		});

		it("ADVERSARIAL: count = 0 yields the empty (non-finite) AABB", () => {
			const a = new AABB3d().fromVertices(new Float32Array([5, 5, 5]), 0);
			expect(a.min.x).toBe(Infinity);
			expect(a.max.x).toBe(-Infinity);
			expect(a.isFinite()).toBe(false);
		});

		it("delegates to transformedBounds (results match the helper exactly)", () => {
			// proves fromVertices is a thin bridge, not a re-implementation
			const v = new Float32Array([-2, 7, 1, 5, -3, 9, 0, 0, -4, 11, 2, 6]);
			const m = [1.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 3, 0, -8, 4, 2, 1];
			const refMin = [Infinity, Infinity, Infinity];
			const refMax = [-Infinity, -Infinity, -Infinity];
			transformedBounds(v, 4, m, refMin, refMax);
			const a = new AABB3d().fromVertices(v, 4, m);
			expect([a.min.x, a.min.y, a.min.z]).toEqual(refMin);
			expect([a.max.x, a.max.y, a.max.z]).toEqual(refMax);
		});

		it("ADVERSARIAL: scratch reuse — two boxes don't bleed into each other", () => {
			// fromVertices uses module scratch arrays; a second call must not
			// corrupt the first box's result
			const a = new AABB3d().fromVertices(new Float32Array([1, 1, 1]), 1);
			const b = new AABB3d().fromVertices(new Float32Array([100, 100, 100]), 1);
			expect(a.max).toEqual({ x: 1, y: 1, z: 1 }); // unchanged by b
			expect(b.max).toEqual({ x: 100, y: 100, z: 100 });
		});
	});

	it("survives NaN / Infinity bounds — flagged by isFinite", () => {
		const a = new AABB3d();
		a.setMinMax(0, 0, 0, Infinity, 10, 10);
		expect(a.isFinite()).toBe(false);
		a.setMinMax(0, 0, 0, NaN, 10, 10);
		expect(a.isFinite()).toBe(false);
	});

	it("zero-volume bounds work for contains / overlaps", () => {
		const a = new AABB3d();
		a.setMinMax(5, 5, 5, 5, 5, 5);
		expect(a.contains(5, 5, 5)).toBe(true);
		expect(a.contains(5.0001, 5, 5)).toBe(false);
		const b = new AABB3d();
		b.setMinMax(5, 5, 5, 5, 5, 5);
		expect(a.overlaps(b)).toBe(true);
	});
});
