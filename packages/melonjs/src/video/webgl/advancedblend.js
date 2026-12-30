import BlendEffect from "../effects/blendEffect.js";
import AdvancedBlend from "../gpu/advancedblend.js";

/**
 * {@link AdvancedBlend} for the WebGL renderer.
 * @ignore
 * @internal
 */
export default class WebGLAdvancedBlend extends AdvancedBlend {
	/**
	 * @param {object} renderer - the renderer this belongs to
	 */
	constructor(renderer) {
		super(renderer);
		/** whether a mask was on when the draw was redirected */
		this.masked = false;
	}

	/** @override */
	redirect() {
		super.redirect();
		// The target has a stencil of its own, all zero, which a mask would
		// test against and reject every pixel. It is the mix that is masked.
		const gl = this.renderer.gl;
		this.masked = gl.isEnabled(gl.STENCIL_TEST);
		if (this.masked === true) {
			gl.disable(gl.STENCIL_TEST);
		}
	}

	/** @override */
	restore() {
		super.restore();
		if (this.masked === true) {
			const gl = this.renderer.gl;
			gl.enable(gl.STENCIL_TEST);
		}
	}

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
