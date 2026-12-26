import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	Camera2d,
	Camera3d,
	Container,
	Stage,
	state,
	Trail,
	video,
} from "../src/index.js";

/**
 * Where a 2D trail says it is. It draws its points and never moves itself, so
 * a box made from its `width` and position (10 x 1, on the world's origin)
 * says nothing about it: culled by that box while the game is paused, it was
 * gone as soon as the camera had left the origin.
 */
describe("the bounds of a Trail", () => {
	let app;
	let trail;

	beforeAll(async () => {
		boot();
		app = new Application(320, 200, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
		});
		await app.init();
		state.set(state.USER + 91, new Stage({ cameraClass: Camera2d }));
		state.change(state.USER + 91, true);
		app.pause();
	});

	afterAll(() => {
		app.destroy();
	});

	beforeEach(() => {
		app.world.reset();
		app.viewport.reset();
		trail = new Trail({ width: 20, lifetime: 1e6, widthCurve: [1, 0.5] });
	});

	const box = (of = trail) => {
		const { left, top, right, bottom } = of.getBounds();
		return [left, top, right, bottom];
	};

	it("cover the ribbon, its thickness included", () => {
		trail.addPoint(1000, 500);
		trail.addPoint(1100, 560);
		trail.addPoint(1200, 500);
		trail.update(16);
		expect(box()).toEqual([990, 490, 1210, 570]);
	});

	it("a paused game still draws one that is far from the origin", () => {
		app.world.addChild(trail);
		app.viewport.setBounds(0, 0, 5000, 5000);
		app.viewport.moveTo(1000, 450);
		trail.addPoint(1050, 500);
		trail.addPoint(1150, 520);
		app.step();
		expect(trail.inViewport).toBe(true);
		app.world.update(0);
		expect(state.isPaused()).toBe(true);
		app.world.update(16);
		expect(trail.inViewport).toBe(true);
	});

	it("follow it as its oldest points fade", () => {
		trail.lifetime = 100;
		trail.addPoint(0, 0);
		trail.update(60);
		trail.addPoint(500, 0);
		trail.addPoint(600, 0);
		trail.update(20);
		expect(box()).toEqual([-10, -10, 610, 10]);
		trail.update(30);
		expect(box()).toEqual([490, -10, 610, 10]);
	});

	it("count the widest part of its curve", () => {
		trail.widthCurve = [0.5, 3, 0];
		trail.addPoint(100, 100);
		trail.addPoint(200, 100);
		trail.update(16);
		expect(box()).toEqual([70, 70, 230, 130]);
	});

	// the box round what is on the canvas
	const drawnBox = () => {
		app.repaint();
		app.draw();
		const { data, width, height } = app.renderer
			.getContext()
			.getImageData(0, 0, 320, 200);
		const found = [width, height, 0, 0];
		for (let i = 0; i < data.length; i += 4) {
			if (data[i] > 127) {
				const x = (i / 4) % width;
				const y = Math.floor(i / 4 / width);
				found[0] = Math.min(found[0], x);
				found[1] = Math.min(found[1], y);
				found[2] = Math.max(found[2], x + 1);
				found[3] = Math.max(found[3], y + 1);
			}
		}
		return found;
	};

	it("are round what is drawn: moved by its parent, and turned about `pos`", () => {
		const parent = new Container(30, 40, 10, 10);
		app.world.addChild(parent);
		trail = new Trail({
			width: 20,
			lifetime: 1e6,
			widthCurve: [1, 1],
			gradient: ["#fff", "#fff"],
		});
		parent.addChild(trail);
		// where it is drawn does not depend on it
		trail.pos.set(50, 50, 0);
		trail.addPoint(60, 50);
		trail.addPoint(100, 50);
		trail.update(16);
		// paused: culled, and in view by its bounds
		app.world.update(16);
		// its ends are cut straight: the ribbon stops at its last point
		expect(box()).toEqual([80, 80, 140, 100]);
		expect(drawnBox()).toEqual([90, 80, 130, 100]);

		trail.scale(2);
		trail.update(16);
		app.world.update(16);
		expect(box()).toEqual([80, 70, 200, 110]);
		expect(drawnBox()).toEqual([100, 70, 180, 110]);
	});

	it("reach the container that measures its children", () => {
		const parent = new Container(0, 0, Infinity, Infinity);
		parent.enableChildBoundsUpdate = true;
		app.world.addChild(parent);
		parent.addChild(trail);
		trail.addPoint(1000, 500);
		trail.addPoint(1100, 500);
		expect([...box(parent)]).not.toEqual([990, 490, 1110, 510]);
		parent.updateBounds();
		expect(box(parent)).toEqual([990, 490, 1110, 510]);
	});

	it("CONTROL: with no point yet, they are those of any renderable", () => {
		expect(box()).toEqual([0, 0, 20, 1]);
		trail.addPoint(400, 400);
		trail.update(16);
		trail.clear();
		trail.update(16);
		expect(box()).toEqual([0, 0, 20, 1]);
	});

	it("a Camera3d finds it by its points too", () => {
		const camera = new Camera3d(0, 0, 320, 200);
		camera.pos.set(5000, 0, 0);
		camera.update(16);
		trail.depth = 300;
		expect(camera.isVisible(trail)).toBe(false);
		trail.addPoint(4980, 0);
		trail.addPoint(5020, 0);
		trail.update(16);
		expect(camera.isVisible(trail)).toBe(true);
		trail.clear();
		trail.addPoint(-4980, 0);
		trail.addPoint(-5020, 0);
		trail.update(16);
		expect(camera.isVisible(trail)).toBe(false);
	});
});
