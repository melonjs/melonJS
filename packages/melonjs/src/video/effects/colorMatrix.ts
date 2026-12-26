import { ColorMatrix } from "../../math/color_matrix.ts";
import type { Matrix3d } from "../../math/matrix3d.ts";
import type Renderer from "../renderer.js";
import ShaderEffect from "./shadereffect.js";

// the WGSL twin of the GLSL body below — same logic, same uniform
// names, picked by the ShaderEffect base per renderer.shaderLanguage
const wgslFragment = `
struct ColorMatrixUniforms {
	uColorMatrix : mat4x4f,
};
@group(3) @binding(0) var<uniform> fx : ColorMatrixUniforms;

fn apply(color : vec4f, uv : vec2f) -> vec4f {
	return fx.uColorMatrix * color;
}
`;

/**
 * A shader effect that applies a 4x4 color transformation matrix.
 * Provides chainable color adjustment methods that automatically update the GPU uniform.
 * @category Effects
 * @see {@link Renderable#addPostEffect} for usage
 * @example
 * // desaturate a sprite
 * mySprite.addPostEffect(new ColorMatrixEffect(renderer).saturate(0.0));
 * @example
 * // combine brightness + contrast on a camera
 * camera.addPostEffect(new ColorMatrixEffect(renderer).brightness(1.3).contrast(1.5));
 * @example
 * // update dynamically
 * effect.reset().brightness(1.5).saturate(0.5);
 */
export default class ColorMatrixEffect extends ShaderEffect {
	/**
	 * the internal color matrix
	 * @ignore
	 * @internal
	 */
	_matrix: ColorMatrix;

	/**
	 * @param renderer - the current renderer instance
	 * @param [options] - effect options
	 * @param [options.matrix] - an initial color matrix. Defaults to identity.
	 */
	constructor(renderer: Renderer, options: { matrix?: ColorMatrix } = {}) {
		super(renderer, {
			glsl: `
			uniform mat4 uColorMatrix;
			vec4 apply(vec4 color, vec2 uv) {
				return uColorMatrix * color;
			}
			`,
			wgsl: wgslFragment,
		});

		this._matrix = options.matrix || new ColorMatrix();
		this._syncUniform();
	}

	/**
	 * Push the current matrix values to the GPU.
	 * @ignore
	 * @internal
	 */
	_syncUniform() {
		this.setUniform("uColorMatrix", this._matrix.val);
	}

	/**
	 * Set the matrix to a blend of every pixel toward one color: `amount` of
	 * the way, scaled by the color's own alpha. What a flash or a tint is.
	 *
	 * Colors reach an effect premultiplied, so "this color, as opaque as the
	 * pixel" is the color times the pixel's alpha: the matrix's alpha column.
	 * @param color - the color to blend toward, as [r, g, b, a] (0.0–1.0)
	 * @param amount - how far (0.0 = the pixel's own color, 1.0 = the color)
	 * @ignore
	 * @internal
	 */
	_blendToward(color: ArrayLike<number>, amount: number) {
		const k = amount * color[3];
		const keep = 1 - k;
		// column-major: what red, green, blue and alpha each add to the result
		this._matrix
			.identity()
			.transform(
				keep,
				0,
				0,
				0,
				0,
				keep,
				0,
				0,
				0,
				0,
				keep,
				0,
				k * color[0],
				k * color[1],
				k * color[2],
				1,
			);
		this._syncUniform();
	}

	/**
	 * Reset the color matrix to identity (no color change).
	 * @returns this instance for chaining
	 */
	reset(): this {
		this._matrix.identity();
		this._syncUniform();
		return this;
	}

	/**
	 * Apply a brightness adjustment.
	 * @param amount - brightness multiplier (1.0 = normal, >1 brighter, <1 darker)
	 * @returns this instance for chaining
	 */
	brightness(amount: number): this {
		this._matrix.brightness(amount);
		this._syncUniform();
		return this;
	}

	/**
	 * Apply a contrast adjustment.
	 * @param amount - contrast multiplier (1.0 = normal, >1 more contrast, <1 less)
	 * @returns this instance for chaining
	 */
	contrast(amount: number): this {
		this._matrix.contrast(amount);
		this._syncUniform();
		return this;
	}

	/**
	 * Apply a saturation adjustment.
	 * @param amount - saturation level (0.0 = grayscale, 1.0 = normal, >1 over-saturated)
	 * @returns this instance for chaining
	 */
	saturate(amount: number): this {
		this._matrix.saturate(amount);
		this._syncUniform();
		return this;
	}

	/**
	 * Apply a hue rotation.
	 * @param angle - rotation angle in radians
	 * @returns this instance for chaining
	 */
	hueRotate(angle: number): this {
		this._matrix.hueRotate(angle);
		this._syncUniform();
		return this;
	}

	/**
	 * Apply a sepia tone.
	 * @param [amount=1.0] - sepia intensity (0.0 = original, 1.0 = full sepia)
	 * @returns this instance for chaining
	 */
	sepia(amount: number = 1.0): this {
		this._matrix.sepia(amount);
		this._syncUniform();
		return this;
	}

	/**
	 * Apply a color inversion.
	 * @param [amount=1.0] - inversion amount (0.0 = original, 1.0 = fully inverted)
	 * @returns this instance for chaining
	 */
	invertColors(amount: number = 1.0): this {
		this._matrix.invertColors(amount);
		this._syncUniform();
		return this;
	}

	/**
	 * Multiply the current matrix by another color matrix.
	 * @param matrix - the matrix to multiply with
	 * @returns this instance for chaining
	 */
	multiply(matrix: ColorMatrix): this {
		this._matrix.multiply(matrix);
		this._syncUniform();
		return this;
	}

	/**
	 * Multiplies the current matrix with a transform described by individual values.
	 * Accepts either 6 values (2D affine: a, b, c, d, e, f) or 16 values (full 4x4 column-major).
	 * @param args - 6 or 16 numeric values
	 * @returns this instance for chaining
	 */
	transform(...args: number[]): this {
		// (6 values or 16: the matrix checks, and says so)
		this._matrix.transform(...(args as Parameters<Matrix3d["transform"]>));
		this._syncUniform();
		return this;
	}
}
