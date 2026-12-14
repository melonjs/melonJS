import { Application, boot, plugin, Rect, Renderable, video } from "melonjs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DebugPanelPlugin } from "../src/index.js";

/**
 * The broadphase overlay (the `quadtree` option): the boxes of the world's
 * broadphase, a tree of boxes since melonJS 20.21, and a quadtree (or an
 * octree) before, which the panel still draws for an older engine.
 */

/**
 * A renderer double that records the rectangles the overlay strokes.
 * @returns the double and what it recorded
 */
function recorder() {
	const rects = [];
	let color = null;
	const renderer = {
		save() {},
		restore() {},
		flush() {},
		translate() {},
		setColor(value) {
			color = value;
		},
		strokeRect(x, y, w, h) {
			rects.push({ color, x, y, w, h });
		},
	};
	return { renderer, rects };
}

describe("DebugPanelPlugin broadphase overlay", () => {
	let panel;
	let app;

	beforeAll(async () => {
		await boot();
		app = new Application(320, 240, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
		plugin.register(DebugPanelPlugin, "debugPanel");
		panel = plugin.cache.debugPanel;
	});

	beforeEach(() => {
		app.world.reset();
		panel.options.quadtree = true;
	});

	/** the overlay, drawn with a recording renderer over a given world */
	const drawWith = (world) => {
		const { renderer, rects } = recorder();
		const real = panel.app;
		panel.app = { renderer, viewport: { pos: { x: 0, y: 0 } }, world };
		try {
			panel._drawBroadphase();
		} finally {
			panel.app = real;
		}
		return rects;
	};

	const body = (x, y) => {
		const r = new Renderable(x, y, 20, 20);
		r.bodyDef = { type: "dynamic", shapes: [new Rect(0, 0, 20, 20)] };
		app.world.addChild(r);
		return r;
	};

	it("draws every box of the tree: one around each object, and those above them", () => {
		const objects = [
			body(10, 10),
			body(200, 40),
			body(60, 150),
			body(250, 200),
		];
		app.world.broadphase.update(app.world);
		const rects = drawWith(app.world);
		const leaves = rects.filter((r) => {
			return r.color === "green";
		});
		// (the world's own children only here: one leaf each)
		expect(leaves.length).toBe(objects.length);
		// a tree of n leaves has n - 1 boxes above them
		expect(rects.length).toBe(2 * objects.length - 1);
		// each object inside the box drawn for it
		for (const object of objects) {
			const b = object.getBounds();
			expect(
				leaves.some((r) => {
					return (
						r.x <= b.left &&
						r.y <= b.top &&
						r.x + r.w >= b.left + b.width &&
						r.y + r.h >= b.top + b.height
					);
				}),
			).toBe(true);
		}
	});

	it("draws nothing for an empty world", () => {
		app.world.broadphase.update(app.world);
		expect(drawWith(app.world)).toEqual([]);
	});

	it("still draws the quadtree of an engine before 20.21", () => {
		const leaf = (left) => {
			return {
				bounds: { left, top: 0, width: 50, height: 50 },
				objects: [],
				max_objects: 4,
				nodes: [],
			};
		};
		const quadtree = {
			bounds: { left: 0, top: 0, width: 100, height: 100 },
			objects: [{}],
			max_objects: 4,
			nodes: [leaf(0), leaf(50)],
		};
		const rects = drawWith({ broadphase: quadtree });
		expect(
			rects.map((r) => {
				return [r.x, r.w];
			}),
		).toEqual([
			[0, 100],
			[0, 50],
			[50, 50],
		]);
	});

	it("draws nothing when the option is off", () => {
		body(10, 10);
		app.world.broadphase.update(app.world);
		panel.options.quadtree = false;
		expect(drawWith(app.world)).toEqual([]);
	});
});
