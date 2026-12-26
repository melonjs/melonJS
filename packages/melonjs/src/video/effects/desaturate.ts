import type Renderer from "../renderer.js";
import ColorMatrixEffect from "./colorMatrix.ts";

/**
 * A shader effect that desaturates (grayscales) the sprite.
 * Commonly used for disabled states, death effects, or petrification.
 * @category Effects
 * @see {@link Renderable#addPostEffect} for usage
 * @example
 * // full grayscale
 * mySprite.addPostEffect(new DesaturateEffect(renderer));
 * @example
 * // partial desaturation (50%)
 * mySprite.addPostEffect(new DesaturateEffect(renderer, { intensity: 0.5 }));
 */
export default class DesaturateEffect extends ColorMatrixEffect {
	intensity: number;

	/**
	 * @param renderer - the current renderer instance
	 * @param [options] - effect options
	 * @param [options.intensity=1.0] - desaturation intensity (0.0 = full color, 1.0 = grayscale)
	 */
	constructor(renderer: Renderer, options: { intensity?: number } = {}) {
		super(renderer);
		this.intensity =
			typeof options.intensity === "number" ? options.intensity : 1.0;
		this.saturate(1 - this.intensity);
	}

	/**
	 * set the desaturation intensity
	 * @param value - desaturation intensity (0.0 = full color, 1.0 = grayscale)
	 */
	setIntensity(value: number) {
		this.intensity = Math.max(0, Math.min(1, value));
		this.reset().saturate(1 - this.intensity);
	}
}
