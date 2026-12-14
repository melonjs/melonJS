import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, input, video } from "../src/index.js";

/**
 * A handler on the viewport is told of each pointer event once.
 *
 * The viewport is walked after everything under the pointer, every time. A
 * region that holds the pointer and is not under it any more is walked too,
 * to be told it was left: the viewport holds the pointer from the first move
 * on and is never found by the broadphase, so it was walked twice, and its
 * handlers told of every move twice.
 */
describe("a pointer handler on the viewport", () => {
	let app;
	beforeAll(async () => {
		boot();
		app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
	});
	afterAll(() => {
		app?.destroy();
	});
	afterEach(() => {
		input.releaseAllPointerEvents(app.viewport);
	});

	/** a pointer event at a canvas coordinate */
	const send = (type, x, y) => {
		const canvas = app.renderer.getCanvas();
		const rect = canvas.getBoundingClientRect();
		canvas.dispatchEvent(
			new PointerEvent(type, {
				clientX: rect.left + (x * rect.width) / canvas.width,
				clientY: rect.top + (y * rect.height) / canvas.height,
				pointerId: 1,
				width: 1,
				height: 1,
				isPrimary: true,
				bubbles: true,
			}),
		);
	};

	it("is told of each move, press and release once", () => {
		const told = { pointermove: 0, pointerdown: 0, pointerup: 0 };
		for (const type of Object.keys(told)) {
			input.registerPointerEvent(type, app.viewport, () => {
				told[type]++;
			});
		}
		send("pointermove", 100, 100);
		send("pointermove", 200, 150);
		send("pointermove", 300, 200);
		send("pointerdown", 300, 200);
		send("pointerup", 300, 200);
		expect(told).toEqual({ pointermove: 3, pointerdown: 1, pointerup: 1 });
	});
});
