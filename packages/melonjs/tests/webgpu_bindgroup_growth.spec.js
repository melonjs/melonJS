import { describe, expect, it } from "vitest";
import { video } from "../src/index.js";
import { useGPUBackend } from "./helpers/backends.js";

/**
 * The WebGPU quad batcher caches the bind group it composes for a set of
 * texture views, so a steady scene re-uses them instead of making new ones.
 *
 * A shared canvas re-baked in a frame that already drew it (two different
 * gradients filled in one frame share one bake canvas, and so can text) gets
 * a fresh texture, and so a fresh view, every frame. Each was a new key, and
 * the cache only emptied on a stage reset: one more bind group every frame,
 * each holding a view of a texture already destroyed.
 *
 * Needs a WebGPU adapter: headless Chromium has none, and this skips there.
 */
describe("WebGPU quad batcher: composed bind groups across frames", () => {
	const getRenderer = useGPUBackend(video.WEBGPU, 64, {
		failIfMajorPerformanceCaveat: false,
	});

	it("REGRESSION: two gradients a frame do not add a bind group every frame", (ctx) => {
		const renderer = getRenderer(ctx);
		const quad = renderer.batchers.get("quad");
		const across = renderer.createLinearGradient(0, 0, 64, 0);
		across.addColorStop(0, "#ff0000");
		across.addColorStop(1, "#0000ff");
		const down = renderer.createLinearGradient(0, 0, 0, 64);
		down.addColorStop(0, "#00ff00");
		down.addColorStop(1, "#ffff00");
		const frame = () => {
			renderer.clear();
			renderer.setColor(across);
			renderer.fillRect(0, 0, 32, 64);
			renderer.setColor(down);
			renderer.fillRect(32, 0, 32, 64);
			renderer.flush();
		};

		for (let i = 0; i < 10; i++) {
			frame();
		}
		const settled = quad.composedGroups.size;
		expect(settled).toBeGreaterThan(0);
		for (let i = 0; i < 50; i++) {
			frame();
		}
		expect(quad.composedGroups.size).toBeLessThanOrEqual(settled);
	});
});
