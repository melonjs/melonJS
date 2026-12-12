/**
 * On a melonJS older than the plugin, `plugin.register` must be the one to
 * refuse it, with its version mismatch error: the plugin's constructor runs
 * first, and must not fail on what the older engine lacks. Here melonJS is
 * one without `GLTFUtils`, which came with 20.20.
 */
import { plugin } from "melonjs";
import { describe, expect, it, vi } from "vitest";
import { GLTFCompressionPlugin } from "../src/index.ts";

vi.mock("melonjs", async (importOriginal) => {
	const melonjs = await importOriginal<typeof import("melonjs")>();
	return { ...melonjs, GLTFUtils: undefined };
});

describe("on a melonJS without GLTFUtils", () => {
	it("the plugin is made, and asks for the version that has it", () => {
		const instance = new GLTFCompressionPlugin();
		expect(instance).toBeInstanceOf(plugin.BasePlugin);
		// what `plugin.register` compares with the engine's version
		expect(instance.version).toBe("20.20.0");
	});
});
