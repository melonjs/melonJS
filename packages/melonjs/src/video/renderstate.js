import { Color } from "./../math/color.ts";
import { Matrix3d } from "../math/matrix3d.ts";

/**
 * @import {Gradient} from "./gradient.js";
 * @import ShaderEffect from "./effects/shadereffect.js";
 */

/** what `restore()` returns: the same object each time, as every sprite calls it */
const restored = { blendMode: "none", scissorActive: false };

/** how many levels are made ahead: more are when a game goes deeper */
const LEVELS = 32;

/**
 * What one `save()` keeps
 * @ignore
 */
class SavedState {
	color = new Color();
	tint = new Color();
	transform = new Matrix3d();
	scissor = new Int32Array(4);
	scissorActive = false;
	globalAlpha = 1;
	depth = 0;
	lineWidth = 1;
	miterLimit = 10;
	lineJoin = "miter";
	/** @type {number[]} */
	lineDash = [];
	/** @type {Gradient|null} */
	gradient = null;
	/** @type {ShaderEffect|undefined} */
	shader = undefined;
	blendMode = "none";
}

/**
 * One by one: `TypedArray#set` is a call, slower than four numbers
 * @param {Int32Array} from
 * @param {Int32Array} to
 */
function copyScissor(from, to) {
	to[0] = from[0];
	to[1] = from[1];
	to[2] = from[2];
	to[3] = from[3];
}

/**
 * Renderer-agnostic state container with a pre-allocated save/restore stack.
 *
 * Owns the mutable rendering state (color, global alpha, tint, transform,
 * scissor, blend mode, line width and join)
 * and provides zero-allocation save()/restore() into levels that are kept.
 * The Canvas, WebGL and WebGPU renderers delegate state
 * management here, keeping rendering-context-specific code in the renderers.
 */
export default class RenderState {
	constructor() {
		/**
		 * current fill & stroke style color, with its own alpha. A fill or a
		 * stroke is drawn at this alpha times {@link RenderState#globalAlpha},
		 * as a 2D context draws its `fillStyle` under its `globalAlpha`.
		 * @type {Color}
		 */
		this.currentColor = new Color(0, 0, 0, 1.0);

		/**
		 * current global alpha, applied to everything drawn: fills and
		 * strokes (times the colour's own alpha) and images (times the tint).
		 * Kept apart from {@link RenderState#currentColor}, so a translucent
		 * colour does not fade the images drawn after it.
		 * @type {number}
		 */
		this.globalAlpha = 1.0;

		/**
		 * current tint applied to sprites
		 * @type {Color}
		 */
		this.currentTint = new Color(255, 255, 255, 1.0);

		/**
		 * current transformation matrix
		 * @type {Matrix3d}
		 */
		this.currentTransform = new Matrix3d();

		/**
		 * current scissor/clipping rectangle [x, y, width, height]
		 * @type {Int32Array}
		 */
		this.currentScissor = new Int32Array(4);

		/**
		 * whether {@link RenderState#currentScissor} clips what is drawn: the
		 * GPU renderers say so, a 2D context keeps its clip itself
		 * @type {boolean}
		 * @ignore
		 * @internal
		 */
		this._scissorActive = false;

		/**
		 * current gradient fill (null when using solid color)
		 * @type {Gradient|null}
		 */
		this.currentGradient = null;

		/**
		 * current line dash pattern (empty array = solid line)
		 * @type {number[]}
		 */
		this.lineDash = [];

		/**
		 * current line width. The GPU renderers keep theirs here so that
		 * save()/restore() covers it, the way a 2D context's state does;
		 * the Canvas renderer leaves it to the context itself.
		 * @type {number}
		 */
		this.lineWidth = 1;

		/**
		 * current line join, saved and restored like {@link RenderState#lineWidth}
		 * @type {string}
		 */
		this.lineJoin = "miter";

		/**
		 * current miter limit ratio, saved and restored like {@link RenderState#lineWidth}
		 * @type {number}
		 */
		this.miterLimit = 10;

		/**
		 * current blend mode
		 * @type {string}
		 */
		this.currentBlendMode = "none";

		/**
		 * current custom shader effect (undefined when using default shader)
		 * @type {ShaderEffect|undefined}
		 */
		this.currentShader = undefined;

		/**
		 * current per-renderable depth value, pushed into the vertex stream
		 * by the WebGL batchers as the `z` component of each vertex. Has no
		 * visible effect under the engine's default orthographic projection;
		 * required for perspective (Camera3d) to scale sprites by distance.
		 * Mirrors `renderable.depth`, set by `Renderable.preDraw` via
		 * {@link Renderer#setDepth}.
		 * @type {number}
		 */
		this.currentDepth = 0;

		// ---- pre-allocated save/restore stack ----

		/**
		 * current stack depth
		 * @ignore
		 * @internal
		 */
		this._stackDepth = 0;

		/**
		 * the levels of the stack, those under `_stackDepth` in use
		 * @type {SavedState[]}
		 * @ignore
		 * @internal
		 */
		this._levels = Array.from({ length: LEVELS }, () => {
			return new SavedState();
		});
	}

