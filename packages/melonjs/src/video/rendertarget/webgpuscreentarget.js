import { clearValueOf } from "./clearvalue.ts";
import RenderTarget from "./rendertarget.ts";

/**
 * additional import for TypeScript
 * @import {Color} from "../../math/color.ts";
 */

/**
 * The canvas as a render target of the WebGPU renderer: what it draws into
 * unless told otherwise, with the same members as a
 * {@link WebGPURenderTarget}, so that a pass opens on either the same way.
 *
 * The canvas has a new texture every frame. It is asked for when a pass
 * first opens on the canvas, and let go once the frame is submitted.
 * @augments RenderTarget
 * @ignore
 * @internal
 */
export default class WebGPUScreenTarget extends RenderTarget {
	/**
	 * @param {import("../webgpu/webgpu_renderer.js").default} renderer - the owning renderer
	 */
	constructor(renderer) {
		super();
		this.renderer = renderer;
		// the color the next pass on the canvas starts from, null to keep
		// what is there
		this.pendingClear = null;
		this._texture = null;
		this._colorView = null;
	}

	get width() {
		return this.renderer.getCanvas().width;
	}

	get height() {
		return this.renderer.getCanvas().height;
	}

	/** the canvas's texture for this frame */
	get texture() {
		if (this._texture === null) {
			this._texture = this.renderer.context.getCurrentTexture();
		}
		return this._texture;
	}

	get colorView() {
		if (this._colorView === null) {
			this._colorView = this.texture.createView();
		}
		return this._colorView;
	}

	/** the multisampled half, at the size of the canvas */
	get msaaView() {
		this.renderer.createMsaaColorTexture(this.width, this.height);
		return this.renderer.msaaColorView;
	}

	get sampleCount() {
		return this.renderer.canvasSampleCount;
	}

	get format() {
		// only known once `init()` has negotiated the surface
		return this.renderer.canvasFormat ?? this.renderer.preferredFormat;
	}

	/**
	 * Clear the canvas: done by the next pass that opens on it.
	 * @param {Color|string} [color] - the color to clear to, transparent when left out
	 * @override
	 */
	clear(color) {
		this.renderer.endPassOn(this);
		this.pendingClear = clearValueOf(color);
	}

	/** let go of this frame's texture, once submitted or dropped */
	release() {
		this._texture = null;
		this._colorView = null;
	}
}
