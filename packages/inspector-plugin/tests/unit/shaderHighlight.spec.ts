import { describe, expect, it } from "vitest";
import type { ShaderLanguage } from "../../src/properties/shaders.ts";
import { highlightShader } from "../../src/ui/docks/sections/shaderHighlight.ts";

// each colored word with what it was colored as, in the order of the code
function colored(source: string, language: ShaderLanguage): string[] {
	return highlightShader(source, language)
		.filter((node): node is HTMLElement => node instanceof HTMLElement)
		.map(
			(node) =>
				`${node.className.replace("mji-code-", "")}:${node.textContent}`,
		);
}

// the code back, as text
function text(source: string, language: ShaderLanguage): string {
	return highlightShader(source, language)
		.map((node) => node.textContent)
		.join("");
}

describe("the colors of shader code", () => {
	const GLSL = `#define STEPS 4
uniform float uStrength; // how much
/* the effect */
vec4 apply(vec4 color, vec2 uv) {
	vec3 tint = mix(color.rgb, vec3(1.0, .5, 2e-3), uStrength);
	return vec4(tint * texture2D(uSampler, uv).rgb, color.a);
}`;

	it("changes nothing of the code itself", () => {
		expect(text(GLSL, "glsl")).toBe(GLSL);
		expect(text("", "glsl")).toBe("");
	});

	it("tells GLSL's words apart", () => {
		const words = colored(GLSL, "glsl");
		expect(words).toContain("directive:#define STEPS 4");
		expect(words).toContain("keyword:uniform");
		expect(words).toContain("type:float");
		expect(words).toContain("comment:// how much");
		expect(words).toContain("comment:/* the effect */");
		expect(words).toContain("type:vec4");
		// the names the engine gives every effect
		expect(words).toContain("engine:apply");
		expect(words).toContain("engine:uSampler");
		// a word before a parenthesis is a function
		expect(words).toContain("function:mix");
		expect(words).toContain("function:texture2D");
		expect(words).toContain("keyword:return");
		expect(words).toContain("number:1.0");
		expect(words).toContain("number:.5");
		expect(words).toContain("number:2e-3");
		// a name of the author's own, and a field, are left as they are
		expect(words.some((word) => word.endsWith(":tint"))).toBe(false);
		expect(words.some((word) => word.endsWith(":rgb"))).toBe(false);
	});

	it("tells WGSL's words apart, which are not GLSL's", () => {
		const wgsl = `@group(3) @binding(0) var noise: texture_2d<f32>;
fn apply(color: vec4f, uv: vec2f) -> vec4f {
	let k = 0x1F + 2u;
	return color * ME_time;
}`;
		const words = colored(wgsl, "wgsl");
		expect(text(wgsl, "wgsl")).toBe(wgsl);
		expect(words).toContain("directive:@group");
		expect(words).toContain("directive:@binding");
		expect(words).toContain("keyword:var");
		expect(words).toContain("type:texture_2d");
		expect(words).toContain("type:f32");
		expect(words).toContain("keyword:fn");
		expect(words).toContain("engine:apply");
		expect(words).toContain("type:vec4f");
		expect(words).toContain("keyword:let");
		expect(words).toContain("number:0x1F");
		expect(words).toContain("number:2u");
		expect(words).toContain("engine:ME_time");
		// `fn` and `let` are only words in GLSL, `uniform` a keyword in both
		expect(colored("fn let", "glsl")).toEqual([]);
		expect(colored("vec4f", "glsl")).toEqual([]);
	});

	it("leaves what is in a comment alone", () => {
		expect(colored("// return vec4(1.0);", "glsl")).toEqual([
			"comment:// return vec4(1.0);",
		]);
		expect(colored("/* uniform\nfloat */ int", "glsl")).toEqual([
			"comment:/* uniform\nfloat */",
			"type:int",
		]);
	});

	it("starts over at each call", () => {
		// the pattern is kept between calls: a second must not start where
		// the first stopped
		expect(colored("return", "glsl")).toEqual(["keyword:return"]);
		expect(colored("return", "glsl")).toEqual(["keyword:return"]);
	});
});
