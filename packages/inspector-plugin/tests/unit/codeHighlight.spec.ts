import { describe, expect, it } from "vitest";
import {
	type CodeLanguage,
	highlightCode,
} from "../../src/ui/widgets/codeHighlight.ts";

// each colored word with what it was colored as, in the order of the code
function colored(source: string, language: CodeLanguage): string[] {
	return highlightCode(source, language)
		.filter((token) => token.kind !== null)
		.map((token) => `${String(token.kind)}:${token.text}`);
}

// the code back, as text
function text(source: string, language: CodeLanguage): string {
	return highlightCode(source, language)
		.map((token) => token.text)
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

	it("tells an action's JavaScript apart: strings, the names it is given, functions", () => {
		const action = `// a hundred coins, and the selection lifted
const coins = game.coins + 1_000;
$me.pos.y -= 0x10;
inspector.select(null);
console.log(\`given \${coins}\`, 'done', "twice");`;
		const words = colored(action, "javascript");
		expect(text(action, "javascript")).toBe(action);
		expect(words).toContain(
			"comment:// a hundred coins, and the selection lifted",
		);
		expect(words).toContain("keyword:const");
		expect(words).toContain("number:1_000");
		expect(words).toContain("number:0x10");
		// what an action is given: the selection and the plugin
		expect(words).toContain("engine:$me");
		expect(words).toContain("engine:inspector");
		expect(words).toContain("function:select");
		expect(words).toContain("keyword:null");
		expect(words).toContain("type:console");
		expect(words).toContain("function:log");
		expect(words).toContain("string:'done'");
		expect(words).toContain('string:"twice"');
		expect(words).toContain("string:`given ${coins}`");
		// a name of the author's own is left as it is
		expect(words.some((word) => word.endsWith(":coins"))).toBe(false);
	});

	it("colors a string not closed yet to the end of its line only, as it is typed", () => {
		const typing = `const a = "unfinished\nconst b = 2;`;
		const words = colored(typing, "javascript");
		expect(words).toContain('string:"unfinished');
		expect(words).toContain("keyword:const");
		expect(words).toContain("number:2");
		expect(text(typing, "javascript")).toBe(typing);
	});
});
