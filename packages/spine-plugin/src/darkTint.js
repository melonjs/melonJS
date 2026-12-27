import { loader, ShaderEffect } from "melonjs";

/**
 * additional import for TypeScript
 * @import { CanvasRenderer, WebGLRenderer, WebGPURenderer } from "melonjs";
 */

/**
 * The second color of Spine's two-color tint, which the engine's mesh shader
 * does not have. The first one is the color of the vertices, and has been
 * applied: what is added is `(tex.a - tex.rgb) × dark`, as faded as the rest
 * (`color.a` is the texture's alpha times the fade).
 */
const DARK_TINT = {
	glsl: `
uniform vec3 uDark;
vec4 apply(vec4 color, vec2 uv) {
	vec4 texel = texture2D(uSampler, uv);
	float fade = color.a / max(texel.a, 0.001);
	return vec4(color.rgb + (texel.a - texel.rgb) * uDark * fade, color.a);
}`,
	wgsl: `
struct DarkTint { uDark : vec3f, };
@group(3) @binding(0) var<uniform> fx : DarkTint;
fn apply(color : vec4f, uv : vec2f) -> vec4f {
	let texel = textureSample(uTexture, uSampler, uv);
	let fade = color.a / max(texel.a, 0.001);
	return vec4f(color.rgb + (texel.a - texel.rgb) * fx.uDark * fade, color.a);
}`,
};

// as an asset of the loader's, which builds those behind the loading screen
const ASSET = {
	name: "@melonjs/spine-plugin/dark-tint",
	type: "shader",
	data: DARK_TINT,
};

// the effect of each renderer, shared by every skeleton it draws
const effects = new WeakMap();

const isUsable = (effect) => {
	return typeof effect !== "undefined" && effect.destroyed !== true;
};

/**
 * Have the effect built with the assets being loaded, and not as the first
 * skeleton with a dark color is drawn.
 * @param {CanvasRenderer|WebGLRenderer|WebGPURenderer} renderer - the renderer
 * @ignore
 */
export function loadDarkTint(renderer) {
	if (renderer.type === "CANVAS" || isUsable(effects.get(renderer))) {
		return;
	}
	// (one made for the renderer of an application since gone)
	loader.unload(ASSET);
	loader.load(
		ASSET,
		() => {
			const effect = loader.getShader(ASSET.name);
			if (effect._renderer === renderer) {
				effects.set(renderer, effect);
			}
		},
		// made at the first draw, then
		() => {},
	);
}

/**
 * The effect, with the values of its last use.
 * @param {WebGLRenderer|WebGPURenderer} renderer - the renderer
 * @returns {ShaderEffect} the effect
 * @ignore
 */
export function getDarkTint(renderer) {
	let effect = effects.get(renderer);
	// `loader.unloadAll()` frees it with the rest
	if (!isUsable(effect)) {
		effect = new ShaderEffect(renderer, DARK_TINT);
		effect.shared = true;
		effects.set(renderer, effect);
	}
	return effect;
}
