import BlendEffect from "../effects/blendEffect.js";
import AdvancedBlend from "../gpu/advancedblend.js";

/**
 * {@link AdvancedBlend} for the WebGPU renderer.
 *
 * A mask needs nothing here: every target is drawn with the renderer's one
 * stencil, so the draw is masked on its way into `target`.
 * @ignore
 * @internal
 */
export default class WebGPUAdvancedBlend extends AdvancedBlend {
	/** @override */
	warm() {
		const renderer = this.renderer;
		if (renderer._canWarm() === false || this.warmEffect() === false) {
			return;
		}
		const { width, height } = renderer.getCanvas();
		this.target ??= this.createTarget(width, height);
		// the draw into the target, which has these modes drawn as "normal"
		void renderer.pipelineCache.warm(
			"quad",
			"triangle-list",
			"normal",
			true,
			"none",
			undefined,
			renderer.preferredFormat,
			1,
		);
	}

	/**
	 * Make the shader, and the pipelines that mix with it. It is one shader
	 * for all the modes: the mode is a value it reads.
	 * @returns {boolean} false when it cannot run on this device
	 */
	warmEffect() {
		const renderer = this.renderer;
		this.effect ??= new BlendEffect(renderer);
		const effect = this.effect;
		if (effect.enabled !== true || effect.wgslRealization?.valid !== true) {
			return false;
		}
		const family = renderer._effectFamily(effect);
		for (const [format, sampleCount] of renderer._sceneTargets()) {
			void renderer.pipelineCache.warm(
				family,
				"triangle-list",
				"normal",
				true,
				"none",
				undefined,
				format,
				sampleCount,
			);
		}
		return true;
	}
}
