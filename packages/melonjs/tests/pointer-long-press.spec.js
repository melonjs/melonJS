import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, input, Renderable, video } from "../src/index.js";

/**
 * A finger held on the game is a long press for the browser: it selected the
 * canvas, or opened a menu to copy or save it, in the middle of a drag.
 */
describe("a finger held on the canvas", () => {
	let app;
	let canvas;
	const regions = [];

	beforeAll(async () => {
		boot();
		app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
		canvas = app.renderer.getCanvas();
		// the listeners are set with the first region
		box(-500, -500);
	});

	afterAll(() => {
		app?.destroy();
	});

	afterEach(() => {
		for (const region of regions.splice(0)) {
			input.releaseAllPointerEvents(region);
			app.world.removeChildNow(region);
		}
	});

	const box = (x, y, answer) => {
		const region = new Renderable(x, y, 100, 100);
		region.anchorPoint.set(0, 0);
		region.isKinematic = false;
		regions.push(app.world.addChild(region));
		input.registerPointerEvent("pointerdown", region, () => {
			return answer;
		});
		app.world.update(16);
		return region;
	};

	/** a finger goes down: the browser sends both events, in this order */
	const touch = (x, y, pointerType = "touch") => {
		const rect = canvas.getBoundingClientRect();
		canvas.dispatchEvent(
			new PointerEvent("pointerdown", {
				clientX: rect.left + (x * rect.width) / canvas.width,
				clientY: rect.top + (y * rect.height) / canvas.height,
				pointerId: 5,
				pointerType,
				isPrimary: true,
				bubbles: true,
				cancelable: true,
			}),
		);
		const start = new Event("touchstart", { bubbles: true, cancelable: true });
		canvas.dispatchEvent(start);
		return start.defaultPrevented;
	};

	it("does not select the canvas", () => {
		expect(getComputedStyle(canvas).userSelect).toBe("none");
	});

	it("is the game's alone when an object takes the press", () => {
		box(100, 100, false);
		expect(touch(150, 150)).toBe(true);
	});

	it("is left to the browser when nothing takes it", () => {
		box(100, 100, undefined);
		expect(touch(150, 150)).toBe(false);
		expect(touch(500, 500)).toBe(false);
	});

	it("opens no menu, which the right button of a mouse still does", () => {
		const menu = (pointerType) => {
			const event = new PointerEvent("contextmenu", {
				pointerType,
				bubbles: true,
				cancelable: true,
			});
			canvas.dispatchEvent(event);
			return event.defaultPrevented;
		};
		expect(menu("touch")).toBe(true);
		expect(menu("mouse")).toBe(false);
	});
});
