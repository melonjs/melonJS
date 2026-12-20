/**
 * What the pixel tests share: an application on a given renderer with the
 * Spine plugin registered, and a reader of the frame it draws.
 */

import { Application, plugin } from "melonjs";
import { SpinePlugin } from "../../src/index.js";

/** a renderer, as an application is asked for one: a `video` constant */
export type RendererChoice = NonNullable<
	NonNullable<ConstructorParameters<typeof Application>[2]>["renderer"]
>;

export const WHITE = [255, 255, 255];
export const BLACK = [0, 0, 0];
export const RED = [255, 0, 0];

/** where the fixtures are served from */
export const FIXTURES = "/tests/fixtures/";

/**
 * Start an application with a black background and the Spine plugin.
 * @param renderer - a `video` renderer constant
 * @param width - the width of its canvas
 * @param height - the height of its canvas
 * @param skeletons - skeleton files of the fixtures to load, all on `box.atlas`
 * @returns the application
 */
export const boot = async (
	renderer: RendererChoice,
	width = 320,
	height = 240,
	skeletons: string[] = [],
): Promise<Application> => {
	const app = new Application(width, height, {
		parent: "screen",
		renderer,
		// a software WebGL is one, and is what a machine with no GPU has
		failIfMajorPerformanceCaveat: false,
	});
	await app.init();
	app.world.backgroundColor.setColor(0, 0, 0);
	plugin.register(SpinePlugin, "SpinePlugin");
	if (skeletons.length > 0) {
		const assets = (plugin.get(SpinePlugin) as SpinePlugin).assetManager;
		assets.setPrefix(FIXTURES);
		for (const skeleton of skeletons) {
			assets.loadAsset("box.atlas", skeleton);
		}
		await assets.loadAll();
	}
	return app;
};

/**
 * Whether an application draws with WebGL.
 * @param app - the application
 * @returns true when it does
 */
export const isWebGL = (app: Application): boolean => {
	return app.renderer.type === "WebGL2";
};

/**
 * Draw one frame.
 * @param app - the application
 * @returns a reader of its pixels: [r, g, b] at x, y
 */
export const frame = (
	app: Application,
): ((x: number, y: number) => number[]) => {
	app.world.update(16);
	app.isDirty = true;
	app.draw();
	const canvas = app.renderer.getCanvas();
	const { width, height } = canvas;
	if (isWebGL(app)) {
		// read now: the drawing buffer is not kept past this task
		const gl = (app.renderer as unknown as { gl: WebGL2RenderingContext }).gl;
		const pixels = new Uint8Array(width * height * 4);
		gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		return (x, y) => {
			// rows run from the bottom up
			const i = ((height - 1 - y) * width + x) * 4;
			return [pixels[i], pixels[i + 1], pixels[i + 2]];
		};
	}
	const context = canvas.getContext("2d") as CanvasRenderingContext2D;
	const { data } = context.getImageData(0, 0, width, height);
	return (x, y) => {
		const i = (y * width + x) * 4;
		return [data[i], data[i + 1], data[i + 2]];
	};
};
