/**
 * Spine and the engine's own drawing in one WebGL frame, which share the
 * texture units.
 *
 * Spine binds its atlas page to unit 0 itself. The engine binds a sampler
 * object to each unit it draws with, and it overrides what a texture asks for:
 * left on unit 0 by a mesh, one that reads mipmaps made Spine's page, which
 * has none, read as black. And the engine skips a texture it already has on a
 * unit: not told of Spine's, it drew the next object with Spine's page.
 */

import {
	Application,
	Camera3d,
	type Mesh,
	plugin,
	Sprite3d,
	video,
} from "melonjs";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Spine, { SpinePlugin } from "../src/index.js";

const X = 100;
const Y = 120;
const Z = 50;

describe("Spine on WebGL: textures shared with the engine", () => {
	let app: Application;
	let isWebGL = false;
	let red: HTMLCanvasElement;

	beforeAll(async () => {
		try {
			app = new Application(320, 240, {
				parent: "screen",
				renderer: video.WEBGL,
				cameraClass: Camera3d,
				failIfMajorPerformanceCaveat: false,
			});
			await app.init();
		} catch {
			// a Camera3d needs a GPU renderer
			return;
		}
		isWebGL = app.renderer.type === "WebGL2";
		if (!isWebGL) {
			return;
		}
		app.world.backgroundColor.setColor(0, 0, 0);
		plugin.register(SpinePlugin, "SpinePlugin");
		const assets = (plugin.get(SpinePlugin) as SpinePlugin).assetManager;
		assets.setPrefix("/tests/fixtures/");
		assets.loadAsset("box.atlas", "box.json");
		await assets.loadAll();
		red = document.createElement("canvas");
		red.width = red.height = 64;
		const context = red.getContext("2d") as CanvasRenderingContext2D;
		context.fillStyle = "#ff0000";
		context.fillRect(0, 0, 64, 64);
	});

	beforeEach((ctx) => {
		if (!isWebGL) {
			ctx.skip();
		}
	});

	afterEach(() => {
		if (isWebGL) {
			app.world.reset();
		}
	});

	// a red square, left of the Spine object's box
	const addRed = (y: number, z: number): Mesh => {
		const square = new Sprite3d(X - 30, y, {
			image: red,
			width: 30,
			height: 30,
		});
		app.world.addChild(square, z);
		return square;
	};

	// a white 40x40 box, right of and above the middle of the screen: on a
	// HUD, which Spine's own batcher draws (in the world, it is a mesh)
	const addSpine = (): void => {
		const spine = new Spine(160, 120, {
			atlasFile: "box.atlas",
			jsonFile: "box.json",
		});
		spine.floating = true;
		app.world.addChild(spine, Z);
	};

	const frame = (): void => {
		(app.viewport as Camera3d).orbit({ x: X, y: Y, z: Z }, 0, 0, 300);
		app.world.update(16);
		app.isDirty = true;
		app.draw();
	};

	const pixel = (x: number, y: number): number[] => {
		const gl = (app.renderer as unknown as { gl: WebGL2RenderingContext }).gl;
		const rgba = new Uint8Array(4);
		// rows run from the bottom up
		gl.readPixels(x, 239 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
		return [rgba[0], rgba[1], rgba[2]];
	};

	it("leaves the next mesh its own texture", () => {
		// the same image before and after: already on its unit, as far as the
		// engine knows, and so from one frame to the next
		addRed(Y - 25, Z + 1);
		addSpine();
		addRed(Y + 25, Z - 1);
		frame();
		frame();
		expect(pixel(130, 95)).toEqual([255, 0, 0]);
		expect(pixel(130, 145)).toEqual([255, 0, 0]);
	});

	it("leaves a mesh on screen its own texture as an atlas is loaded", async () => {
		addRed(Y - 25, Z);
		frame();
		expect(pixel(130, 95)).toEqual([255, 0, 0]);
		const assets = (plugin.get(SpinePlugin) as SpinePlugin).assetManager;
		// (the same page from another place, so that it is loaded again)
		assets.setPrefix("/tests/../tests/fixtures/");
		assets.loadTextureAtlas("box.atlas");
		await assets.loadAll();
		frame();
		expect(pixel(130, 95)).toEqual([255, 0, 0]);
	});

	it("draws its own page after a mesh drawn from its mipmaps", () => {
		app.renderer.setTextureFilter("linear-mipmap");
		try {
			addRed(Y - 25, Z + 1);
			addSpine();
			frame();
			expect(pixel(130, 95)).toEqual([255, 0, 0]);
			expect(pixel(168, 112)).toEqual([255, 255, 255]);
		} finally {
			app.renderer.setTextureFilter("auto");
		}
	});
});
