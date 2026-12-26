import type Renderer from "../renderer.js";
import { FRAME_GLSL, FRAME_WGSL, FRAME_WGSL_MEMBERS } from "./frame.js";
import { rgba } from "./rgba.js";
import ShaderEffect from "./shadereffect.js";

// the WGSL twin of the GLSL body below — same logic, same uniform
// names, picked by the ShaderEffect base per renderer.shaderLanguage
const wgslFragment = `
struct GlowUniforms {
	uGlowColor : vec4f,
	uGlowWidth : f32,
	uGlowIntensity : f32,
	uTextureSize : vec2f,${FRAME_WGSL_MEMBERS}
};
@group(3) @binding(0) var<uniform> fx : GlowUniforms;
${FRAME_WGSL}
fn apply(color : vec4f, uv : vec2f) -> vec4f {
	if (color.a > 0.0) {
		return color;
	}
	// sample in a circle to create a soft glow (level-0: non-uniform flow)
	var a = 0.0;
	let texel = fx.uGlowWidth / fx.uTextureSize;
	for (var angle = 0.0; angle < 6.28; angle += 0.785) {
		let offset = vec2f(cos(angle), sin(angle)) * texel;
		a += frameTexelLevel(uv + offset).a;
	}
	a = a / 8.0 * fx.uGlowIntensity;
	if (a > 0.0) {
		// the color's alpha is the halo's opacity; premultiplied, as everything the batcher draws is
		let alpha = a * fx.uGlowColor.a;
		return vec4f(fx.uGlowColor.rgb * alpha, alpha) * vColor;
	}
	return color;
}
`;

/**
 * A shader effect that adds a colored glow around the sprite.
 * Similar to OutlineEffect but with a soft, blurred edge instead of a hard line.
 * Commonly used for power-ups, magic items, or selection highlights.
 * @category Effects
 * @see {@link Renderable#addPostEffect} for usage
 * @example
 * // blue glow for a magic item
 * mySprite.addPostEffect(new GlowEffect(renderer, {
 *     color: [0.2, 0.5, 1.0],
 *     intensity: 1.5,
 * }));
 * @example
 * // a faint white halo: the color's alpha is the halo's opacity
 * mySprite.addPostEffect(new GlowEffect(renderer, { color: [1.0, 1.0, 1.0, 0.5] }));
 */
export default class GlowEffect extends ShaderEffect {
	intensity: number;

	/**
	 * @param renderer - the current renderer instance
	 * @param [options] - effect options
	 * @param [options.color=[1.0, 1.0, 1.0]] - glow color as [r, g, b] or [r, g, b, a] (0.0–1.0); the alpha is the halo's opacity
	 * @param [options.width=3.0] - glow spread in pixels
	 * @param [options.intensity=1.0] - glow brightness multiplier
	 * @param [options.textureSize] - the size, `[width, height]`, of the texture its spread is measured in; by default the texture it draws: a sprite's own, alone or with other effects and at any scale or zoom, the screen for a camera's effect
	 */
	constructor(
		renderer: Renderer,
		options: {
			color?: number[];
			width?: number;
			intensity?: number;
			textureSize?: number[];
		} = {},
	) {
		super(renderer, {
			glsl: `
			uniform vec4 uGlowColor;
			uniform float uGlowWidth;
			uniform float uGlowIntensity;
			uniform vec2 uTextureSize;
			${FRAME_GLSL}
			vec4 apply(vec4 color, vec2 uv) {
				if (color.a > 0.0) {
					return color;
				}
				// sample in a circle to create a soft glow
				float a = 0.0;
				vec2 texel = uGlowWidth / uTextureSize;
				for (float angle = 0.0; angle < 6.28; angle += 0.785) {
					vec2 offset = vec2(cos(angle), sin(angle)) * texel;
					a += frameTexel(uv + offset).a;
				}
				a = a / 8.0 * uGlowIntensity;
				if (a > 0.0) {
					// the color's alpha is the halo's opacity; premultiplied, as everything the batcher draws is
					float alpha = a * uGlowColor.a;
					return vec4(uGlowColor.rgb * alpha, alpha) * vColor;
				}
				return color;
			}
			`,
			wgsl: wgslFragment,
		});

		const color = options.color ?? [1.0, 1.0, 1.0];
		const width = options.width ?? 3.0;
		this.intensity = options.intensity ?? 1.0;

		this.setUniform("uGlowColor", rgba(color));
		this.setUniform("uGlowWidth", width);
		this.setUniform("uGlowIntensity", this.intensity);
		// its spread is in texels: of the texture it draws, unless given one
		this._initTextureSize(options.textureSize, [256, 256]);
	}

	/**
	 * set the glow color
	 * @param color - glow color as [r, g, b] or [r, g, b, a] (0.0–1.0); the alpha is the halo's opacity
	 */
	setColor(color: number[]) {
		this.setUniform("uGlowColor", rgba(color));
	}

	/**
	 * set the glow intensity
	 * @param value - glow brightness multiplier
	 */
	setIntensity(value: number) {
		this.intensity = Math.max(0, value);
		this.setUniform("uGlowIntensity", this.intensity);
	}

	/**
	 * Measure the effect's spread in the texels of a texture of this size,
	 * rather than of the texture it draws (the default)
	 * @param width - texture width in pixels
	 * @param height - texture height in pixels
	 */
	setTextureSize(width: number, height: number) {
		this.setUniform("uTextureSize", new Float32Array([width, height]));
	}
}
