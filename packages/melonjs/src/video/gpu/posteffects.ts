import type Camera2d from "../../camera/camera2d.ts";
import { Matrix3d } from "../../math/matrix3d.ts";
import type Renderable from "../../renderable/renderable.js";
import { emit, RENDER_TARGET_CHANGED } from "../../system/event.ts";
import type ShaderEffect from "../effects/shadereffect.js";
import type RenderTarget from "../rendertarget/rendertarget.ts";
import type GPURenderer from "./gpurenderer.ts";

/** what is put back once a renderable is drawn through its effects */
interface Pass {
	projection: Matrix3d;
	alpha: number;
}

/**
 * Draws a renderable, or a camera, through its post effects, for both GPU
 * renderers: into a target of its own first, then from one target to another
 * through each effect, the last one where it was headed.
 *
 * It says what to draw where, and in which order. How a target is drawn into,
 * or drawn through an effect, is up to the renderer: nothing here depends on
 * the graphics API behind it.
 * @ignore
 */
export default class PostEffects {
	#renderer: GPURenderer;

	/** one for each renderable being captured, the outermost first; reused */
	#passes: Pass[] = [];

	/** how many of them are in use */
	#depth = 0;

	/**
	 * @param renderer - the renderer this belongs to
	 */
	constructor(renderer: GPURenderer) {
		this.#renderer = renderer;
	}

	/** how many captures are open, one inside another */
	get depth() {
		return this.#depth;
	}

	/**
	 * What is drawn from now on, until {@link PostEffects#end}, goes through the
	 * effects of this renderable.
	 * @param renderable - the renderable, or the camera, about to be drawn
	 * @returns true when it is drawn into a target of its own first
	 */
	begin(renderable: Renderable): boolean {
		const renderer = this.#renderer;
		const effects = renderer._effectChainFor(renderable);
		if (renderer._usesPostEffectFastPath(renderable, effects)) {
			// nothing to capture: it is drawn with the effect's own shader
			renderer.customShader = effects[0];
			return false;
		}
		renderer.customShader = undefined;
		if (effects.length === 0) {
			return false;
		}

		// what is waiting goes where it was headed, before a target is made
		renderer.drawPending();
		renderer.save();

		const pass = (this.#passes[this.#depth++] ??= {
			projection: new Matrix3d(),
			alpha: 1,
		});
		pass.projection.copy(renderer.projectionMatrix);
		// captured opaque: the last effect draws it at its opacity
		pass.alpha = renderer.globalAlpha();

		const { width, height } = renderer.getCanvas();
		const isCamera = renderable._postEffectManaged;
		const target = renderer._renderTargetPool.begin(
			isCamera,
			renderer._postEffectCapacity(renderable, effects),
			width,
			height,
		);
		renderer.setRenderTarget(target);
		renderer.disableScissor();
		renderer.setGlobalAlpha(1);
		renderer.setBlendMode("normal");

		if (isCamera && !(renderable as Camera2d)._postEffectOver) {
			renderer.clearToBackground();
		} else {
			// what is behind shows through
			renderer.clearRenderTarget();
		}
		return true;
	}

	/**
	 * The renderable given to {@link PostEffects#begin} is drawn: put it on the
	 * screen, or in the target it was headed for, through its effects.
	 * @param renderable - the same renderable
	 */
	end(renderable: Renderable) {
		const renderer = this.#renderer;
		// the same as in `begin`, and the same answer: a target opened there
		// and not drawn here would leave the renderable out of the screen
		const effects = renderer._effectChainFor(renderable);
		if (effects.length === 0) {
			return;
		}
		if (renderer._usesPostEffectFastPath(renderable, effects)) {
			this.#endSwap(renderable, effects[0]);
			return;
		}
		if (this.#depth === 0) {
			return;
		}

		// what waits for the end of this target is drawn while it is there
		renderer.flushTransparentPass();
		renderer.drawPending();

		const isCamera = renderable._postEffectManaged;
		const camera = renderable as Camera2d;
		const isOver = isCamera && camera._postEffectOver;
		const isCameraClipped = isCamera && !camera.isDefault;
		const pass = this.#passes[this.#depth - 1];
		const pool = renderer._renderTargetPool;
		// at most two are in use, one read while the other is drawn into
		let source = pool.getCaptureTarget() as RenderTarget;
		let spare = pool.getPingPongTarget() as RenderTarget;

		// for an effect that reads the screen: what a camera drew, or what is
		// behind any other renderable
		const readsScreen = effects.some((effect) => {
			return effect._screenTextureUniforms?.length > 0;
		});
		if (readsScreen && isCamera) {
			renderer.toFrameTexture();
		}

		renderer.settleRenderTarget();
		if (isCameraClipped) {
			renderer.clipRect(
				camera.screenX,
				camera.screenY,
				renderable.width,
				renderable.height,
			);
		}
		const parent = pool.end();
		renderer.setRenderTarget(parent);
		emit(RENDER_TARGET_CHANGED, renderer);
		if (readsScreen && !isCamera) {
			renderer.toFrameTexture();
		}

		renderer._effectSpace.begin(renderable);
		if (isOver) {
			// whatever the camera's last draw left set
			renderer.setBlendMode("normal");
		}

		const last = effects.length - 1;
		for (let i = 0; i < last; i++) {
			renderer.setRenderTarget(spare);
			renderer.clearRenderTarget();
			this.#draw(source, effects[i]);
			renderer.settleRenderTarget();
			[source, spare] = [spare, source];
		}
		if (last > 0) {
			renderer.setRenderTarget(parent);
		}

		// The last one, where the renderable was headed. A camera that starts
		// the frame replaces what is there; anything else is blended over it.
		if (!isCamera) {
			renderer._resumeSavedClip();
		}
		this.#draw(
			source,
			effects[last],
			!isCamera || isOver,
			isCamera ? 1 : pass.alpha,
		);
		if (isCameraClipped) {
			renderer.disableScissor();
		}
		renderer._effectSpace.end();

		renderer.restore();
		this.#depth--;
		renderer.setProjection(pass.projection);
	}

	/**
	 * Forget the captures still open: a frame that failed in the middle of one
	 * never ends it, and the next frame starts on the screen.
	 */
	reset() {
		this.#depth = 0;
		this.#renderer._renderTargetPool.reset();
	}

	/**
	 * A renderable is drawn with its one effect: that effect is put back to the
	 * space `uv` always was, for whatever draws with it next. If shapes were
	 * drawn, which it did not apply to, the renderable is captured from its next
	 * draw on: not sooner, as both ends of a draw have to agree.
	 */
	#endSwap(renderable: Renderable, effect: ShaderEffect) {
		const renderer = this.#renderer;
		effect._setLocalSpace?.(null);
		if (renderer._effectMissed === effect) {
			renderer._effectMissed = undefined;
			renderable.postEffectNeedsCapture = true;
			renderer._queueWarm(renderable);
		}
	}

	/** draw a target through an effect, over the whole of the current one */
	#draw(source: RenderTarget, effect: ShaderEffect, blend = false, alpha = 1) {
		const { width, height } = this.#renderer.getCanvas();
		this.#renderer.blitEffect(
			source,
			0,
			0,
			width,
			height,
			effect,
			blend,
			alpha,
		);
	}
}
