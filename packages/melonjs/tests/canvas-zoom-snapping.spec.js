/**
 * Whole-pixel snapping (`subPixel: false`) on Canvas works in the units of
 * the camera's projection. The renderer went on with the one of the frame
 * before until the camera set its own, so what a zoomed view drew depended on
 * the zoom it had a frame ago: the edges of a turned sprite came out
 * different after a change of zoom.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Matrix3d, Sprite, state, video } from "../src/index.js";
import { diff, drawIn, makeApp } from "./helpers/tile-layer-compare.js";

describe("Canvas: what a zoomed view draws", () => {
	let app, camera;

	beforeAll(async () => {
		app = await makeApp(video.CANVAS, "CANVAS", 320, 240);
		camera = state.current().cameras.get("default");
		const image = document.createElement("canvas");
		image.width = 24;
		image.height = 16;
		const context = image.getContext("2d");
		context.fillStyle = "#ee3333";
		context.fillRect(0, 0, 24, 16);
		const turned = new Sprite(100.3, 80.7, { image });
		turned.rotate(Math.PI / 2);
		app.world.addChild(turned, 1);
		app.world.sortNow(true);
		camera.setBounds(-10000, -10000, 20000, 20000);
		camera.moveTo(37.3, 20.6);
	});
	afterAll(() => {
		return app.destroy();
	});

	const at = async (zoom) => {
		camera.zoom = zoom;
		return (await drawIn(app, [], undefined)).frame;
	};

	it("does not depend on the zoom of the frame before", async () => {
		await at(0.5);
		const before = await at(0.5);
		await at(1.5);
		const after = await at(0.5);
		expect(diff(before, after).different).toBe(0);
	});

	const project = (width) => {
		app.renderer.setProjection(
			new Matrix3d().ortho(0, width, (width * 3) / 4, 0, -1, 1),
		);
	};
	const expectSame = (width) => {
		const { a, d, e, f } = app.renderer.getContext().getTransform();
		expect(a).toBeCloseTo(app.renderer.getCanvas().width / width, 4);
		for (const [i, value] of [a, d, e, f].entries()) {
			expect(app.renderer._projection[i]).toBeCloseTo(value, 4);
		}
	};

	it("restores a projection once", () => {
		const { renderer } = app;
		renderer.save();
		project(320);
		renderer.restore();
		project(200);
		renderer.save();
		renderer.restore();
		expectSame(200);
	});

	// `save` keeps the projection only when one is set after it, so what a
	// `restore` finds is checked against the context, which keeps its own
	it("restores the projection that goes with the context's transform", () => {
		const { renderer } = app;
		renderer.save();
		project(320);
		renderer.save();
		project(160);
		project(80); // the second of a state: the first is not what it goes back to
		renderer.save();
		renderer.save();
		expectSame(80);
		renderer.restore(); // none was set since those two
		expectSame(80);
		renderer.restore();
		expectSame(80);
		renderer.restore();
		expectSame(320);
		renderer.save();
		project(640);
		renderer.restore();
		expectSame(320);
		renderer.restore();
	});
});
