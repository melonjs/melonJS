import { describe, expect, it } from "vitest";
import { video } from "../src/index.js";
import { parseCompressedImage } from "../src/loader/parsers/compressed_textures/compressed_image.js";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";

/**
 * A compressed texture is made of blocks of 4x4 pixels, up to 12x12 with ASTC.
 * WebGPU refuses one that is not made of whole blocks: the loader has to say so,
 * for the next file of the list to be loaded, rather than give a texture that
 * fails when it is drawn.
 */

/** a KTX file: one level, blocks of 16 bytes */
const ktx = (format, blockW, blockH, width, height) => {
	const size = Math.ceil(width / blockW) * Math.ceil(height / blockH) * 16;
	const buffer = new ArrayBuffer(68 + size);
	new Uint8Array(buffer).set([
		0xab, 0x4b, 0x54, 0x58, 0x20, 0x31, 0x31, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
	]);
	const header = new DataView(buffer);
	[
		0x04030201,
		0,
		1,
		0,
		format,
		0x1908,
		width,
		height,
		0,
		0,
		1,
		1,
		0,
		size,
	].forEach((value, i) => {
		header.setUint32(12 + i * 4, value, true);
	});
	return buffer;
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`the size of a compressed texture on ${name}`, () => {
		const getApp = useGPUApp(backend, 64);

		it("one made of whole blocks is read, and drawn without an error", async (ctx) => {
			const { renderer } = getApp(ctx);
			for (const [format, w, h] of [
				[0x93b0, 4, 4],
				[0x93b8, 10, 5],
				[0x93bd, 12, 12],
			]) {
				if (!renderer.hasSupportedCompressedFormats(format)) {
					ctx.skip(`no ASTC on this ${name}`);
				}
				const image = parseCompressedImage(
					ktx(format, w, h, w * 3, h * 2),
					"ktx",
				);
				expect([image.width, image.height]).toEqual([w * 3, h * 2]);
				renderer.device?.pushErrorScope("validation");
				renderer.clear();
				renderer.drawImage(image, 0, 0);
				renderer.flush();
				if (renderer.device) {
					expect(await renderer.device.popErrorScope()).toBeNull();
				} else {
					expect(renderer.gl.getError()).toBe(0);
				}
			}
		});

		it("another is refused with WebGPU, and says why", (ctx) => {
			const { renderer } = getApp(ctx);
			if (!renderer.hasSupportedCompressedFormats(0x93b2)) {
				ctx.skip(`no ASTC on this ${name}`);
			}
			const read = () => {
				return parseCompressedImage(ktx(0x93b2, 5, 5, 16, 16), "ktx");
			};
			if (backend === video.WEBGPU) {
				expect(read).toThrow(/16x16, has to be a multiple of 5x5/);
			} else {
				expect(read().width).toBe(16);
			}
		});
	});
}
