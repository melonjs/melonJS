import {
	Application,
	Camera2d,
	Container,
	Renderable,
	Stage,
	state,
	Vector2d,
	video,
} from "melonjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { worldBoxOf } from "../../src/geometry/bounds3d.ts";
import { CanvasSpace } from "../../src/geometry/canvasSpace.ts";
import { countScene } from "../../src/geometry/sceneOverlays.ts";
import { screenBoundsOf } from "../../src/geometry/screenBounds.ts";
import { isInScene, stageCameras } from "../../src/scene/sceneTree.ts";

describe("the game's screen and the page", () => {
	let app: Application;
	let canvas: HTMLCanvasElement;

	const at = (x: number, y: number, width: number, height: number) => {
		const renderable = new Renderable(x, y, width, height);
		renderable.anchorPoint.set(0, 0);
		return renderable;
	};

	beforeAll(async () => {
		app = new Application(320, 200, {
			parent: document.body,
			renderer: video.CANVAS,
			scale: 1,
		});
		await app.init();
		state.set(state.USER + 61, new Stage({ cameraClass: Camera2d }));
		state.change(state.USER + 61, true);
		state.stop();
		canvas = app.renderer.getCanvas();
		// shown at twice its width and half again its height, away from the corner
		Object.assign(canvas.style, {
			position: "fixed",
			left: "30px",
			top: "50px",
			width: "640px",
			height: "300px",
		});
	});
	afterAll(() => {
		app.destroy();
	});

	it("converts a point of the page to a point of the game's screen", () => {
		const space = new CanvasSpace(app);
		expect(space.canvas).toBe(canvas);
		expect(space.size()).toEqual({ width: 320, height: 200 });
		expect(space.scale()).toEqual({ x: 2, y: 1.5 });
		const rect = space.rect();
		expect([rect.left, rect.top, rect.width, rect.height]).toEqual([
			30, 50, 640, 300,
		]);
		const out = new Vector2d();
		expect(space.toScreen(30, 50, out)).toBe(out);
		expect([out.x, out.y]).toEqual([0, 0]);
		space.toScreen(30 + 320, 50 + 150, out);
		expect([out.x, out.y]).toEqual([160, 100]);
		// a point beside the canvas is beside the screen
		space.toScreen(10, 50, out);
		expect(out.x).toBe(-10);
	});

	it("follows the canvas where a transform puts it", () => {
		const space = new CanvasSpace(app);
		canvas.style.transformOrigin = "0 0";
		canvas.style.transform = "translate(100px, 0) scale(0.5)";
		expect(space.scale()).toEqual({ x: 1, y: 0.75 });
		const out = space.toScreen(130 + 160, 50 + 75, new Vector2d());
		expect([out.x, out.y]).toEqual([160, 100]);
		canvas.style.transform = "";
	});

	it("says where a renderable's bounds are on the screen", () => {
		const camera = app.viewport;
		const thing = at(40, 30, 20, 10);
		app.world.addChild(thing);
		expect(screenBoundsOf(thing, camera, app.world)).toEqual({
			x: 40,
			y: 30,
			width: 20,
			height: 10,
		});
		// the camera moved, and closer
		camera.pos.set(20, 10);
		camera.zoom = 2;
		const moved = screenBoundsOf(thing, camera, app.world);
		expect(moved?.width).toBeCloseTo(40);
		expect(moved?.height).toBeCloseTo(20);
		// what is drawn in screen space stays where it is
		const hud = at(5, 5, 50, 8);
		hud.floating = true;
		app.world.addChild(hud);
		expect(screenBoundsOf(hud, camera, app.world)).toEqual({
			x: 5,
			y: 5,
			width: 50,
			height: 8,
		});
		// a container of nothing has no bounds to show
		const empty = new Container(0, 0, Infinity, Infinity);
		app.world.addChild(empty);
		expect(screenBoundsOf(empty, camera, app.world)).toBeNull();
		camera.pos.set(0, 0);
		camera.zoom = 1;
		app.world.removeChildNow(thing);
		app.world.removeChildNow(hud);
		app.world.removeChildNow(empty);
	});

	it("gives a flat thing a box at its depth, and a container the box around what it holds", () => {
		const group = new Container(0, 0, 100, 100);
		const a = at(10, 10, 10, 10);
		const b = at(50, 40, 20, 20);
		const hud = at(500, 500, 10, 10);
		hud.floating = true;
		// at no depth of its own: what it holds is as deep as it says
		app.world.addChild(group, 0);
		group.addChild(a, 2);
		group.addChild(b, 7);
		group.addChild(hud, 9);
		expect(worldBoxOf(a)).toEqual({
			minX: 10,
			minY: 10,
			minZ: 2,
			maxX: 20,
			maxY: 20,
			maxZ: 2,
		});
		// what is drawn in screen space is not in the world's box
		expect(worldBoxOf(group)).toEqual({
			minX: 10,
			minY: 10,
			minZ: 2,
			maxX: 70,
			maxY: 60,
			maxZ: 7,
		});
		expect(worldBoxOf(new Container(0, 0, 10, 10))).toBeNull();
		app.world.removeChildNow(group);
	});

	it("counts what is in the world, however deep", () => {
		const before = countScene(app.world);
		const group = new Container(0, 0, 100, 100);
		group.addChild(at(0, 0, 4, 4));
		group.addChild(at(8, 0, 4, 4));
		app.world.addChild(group);
		expect(countScene(app.world).objects).toBe(before.objects + 3);
		app.world.removeChildNow(group);
		expect(countScene(app.world)).toEqual(before);
	});

	it("tells what is in the scene from what has left it", () => {
		const group = new Container(0, 0, 100, 100);
		const inside = at(0, 0, 4, 4);
		group.addChild(inside);
		app.world.addChild(group);
		expect(isInScene(app.world, app.world)).toBe(true);
		expect(isInScene(inside, app.world)).toBe(true);
		expect(isInScene(at(0, 0, 1, 1), app.world)).toBe(false);
		// the stage's camera looks at the world, and is not in it
		expect(stageCameras()).toContain(app.viewport);
		expect(isInScene(app.viewport, app.world)).toBe(true);
		expect(isInScene(new Camera2d(0, 0, 10, 10), app.world)).toBe(false);
		app.world.removeChildNow(group);
		expect(isInScene(inside, app.world)).toBe(false);
	});
});
