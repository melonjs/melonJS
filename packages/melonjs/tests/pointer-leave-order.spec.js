import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, input, Renderable, video } from "../src/index.js";

/**
 * The pointer moving from one region straight onto another, next to it.
 *
 * The region left is told so before the region entered, as a browser does,
 * whichever of the two is drawn over the other: told after, it could undo
 * what the region entered did, as a tooltip one item slot sets when entered
 * and another clears when left.
 */
describe("a pointer going from one region to the next", () => {
	let app;
	let upper;
	let lower;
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
		for (const region of [upper, lower]) {
			input.releaseAllPointerEvents(region);
			app.world.removeChildNow(region);
		}
		app.world.broadphase.clear();
	});

	/**
	 * a region from (x, 100), 50 by 50, at a depth
	 * @param {number} x - its left edge
	 * @param {number} z - its depth: the higher one is drawn over the other
	 * @returns {Renderable} the region, in the world
	 */
	const region = (x, z) => {
		const r = new Renderable(x, 100, 50, 50);
		r.anchorPoint.set(0, 0);
		r.isKinematic = false;
		app.world.addChild(r, z);
		return r;
	};

	/** `upper`, drawn over `lower`, which sits to its right, both filed */
	const place = () => {
		upper = region(100, 2);
		lower = region(160, 1);
		app.world.broadphase.update(app.world);
	};

	/** a pointer move to a canvas coordinate */
	const move = (x, y) => {
		const canvas = app.renderer.getCanvas();
		const rect = canvas.getBoundingClientRect();
		canvas.dispatchEvent(
			new PointerEvent("pointermove", {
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

	/**
	 * write down, in order, each enter and leave both regions are told of
	 * @returns {string[]} what they were told
	 */
	const listen = () => {
		const told = [];
		for (const [name, r] of [
			["upper", upper],
			["lower", lower],
		]) {
			input.registerPointerEvent("pointerenter", r, () => {
				told.push(`enter ${name}`);
			});
			input.registerPointerEvent("pointerleave", r, () => {
				told.push(`leave ${name}`);
			});
		}
		return told;
	};

	it("leaves the region drawn over the other before entering that one", () => {
		place();
		const told = listen();
		move(125, 125);
		move(185, 125);
		expect(told).toEqual(["enter upper", "leave upper", "enter lower"]);
	});

	it("leaves the region drawn under the other before entering that one", () => {
		place();
		const told = listen();
		move(185, 125);
		move(125, 125);
		expect(told).toEqual(["enter lower", "leave lower", "enter upper"]);
	});

	it("keeps a tooltip one sets when entered and the other clears when left", () => {
		place();
		let tip = "hint";
		for (const [name, r] of [
			["upper", upper],
			["lower", lower],
		]) {
			input.registerPointerEvent("pointerenter", r, () => {
				tip = name;
			});
			input.registerPointerEvent("pointerleave", r, () => {
				tip = "hint";
			});
		}
		move(185, 125);
		expect(tip).toBe("lower");
		move(125, 125);
		expect(tip).toBe("upper");
		move(185, 125);
		expect(tip).toBe("lower");
	});

	it("enters the region moved onto, even when the one left returns false", () => {
		place();
		let left = 0;
		let entered = 0;
		// (a region holds the pointer once told it was entered)
		input.registerPointerEvent("pointerenter", upper, () => {});
		input.registerPointerEvent("pointerleave", upper, () => {
			left++;
			return false;
		});
		input.registerPointerEvent("pointerenter", lower, () => {
			entered++;
		});
		move(125, 125);
		move(185, 125);
		expect(left).toBe(1);
		expect(entered).toBe(1);
	});

	it("keeps a region moved since the broadphase saw it over the one it covers", () => {
		// `upper` is dragged onto `lower` faster than the broadphase follows
		// (a panel pulled across a button): not found where the pointer is,
		// it is still under it, drawn over `lower`, and takes the move first
		place();
		let entered = 0;
		input.registerPointerEvent("pointerenter", upper, () => {});
		input.registerPointerEvent("pointermove", upper, () => {
			return false;
		});
		input.registerPointerEvent("pointerenter", lower, () => {
			entered++;
		});
		move(125, 125);
		upper.pos.x = 160;
		move(185, 125);
		expect(upper.getBounds().contains(185, 125)).toBe(true);
		expect(entered).toBe(0);
	});
});
