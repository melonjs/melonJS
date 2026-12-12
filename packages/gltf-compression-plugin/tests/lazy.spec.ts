/**
 * Each decoder is downloaded the first time a model needs it, and not before:
 * registering the plugin downloads none, a meshopt model downloads meshopt
 * alone, a Draco model Draco, a KTX2 texture the Basis transcoder. In a file
 * of its own, so that the page has loaded nothing else.
 */
import { type Application, plugin } from "melonjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GLTFCompressionPlugin } from "../src/index.ts";
import { once, whileUsed } from "../src/load.ts";
import { createApp, loadGLTF, loadImage, withFakeTimers } from "./helpers.ts";

/**
 * whether the page has downloaded a module whose address names `module`
 * @param module - part of the module's address
 */
const downloaded = (module: string) => {
	return performance.getEntriesByType("resource").some((entry) => {
		return entry.name.includes(module);
	});
};

describe("the decoders", () => {
	let app: Application;

	beforeAll(async () => {
		app = await createApp();
	});

	afterAll(() => {
		app.destroy();
	});

	it("are each downloaded when a model first needs it", async () => {
		plugin.register(GLTFCompressionPlugin);
		expect(downloaded("meshoptimizer")).toBe(false);
		expect(downloaded("draco_module")).toBe(false);
		expect(downloaded("basis_module")).toBe(false);

		await loadGLTF("rock-meshopt.glb");
		expect(downloaded("meshoptimizer")).toBe(true);
		expect(downloaded("draco_module")).toBe(false);
		expect(downloaded("basis_module")).toBe(false);

		await loadGLTF("rock-draco.glb");
		expect(downloaded("draco_module")).toBe(true);
		expect(downloaded("basis_module")).toBe(false);

		await loadImage("quadrants-uastc.ktx2");
		expect(downloaded("basis_module")).toBe(true);
	});
});

describe("a decoder's load", () => {
	it("is shared by every caller", async () => {
		let starts = 0;
		const load = once(() => {
			starts++;
			return Promise.resolve(starts);
		});
		expect(await Promise.all([load(), load(), load()])).toEqual([1, 1, 1]);
		expect(starts).toBe(1);
	});

	it("is tried again after a failure", async () => {
		let starts = 0;
		const load = once(() => {
			starts++;
			return starts === 1
				? Promise.reject(new Error("offline"))
				: Promise.resolve("ready");
		});
		await expect(load()).rejects.toThrow("offline");
		expect(await load()).toBe("ready");
		expect(starts).toBe(2);
	});

	it("is let go a while after its last use, and loaded again when needed", async () => {
		await withFakeTimers(async () => {
			let starts = 0;
			const use = whileUsed(() => {
				return Promise.resolve(++starts);
			}, 1000);
			const which = (module: number) => {
				return module;
			};
			expect(await use(which)).toBe(1);
			vi.advanceTimersByTime(999);
			// a use in time keeps it, and waits again from there
			expect(await use(which)).toBe(1);
			vi.advanceTimersByTime(999);
			expect(await use(which)).toBe(1);
			vi.advanceTimersByTime(1000);
			expect(await use(which)).toBe(2);
		});
	});

	it("is kept for as long as a task runs", async () => {
		await withFakeTimers(async () => {
			let starts = 0;
			const use = whileUsed(() => {
				return Promise.resolve(++starts);
			}, 1000);
			let finish = () => {};
			const long = use((module) => {
				return new Promise<number>((resolve) => {
					finish = () => {
						resolve(module);
					};
				});
			});
			await Promise.resolve();
			await use((module) => {
				return module;
			});
			// the first task is still running: no timer to let go
			vi.advanceTimersByTime(5000);
			expect(
				await use((module) => {
					return module;
				}),
			).toBe(1);
			finish();
			expect(await long).toBe(1);
			vi.advanceTimersByTime(1000);
			expect(
				await use((module) => {
					return module;
				}),
			).toBe(2);
		});
	});

	it("is let go after a task that throws", async () => {
		await withFakeTimers(async () => {
			let starts = 0;
			const use = whileUsed(() => {
				return Promise.resolve(++starts);
			}, 1000);
			await expect(
				use(() => {
					throw new Error("damaged model");
				}),
			).rejects.toThrow("damaged model");
			vi.advanceTimersByTime(1000);
			expect(
				await use((module) => {
					return module;
				}),
			).toBe(2);
		});
	});

	it("is tried again by the next task after it fails to load", async () => {
		let starts = 0;
		const use = whileUsed(() => {
			starts++;
			return starts === 1
				? Promise.reject(new Error("offline"))
				: Promise.resolve("ready");
		});
		const which = (module: string) => {
			return module;
		};
		await expect(use(which)).rejects.toThrow("offline");
		expect(await use(which)).toBe("ready");
		expect(starts).toBe(2);
	});
});
