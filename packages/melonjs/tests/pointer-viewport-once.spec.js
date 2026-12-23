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
 *
 * It is hit where it is on the screen: compared with the camera's box in the
 * world, a press near the edge of a zoomed out or turned view was missed.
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

	it.each([
		["scrolled", { x: 700, y: 400 }],
		["zoomed out", { zoom: 0.5 }],
		["zoomed in", { zoom: 3 }],
		["offset", { offset: [90, -200] }],
		["turned", { roll: 0.8 }],
		["leaning back", { pitch: 0.8 }],
	])("answers all over the screen under a camera that is %s", (_name, view) => {
		const camera = app.viewport;
		camera.setBounds(0, 0, 4000, 4000);
		camera.moveTo(view.x ?? 0, view.y ?? 0);
		camera.zoom = view.zoom ?? 1;
		camera.offset.set(...(view.offset ?? [0, 0]));
		camera.roll = view.roll ?? 0;
		camera.pitch = view.pitch ?? 0;
		const at = [];
		input.registerPointerEvent("pointerdown", camera, (event) => {
			at.push([Math.round(event.gameScreenX), Math.round(event.gameScreenY)]);
		});
		const places = [
			[2, 2],
			[798, 2],
			[2, 598],
			[798, 598],
			[400, 300],
		];
		for (const [x, y] of places) {
			send("pointerdown", x, y);
			send("pointerup", x, y);
		}
		camera.zoom = 1;
		camera.reset(0, 0);
		expect(at).toEqual(places);
	});

	it("answers only where the camera is drawn on the screen", () => {
		const camera = app.viewport;
		camera.setViewport(100, 100, 300, 200);
		let told = 0;
		input.registerPointerEvent("pointerdown", camera, () => {
			told++;
		});
		send("pointerdown", 120, 280);
		send("pointerup", 120, 280);
		expect(told).toBe(1);
		send("pointerdown", 50, 50);
		send("pointerup", 50, 50);
		send("pointerdown", 420, 150);
		send("pointerup", 420, 150);
		camera.setViewport(0, 0, 800, 600);
		expect(told).toBe(1);
	});
});
