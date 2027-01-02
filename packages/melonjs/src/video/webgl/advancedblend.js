import BlendEffect from "../effects/blendEffect.js";
import AdvancedBlend from "../gpu/advancedblend.js";

/**
 * {@link AdvancedBlend} for the WebGL renderer.
 * @ignore
 * @internal
 */
export default class WebGLAdvancedBlend extends AdvancedBlend {
	/** @override */
	warm() {
		const renderer = this.renderer;
		const gl = renderer.gl;
		if (gl === null || gl.isContextLost?.() === true) {
			return;
		}
		if (this.effect === undefined) {
			const previous = renderer.currentProgram;
			try {
				this.effect = new BlendEffect(renderer);
			} finally {
				renderer._restoreProgram(previous);
			}
		}
		// the target only outside any pass or bracket, for the same reason as
		// the effect targets in `_warmPostEffects`
		if (
			this.target === undefined &&
			renderer._postEffects.depth === 0 &&
			this.isOpen !== true
		) {
			const { width, height } = renderer.getCanvas();
			renderer.flush();
			this.target = this.createTarget(width, height);
			renderer.invalidateTextureUnit(0);
		}
	}
}
