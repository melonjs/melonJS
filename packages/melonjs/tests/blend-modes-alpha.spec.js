import { describe, expect, it } from "vitest";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

/**
 * The alpha a fixed-function blend mode leaves behind, on a TRANSPARENT
 * canvas, where the page shows through whatever alpha the game writes.
 *
 * An opaque canvas never shows alpha, so a mode can get it wrong unseen: one
 * factor pair served both colour and alpha, and `exclusion`'s colour factors
 * applied to alpha make an opaque sprite over an opaque backdrop write alpha
 * 0, a hole through to the page. Canvas composites it as source-over.
 */

const SIZE = 32;
const BACKDROP = "#2266dd";
const SOURCE = "#dd4422";

/** the pixel at (x, y), as [r, g, b, a] */
const pixel = (frame, x, y) => {
	const i = (y * frame.width + x) * 4;
	return Array.from(frame.data.slice(i, i + 4));
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`fixed-function blend modes on a transparent canvas, ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			transparent: true,
			failIfMajorPerformanceCaveat: false,
		});

		/** an opaque backdrop on the left half, then a mode's source across the middle */
		const draw = async (renderer, mode) => {
			renderer.backgroundColor.setColor(0, 0, 0, 0);
			renderer.clear();
			renderer.setBlendMode("normal");
			renderer.setColor(BACKDROP);
			renderer.fillRect(0, 0, SIZE / 2, SIZE);
			renderer.setBlendMode(mode);
			renderer.setColor(SOURCE);
			renderer.fillRect(SIZE / 4, 0, SIZE / 2, SIZE);
			renderer.setBlendMode("normal");
			return grabFrame(renderer);
		};

		it("exclusion over an opaque backdrop stays opaque", async (ctx) => {
			const renderer = getRenderer(ctx);
			const frame = await draw(renderer, "exclusion");
			// backdrop under the source, both opaque
			expect(pixel(frame, SIZE / 2 - 2, SIZE / 2)[3]).toBe(255);
		});

		it("exclusion over nothing shows the source, opaque", async (ctx) => {
			const renderer = getRenderer(ctx);
			const frame = await draw(renderer, "exclusion");
			// exclusion(s, 0) is s
			const [r, g, b, a] = pixel(frame, SIZE / 2 + 4, SIZE / 2);
			expect(a).toBe(255);
			expect([r, g, b]).toEqual([0xdd, 0x44, 0x22]);
		});

		it("multiply is exact over an opaque backdrop, and leaves nothing over none", async (ctx) => {
			// Pinned as documented, not as wished: over nothing, Canvas shows
			// the source, but the exact colour there needs a factor of
			// `dst + 1 - dst-alpha` that fixed-function blending cannot
			// express. Giving it source-over alpha would draw opaque black.
			const renderer = getRenderer(ctx);
			const frame = await draw(renderer, "multiply");
			// 0xdd * 0x22 / 255, 0x44 * 0x66 / 255, 0x22 * 0xdd / 255
			const [r, g, b, a] = pixel(frame, SIZE / 2 - 2, SIZE / 2);
			expect(a).toBe(255);
			expect(Math.abs(r - 29)).toBeLessThanOrEqual(1);
			expect(Math.abs(g - 27)).toBeLessThanOrEqual(1);
			expect(Math.abs(b - 29)).toBeLessThanOrEqual(1);
			expect(pixel(frame, SIZE / 2 + 4, SIZE / 2)).toEqual([0, 0, 0, 0]);
		});
	});
}
