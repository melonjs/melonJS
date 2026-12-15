import { describe, expect, it } from "vitest";
import { assetKey, estimateBytes } from "../../src/assets/assetCatalog.ts";

describe("estimating what an asset takes in memory", () => {
	it("counts text, numbers and booleans by what each takes", () => {
		expect(estimateBytes("abcd")).toBe(8);
		expect(estimateBytes(3)).toBe(8);
		expect(estimateBytes(true)).toBe(4);
		expect(estimateBytes(null)).toBe(0);
		expect(estimateBytes(undefined)).toBe(0);
		expect(estimateBytes(() => 1)).toBe(0);
	});

	it("sums what an object and a list hold, keys included", () => {
		expect(estimateBytes([1, 2, 3])).toBe(24);
		// "id" and "name" are 6 characters, a number, a text of 2
		expect(estimateBytes({ id: 1, name: "ab" })).toBe(12 + 8 + 4);
		expect(estimateBytes({ list: [{ x: 1 }, { x: 2 }] })).toBe(8 + 2 * (2 + 8));
	});

	it("counts what a map and a set hold", () => {
		expect(estimateBytes(new Set([1, 2]))).toBe(16);
		expect(estimateBytes(new Map([["ab", 1]]))).toBe(4 + 8);
	});

	it("counts a picture as the texture it becomes", () => {
		const canvas = document.createElement("canvas");
		canvas.width = 32;
		canvas.height = 16;
		expect(estimateBytes(canvas)).toBe(32 * 16 * 4);
		// an image that has not loaded takes nothing yet
		expect(estimateBytes(new Image())).toBe(0);
	});

	it("counts a buffer once, however many views share it", () => {
		const buffer = new ArrayBuffer(64);
		expect(estimateBytes(buffer)).toBe(64);
		expect(
			estimateBytes({
				a: new Uint8Array(buffer, 0, 8),
				b: new Float32Array(buffer, 8, 4),
			}),
		).toBe(2 + 2 + 64);
		expect(estimateBytes(new Float32Array(10))).toBe(40);
	});

	it("counts what is held twice once, and ends on what holds itself", () => {
		const shared = { text: "abcd" };
		const once = estimateBytes({ a: shared });
		expect(estimateBytes({ a: shared, b: shared })).toBe(once + 2);
		const loop: Record<string, unknown> = { n: 1 };
		loop.self = loop;
		expect(estimateBytes(loop)).toBe(2 + 8 + 8);
	});

	it("leaves out what is the page's, not the asset's", () => {
		expect(estimateBytes({ el: document.createElement("div") })).toBe(4);
	});

	it("stops counting past what is worth counting", () => {
		const huge = new Array<number>(500000).fill(1);
		// 400000 values at most are looked at
		expect(estimateBytes(huge)).toBeLessThan(400000 * 8);
		expect(estimateBytes(huge)).toBeGreaterThan(300000 * 8);
	});
});

describe("telling one asset from another", () => {
	it("goes by kind and name", () => {
		expect(assetKey({ type: "image", name: "hero" })).toBe(
			assetKey({ type: "image", name: "hero" }),
		);
		expect(assetKey({ type: "image", name: "hero" })).not.toBe(
			assetKey({ type: "json", name: "hero" }),
		);
	});
});
