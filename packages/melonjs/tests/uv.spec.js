import { describe, expect, it } from "vitest";
import {
	frameToUVs,
	isTurned,
	readUV,
	writeQuadUVs,
} from "../src/geometries/uv.ts";
import { Sprite3d, TextureAtlas, Vector2d } from "../src/index.js";

/** an image, red on its left half and blue on its right one */
const image = (size) => {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = size;
	const context = canvas.getContext("2d");
	context.fillStyle = "#ff0000";
	context.fillRect(0, 0, size / 2, size);
	context.fillStyle = "#0000ff";
	context.fillRect(size / 2, 0, size / 2, size);
	return canvas;
};

/** an atlas of one 16x8 frame at (16, 16), whose file says the image is 64x64 */
const atlasOf = (source, rotated = false) => {
	return new TextureAtlas(
		{
			meta: { app: "texturepacker", image: "a.png", size: { w: 64, h: 64 } },
			frames: [
				{
					filename: "frame",
					frame: { x: 16, y: 16, w: 16, h: 8 },
					rotated,
					trimmed: false,
					spriteSourceSize: { x: 0, y: 0, w: 16, h: 8 },
					sourceSize: { w: 16, h: 8 },
				},
			],
		},
		source,
		false,
	);
};

describe("UV helpers", () => {
	it("reads a setting in any of its forms", () => {
		const out = new Vector2d();
		const read = (value) => {
			expect(readUV(value, out, "uvScale")).toBe(out);
			return [out.x, out.y];
		};
		expect(read(2)).toEqual([2, 2]);
		expect(read([1, 3])).toEqual([1, 3]);
		expect(read(new Float32Array([0.5, 4]))).toEqual([0.5, 4]);
		expect(read(new Vector2d(5, 6))).toEqual([5, 6]);
		expect(read({ x: 7, y: 8 })).toEqual([7, 8]);
	});

	it("refuses what is not a pair of finite numbers, and leaves the vector alone", () => {
		const out = new Vector2d(1, 2);
		for (const value of [
			undefined,
			null,
			"1",
			NaN,
			Infinity,
			[1],
			[],
			{ x: 1 },
			[1, NaN],
		]) {
			expect(() => {
				readUV(value, out, "uvScale");
			}).toThrow(/uvScale takes a number/);
		}
		expect([out.x, out.y]).toEqual([1, 2]);
	});

	it("gives the part of an image a frame covers, upright or turned", () => {
		const frame = { offset: { x: 16, y: 16 }, width: 16, height: 8 };
		expect(isTurned(frame)).toBe(false);
		expect(Array.from(frameToUVs(frame, 64, 64))).toEqual([
			0.25, 0.25, 0.5, 0.375,
		]);
		const turned = { ...frame, angle: -Math.PI / 2 };
		expect(isTurned(turned)).toBe(true);
		expect(Array.from(frameToUVs(turned, 64, 64))).toEqual([
			0.25, 0.25, 0.375, 0.5,
		]);
	});

	it("lays a frame over a quad, from the bottom left corner round", () => {
		const uvs = [0, 1, 2, 3];
		const out = new Float32Array(8);
		expect(Array.from(writeQuadUVs(uvs, false, out))).toEqual([
			0, 3, 2, 3, 2, 1, 0, 1,
		]);
		expect(Array.from(writeQuadUVs(uvs, true, out))).toEqual([
			0, 1, 0, 3, 2, 3, 2, 1,
		]);
	});
});

describe("a frame of an atlas whose image has another size than its file says", () => {
	// the frame is at 0.25..0.5 across and 0.25..0.375 down, whatever the size
	it.each([64, 32, 128])("Sprite3d: on a %ix image", (size) => {
		const sprite = new Sprite3d(0, 0, {
			image: atlasOf(image(size)),
			region: "frame",
			width: 1,
			height: 1,
		});
		expect(Array.from(sprite.uvs)).toEqual([
			0.25, 0.375, 0.5, 0.375, 0.5, 0.25, 0.25, 0.25,
		]);
	});

	it.each([64, 32, 128])("Sprite3d: packed turned, on a %ix image", (size) => {
		const sprite = new Sprite3d(0, 0, {
			image: atlasOf(image(size), true),
			region: "frame",
			width: 1,
			height: 1,
		});
		expect(Array.from(sprite.uvs)).toEqual([
			0.25, 0.25, 0.25, 0.5, 0.375, 0.5, 0.375, 0.25,
		]);
	});
});
