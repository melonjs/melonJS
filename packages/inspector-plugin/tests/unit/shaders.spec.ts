import { Renderable } from "melonjs";
import { describe, expect, it } from "vitest";
import { effectsOf } from "../../src/properties/shaders.ts";

// a renderable with effects as the engine keeps them, whatever made them
function withEffects(...effects: unknown[]): Renderable {
	return Object.assign(new Renderable(0, 0, 4, 4), { postEffects: effects });
}

class GlowEffect {
	enabled = true;
	_renderer: { shaderLanguage?: string };
	_fragmentBody: unknown = "vec4 apply(vec4 c, vec2 uv) { return c; }";
	_uniformValues = new Map<string, unknown>();
	_extraTextures = new Map<string, unknown>();
	constructor(language?: string) {
		this._renderer = language === undefined ? {} : { shaderLanguage: language };
	}
}

describe("reading the shader effects of a renderable", () => {
	it("has none for what has no effect, or keeps them another way", () => {
		expect(effectsOf(new Renderable(0, 0, 1, 1))).toEqual([]);
		expect(effectsOf(withEffects())).toEqual([]);
		expect(
			effectsOf(Object.assign(new Renderable(0, 0, 1, 1), { postEffects: 3 })),
		).toEqual([]);
		// what is no effect at all is left out
		expect(effectsOf(withEffects(null, "glow", 4))).toEqual([]);
	});

	it("says whether each is on, and why not", () => {
		const on = new GlowEffect("glsl");
		const off = new GlowEffect("glsl");
		off.enabled = false;
		const canvas = new GlowEffect();
		const wgslOnly = new GlowEffect("glsl");
		wgslOnly._fragmentBody = { wgsl: "fn apply() {}" };
		const shared = Object.assign(new GlowEffect("wgsl"), { shared: true });
		shared._fragmentBody = { glsl: "void main() {}", wgsl: "fn apply() {}" };
		const gone = Object.assign(new GlowEffect("glsl"), { destroyed: true });
		const effects = effectsOf(
			withEffects(on, off, canvas, wgslOnly, shared, gone),
		);
		expect(effects.map((effect) => [effect.status, effect.active])).toEqual([
			["on", true],
			["off", false],
			["off: this renderer runs no shader (Canvas)", false],
			["off: it has no GLSL source", false],
			["on · shared", true],
			["destroyed", false],
		]);
		expect(effects[0].name).toBe("GlowEffect");
		expect(effects.map((effect) => effect.running)).toEqual([
			"glsl",
			"glsl",
			null,
			"glsl",
			"wgsl",
			"glsl",
		]);
	});

	it("reads the source in each language it is written in", () => {
		const both = new GlowEffect("wgsl");
		both._fragmentBody = { glsl: "g", wgsl: "w", other: "x", empty: "" };
		const none = new GlowEffect("glsl");
		none._fragmentBody = undefined;
		const [plain, two, without] = effectsOf(
			withEffects(new GlowEffect("glsl"), both, none),
		);
		expect(Object.keys(plain.sources)).toEqual(["glsl"]);
		expect(two.sources).toEqual({ glsl: "g", wgsl: "w" });
		expect(without.sources).toEqual({});
		// one that keeps no source says nothing of which it lacks
		expect(without.status).toBe("on");
	});

	it("lists the values a game gave, and not the engine's own", () => {
		const effect = new GlowEffect("glsl");
		effect._uniformValues.set("uStrength", 0.5);
		effect._uniformValues.set("uColor", new Float32Array([1, 0.25, 0]));
		effect._uniformValues.set("uOffsets", [0.123456, 2]);
		effect._uniformValues.set("uOn", true);
		effect._uniformValues.set("uMany", new Float32Array(20));
		effect._uniformValues.set("uProjectionMatrix", new Float32Array(16));
		effect._uniformValues.set("uSampler", 0);
		effect._uniformValues.set("ME_time", 12);
		const [read] = effectsOf(withEffects(effect));
		expect(read.uniforms).toEqual([
			["uStrength", 0.5],
			["uColor", "1, 0.25, 0"],
			["uOffsets", "0.123, 2"],
			["uOn", true],
			["uMany", `${new Array(16).fill("0").join(", ")}… (20 values)`],
		]);
	});

	it("lists the pictures it samples, with their size and how they wrap", () => {
		const effect = new GlowEffect("glsl");
		effect._extraTextures.set("uNoise", {
			image: { width: 256, height: 128 },
			repeat: "repeat",
		});
		effect._extraTextures.set("uMask", {
			image: { width: 8, height: 8 },
			repeat: "no-repeat",
		});
		effect._extraTextures.set("uLive", { image: null });
		const [read] = effectsOf(withEffects(effect));
		expect(read.textures).toEqual([
			["uNoise", "texture 256 × 128, repeat"],
			["uMask", "texture 8 × 8"],
			["uLive", "texture"],
		]);
	});

	it("leaves out an effect that cannot be read, and keeps the others", () => {
		const broken = {
			get enabled(): boolean {
				throw new Error("no");
			},
		};
		const effects = effectsOf(withEffects(broken, new GlowEffect("glsl")));
		expect(effects.map((effect) => effect.name)).toEqual(["GlowEffect"]);
	});
});