	/**
	 * Save the current state onto the stack (zero allocations).
	 * @param {boolean} [scissorTestActive] - whether scissor/clip is currently enabled, as last set or restored by default
	 */
	save(scissorTestActive = this._scissorActive) {
		if (this._stackDepth === this._levels.length) {
			this._levels.push(new SavedState());
		}
		const level = this._levels[this._stackDepth++];

		level.color.copy(this.currentColor);
		level.tint.copy(this.currentTint);
		level.transform.copy(this.currentTransform);
		level.globalAlpha = this.globalAlpha;
		level.depth = this.currentDepth;
		level.lineWidth = this.lineWidth;
		level.miterLimit = this.miterLimit;
		level.lineJoin = this.lineJoin;
		level.lineDash = this.lineDash;
		level.gradient = this.currentGradient;
		level.shader = this.currentShader;
		level.blendMode = this.currentBlendMode;
		level.scissorActive = scissorTestActive;
		if (scissorTestActive) {
			copyScissor(this.currentScissor, level.scissor);
		}
	}

	/**
	 * Inspect the scissor box that the next `restore()` would install,
	 * without mutating any state. Lets renderers detect whether a
	 * pending `restore()` will actually change the scissor (and
	 * decide, e.g., whether to flush GPU work first).
	 *
	 * Returns:
	 * - `Int32Array` (length 4) — `[x, y, width, height]` of the
	 *   saved scissor when scissor was active at the matching `save()`
	 *   call.
	 * - `null` — when the saved state had scissor disabled, or the
	 *   stack is empty. Treat this as "next scissor will be inactive".
	 *
	 * The returned array is a **live reference into the internal
	 * stack** — zero allocation on a hot path. Callers MUST treat it
	 * as read-only; mutating it corrupts subsequent `restore()` calls.
	 * @ignore
	 * @internal
	 * @returns {Int32Array | null}
	 */
	peekScissor() {
		if (this._stackDepth === 0) {
			return null;
		}
		const level = this._levels[this._stackDepth - 1];
		return level.scissorActive ? level.scissor : null;
	}

	/**
	 * Restore state from the stack.
	 * Color, global alpha, tint, transform, and scissor are restored in place.
	 * Blend mode is NOT applied to `currentBlendMode` — it is returned so the
	 * renderer can call its own `setBlendMode()` (which has context-specific side effects).
	 * @param {number} canvasWidth - current canvas width (used when scissor was inactive)
	 * @param {number} canvasHeight - current canvas height (used when scissor was inactive)
	 * @returns {{ blendMode: string, scissorActive: boolean } | null} restored blend mode and scissor flag, to read at once (the next call gives the same object), or null if stack was empty
	 */
	restore(canvasWidth, canvasHeight) {
		if (this._stackDepth === 0) {
			return null;
		}
		const level = this._levels[--this._stackDepth];

		this.currentColor.copy(level.color);
		this.currentTint.copy(level.tint);
		// the level is done with: its numbers are taken instead of copied
		const { val } = level.transform;
		level.transform.val = this.currentTransform.val;
		this.currentTransform.val = val;
		this.globalAlpha = level.globalAlpha;
		this.currentDepth = level.depth;
		this.lineWidth = level.lineWidth;
		this.miterLimit = level.miterLimit;
		this.lineJoin = level.lineJoin;
		this.lineDash = level.lineDash;
		this.currentGradient = level.gradient;
		this.currentShader = level.shader;
		const { blendMode, scissorActive } = level;
		this._scissorActive = scissorActive;
		if (scissorActive) {
			copyScissor(level.scissor, this.currentScissor);
		} else {
			this.currentScissor[0] = 0;
			this.currentScissor[1] = 0;
			this.currentScissor[2] = canvasWidth;
			this.currentScissor[3] = canvasHeight;
		}

		restored.blendMode = blendMode;
		restored.scissorActive = scissorActive;
		return restored;
	}

	/**
	 * Reset all state to defaults and clear the stack.
	 * @param {number} width - canvas width
	 * @param {number} height - canvas height
	 */
	reset(width, height) {
		this._stackDepth = 0;
		this.currentTransform.identity();
		this.currentScissor[0] = 0;
		this.currentScissor[1] = 0;
		this.currentScissor[2] = width;
		this.currentScissor[3] = height;
		this._scissorActive = false;
		this.currentShader = undefined;
		this.currentDepth = 0;
		this.globalAlpha = 1.0;
	}
}
