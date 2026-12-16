import type { ShaderLanguage } from "../../../properties/shaders.ts";

/**
 * Colors for shader code: comments, keywords, types, numbers, functions and
 * the engine's own names. A reader's aid, not a parser: it goes by words.
 */

const words = (list: string): Set<string> => new Set(list.split(/\s+/));

const KEYWORDS: Record<ShaderLanguage, Set<string>> = {
	glsl: words(
		"attribute const uniform varying in out inout if else for while do return break continue discard struct precision highp mediump lowp layout flat smooth switch case default true false",
	),
	wgsl: words(
		"fn let var const struct return if else for while loop break continue continuing discard switch case default override alias true false uniform storage read write read_write function private",
	),
};

const TYPES: Record<ShaderLanguage, Set<string>> = {
	glsl: words(
		"void bool int uint float vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4 mat2 mat3 mat4 sampler2D sampler3D samplerCube sampler2DArray",
	),
	wgsl: words(
		"bool i32 u32 f32 f16 vec2 vec3 vec4 vec2f vec3f vec4f vec2i vec3i vec4i vec2u vec3u vec4u mat2x2f mat3x3f mat4x4f mat2x2 mat3x3 mat4x4 array sampler sampler_comparison texture_2d texture_3d texture_cube texture_2d_array texture_depth_2d",
	),
};

/** what the engine gives every effect: `apply`'s arguments aside */
const ENGINE =
	/^(ME_\w+|screen_texture|screen_uv|screen_sampler|screen_sampler_repeat|noise_uv|uSampler|uTexture|vColor|uUVYDir|uTime|apply)$/;

// In order: a comment, a preprocessor line, a WGSL attribute, a number, a
// word, anything else one character at a time. A number needs no guard
// before it: the digits of a name were taken with the name.
const TOKEN =
	/(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(^[ \t]*#[^\n]*)|(@\w+)|((?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[fiu]?(?!\w))|([A-Za-z_]\w*)|([\s\S])/gm;

/** a stretch of shader code, and what it is colored as: `null` for plain text */
export interface ShaderToken {
	kind: string | null;
	text: string;
}

/**
 * Shader code as colored text.
 * @param source - the code
 * @param language - the language it is written in
 * @returns the code in stretches, in order: plain text, and each colored
 * word with what it is (`mji-code-` and its kind is its class)
 */
export function highlightShader(
	source: string,
	language: ShaderLanguage,
): ShaderToken[] {
	const nodes: ShaderToken[] = [];
	let plain = "";
	const flush = (): void => {
		if (plain !== "") {
			nodes.push({ kind: null, text: plain });
			plain = "";
		}
	};
	const colored = (kind: string, text: string): void => {
		flush();
		nodes.push({ kind, text });
	};
	TOKEN.lastIndex = 0;
	for (
		let match = TOKEN.exec(source);
		match !== null;
		match = TOKEN.exec(source)
	) {
		const [text, comment, directive, attribute, number, word] = match as (
			| string
			| undefined
		)[] as [string, ...(string | undefined)[]];
		if (comment !== undefined) {
			colored("comment", text);
		} else if (directive !== undefined || attribute !== undefined) {
			colored("directive", text);
		} else if (number !== undefined) {
			colored("number", text);
		} else if (word !== undefined) {
			if (KEYWORDS[language].has(word)) {
				colored("keyword", text);
			} else if (TYPES[language].has(word)) {
				colored("type", text);
			} else if (ENGINE.test(word)) {
				colored("engine", text);
			} else if (/^\s*\(/.test(source.slice(TOKEN.lastIndex))) {
				// a word before a parenthesis: a function, called or defined
				colored("function", text);
			} else {
				plain += text;
			}
		} else {
			plain += text;
		}
	}
	flush();
	return nodes;
}
