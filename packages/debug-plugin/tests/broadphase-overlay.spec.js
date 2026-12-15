import {
	Application,
	boot,
	Color,
	Matrix3d,
	plugin,
	Rect,
	Renderable,
	video,
} from "melonjs";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DebugPanelPlugin } from "../src/index.js";

/**
 * The broadphase overlay (the `quadtree` option): the boxes of the world's
 * broadphase, a tree of boxes since melonJS 20.21, and a quadtree (or an
 * octree) before, which the panel still draws for an older engine.
 */

/**
 * A colour as a stroke is drawn in: a CSS colour or a `Color`, as `#RRGGBB`.
 * @param {Color|string} value - the colour
 * @returns {string} the colour drawn
 */
function asDrawn(value) {
	return new Color().copy(value).toHex();
}

const GREEN = asDrawn("green");

/**
 * A renderer double, of a canvas of the given size, that records the
 * rectangles the overlay strokes, where its transform puts them, and the
 * projections it sets.
 * @param {number} [width] - the canvas's width
 * @param {number} [height] - the canvas's height
 * @returns the double and what it recorded
 */
function recorder(width = 320, height = 240) {
	const rects = [];
	const projections = [];
	let color = null;
	// the translation strokes are drawn at, as `translate` and
	// `resetTransform` leave it
	let tx = 0;
	let ty = 0;
	const renderer = {
		width,
		height,
		projectionMatrix: new Matrix3d(),
		save() {},
		restore() {},
		flush() {},
		translate(x, y) {
			tx += x;
			ty += y;
		},
		resetTransform() {
			tx = 0;
			ty = 0;
		},
		setProjection(matrix) {
			this.projectionMatrix.copy(matrix);
			projections.push(matrix.clone());
		},
		setColor(value) {
			// a copy, as the renderer takes one: the overlay reuses its colours
			color = asDrawn(value);
		},
		strokeRect(x, y, w, h) {
			rects.push({ color, x: x + tx, y: y + ty, w, h });
		},
	};
	return { renderer, rects, projections };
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

	afterEach(() => {
		// the camera as the next test expects it
		app.viewport.pos.set(0, 0);
		app.viewport.offset.set(0, 0);
		app.viewport.zoom = 1;
	});

	/**
	 * the overlay, drawn with a recording renderer over a given world, as
	 * the application's camera sees it
	 */
	const drawWith = (world, double = recorder()) => {
		const real = panel.app;
		panel.app = { renderer: double.renderer, viewport: app.viewport, world };
		try {
			panel._drawBroadphase();
		} finally {
			panel.app = real;
		}
		return double.rects;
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
			return r.color === GREEN;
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
				return [r.x, r.w, r.color];
			}),
		).toEqual([
			// a quarter full: between green and yellow
			[0, 100, asDrawn("rgb(128, 255, 0)")],
			[0, 50, GREEN],
			[50, 50, GREEN],
		]);
	});

	it("draws in the canvas's own pixels, at its size now, and puts back the projection it found", () => {
		body(10, 10);
		app.world.broadphase.update(app.world);
		// what an effect chain leaves after the canvas grew: its old size
		const stale = new Matrix3d().ortho(0, 200, 100, 0, -1, 1);
		for (const [width, height] of [
			[320, 240],
			[500, 240],
		]) {
			const double = recorder(width, height);
			double.renderer.projectionMatrix.copy(stale);
			drawWith(app.world, double);
			const [drawn] = double.projections;
			// an ortho of the canvas: 2 / width across, -2 / height down
			expect(drawn.val[0]).toBeCloseTo(2 / width, 9);
			expect(drawn.val[5]).toBeCloseTo(-2 / height, 9);
			expect(double.projections.at(-1).equals(stale)).toBe(true);
		}
	});

	it("draws each box where the camera draws its object: moved, offset, zoomed", () => {
		const object = body(100, 80);
		app.world.broadphase.update(app.world);
		app.viewport.pos.set(40, 30);
		// (a shake moves the view by its offset)
		app.viewport.offset.set(5, -3);
		app.viewport.zoom = 2;
		const leaves = drawWith(app.world).filter((r) => {
			return r.color === GREEN;
		});
		expect(leaves.length).toBe(1);
		const b = object.getBounds();
		const min = app.viewport.worldToLocal(b.left, b.top);
		const max = app.viewport.worldToLocal(b.right, b.bottom);
		const [box] = leaves;
		expect(box.x).toBeLessThanOrEqual(min.x);
		expect(box.y).toBeLessThanOrEqual(min.y);
		expect(box.x + box.w).toBeGreaterThanOrEqual(max.x);
		expect(box.y + box.h).toBeGreaterThanOrEqual(max.y);
		// and no wider than the object, zoomed, with the tree's small margin
		expect(box.w).toBeLessThan((max.x - min.x) * 1.5);
	});

	it("draws each box in the same place, whatever transform the frame left on the renderer", () => {
		body(100, 80);
		app.world.broadphase.update(app.world);
		const clean = drawWith(app.world);
		// a game's draw that left a translation on the renderer
		const double = recorder();
		double.renderer.translate(7, 9);
		expect(drawWith(app.world, double)).toEqual(clean);
	});

	it("leaves a Canvas renderer as it found it: its transform and projection", () => {
		body(10, 10);
		app.world.broadphase.update(app.world);
		const renderer = app.renderer;
		const context = renderer.getContext();
		renderer.setProjection(new Matrix3d().ortho(0, 200, 100, 0, -1, 1));
		renderer.translate(7, 9);
		const transform = context.getTransform().toString();
		const projection = renderer.projectionMatrix.clone();
		panel._drawBroadphase();
		expect(context.getTransform().toString()).toBe(transform);
		expect(renderer.projectionMatrix.equals(projection)).toBe(true);
	});

	it("draws nothing when the option is off", () => {
		body(10, 10);
		app.world.broadphase.update(app.world);
		panel.options.quadtree = false;
		expect(drawWith(app.world)).toEqual([]);
	});
});
