/**
 * What a frame, and each target drawn into along the way, starts from, in
 * pixels, on the GPU backends. A clear belongs to the target it was asked
 * for, so drawing somewhere else first does not lose it. Each kind of target
 * is checked by itself in `rendertarget-clear.spec.js`.
 */
import { describe, expect, it, vi } from "vitest";
import {
	Camera2d,
	ColorMatrixEffect,
	Container,
	Rect,
	Renderable,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";
import { readPixel } from "./helpers/pixels.js";

const SIZE = 64;

class Block extends Renderable {
	constructor(x) {
		super(x, 24, 16, 16);
		this.anchorPoint.set(0, 0);
	}
	draw(renderer) {
		renderer.setColor("#ff0000");
		renderer.fillRect(this.pos.x, this.pos.y, 16, 16);
	}
}

for (const [name, backend] of GPU_BACKENDS) {
	describe(`the clear of a target (${name})`, () => {
		const getApp = useGPUApp(backend, SIZE);
		const red = (renderer) => {
			renderer.setColor("#ff0000");
			renderer.fillRect(0, 0, SIZE, SIZE);
		};

		it("a frame that draws nothing shows the background", async (ctx) => {
			const { renderer } = getApp(ctx);
			renderer.backgroundColor.setColor(0, 0, 255, 1);
			renderer.clear();
			red(renderer);
			expect(await readPixel(renderer, 32, 32)).toEqual([255, 0, 0, 255]);
			renderer.clear();
			expect(await readPixel(renderer, 32, 32)).toEqual([0, 0, 255, 255]);
		});

		it("a mask set before anything is drawn keeps the background around it", async (ctx) => {
			const { renderer } = getApp(ctx);
			renderer.backgroundColor.setColor(0, 0, 255, 1);
			renderer.clear();
			red(renderer);
			renderer.flush();
			renderer.clear();
			renderer.setMask(new Rect(0, 0, SIZE / 2, SIZE));
			red(renderer);
			renderer.clearMask();
			renderer.flush();
			const inside = readPixel(renderer, 16, 32);
			const outside = readPixel(renderer, 48, 32);
			expect(await inside).toEqual([255, 0, 0, 255]);
			expect(await outside).toEqual([0, 0, 255, 255]);
		});

		if (name === "WebGPU") {
			it("drops a frame that never got to its flush, and only that", (ctx) => {
				const { renderer } = getApp(ctx);
				renderer.flush();
				const dropped = vi.spyOn(renderer, "abandonFrame");
				renderer.clear();
				renderer.flush();
				renderer.clear();
				expect(dropped).not.toHaveBeenCalled();
				// nothing drawn yet, so no pass is open to tell it by
				renderer.clear();
				expect(dropped).toHaveBeenCalledTimes(1);
				renderer.flush();
				dropped.mockRestore();
			});

			it("a frame that stopped in the middle of a blend mode leaves nothing to the next", async (ctx) => {
				const { renderer } = getApp(ctx);
				renderer.backgroundColor.setColor(0, 0, 255, 1);
				renderer.clear();
				renderer.setBlendMode("difference");
				// waiting to be blended, then the game throws: no flush
				red(renderer);
				renderer.clear();
				expect(await readPixel(renderer, 32, 32)).toEqual([0, 0, 255, 255]);
				renderer.setBlendMode("normal");
			});
		}

		for (const kind of ["an effect chain", "an advanced blend mode"]) {
			it(`a camera with an effect starts afresh when what it draws first has ${kind}`, async (ctx) => {
				const app = getApp(ctx);
				const renderer = app.renderer;
				renderer.backgroundColor.setColor(0, 0, 255, 1);
				const camera = new Camera2d(0, 0, SIZE, SIZE);
				camera.addPostEffect(new ColorMatrixEffect(renderer));
				const world = new Container(0, 0, SIZE, SIZE);
				const block = new Block(4);
				if (kind === "an effect chain") {
					block.addPostEffect(new ColorMatrixEffect(renderer));
					block.addPostEffect(new ColorMatrixEffect(renderer));
				} else {
					block.blendMode = "difference";
				}
				world.addChild(block);
				block.inViewport = true;
				const frame = async (x) => {
					block.pos.x = x;
					renderer.clear();
					camera.draw(renderer, world);
					renderer.flush();
					return [
						await readPixel(renderer, 12, 32),
						await readPixel(renderer, 52, 32),
					];
				};
				const [left] = await frame(4);
				expect(left[0]).toBeGreaterThan(200);
				const [gone, right] = await frame(44);
				expect(right[0]).toBeGreaterThan(200);
				// where it was: the background, not the last frame
				expect(gone.slice(0, 3)).toEqual([0, 0, 255]);
				world.destroy();
				camera.destroy();
			});
		}
	});
}
