import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { boot, event, loader } from "../src/index.js";
import { shaderList } from "../src/loader/cache.js";
import WarmProgress from "../src/video/gpu/warm_progress.ts";

/**
 * `LOADER_PROGRESS` also follows the shaders a preload compiles.
 *
 * It counted the files alone, so a loading bar was full, and looked stuck,
 * for as long as the shaders took after the last file: over a second on a
 * first visit. The files are 70% of the way now and the shaders the rest,
 * and 1 means that both are done.
 *
 * The renderer is a stand-in whose shaders compile when the test says so.
 */
describe("loader.preload progress, with shaders to compile", () => {
	const pending = new Map();
	const deferred = (name, type = "sp-deferred") => {
		return { name, type, src: name };
	};
	const flush = () => {
		return new Promise((resolve) => {
			setTimeout(resolve, 0);
		});
	};
	const finish = async (name, ok = true) => {
		const entry = pending.get(name);
		pending.delete(name);
		if (ok) {
			entry.onload();
		} else {
			entry.onerror(new Error(name));
		}
		await flush();
	};

	/** a renderer that has `counts[n]` shaders to compile on its nth warm-up */
	const makeRenderer = (counts, shaderLanguage = "glsl") => {
		const renderer = {
			shaderLanguage,
			_warmProgress: new WarmProgress(),
			runs: [],
			prewarm() {
				const count = counts[renderer.runs.length] ?? 0;
				const run = { compiled: 0 };
				renderer.runs.push(run);
				if (count === 0) {
					return Promise.resolve();
				}
				const advance = renderer._warmProgress.add(count);
				return new Promise((resolve, reject) => {
					run.compile = async (n = 1) => {
						run.compiled += n;
						advance(run.compiled / count);
						if (run.compiled === count) {
							resolve();
						}
						await flush();
					};
					run.fail = async () => {
						reject(new Error("lost"));
						await flush();
					};
				});
			},
		};
		return renderer;
	};
	const start = (counts, { prewarm = true, shaderLanguage } = {}) => {
		const renderer = makeRenderer(counts, shaderLanguage);
		event.emit(event.GAME_INIT, { renderer, settings: { prewarm } });
		return renderer;
	};

	let steps = [];
	const onProgress = (value, asset) => {
		steps.push([Number(value.toFixed(4)), asset?.name]);
	};
	const onComplete = () => {
		steps.push("complete");
	};
	const values = () => {
		return steps.filter(Array.isArray).map(([value]) => {
			return value;
		});
	};
	const last = () => {
		return steps[steps.length - 1];
	};

	beforeAll(() => {
		boot();
		loader.setParser("sp-deferred", (asset, onload, onerror) => {
			pending.set(asset.name, { onload, onerror });
			return 1;
		});
		event.on(event.LOADER_PROGRESS, onProgress);
		event.on(event.LOADER_COMPLETE, onComplete);
	});

	afterEach(() => {
		// whatever happened, a value never goes back and never passes 1
		const all = values();
		expect(all).toEqual(
			[...all].sort((a, b) => {
				return a - b;
			}),
		);
		expect(Math.max(0, ...all)).toBeLessThanOrEqual(1);
		steps = [];
		pending.clear();
	});

	afterAll(() => {
		event.off(event.LOADER_PROGRESS, onProgress);
		event.off(event.LOADER_COMPLETE, onComplete);
		event.emit(event.GAME_INIT, undefined);
	});

	it("moves with each shader once the files are in, and ends at 1", async () => {
		const renderer = start([0, 3]);
		const preload = loader.preload(
			[deferred("a"), deferred("b")],
			undefined,
			false,
		);
		await flush();
		await finish("a");
		await finish("b");
		const files = values().length;
		expect(last()[0]).toBeLessThan(1);

		await renderer.runs[1].compile();
		const one = last()[0];
		await renderer.runs[1].compile();
		const two = last()[0];
		expect(two).toBeGreaterThan(one);
		expect(two).toBeLessThan(1);
		expect(values().length).toBeGreaterThan(files);

		await renderer.runs[1].compile();
		await preload;
		expect(values().at(-1)).toBe(1);
		expect(
			values().filter((value) => {
				return value === 1;
			}),
		).toHaveLength(1);
		// 1 comes just before the preload completes
		expect(steps.slice(-2)).toEqual([[1, "b"], "complete"]);
	});

	it("counts the shaders compiled while the files are on their way", async () => {
		const renderer = start([10, 0]);
		const preload = loader.preload(
			[deferred("a"), deferred("b")],
			undefined,
			false,
		);
		await flush();
		await finish("a");
		const half = last()[0];
		// 70% for the files, half of them in
		expect(half).toBeCloseTo(0.35, 4);
		for (let i = 0; i < 9; i++) {
			await renderer.runs[0].compile();
		}
		expect(last()[0]).toBeGreaterThan(half + 0.15);
		expect(last()[0]).toBeLessThan(0.65);
		await renderer.runs[0].compile();
		await finish("b");
		await preload;
		expect(steps.slice(-2)).toEqual([[1, "b"], "complete"]);
	});

	it("gives the last asset loaded with every step", async () => {
		const renderer = start([2, 2]);
		const preload = loader.preload(
			[deferred("a"), deferred("b")],
			undefined,
			false,
		);
		await flush();
		// nothing has loaded yet: there is no asset to give
		await renderer.runs[0].compile();
		expect(steps).toEqual([]);
		await finish("a");
		await renderer.runs[0].compile();
		expect(last()[1]).toBe("a");
		await finish("b");
		await renderer.runs[1].compile(2);
		await preload;
		for (const [, name] of steps.filter(Array.isArray)) {
			expect(["a", "b"]).toContain(name);
		}
	});

	it("still ends at 1 when the warm-up fails", async () => {
		const renderer = start([0, 4]);
		const preload = loader.preload([deferred("a")], undefined, false);
		await flush();
		await finish("a");
		await renderer.runs[1].compile();
		await renderer.runs[1].fail();
		await preload;
		expect(steps.slice(-2)).toEqual([[1, "a"], "complete"]);
	});

	it.each([
		["nothing left to compile", [0, 0], {}],
		["`prewarm` off", [5, 5], { prewarm: false }],
		["a renderer without shaders (Canvas)", [0, 0], { shaderLanguage: null }],
	])("follows the files alone with %s", async (_, counts, options) => {
		start(counts, options);
		const preload = loader.preload(
			[deferred("a"), deferred("b"), deferred("c"), deferred("d")],
			undefined,
			false,
		);
		await flush();
		for (const name of ["a", "b", "c", "d"]) {
			await finish(name);
		}
		await preload;
		expect(steps).toEqual([
			[0.25, "a"],
			[0.5, "b"],
			[0.75, "c"],
			[1, "d"],
			"complete",
		]);
	});

	it("keeps room from the start for the shaders the preload brings", async () => {
		loader.setParser("shader", (asset, onload, onerror) => {
			pending.set(asset.name, { onload, onerror });
			return 1;
		});
		const renderer = start([0, 2]);
		const preload = loader.preload(
			[deferred("glow", "shader"), deferred("a")],
			undefined,
			false,
		);
		await flush();
		await finish("a");
		expect(last()[0]).toBeCloseTo(0.35, 4);
		await finish("glow");
		expect(last()[0]).toBeCloseTo(0.7, 4);
		await renderer.runs[1].compile();
		expect(last()[0]).toBeCloseTo(0.85, 4);
		await renderer.runs[1].compile();
		await preload;
		expect(values().at(-1)).toBe(1);
		delete shaderList.glow;
	});

	it("leaves most of the shaders' part to the custom shaders, when there are many", async () => {
		loader.setParser("shader", (asset, onload, onerror) => {
			pending.set(asset.name, { onload, onerror });
			return 1;
		});
		const names = ["fx1", "fx2", "fx3", "fx4", "fx5"];
		const renderer = start([4, 10]);
		const preload = loader.preload(
			[
				deferred("a"),
				...names.map((name) => {
					return deferred(name, "shader");
				}),
			],
			undefined,
			false,
		);
		await flush();
		await finish("a");
		expect(last()[0]).toBeCloseTo(0.7 / 6, 4);
		// the engine's own shaders, about as much work as five custom ones
		await renderer.runs[0].compile(4);
		expect(last()[0]).toBeCloseTo(0.7 / 6 + 0.15, 4);
		for (const name of names) {
			await finish(name);
		}
		expect(last()[0]).toBeCloseTo(0.85, 4);
		await renderer.runs[1].compile(5);
		expect(last()[0]).toBeCloseTo(0.925, 4);
		await renderer.runs[1].compile(5);
		await preload;
		expect(values().at(-1)).toBe(1);
	});

	it("a preload started while the shaders compile joins the bar", async () => {
		const renderer = start([0, 2, 0, 2]);
		const first = loader.preload([deferred("a")], undefined, false);
		await flush();
		await finish("a");
		await renderer.runs[1].compile();
		const second = loader.preload(
			[deferred("b"), deferred("c")],
			undefined,
			false,
		);
		await flush();
		await renderer.runs[1].compile();
		await first;
		// the first one is complete, the second still has its files to load
		expect(values().at(-1)).toBeLessThan(1);
		await finish("b");
		await finish("c");
		expect(values().at(-1)).toBeLessThan(1);
		await renderer.runs[3].compile(2);
		await second;
		expect(steps.slice(-2)).toEqual([[1, "c"], "complete"]);

		// both done: the next one counts from zero
		expect(values().at(-1)).toBe(1);
		steps = [];
		const third = loader.preload(
			[deferred("d"), deferred("e")],
			undefined,
			false,
		);
		await flush();
		await finish("d");
		await finish("e");
		await third;
		expect(values()).toEqual([0.5, 1]);
	});

	it("stays short of 1 with a failed asset, and gets there once it is reloaded", async () => {
		const renderer = start([2, 0]);
		const preload = loader.preload(
			[deferred("a"), deferred("bad")],
			undefined,
			false,
		);
		preload.catch(() => {});
		await flush();
		await finish("a");
		await renderer.runs[0].compile(2);
		await finish("bad", false);
		await expect(preload).rejects.toBeDefined();
		expect(values().at(-1)).toBeLessThan(1);

		loader.reload("bad");
		await finish("bad");
		expect(steps.slice(-2)).toEqual([[1, "bad"], "complete"]);
	});

	it("a preload that throws on an unknown asset type leaves nothing behind", async () => {
		start([0, 0, 0, 0]);
		expect(() => {
			void loader.preload(
				[{ name: "x", type: "sp-unknown" }],
				undefined,
				false,
			);
		}).toThrow();
		const preload = loader.preload(
			[deferred("a"), deferred("b")],
			undefined,
			false,
		);
		await flush();
		await finish("a");
		await finish("b");
		await preload;
		expect(values()).toEqual([0.5, 1]);
	});

	it("a listener that throws on a shader step, or on the last one, does not stop the preload", async () => {
		const renderer = start([0, 2]);
		const raised = [];
		const onError = (error) => {
			raised.push(error.message);
			error.preventDefault();
		};
		const broken = (value) => {
			// each step but the file's own
			if (value > 0.7) {
				throw new Error(`broken bar at ${value}`);
			}
		};
		window.addEventListener("error", onError);
		event.on(event.LOADER_PROGRESS, broken);
		try {
			const preload = loader.preload([deferred("a")], undefined, false);
			await flush();
			await finish("a");
			await renderer.runs[1].compile();
			await renderer.runs[1].compile();
			await expect(preload).resolves.toBeUndefined();
			// and the error is not swallowed
			expect(raised).toHaveLength(2);
			expect(raised[0]).toMatch(/broken bar at 0.85/);
			expect(raised[1]).toMatch(/broken bar at 1/);
		} finally {
			event.off(event.LOADER_PROGRESS, broken);
			window.removeEventListener("error", onError);
		}
	});
});

describe("WarmProgress", () => {
	it("tells a watcher the share done of what was left when it started", () => {
		const progress = new WarmProgress();
		const first = progress.add(4);
		first(0.5);
		const seen = [];
		const stop = progress.watch((share) => {
			seen.push(share);
		});
		first(0.75);
		first(1);
		expect(seen).toEqual([0.5, 1]);
		stop();
		progress.add(2)(1);
		expect(seen).toEqual([0.5, 1]);
	});

	it("says when there is work to do, before any of it is done", () => {
		const progress = new WarmProgress();
		const seen = [];
		progress.watch((share) => {
			seen.push(share);
		});
		expect(seen).toEqual([]);
		progress.add(3);
		expect(seen).toEqual([0]);
		// nothing to do is not work
		progress.add(0);
		expect(seen).toEqual([0]);
	});

	it("neither goes back nor past the end", () => {
		const progress = new WarmProgress();
		const seen = [];
		progress.watch((share) => {
			seen.push(share);
		});
		const advance = progress.add(2);
		advance(0.5);
		advance(0.25);
		advance(3);
		expect(seen).toEqual([0, 0.5, 1]);
	});
});
