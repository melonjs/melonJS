import { afterEach, describe, expect, it } from "vitest";
import {
	Camera2d,
	Color,
	ColorLayer,
	ColorMatrixEffect,
	Stage,
	state,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";
import { readPixel } from "./helpers/pixels.js";

/**
 * Clearing with a half transparent color. The frame holds its colors
 * multiplied by their alpha, and a clear is not blended: written as it is,
 * half transparent blue came out as bright as an opaque one, twice what the
 * Canvas renderer shows.
 */
describe.each(GPU_BACKENDS)(
	"a clear with a half transparent color, on %s",
	(name, backend) => {
		const getApp = useGPUApp(backend, 32, {
			transparent: true,
			failIfMajorPerformanceCaveat: false,
		});
		// as the frame holds them
		const HALF_BLUE = [0, 0, 128, 128];
		const halfBlue = () => {
			return new Color(0, 0, 255, 0.5);
		};
		const close = (pixel, expected) => {
			for (let i = 0; i < 4; i++) {
				expect(
					Math.abs(pixel[i] - expected[i]),
					`${String(pixel)} for ${String(expected)}`,
				).toBeLessThanOrEqual(1);
			}
		};

		afterEach((ctx) => {
			const app = getApp(ctx);
			app.renderer.backgroundColor.setColor(0, 0, 0, 0);
			app.viewport?.clearPostEffects();
		});

		it("the start of a frame", async (ctx) => {
			const { renderer } = getApp(ctx);
			renderer.backgroundColor.copy(halfBlue());
			renderer.clear();
			close(await readPixel(renderer, 16, 16), HALF_BLUE);
			// the color itself is left alone
			expect(renderer.backgroundColor.b).toBe(255);
			expect(renderer.backgroundColor.alpha).toBe(0.5);
		});

		it("clearColor(), with a Color and with a CSS color", async (ctx) => {
			const { renderer } = getApp(ctx);
			for (const color of [halfBlue(), "rgba(0, 0, 255, 0.5)"]) {
				renderer.clear();
				renderer.clearColor(color);
				close(await readPixel(renderer, 16, 16), HALF_BLUE);
			}
		});

		it("clearColor() told to be opaque keeps the color whole", async (ctx) => {
			const { renderer } = getApp(ctx);
			renderer.clear();
			renderer.clearColor(halfBlue(), true);
			close(await readPixel(renderer, 16, 16), [0, 0, 255, 255]);
		});

		it("CONTROL: an opaque color is written as it is", async (ctx) => {
			const { renderer } = getApp(ctx);
			renderer.backgroundColor.setColor(200, 100, 50, 1);
			renderer.clear();
			close(await readPixel(renderer, 16, 16), [200, 100, 50, 255]);
		});

		it("a camera with an effect starts from the same color", async (ctx) => {
			const app = getApp(ctx);
			// a stage of its own for each application
			const id = state.USER + 92 + backend;
			state.set(id, new Stage({ cameraClass: Camera2d }));
			state.change(id, true);
			app.pause();
			app.renderer.backgroundColor.copy(halfBlue());
			const frame = () => {
				app.repaint();
				app.draw();
				return readPixel(app.renderer, 16, 16);
			};
			const plain = await frame();
			close(plain, HALF_BLUE);
			// one that changes nothing
			app.viewport.addPostEffect(new ColorMatrixEffect(app.renderer));
			close(await frame(), plain);
		});

		it("a camera with an effect and nothing left to draw shows its background, not the last frame", async (ctx) => {
			const app = getApp(ctx);
			const id = state.USER + 95 + backend;
			state.set(id, new Stage({ cameraClass: Camera2d }));
			state.change(id, true);
			app.pause();
			app.viewport.addPostEffect(new ColorMatrixEffect(app.renderer));
			const layer = new ColorLayer("cover", "#00ff00");
			app.world.addChild(layer);
			const frame = () => {
				app.world.update(16);
				app.repaint();
				app.draw();
				return readPixel(app.renderer, 16, 16);
			};
			app.renderer.backgroundColor.setColor(255, 0, 0, 1);
			close(await frame(), [0, 255, 0, 255]);
			app.world.removeChildNow(layer);
			close(await frame(), [255, 0, 0, 255]);
		});
	},
);
