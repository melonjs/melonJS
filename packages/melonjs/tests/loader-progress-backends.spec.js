import { afterEach, describe, expect, it, vi } from "vitest";
import { Application, boot, event, loader, video } from "../src/index.js";
import FirstDraws from "../src/video/webgl/utils/firstdraws.js";

/**
 * The shader steps a real preload reports on each backend: what each
 * renderer compiles is counted as it is done, not all at once at the end.
 * See `loader-progress-shaders.spec.js` for how the loader adds them up.
 */
describe("loader.preload progress, on each backend", () => {
	const png =
		"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";
	const img = (name) => {
		return { name, type: "image", src: png };
	};
	const list = [img("bp1"), img("bp2")];

	let app;

	const start = async (ctx, renderer, name) => {
		boot();
		app = new Application(64, 64, { parent: "screen", renderer });
		const available = await app.init().then(
			() => {
				return app.renderer.type.startsWith(name);
			},
			() => {
				return false;
			},
		);
		if (!available) {
			ctx.skip(`${name} is not available here`);
		}
		return app.renderer;
	};

	const record = async (assets) => {
		const values = [];
		const seen = (value) => {
			values.push(value);
		};
		let atCompletion;
		const complete = () => {
			atCompletion = values.at(-1);
		};
		event.on(event.LOADER_PROGRESS, seen);
		event.on(event.LOADER_COMPLETE, complete);
		try {
			await loader.preload(assets, undefined, false);
		} finally {
			event.off(event.LOADER_PROGRESS, seen);
			event.off(event.LOADER_COMPLETE, complete);
		}
		expect(atCompletion).toBe(1);
		return values;
	};

	const expectSteps = (values, atLeast) => {
		for (let i = 1; i < values.length; i++) {
			expect(values[i]).toBeGreaterThan(values[i - 1]);
		}
		expect(values.length).toBeGreaterThan(atLeast);
		// no step is the whole of the shaders' part
		const steps = values.slice(1).map((value, i) => {
			return value - values[i];
		});
		expect(Math.max(...steps.slice(1))).toBeLessThan(0.3);
	};

	afterEach(() => {
		for (const asset of list) {
			loader.unload(asset);
		}
		app?.destroy();
		app = undefined;
	});

	it("WebGL: a step for each program linked", async (ctx) => {
		const renderer = await start(ctx, video.WEBGL, "WebGL");
		const units = vi.spyOn(renderer._warmProgress, "add");
		expectSteps(await record(list), 15);
		// the two mesh batchers, and the first draws
		expect(units).toHaveBeenCalledTimes(3);
		// all linked already: the files alone, as with nothing to compile
		for (const asset of list) {
			loader.unload(asset);
		}
		expect(await record(list)).toEqual([0.5, 1]);
	});

	it("WebGL: a context lost half way does not hold the bar back", async (ctx) => {
		const renderer = await start(ctx, video.WEBGL, "WebGL");
		const batcher = renderer.batchers.get("mesh");
		let left = 4;
		vi.spyOn(batcher, "_prewarmAlive").mockImplementation(() => {
			return --left > 0;
		});
		const values = await record(list);
		expect(values.at(-1)).toBe(1);
		const seen = [];
		renderer._warmProgress.watch((share) => {
			seen.push(share);
		});
		renderer._warmProgress.add(1)(1);
		// nothing is left over from the one that was given up
		expect(seen).toEqual([0, 1]);
	});

	it("WebGL: a step for each round of first draws", async (ctx) => {
		const renderer = await start(ctx, video.WEBGL, "WebGL");
		const batcher = renderer.batchers.get("quad");
		const draws = new FirstDraws(renderer);
		draws._step = () => {};
		draws._settled = () => {};
		const modes = ["normal", "additive", "screen", "multiply", "none"];
		draws.add(batcher, batcher.defaultShader, modes);
		const shares = [];
		await draws.run(undefined, (share) => {
			shares.push(share);
		});
		// one draw, then two, then the last two
		expect(shares).toEqual([expect.closeTo(0.2, 2), expect.closeTo(0.6, 2), 1]);
		draws.destroy();
	});

	it("WebGL: draws dropped for lack of time count as done", async (ctx) => {
		const renderer = await start(ctx, video.WEBGL, "WebGL");
		const batcher = renderer.batchers.get("quad");
		const draws = new FirstDraws(renderer);
		draws._step = () => {};
		draws._settled = () => {
			return new Promise((resolve) => {
				setTimeout(resolve, 30);
			});
		};
		draws.add(batcher, batcher.defaultShader, [
			"normal",
			"additive",
			"screen",
			"multiply",
			"none",
			"darken",
			"lighten",
		]);
		const shares = [];
		await draws.run(60, (share) => {
			shares.push(share);
		});
		expect(shares.length).toBeLessThan(4);
		expect(shares.at(-1)).toBe(1);
		draws.destroy();
	});

	it("WebGPU: a step for each pipeline compiled", async (ctx) => {
		await start(ctx, video.WEBGPU, "WebGPU");
		expectSteps(await record(list), 20);
		for (const asset of list) {
			loader.unload(asset);
		}
		expect(await record(list)).toEqual([0.5, 1]);
	});

	it("Canvas: the files alone", async (ctx) => {
		await start(ctx, video.CANVAS, "CANVAS");
		expect(await record(list)).toEqual([0.5, 1]);
	});
});
