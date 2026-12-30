/**
 * An Application on one GPU backend for a spec that draws and reads back
 * pixels, and the getter its tests take the renderer from.
 *
 * The specs that run the same checks on WebGL 2 and on WebGPU, or on WebGPU
 * alone, each wrote this out: boot, make the application, check it got the
 * backend it asked for, draw offscreen, set a projection, and skip the tests,
 * visibly, where the backend is not there (WebGPU needs an adapter, which a
 * headless browser on a software device does not have).
 */
import { afterAll, beforeAll } from "vitest";
import { Application, boot, video } from "../../src/index.js";
import { drawOffscreen } from "./pixels.js";

/** the two GPU backends, named, for a spec that runs its checks on each */
export const GPU_BACKENDS = [
	["WebGL 2", video.WEBGL],
	["WebGPU", video.WEBGPU],
];

/**
 * Make an application on `renderer` before the tests of the enclosing
 * `describe`, and destroy it after them. Its frames are drawn offscreen (see
 * `drawOffscreen`), under an orthographic projection of the whole canvas:
 * the checks draw without a camera, which is what sets one in a game.
 * @param {number} renderer - `video.WEBGL` or `video.WEBGPU`, or `video.CANVAS`
 * for a spec that runs the same checks there too
 * @param {number} size - the canvas's width and height
 * @param {object} [settings] - more Application settings, e.g.
 * `failIfMajorPerformanceCaveat: false` to draw on a software device too
 * @returns {(ctx: object) => object} `getApp(ctx)`: the application, or the
 * test skipped, naming the backend, when it is not available
 */
export function useGPUApp(renderer, size, settings = {}) {
	const name =
		renderer === video.WEBGPU
			? "WebGPU"
			: renderer === video.CANVAS
				? "Canvas"
				: "WebGL 2";
	let app;
	let available = false;

	beforeAll(async () => {
		boot();
		try {
			app = new Application(size, size, {
				parent: "screen",
				renderer,
				consoleHeader: false,
				...settings,
			});
			await app.init();
			// a backend that is missing falls back to the next one
			available =
				renderer === video.CANVAS ||
				(renderer === video.WEBGPU
					? app.renderer.type === "WebGPU"
					: app.renderer.type.startsWith("WebGL"));
			if (available) {
				const r = drawOffscreen(app.renderer);
				r.projectionMatrix.ortho(0, size, size, 0, -1000, 1000);
				r.setProjection(r.projectionMatrix);
			}
		} catch {
			available = false;
		}
	});

	afterAll(() => {
		app?.destroy();
	});

	return (ctx) => {
		if (!available) {
			ctx.skip(`${name} not available in this environment`);
		}
		return app;
	};
}

/**
 * {@link useGPUApp}, for a spec that only needs the renderer
 * @param {number} renderer - `video.WEBGL` or `video.WEBGPU`, or `video.CANVAS`
 * for a spec that runs the same checks there too
 * @param {number} size - the canvas's width and height
 * @param {object} [settings] - more Application settings
 * @returns {(ctx: object) => object} `getRenderer(ctx)`: the renderer, or
 * the test skipped, naming the backend, when it is not available
 */
export function useGPUBackend(renderer, size, settings = {}) {
	const getApp = useGPUApp(renderer, size, settings);
	return (ctx) => {
		return getApp(ctx).renderer;
	};
}
