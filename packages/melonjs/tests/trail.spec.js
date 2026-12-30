import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	Color,
	Renderable,
	Trail,
	Trail3d,
	video,
} from "../src/index.js";

// `removeChild` is deferred to after the update
const nextFrame = () => {
	return new Promise((resolve) => {
		setTimeout(resolve, 20);
	});
};

describe("Trail", () => {
	describe("constructor defaults", () => {
		it("creates a trail with default options", () => {
			const trail = new Trail();
			expect(trail.maxPoints).toBe(20);
			expect(trail.lifetime).toBe(500);
			expect(trail.minDistance).toBe(4);
			expect(trail.width).toBe(10);
			expect(trail.target).toBeNull();
			expect(trail.widthCurve).toEqual([1, 0]);
			trail.destroy();
		});

		it("accepts custom options", () => {
			const trail = new Trail({
				length: 50,
				lifetime: 1000,
				minDistance: 10,
				width: 30,
				widthCurve: [1, 0.5, 0],
				opacity: 0.5,
			});
			expect(trail.maxPoints).toBe(50);
			expect(trail.lifetime).toBe(1000);
			expect(trail.minDistance).toBe(10);
			expect(trail.width).toBe(30);
			expect(trail.widthCurve).toEqual([1, 0.5, 0]);
			expect(trail.getOpacity()).toBeCloseTo(0.5, 5);
			trail.destroy();
		});
	});

	describe("gradient construction", () => {
		it("builds default white-to-transparent gradient with no color options", () => {
			const trail = new Trail();
			const out = new Color();
			trail._gradient.getColorAt(0, out);
			expect(out.r).toBe(255);
			expect(out.g).toBe(255);
			expect(out.b).toBe(255);
			expect(out.alpha).toBe(1);
			trail._gradient.getColorAt(1, out);
			expect(out.alpha).toBeCloseTo(0, 1);
			trail.destroy();
		});

		it("builds gradient from a single color string", () => {
			const trail = new Trail({ color: "#ff0000" });
			const out = new Color();
			trail._gradient.getColorAt(0, out);
			expect(out.r).toBe(255);
			expect(out.alpha).toBe(1);
			trail._gradient.getColorAt(1, out);
			expect(out.r).toBe(255);
			expect(out.alpha).toBeCloseTo(0, 1);
			trail.destroy();
		});

		it("builds gradient from gradient array", () => {
			const trail = new Trail({
				gradient: ["#ff0000", "#00ff00", "#0000ff"],
			});
			const out = new Color();
			trail._gradient.getColorAt(0, out);
			expect(out.r).toBe(255);
			trail._gradient.getColorAt(0.5, out);
			expect(out.g).toBe(255);
			trail._gradient.getColorAt(1, out);
			expect(out.b).toBe(255);
			trail.destroy();
		});

		it("gradient overrides color when both provided", () => {
			const trail = new Trail({
				color: "#ff0000",
				gradient: ["#00ff00", "#0000ff"],
			});
			const out = new Color();
			trail._gradient.getColorAt(0, out);
			expect(out.g).toBe(255);
			trail.destroy();
		});

		it("supports positioned stops", () => {
			const trail = new Trail({
				gradient: [
					{ pos: 0, color: "#ff0000" },
					{ pos: 0.3, color: "#00ff00" },
					{ pos: 1, color: "#0000ff" },
				],
			});
			const out = new Color();
			trail._gradient.getColorAt(0.3, out);
			expect(out.g).toBe(255);
			trail.destroy();
		});
	});

	describe("addPoint", () => {
		it("adds a point to the trail", () => {
			const trail = new Trail();
			trail.addPoint(10, 20);
			expect(trail._points.length).toBe(1);
			expect(trail._points[0].x).toBe(10);
			expect(trail._points[0].y).toBe(20);
			expect(trail._points[0].age).toBe(0);
			trail.destroy();
		});

		it("skips points closer than minDistance", () => {
			const trail = new Trail({ minDistance: 10 });
			trail.addPoint(0, 0);
			trail.addPoint(3, 3); // distance ~4.24, less than 10
			expect(trail._points.length).toBe(1);
			trail.destroy();
		});

		it("adds points farther than minDistance", () => {
			const trail = new Trail({ minDistance: 5 });
			trail.addPoint(0, 0);
			trail.addPoint(10, 0); // distance 10 > 5
			expect(trail._points.length).toBe(2);
			trail.destroy();
		});

		it("trims oldest points when exceeding maxPoints", () => {
			const trail = new Trail({ length: 3, minDistance: 0 });
			trail.addPoint(0, 0);
			trail.addPoint(10, 0);
			trail.addPoint(20, 0);
			trail.addPoint(30, 0); // should trim first point
			expect(trail._points.length).toBe(3);
			expect(trail._points[0].x).toBe(10);
			expect(trail._points[2].x).toBe(30);
			trail.destroy();
		});
	});

	describe("update", () => {
		it("ages points by dt", () => {
			const trail = new Trail({ minDistance: 0 });
			trail.addPoint(0, 0);
			trail.addPoint(10, 0);
			trail.update(100);
			expect(trail._points[0].age).toBe(100);
			expect(trail._points[1].age).toBe(100);
			trail.destroy();
		});

		it("removes points that exceed lifetime", () => {
			const trail = new Trail({ lifetime: 200, minDistance: 0 });
			trail.addPoint(0, 0);
			trail.addPoint(10, 0);
			trail._points[0].age = 150;
			trail.update(100); // point 0 age becomes 250 >= 200
			expect(trail._points.length).toBe(1);
			expect(trail._points[0].x).toBe(10);
			trail.destroy();
		});

		it("adds point from target on update", () => {
			const target = { x: 50, y: 60 };
			const trail = new Trail({ target });
			trail.update(16);
			expect(trail._points.length).toBe(1);
			expect(trail._points[0].x).toBe(50);
			expect(trail._points[0].y).toBe(60);
			trail.destroy();
		});

		it("reads target.pos when target has a pos property", () => {
			const target = { pos: { x: 100, y: 200 } };
			const trail = new Trail({ target });
			trail.update(16);
			expect(trail._points[0].x).toBe(100);
			expect(trail._points[0].y).toBe(200);
			trail.destroy();
		});

		it("sets isDirty and inViewport when points >= 2", () => {
			const trail = new Trail({ minDistance: 0 });
			trail.addPoint(0, 0);
			trail.addPoint(10, 0);
			trail.update(16);
			expect(trail.isDirty).toBe(true);
			expect(trail.inViewport).toBe(true);
			trail.destroy();
		});

		it("clears isDirty and inViewport when points < 2", () => {
			const trail = new Trail({ minDistance: 0 });
			trail.addPoint(0, 0);
			trail.update(16);
			expect(trail.inViewport).toBe(false);
			trail.destroy();
		});
	});

	describe("clear", () => {
		it("removes all points", () => {
			const trail = new Trail({ minDistance: 0 });
			trail.addPoint(0, 0);
			trail.addPoint(10, 0);
			trail.addPoint(20, 0);
			trail.clear();
			expect(trail._points.length).toBe(0);
			trail.destroy();
		});
	});

	describe("destroy", () => {
		it("clears points and nullifies target", () => {
			const target = { x: 0, y: 0 };
			const trail = new Trail({ target });
			trail.addPoint(0, 0);
			trail.destroy();
			expect(trail._points.length).toBe(0);
			expect(trail.target).toBeNull();
		});
	});
});

