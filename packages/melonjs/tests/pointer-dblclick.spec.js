import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	Draggable,
	input,
	Renderable,
	video,
} from "../src/index.js";

/**
 * "dblclick": two quick clicks on the same region, by any pointer. Browsers
 * send one for the mouse only, so the engine makes it from the presses.
 */
describe('the "dblclick" pointer event', () => {
	let app;
	const regions = [];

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
		for (const region of regions.splice(0)) {
			input.releaseAllPointerEvents(region);
			app.world.removeChildNow(region);
		}
	});

	const add = (region) => {
		region.anchorPoint.set(0, 0);
		region.isKinematic = false;
		regions.push(app.world.addChild(region));
		app.world.update(16);
		return region;
	};

	const box = (x, y, size = 100) => {
		return add(new Renderable(x, y, size, size));
	};

	/** how many double clicks a region gets */
	const count = (region, answer) => {
		const seen = { times: 0 };
		input.registerPointerEvent("dblclick", region, (pointer) => {
			seen.times++;
			seen.at = [Math.round(pointer.gameX), Math.round(pointer.gameY)];
			return answer;
		});
		return seen;
	};

	// the clock of the events, moved by hand
	let now = 10000;
	const send = (type, x, y, { id = 1, button = 0, kind = "mouse" } = {}) => {
		app.world.update(16);
		const canvas = app.renderer.getCanvas();
		const rect = canvas.getBoundingClientRect();
		const event = new PointerEvent(type, {
			clientX: rect.left + (x * rect.width) / canvas.width,
			clientY: rect.top + (y * rect.height) / canvas.height,
			button,
			pointerId: id,
			pointerType: kind,
			width: 1,
			height: 1,
			isPrimary: true,
			bubbles: true,
		});
		Object.defineProperty(event, "timeStamp", { value: now });
		canvas.dispatchEvent(event);
	};
	const click = (x, y, options) => {
		send("pointerdown", x, y, options);
		now += 40;
		send("pointerup", x, y, options);
		now += 100;
	};

	it("comes with the second of two quick clicks, and not with a third", () => {
		const seen = count(box(100, 100));
		click(150, 160);
		expect(seen.times).toBe(0);
		click(151, 161);
		expect(seen.times).toBe(1);
		expect(seen.at).toEqual([151, 161]);
		click(150, 160);
		expect(seen.times).toBe(1);
		click(150, 160);
		expect(seen.times).toBe(2);
	});

	it("comes from two taps: each has a pointer of its own", () => {
		const seen = count(box(100, 100));
		click(150, 150, { id: 7, kind: "touch" });
		click(158, 155, { id: 8, kind: "touch" });
		expect(seen.times).toBe(1);
	});

	/** pixels of the page, in those of the canvas, which may be shown smaller */
	const toCanvas = (distance) => {
		const canvas = app.renderer.getCanvas();
		return (distance * canvas.width) / canvas.getBoundingClientRect().width;
	};

	it("lets two taps be further apart than two clicks: a finger is not precise", () => {
		const seen = count(box(100, 100, 400));
		const clickTwice = (distance, kind) => {
			now += 600;
			seen.times = 0;
			click(150, 150, { id: 7, kind });
			click(150 + toCanvas(distance), 150, { id: 8, kind });
			return seen.times;
		};
		expect(clickTwice(15, "mouse")).toBe(1);
		expect(clickTwice(35, "mouse")).toBe(0);
		expect(clickTwice(35, "touch")).toBe(1);
		expect(clickTwice(60, "touch")).toBe(0);
	});

	it("does not take a short drag of a finger for a tap", () => {
		const seen = count(box(100, 100, 400));
		const touch = { id: 7, kind: "touch" };
		click(150, 150, touch);
		send("pointerdown", 150, 150, touch);
		now += 40;
		send("pointerup", 150 + toCanvas(35), 150, touch);
		expect(seen.times).toBe(0);
	});

	it("does not come from two slow clicks, nor from two apart", () => {
		const seen = count(box(100, 100));
		click(150, 150);
		now += 600;
		click(150, 150);
		expect(seen.times).toBe(0);
		now += 600;
		click(110, 110);
		click(190, 190);
		expect(seen.times).toBe(0);
	});

	it("leaves as much time as it is told to", () => {
		expect(input.doubleClickTime).toBe(500);
		const seen = count(box(100, 100));
		try {
			input.setDoubleClickTime(1000);
			expect(input.doubleClickTime).toBe(1000);
			click(150, 150);
			now += 600;
			click(150, 150);
			expect(seen.times).toBe(1);
			input.setDoubleClickTime(120);
			click(150, 150);
			click(150, 150);
			expect(seen.times).toBe(1);
		} finally {
			input.setDoubleClickTime(500);
		}
	});

	it("does not come from clicks on two regions", () => {
		const left = count(box(100, 100, 50));
		const right = count(box(150, 100, 50));
		click(148, 120);
		click(152, 120);
		expect([left.times, right.times]).toEqual([0, 0]);
	});

	it("does not come from the other buttons", () => {
		const seen = count(box(100, 100));
		click(150, 150, { button: 2 });
		click(150, 150, { button: 2 });
		expect(seen.times).toBe(0);
	});

	it("does not come from a drag, and comes on a draggable left in place", () => {
		const token = add(new Draggable(100, 100, 100, 100));
		const seen = count(token);
		click(150, 150);
		send("pointerdown", 150, 150);
		send("pointermove", 250, 150);
		send("pointerup", 250, 150);
		expect(seen.times).toBe(0);
		click(250, 150);
		click(250, 150);
		expect(seen.times).toBe(1);
		expect(token.dragging).toBe(false);
	});

	it("goes to the top region, then down until one returns false", () => {
		const low = count(box(100, 100));
		const middle = count(box(100, 100), false);
		const top = count(box(100, 100));
		click(150, 150);
		click(150, 150);
		expect([top.times, middle.times, low.times]).toEqual([1, 1, 0]);
	});

	it("comes after the press and the release", () => {
		const region = box(100, 100);
		const order = [];
		for (const type of ["pointerdown", "pointerup", "dblclick"]) {
			input.registerPointerEvent(type, region, () => {
				order.push(type);
			});
		}
		click(150, 150);
		click(150, 150);
		expect(order).toEqual([
			"pointerdown",
			"pointerup",
			"pointerdown",
			"pointerup",
			"dblclick",
		]);
	});

	it("is released as the other events are", () => {
		const region = box(100, 100);
		const seen = count(region);
		input.releasePointerEvent("dblclick", region);
		click(150, 150);
		click(150, 150);
		const again = count(region);
		input.releaseAllPointerEvents(region);
		click(150, 150);
		click(150, 150);
		expect([seen.times, again.times]).toEqual([0, 0]);
	});

	it('still refuses a name that is not one of them, such as "click"', () => {
		expect(() => {
			input.registerPointerEvent("click", box(100, 100), () => {});
		}).toThrow("invalid event type");
	});
});
