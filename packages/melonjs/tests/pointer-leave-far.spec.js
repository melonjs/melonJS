import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, input, Renderable, video } from "../src/index.js";

/**
 * A region the pointer leaves in one move, to somewhere far from it.
 *
 * The broadphase names the regions under the pointer, and no others: a region
 * the pointer was over, or pressed, is walked as well until it lets the
 * pointer go, so that it is told so (`pointerleave`) and its press dropped,
 * however far the pointer went.
 */
describe("a region the pointer leaves for somewhere far", () => {
	let app;
	let region;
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
		input.releaseAllPointerEvents(region);
		app.world.removeChildNow(region);
		app.world.broadphase.clear();
	});

	/** a region from (100, 100) to (150, 150), filed in the broadphase */
	const place = () => {
		region = new Renderable(100, 100, 50, 50);
		region.anchorPoint.set(0, 0);
		region.isKinematic = false;
		app.world.addChild(region);
		app.world.broadphase.update(app.world);
	};

	/** a pointer event at a canvas coordinate */
	const send = (type, x, y, pointerId = 1) => {
		const canvas = app.renderer.getCanvas();
		const rect = canvas.getBoundingClientRect();
		canvas.dispatchEvent(
			new PointerEvent(type, {
				clientX: rect.left + (x * rect.width) / canvas.width,
				clientY: rect.top + (y * rect.height) / canvas.height,
				pointerId,
				width: 1,
				height: 1,
				isPrimary: pointerId === 1,
				bubbles: true,
			}),
		);
	};

	/** count the events a region is told of */
	const listen = (...types) => {
		const told = {};
		for (const type of types) {
			told[type] = 0;
			input.registerPointerEvent(type, region, () => {
				told[type]++;
			});
		}
		return told;
	};

	it("is told it was left, once", () => {
		place();
		const told = listen("pointerenter", "pointerleave");
		send("pointermove", 125, 125);
		send("pointermove", 700, 500);
		send("pointermove", 750, 550);
		expect(told).toEqual({ pointerenter: 1, pointerleave: 1 });
	});

	it("drops a press dragged off it, which a release back on it no longer ends", () => {
		place();
		const told = listen("pointerdown", "pointerup", "pointerleave");
		send("pointermove", 125, 125);
		send("pointerdown", 125, 125);
		send("pointermove", 700, 500);
		send("pointermove", 125, 125);
		send("pointerup", 125, 125);
		expect(told).toEqual({ pointerdown: 1, pointerup: 0, pointerleave: 1 });
	});

	it("is left only by the pointer that was over it", () => {
		place();
		const told = listen("pointerenter", "pointerleave");
		send("pointermove", 125, 125, 1);
		// another pointer, never over it, moves about far away
		send("pointermove", 600, 400, 2);
		send("pointermove", 700, 500, 2);
		expect(told.pointerleave).toBe(0);
		send("pointermove", 700, 500, 1);
		expect(told).toEqual({ pointerenter: 1, pointerleave: 1 });
	});
});