describe.each([
	{
		name: "Trail",
		make: (settings) => {
			return new Trail(settings);
		},
	},
	{
		name: "Trail3d",
		make: (settings) => {
			return new Trail3d(0, 0, settings);
		},
	},
])("$name autoDestroyOnComplete", ({ make }) => {
	let app;

	beforeAll(async () => {
		boot();
		app = new Application(64, 64, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	afterAll(() => {
		app.destroy();
	});

	const add = (settings) => {
		return app.world.addChild(
			make({ lifetime: 100, minDistance: 0, ...settings }),
		);
	};

	it("removes the trail once its last point has faded, not before", async () => {
		// the game runs too: a life so long that its frames do not count
		const trail = add({ autoDestroyOnComplete: true, lifetime: 100000 });
		// nothing to fade yet
		trail.update(500000);
		trail.addPoint(0, 0);
		trail.update(60000);
		trail.addPoint(10, 0);
		trail.update(60000);
		await nextFrame();
		expect(app.world.hasChild(trail)).toBe(true);
		trail.update(60000);
		await nextFrame();
		expect(app.world.hasChild(trail)).toBe(false);
	});

	it("keeps one that follows a target, which may move again", async () => {
		const target = { x: 5, y: 5 };
		const trail = add({ autoDestroyOnComplete: true, target });
		trail.update(500);
		await nextFrame();
		expect(app.world.hasChild(trail)).toBe(true);
		trail.target = null;
		trail.addPoint(20, 5);
		trail.update(500);
		await nextFrame();
		expect(app.world.hasChild(trail)).toBe(false);
	});

	it("lets go of a target removed from the game, and fades", async () => {
		const target = app.world.addChild(new Renderable(5, 5, 10, 10));
		const trail = add({
			autoDestroyOnComplete: true,
			target,
			lifetime: 100000,
		});
		trail.update(1);
		target.pos.x = 50;
		trail.update(1);
		app.world.removeChildNow(target);
		trail.update(1);
		// no point is laid where there is no target
		expect(
			trail._points.map((p) => {
				return p.x;
			}),
		).toEqual([5, 50]);
		expect(trail.target).toBeNull();
		trail.update(100000);
		await nextFrame();
		expect(app.world.hasChild(trail)).toBe(false);
	});

	it("is removed too when its target goes just as the last point fades", async () => {
		// a target that stands still: its trail is empty for one frame each
		// time its only point fades
		const target = app.world.addChild(new Renderable(5, 5, 10, 10));
		const trail = add({ autoDestroyOnComplete: true, target, lifetime: 500 });
		trail.update(500);
		// (no wait here: the running game would lay the next point)
		expect(trail._points).toHaveLength(0);
		app.world.removeChildNow(target);
		trail.update(1);
		await nextFrame();
		expect(app.world.hasChild(trail)).toBe(false);
	});

	it("stays while it was never fed, or was cleared", async () => {
		const trail = add({ autoDestroyOnComplete: true, lifetime: 100 });
		trail.update(100);
		trail.addPoint(0, 0);
		trail.clear();
		trail.update(100);
		await nextFrame();
		expect(app.world.hasChild(trail)).toBe(true);
		app.world.removeChildNow(trail);
	});

	it("is off by default", async () => {
		const trail = add({});
		trail.addPoint(0, 0);
		trail.update(500);
		await nextFrame();
		expect(app.world.hasChild(trail)).toBe(true);
		app.world.removeChildNow(trail);
	});
});
