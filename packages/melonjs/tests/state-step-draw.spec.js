import { afterEach, describe, expect, it } from "vitest";
import { Renderable, state } from "../src/index.js";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";
import { readPixel } from "./helpers/pixels.js";

/**
 * A frame of `state.step()` is drawn on the GPU backends as on Canvas: the
 * draw is made before `step()` returns, showing the world as the frame left
 * it. WebGL reads it back there and then; WebGPU, which reads back only
 * asynchronously, once the GPU has done it.
 */

/** a red square that moves 20 px right on each update */
class Mover extends Renderable {
	constructor() {
		super(0, 100, 20, 20);
		this.anchorPoint.set(0, 0);
		this.alwaysUpdate = true;
	}

	update() {
		this.pos.x += 20;
		return true;
	}

	draw(renderer) {
		renderer.setColor("#ff0000");
		renderer.fillRect(this.pos.x, this.pos.y, 20, 20);
	}
}

describe.each(GPU_BACKENDS)("a stepped frame on %s", (_name, backend) => {
	const getApp = useGPUApp(backend, 128);
	let mover = null;

	afterEach(() => {
		if (mover?.ancestor) {
			mover.ancestor.removeChildNow(mover);
		}
		mover = null;
		state.resume();
	});

	it("is drawn where the frame left the world", async (ctx) => {
		const app = getApp(ctx);
		mover = new Mover();
		app.world.addChild(mover);
		state.pause();
		expect(state.step(3)).toBe(true);
		// three frames: the square at x 60
		expect(await readPixel(app.renderer, 70, 110)).toEqual([255, 0, 0, 255]);
		expect(await readPixel(app.renderer, 50, 110)).not.toEqual([
			255, 0, 0, 255,
		]);
		expect(await readPixel(app.renderer, 90, 110)).not.toEqual([
			255, 0, 0, 255,
		]);
	});
});
