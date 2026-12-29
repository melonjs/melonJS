import { afterEach, describe, expect, it, vi } from "vitest";
import { Application, boot, event, loader, video } from "../src/index.js";
import { shaderList } from "../src/loader/cache.js";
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
	// a game's own effects, each with a source of its own
	const effect = (name, amount) => {
		return {
			name,
			type: "shader",
			data: {
				glsl: `vec4 apply(vec4 color, vec2 uv) { return color * ${amount}; }`,
				wgsl: `fn apply(color: vec4f, uv: vec2f) -> vec4f { return color * ${amount}; }`,
			},
		};
	};
	const effects = [
		effect("fx1", "0.91"),
		effect("fx2", "0.92"),
		effect("fx3", "0.93"),
	];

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
		vi.restoreAllMocks();
		for (const asset of [...list, ...effects]) {
			loader.unload(asset);
		}
		app?.destroy();
		app = undefined;
	});

	/** follow a renderer's warm-up, with what was linked at each step */
	const follow = (renderer, assets) => {
		const steps = [];
		const linked = () => {
			return ["mesh", "litMesh"].every((name) => {
				const variants = renderer.batchers.get(name).shaderVariants;
				return assets.every(({ name: id }) => {
					const { _effectId } = shaderList[id];
					return (
						variants.has(`effect|${_effectId}|0`) &&
						variants.has(`effect|${_effectId}|1`)
					);
				});
			});
		};
		renderer._warmProgress.watch((share) => {
			steps.push({ share, linked: linked() });
		});
		return steps;
	};

	it("WebGL: a step for each program linked", async (ctx) => {
		const renderer = await start(ctx, video.WEBGL, "WebGL");
		const units = vi.spyOn(renderer._warmProgress, "add");
		expectSteps(await record(list), 15);
		// the two mesh batchers, the tile layers, and the first draws
		expect(units).toHaveBeenCalledTimes(4);
		// all linked already: the files alone, as with nothing to compile
		for (const asset of list) {
			loader.unload(asset);
		}
		expect(await record(list)).toEqual([0.5, 1]);
	});

	it("WebGL: a custom shader that comes while others compile is counted at once", async (ctx) => {
		const renderer = await start(ctx, video.WEBGL, "WebGL");
		await loader.load(effects[0]);
		await renderer.prewarm();
		// one more, then two others while that one is still being linked: what
		// a preload does as its shaders come in one after the other
		await loader.load(effects[1]);
		const steps = follow(renderer, effects.slice(1));
		const second = renderer.prewarm();
		loader.load(effects[2], () => {});
		await Promise.all([second, renderer.prewarm()]);
		const shares = steps.map(({ share }) => {
			return share;
		});
		// it said 1 with the second one linked, and the third not started
		expect(shares.indexOf(1)).toBe(shares.length - 1);
		expect(steps.at(-1).linked).toBe(true);
		// two fog states in two batchers for each of the two
		expect(shares.length).toBeGreaterThan(8);
	});

	it("WebGL: the first draws of a custom shader are steps too", async (ctx) => {
		const renderer = await start(ctx, video.WEBGL, "WebGL");
		await renderer.prewarm();
		// a graphics card, whatever this runs on: a software one draws nothing
		renderer.GPURenderer = "test";
		const drawn = vi
			.spyOn(FirstDraws.prototype, "_step")
			.mockImplementation(() => {});
		vi.spyOn(FirstDraws.prototype, "_settled").mockImplementation(() => {});
		for (const asset of effects) {
			await loader.load(asset);
		}
		const steps = follow(renderer, effects);
		await renderer.prewarm();
		expect(drawn).toHaveBeenCalled();
		// all linked, and not said to be done: the draws are still to come
		const left = steps.filter(({ share, linked }) => {
			return linked && share < 1;
		});
		expect(left.length).toBeGreaterThan(2);
		expect(steps.at(-1).share).toBe(1);
	});

	it.for([
		["WebGL", video.WEBGL, 12],
		["WebGPU", video.WEBGPU, 12],
	])(
		"%s: a preload of custom shaders moves with each of them",
		async ([name, id, atLeast], ctx) => {
			await start(ctx, id, name);
			// the engine's own are ready: what is left is the custom ones
			await record(list);
			const values = await record(effects);
			expect(values.length).toBeGreaterThan(atLeast);
			for (let i = 1; i < values.length; i++) {
				expect(values[i]).toBeGreaterThan(values[i - 1]);
			}
		},
	);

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
