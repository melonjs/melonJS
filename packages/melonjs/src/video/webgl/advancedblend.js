import { emit, RENDER_TARGET_CHANGED } from "../../system/event.ts";
import BlendEffect from "../effects/blendEffect.js";
import AdvancedBlend from "../gpu/advancedblend.js";
import WebGLRenderTarget from "../rendertarget/webglrendertarget.js";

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
	createTarget(width, height) {
		const gl = this.renderer.gl;
		return new WebGLRenderTarget(gl, width, height, {
			samples: 0,
			format: gl.RGBA8,
		});
	}

	/** @override */
	redirect(width, height) {
		const renderer = this.renderer;
		const gl = renderer.gl;
		this.parent =
			renderer._effectPassDepth > 0
				? renderer._renderTargetPool.getCaptureTarget()
				: null;
		// making or resizing the target took texture unit 0
		renderer.invalidateTextureUnit(0);
		this.target.bind();
		renderer.setViewport(0, 0, width, height);
		renderer.clearRenderTarget();
		// The target has a stencil of its own, all zero, which a mask would
		// test against and reject every pixel. It is the mix that is masked.
		this.masked = gl.isEnabled(gl.STENCIL_TEST);
		if (this.masked === true) {
			gl.disable(gl.STENCIL_TEST);
		}
	}

	/** @override */
	restore(width, height) {
		const renderer = this.renderer;
		const gl = renderer.gl;
		renderer.currentBatcher.flush();
		this.target.unbind();
		this.parent?.bind();
		renderer.invalidateTextureUnit(0);
		renderer.setViewport(0, 0, width, height);
		emit(RENDER_TARGET_CHANGED, renderer);
		if (this.masked === true) {
			gl.enable(gl.STENCIL_TEST);
		}
	}

	/** @override */
	source() {
		return this.target.texture;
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
			renderer._effectPassDepth === 0 &&
			this.isOpen !== true
		) {
			const { width, height } = renderer.getCanvas();
			renderer.flush();
			this.target = this.createTarget(width, height);
			renderer.invalidateTextureUnit(0);
		}
	}
}
