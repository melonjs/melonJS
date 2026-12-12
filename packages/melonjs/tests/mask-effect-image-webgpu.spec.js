/**
 * The `MaskEffect` drawing checks (#1399) on WebGPU, in a spec file of its
 * own: an application with a GPU device takes the place of the one before
 * it, which the Canvas and WebGL checks of `mask-effect-image.spec.js` use.
 *
 * Skipped, visibly, where the browser has no WebGPU adapter.
 */
import { describe, expect, it } from "vitest";
import { Camera2d, video } from "../src/index.js";
import { useGPUBackend } from "./helpers/backends.js";
import {
	at,
	discWithHole,
	drawingChecks,
	drawOverWhite,
	SIZE,
} from "./helpers/mask-effect-checks.js";

describe("MaskEffect: image and sprite shapes, on WebGPU", () => {
	const getRenderer = useGPUBackend(video.WEBGPU, SIZE);

	drawingChecks(getRenderer);

	it("destroy frees the copy of the image uploaded to the GPU", async (ctx) => {
		const renderer = getRenderer(ctx);
		const effect = at(new Camera2d(0, 0, SIZE, SIZE), 0.5, {
			shape: discWithHole(),
		});
		await drawOverWhite(renderer, effect);
		const canvas = effect._cover.canvas;
		expect(renderer.cache.has(canvas)).toBe(true);
		effect.destroy();
		expect(renderer.cache.has(canvas)).toBe(false);
	});
});
