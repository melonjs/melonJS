/**
 * Unit tests for the .aseprite binary parser.
 *
 * These tests synthesize minimal Aseprite files in-memory (header + chunks)
 * so the parser is exercised without binary fixtures. Runs under vitest's
 * Chromium browser harness — DecompressionStream / OffscreenCanvas / ImageData
 * are all available.
 *
 * Spec reference: https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md
 */

import { describe, expect, it } from "vitest";
import { parseAseprite } from "../src/loader/parsers/aseprite.js";
import {
	PATTERN_2X2,
	patchU32,
	patchU32WriterPart,
	Writer,
	writeFrame,
	writeHeader,
	writeRawCelChunk,
} from "./helpers/aseprite-file.js";

// read a single RGBA pixel from an ImageBitmap or canvas at (x,y)
function readPixel(bitmap, x, y) {
	const canvas =
		typeof OffscreenCanvas !== "undefined"
			? new OffscreenCanvas(bitmap.width, bitmap.height)
			: Object.assign(document.createElement("canvas"), {
					width: bitmap.width,
					height: bitmap.height,
				});
	const ctx = canvas.getContext("2d");
	ctx.drawImage(bitmap, 0, 0);
	return Array.from(ctx.getImageData(x, y, 1, 1).data);
}

describe("aseprite binary parser", () => {
	it("parses a minimal single-frame RGBA file", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2 });
		await writeFrame(w, { duration: 100 }, ({ layer, rawCel }) => {
			layer("layer0");
			rawCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: PATTERN_2X2,
			});
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength); // file size

		const { bitmap, json } = await parseAseprite(buffer, "test");

		expect(bitmap.width).toBe(2);
		expect(bitmap.height).toBe(2);

		expect(json.meta.app).toBe("http://www.aseprite.org/");
		expect(json.meta.size).toEqual({ w: 2, h: 2 });
		expect(json.meta.image).toBe("test");
		expect(json.frames["0"].frame).toEqual({ x: 0, y: 0, w: 2, h: 2 });
		expect(json.frames["0"].duration).toBe(100);
	});

	it("decodes RGBA pixels at the expected positions", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2 });
		await writeFrame(w, { duration: 100 }, ({ layer, rawCel }) => {
			layer("layer0");
			rawCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: PATTERN_2X2,
			});
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { bitmap } = await parseAseprite(buffer, "test");

		expect(readPixel(bitmap, 0, 0)).toEqual([255, 0, 0, 255]); // TL red
		expect(readPixel(bitmap, 1, 0)).toEqual([0, 255, 0, 255]); // TR green
		expect(readPixel(bitmap, 0, 1)).toEqual([0, 0, 255, 255]); // BL blue
		expect(readPixel(bitmap, 1, 1)).toEqual([255, 255, 255, 255]); // BR white
	});

	it("lays multi-frame sprites out as a horizontal strip", async () => {
		const frame2 = new Uint8Array([
			0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255,
		]); // all black

		const w = new Writer();
		writeHeader(w, { frames: 2, width: 2, height: 2 });
		await writeFrame(w, { duration: 50 }, ({ layer, rawCel }) => {
			layer("layer0");
			rawCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: PATTERN_2X2,
			});
		});
		await writeFrame(w, { duration: 75 }, ({ rawCel }) => {
			// layer chunk only needs to appear in frame 0; cel.layer 0 still
			// resolves through the already-registered layer
			rawCel({ layer: 0, x: 0, y: 0, width: 2, height: 2, rgbaPixels: frame2 });
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { bitmap, json } = await parseAseprite(buffer, "strip");

		expect(bitmap.width).toBe(4);
		expect(bitmap.height).toBe(2);
		expect(json.meta.size).toEqual({ w: 4, h: 2 });
		expect(json.frames["0"].frame).toEqual({ x: 0, y: 0, w: 2, h: 2 });
		expect(json.frames["1"].frame).toEqual({ x: 2, y: 0, w: 2, h: 2 });
		expect(json.frames["0"].duration).toBe(50);
		expect(json.frames["1"].duration).toBe(75);

		// frame 0 still red TL, frame 1 black TL (sampled at strip x=2)
		expect(readPixel(bitmap, 0, 0)).toEqual([255, 0, 0, 255]);
		expect(readPixel(bitmap, 2, 0)).toEqual([0, 0, 0, 255]);
	});

	it("inflates zlib-compressed cel pixel data", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2 });
		await writeFrame(w, { duration: 100 }, async ({ layer, compressedCel }) => {
			layer("layer0");
			await compressedCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: PATTERN_2X2,
			});
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { bitmap } = await parseAseprite(buffer, "compressed");
		expect(readPixel(bitmap, 0, 0)).toEqual([255, 0, 0, 255]);
		expect(readPixel(bitmap, 1, 1)).toEqual([255, 255, 255, 255]);
	});

	it("resolves linked cels by copying the source frame", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 2, width: 2, height: 2 });
		await writeFrame(w, { duration: 100 }, ({ layer, rawCel }) => {
			layer("layer0");
			rawCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: PATTERN_2X2,
			});
		});
		await writeFrame(w, { duration: 100 }, ({ linkedCel }) => {
			linkedCel({ layer: 0, x: 0, y: 0, linkFrame: 0 });
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { bitmap } = await parseAseprite(buffer, "linked");
		// frame 1 (x=2..3) should match frame 0's TL pixel
		expect(readPixel(bitmap, 2, 0)).toEqual([255, 0, 0, 255]);
		expect(readPixel(bitmap, 3, 1)).toEqual([255, 255, 255, 255]);
	});

	it("emits frameTags into meta", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 2, width: 2, height: 2 });
		await writeFrame(w, { duration: 100 }, ({ layer, rawCel, tags }) => {
			layer("layer0");
			rawCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: PATTERN_2X2,
			});
			tags([
				{ name: "idle", from: 0, to: 1, direction: 0 },
				{ name: "wave", from: 1, to: 1, direction: 1 },
			]);
		});
		await writeFrame(w, { duration: 100 }, ({ rawCel }) => {
			rawCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: PATTERN_2X2,
			});
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { json } = await parseAseprite(buffer, "tagged");

		expect(json.meta.frameTags).toEqual([
			{ name: "idle", from: 0, to: 1, direction: "forward", repeat: 0 },
			{ name: "wave", from: 1, to: 1, direction: "reverse", repeat: 0 },
		]);
	});

	it("rejects files with an invalid magic number", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2 });
		const buffer = w.toBuffer();
		// stomp on the magic word
		new DataView(buffer).setUint16(4, 0xdead, true);

		await expect(parseAseprite(buffer, "bad")).rejects.toThrow(
			/invalid file magic/,
		);
	});

	it("rejects files containing an Aseprite tileset chunk (0x2023)", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2 });

		// hand-roll a frame containing a single tileset chunk — `writeFrame`'s
		// body callback only knows about supported chunk types and won't bump
		// its chunkCount for arbitrary inline chunks
		const frameStart = w.length;
		w.u32(0);
		w.u16(0xf1fa);
		w.u16(0xffff);
		w.u16(100);
		w.zeros(2);
		w.u32(1); // 1 chunk: the tileset chunk

		const chunkStart = w.length;
		w.u32(0); // chunk size — patched
		w.u16(0x2023); // chunk type: tileset
		w.zeros(40); // arbitrary tileset chunk body
		patchU32WriterPart(w, chunkStart, w.length - chunkStart);

		patchU32WriterPart(w, frameStart, w.length - frameStart);

		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		await expect(parseAseprite(buffer, "tilemap-mode")).rejects.toThrow(
			/tilemap mode/,
		);
	});

	it("rejects files containing a compressed-tilemap cel (cel type 3)", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2 });

		const frameStart = w.length;
		w.u32(0);
		w.u16(0xf1fa);
		w.u16(0xffff);
		w.u16(100);
		w.zeros(2);
		w.u32(1); // 1 chunk: the tilemap-cel chunk

		const chunkStart = w.length;
		w.u32(0);
		w.u16(0x2005); // chunk type: cel
		w.u16(0); // layer
		w.i16(0); // x
		w.i16(0); // y
		w.u8(255); // opacity
		w.u16(3); // cel type 3 = compressed tilemap
		w.zeros(7); // reserved (incl. z-index)
		w.zeros(20); // arbitrary tilemap body
		patchU32WriterPart(w, chunkStart, w.length - chunkStart);

		patchU32WriterPart(w, frameStart, w.length - frameStart);

		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		await expect(parseAseprite(buffer, "tilemap-cel")).rejects.toThrow(
			/tilemap mode/,
		);
	});

	it("applies the layer opacity when compositing", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2 });
		await writeFrame(w, { duration: 100 }, ({ layer, rawCel }) => {
			layer("shadow", 128);
			rawCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: PATTERN_2X2,
			});
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { bitmap } = await parseAseprite(buffer, "shadow");

		expect(readPixel(bitmap, 0, 0)[3]).toBe(128);
	});

	// one layer over another one, both filled
	const twoLayers = async (header, layerOpacity, celOpacity = 255) => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 1, height: 1, ...header });
		await writeFrame(w, { duration: 100 }, ({ layer, rawCel }) => {
			const cel = { x: 0, y: 0, width: 1, height: 1 };
			layer("below");
			layer("above", layerOpacity);
			rawCel({ ...cel, layer: 0, rgbaPixels: [255, 0, 0, 255] });
			rawCel({
				...cel,
				layer: 1,
				opacity: celOpacity,
				rgbaPixels: [0, 0, 255, 255],
			});
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);
		const { bitmap } = await parseAseprite(buffer, "layers");
		return [...readPixel(bitmap, 0, 0)];
	};

	it("multiplies the opacity of the layer with the one of the cel", async () => {
		// half of a half: a quarter of the layer above
		const [r, g, b, a] = await twoLayers({}, 128, 128);
		expect(Math.abs(r - 191)).toBeLessThanOrEqual(2);
		expect(g).toBe(0);
		expect(Math.abs(b - 64)).toBeLessThanOrEqual(2);
		expect(a).toBe(255);
	});

	it("does not draw a layer with an opacity of 0", async () => {
		expect(await twoLayers({}, 0)).toEqual([255, 0, 0, 255]);
	});

	it("ignores the opacity of the layers when the header says it is not valid", async () => {
		expect(await twoLayers({ flags: 0 }, 0)).toEqual([0, 0, 255, 255]);
	});

	it("skips invisible layers when compositing", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2 });

		// custom frame: write a layer chunk with visibility=0 then a raw cel
		const frameStart = w.length;
		w.u32(0);
		w.u16(0xf1fa);
		w.u16(0xffff); // signal: use 32-bit chunk count below
		w.u16(100);
		w.zeros(2);
		const chunkCountOffset = w.length;
		w.u32(2);

		// layer chunk — flags=0 (invisible)
		const layerStart = w.length;
		w.u32(0);
		w.u16(0x2004);
		w.u16(0); // flags: NOT visible
		w.u16(0);
		w.u16(0);
		w.u16(0);
		w.u16(0);
		w.u16(0);
		w.u8(255);
		w.zeros(3);
		w.str("hidden");
		patchU32WriterPart(w, layerStart, w.length - layerStart);

		writeRawCelChunk(w, {
			layer: 0,
			x: 0,
			y: 0,
			width: 2,
			height: 2,
			rgbaPixels: PATTERN_2X2,
		});

		patchU32WriterPart(w, frameStart, w.length - frameStart);
		patchU32WriterPart(w, chunkCountOffset, 2);

		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { bitmap } = await parseAseprite(buffer, "hidden");
		// the cel was skipped — composite should be the canvas default (transparent black)
		expect(readPixel(bitmap, 0, 0)).toEqual([0, 0, 0, 0]);
	});

	it("decodes 16-bit grayscale pixels as RGB", async () => {
		// grayscale layout: 2 bytes per pixel (value, alpha)
		// 2×2 pattern: white, mid-gray, black, light-gray — all fully opaque
		const grayscalePixels = new Uint8Array([
			255, 255, 128, 255, 0, 255, 200, 255,
		]);
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2, depth: 16 });
		await writeFrame(w, { duration: 100 }, ({ layer, rawCel }) => {
			layer("layer0");
			rawCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: grayscalePixels,
			});
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { bitmap } = await parseAseprite(buffer, "gray");
		expect(readPixel(bitmap, 0, 0)).toEqual([255, 255, 255, 255]);
		expect(readPixel(bitmap, 1, 0)).toEqual([128, 128, 128, 255]);
		expect(readPixel(bitmap, 0, 1)).toEqual([0, 0, 0, 255]);
		expect(readPixel(bitmap, 1, 1)).toEqual([200, 200, 200, 255]);
	});

	it("decodes 8-bit indexed pixels via palette + transparent index", async () => {
		// header → tags-style frame containing both a palette chunk and a
		// raw cel of palette indices. The cel pixel format is one byte per
		// pixel, each byte indexing into the palette (or matching the
		// transparent index for fully transparent cells).
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2, depth: 8 });

		const frameStart = w.length;
		w.u32(0);
		w.u16(0xf1fa);
		w.u16(0xffff);
		w.u16(100);
		w.zeros(2);
		w.u32(3); // 3 chunks: layer + palette + cel

		// layer chunk
		const layerStart = w.length;
		w.u32(0);
		w.u16(0x2004);
		w.u16(1); // flags: visible
		w.u16(0);
		w.u16(0);
		w.u16(0);
		w.u16(0);
		w.u16(0);
		w.u8(255);
		w.zeros(3);
		w.str("indexed");
		patchU32WriterPart(w, layerStart, w.length - layerStart);

		// palette chunk: 4 entries — idx 0 = transparent (matches header's
		// transparent index = 0), idx 1 = red, idx 2 = green, idx 3 = blue
		const palStart = w.length;
		w.u32(0);
		w.u16(0x2019); // chunk type: palette
		w.u32(4); // total entries
		w.u32(0); // first index
		w.u32(3); // last index
		w.zeros(8); // reserved
		// per-entry: flags(2) r(1) g(1) b(1) a(1)
		w.u16(0);
		w.u8(0);
		w.u8(0);
		w.u8(0);
		w.u8(0); // idx 0
		w.u16(0);
		w.u8(255);
		w.u8(0);
		w.u8(0);
		w.u8(255); // idx 1
		w.u16(0);
		w.u8(0);
		w.u8(255);
		w.u8(0);
		w.u8(255); // idx 2
		w.u16(0);
		w.u8(0);
		w.u8(0);
		w.u8(255);
		w.u8(255); // idx 3
		patchU32WriterPart(w, palStart, w.length - palStart);

		// cel chunk: 1 byte per pixel
		const celStart = w.length;
		w.u32(0);
		w.u16(0x2005);
		w.u16(0);
		w.i16(0);
		w.i16(0);
		w.u8(255);
		w.u16(0); // cel type 0 = raw
		w.zeros(7);
		w.u16(2);
		w.u16(2);
		w.bytes(new Uint8Array([0, 1, 2, 3]));
		patchU32WriterPart(w, celStart, w.length - celStart);

		patchU32WriterPart(w, frameStart, w.length - frameStart);

		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { bitmap } = await parseAseprite(buffer, "indexed");
		expect(readPixel(bitmap, 0, 0)).toEqual([0, 0, 0, 0]); // transparent
		expect(readPixel(bitmap, 1, 0)).toEqual([255, 0, 0, 255]); // red
		expect(readPixel(bitmap, 0, 1)).toEqual([0, 255, 0, 255]); // green
		expect(readPixel(bitmap, 1, 1)).toEqual([0, 0, 255, 255]); // blue
	});

	it("surfaces a non-zero binary-encoded tag repeat count", async () => {
		const w = new Writer();
		writeHeader(w, { frames: 1, width: 2, height: 2 });
		await writeFrame(w, { duration: 100 }, ({ layer, rawCel, tags }) => {
			layer("layer0");
			rawCel({
				layer: 0,
				x: 0,
				y: 0,
				width: 2,
				height: 2,
				rgbaPixels: PATTERN_2X2,
			});
			tags([{ name: "once", from: 0, to: 0, direction: 0, repeat: 3 }]);
		});
		const buffer = w.toBuffer();
		patchU32(buffer, 0, buffer.byteLength);

		const { json } = await parseAseprite(buffer, "repeat3");
		expect(json.meta.frameTags).toEqual([
			{ name: "once", from: 0, to: 0, direction: "forward", repeat: 3 },
		]);
	});
});
