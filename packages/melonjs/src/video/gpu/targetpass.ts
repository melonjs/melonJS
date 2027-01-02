import { Matrix3d } from "../../math/matrix3d.ts";
import type RenderTarget from "../rendertarget/rendertarget.ts";
import type GPURenderer from "./gpurenderer.ts";
import type { DepthState, ViewState } from "./gpurenderer.ts";

/** what is put back once a target is drawn into */
interface Pass {
	projection: Matrix3d;
	viewport: GPURenderer["viewportRect"];
	depth: DepthState;
	view: ViewState;
}

/** the projection of the rectangle a target shows */
const projection = new Matrix3d();

/**
 * Draws into a target of the caller's, of any size, for both GPU renderers:
 * what is drawn between {@link TargetPass#begin} and {@link TargetPass#end}
 * lands in it, under no transform, opacity, tint, blend mode, shader, clip,
 * mask, viewport, fog, sky or light set around them, all found again after. One can be inside
 * another, and inside or around what {@link PostEffects} draws.
 * @ignore
 */
export default class TargetPass {
	#renderer: GPURenderer;

	/** one for each pass open, by how deep it is; reused */
	#passes: Pass[] = [];

	/**
	 * @param renderer - the renderer this belongs to
	 */
	constructor(renderer: GPURenderer) {
		this.#renderer = renderer;
	}

	/**
	 * What is drawn from now on, until {@link TargetPass#end}, lands in this
	 * target, cleared first. A target is made or resized for it right before,
	 * and after a `drawPending()`: making one leaves no target bound. It is
	 * made with `antiAlias`, as the targets drawn into inside it are.
	 * @param target - the target to draw into
	 * @param x - the left of the rectangle it shows
	 * @param y - the top of that rectangle
	 * @param width - its width, stretched over the target's
	 * @param height - its height, stretched over the target's
	 */
	begin(
		target: RenderTarget,
		x: number,
		y: number,
		width: number,
		height: number,
	) {
		const renderer = this.#renderer;
		const pool = renderer._renderTargetPool;
		// what is waiting goes where it was headed
		renderer.drawPending();
		renderer.save();

		const pass = (this.#passes[pool.depth] ??= {
			projection: new Matrix3d(),
			viewport: null,
			depth: { owner: null, needsClear: true },
			view: {
				fog: null,
				sky: null,
				lights: null,
				lightSpace: new Matrix3d(),
				hasLightSpace: false,
				isOrthographic3d: false,
				screenSpaceDepth: 0,
			},
		});
		pass.projection.copy(renderer.projectionMatrix);
		pass.viewport = renderer.viewportRect;

		renderer._leaveDepth(target, pass.depth);
		renderer._leaveView(pass.view);
		// it has a stencil of its own, which the masks around it are not in
		renderer._suspendMasks();
		pool.enter(target);
		renderer._advancedBlend.useOffScreen(true);
		renderer.setRenderTarget(target);
		renderer.disableScissor();
		renderer._setViewportRect(null);

		renderer.resetTransform();
		renderer.setGlobalAlpha(1);
		renderer.setBlendMode("normal");
		renderer.clearTint();
		renderer.customShader = undefined;
		renderer.setProjection(
			projection.ortho(x, x + width, y + height, y, -1e6, 1e6),
		);
		renderer.clearRenderTarget();
	}

	/**
	 * The target given to {@link TargetPass#begin} is drawn: draw again into
	 * what was drawn into before, as it was.
	 */
	end() {
		const renderer = this.#renderer;
		const pool = renderer._renderTargetPool;
		const pass = this.#passes[pool.depth - 1];

		// what waits for the end of this target is drawn while it is there
		renderer.flushTransparentPass();
		renderer.drawPending();
		// a clip left on is in this target's pixels: `restore()` applies the
		// one around it only when it differs
		renderer.disableScissor();
		renderer.settleRenderTarget();

		renderer.setRenderTarget(pool.end());
		renderer._advancedBlend.useOffScreen(pool.isOffScreen);
		renderer._resumeMasks();
		renderer._resumeDepth(pass.depth);
		renderer._resumeView(pass.view);
		renderer._setViewportRect(pass.viewport);
		renderer.restore();
		renderer.setProjection(pass.projection);
	}
}
