import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Application, boot, Renderable, state, video } from "../src/index.js";

/**
 * `transparent: true` on the Canvas renderer: the page shows through what the
 * game leaves empty, and each frame takes the place of the last one.
 *
 * The background's alpha is 0 then, and a clear with it was skipped: the
 * canvas kept the black it is given when the renderer resets, and every frame
 * was painted over the ones before, so what moved left a trail.
 */
describe("the Canvas renderer with `transparent: true`", () => {
	const SIZE = 10;
	const CLEAR = [0, 0, 0, 0];
	const HALF_RED = [255, 0, 0, 128];
	let app;
	let box;

	/** a half transparent red square, drawn at its position */
	class Box extends Renderable {
		constructor() {
			super(0, 0, SIZE, SIZE);
			this.anchorPoint.set(0, 0);
		}

		draw(renderer) {
			renderer.setColor("rgba(255, 0, 0, 0.5)");
			renderer.fillRect(this.pos.x, this.pos.y, SIZE, SIZE);
		}
	}

	const start = async (transparent) => {
		app = new Application(64, 32, {
			parent: "screen",
			renderer: video.CANVAS,
			transparent,
			consoleHeader: false,
		});
		await app.init();
		state.change(state.DEFAULT, true);
		box = new Box();
		app.world.addChild(box);
		// the frames are the test's own from here
		app.pause();
	};

	/** run one frame with the box at x */
	const frame = (x) => {
		box.pos.x = x;
		expect(app.step()).toBe(true);
	};

	/** the pixel in the middle of a box standing at x */
	const pixel = (x) => {
		return Array.from(
			app.renderer.getContext().getImageData(x + SIZE / 2, SIZE / 2, 1, 1).data,
		);
	};

	beforeAll(() => {
		boot();
	});

	afterEach(() => {
		app?.destroy();
		app = undefined;
	});

	describe("on", () => {
		beforeEach(async () => {
			await start(true);
		});

		it("the page shows through where nothing is drawn", () => {
			frame(0);
			expect(pixel(40)).toEqual(CLEAR);
		});

		it("what moved is gone from where it was", () => {
			frame(0);
			expect(pixel(0)).toEqual(HALF_RED);
			frame(20);
			expect(pixel(0)).toEqual(CLEAR);
			expect(pixel(20)).toEqual(HALF_RED);
		});

		it("what stays does not get more opaque frame after frame", () => {
			for (let i = 0; i < 5; i++) {
				frame(0);
			}
			expect(pixel(0)).toEqual(HALF_RED);
		});

		it("a reset, as on a stage change, leaves it empty, not black", () => {
			frame(0);
			app.renderer.reset();
			expect(pixel(0)).toEqual(CLEAR);
			expect(pixel(40)).toEqual(CLEAR);
		});

		it("a background that is half transparent does not add up", () => {
			app.renderer.backgroundColor.setColor(0, 0, 255, 0.5);
			for (let i = 0; i < 5; i++) {
				frame(0);
			}
			expect(pixel(40)).toEqual([0, 0, 255, 128]);
		});
	});

	it("CONTROL: off, the background is opaque black and nothing trails", async () => {
		await start(false);
		frame(0);
		frame(20);
		expect(pixel(0)).toEqual([0, 0, 0, 255]);
		expect(pixel(20)).toEqual([128, 0, 0, 255]);
		app.renderer.reset();
		expect(pixel(20)).toEqual([0, 0, 0, 255]);
	});
});
