/**
 * @import RenderTarget from "./rendertarget.ts";
 */

/**
 * The indices each target of the caller's, one open inside another, has for
 * the passes drawn into it: more than any scene nests.
 */
const LEVEL = 1000;

/**
 * Manages a pool of {@link RenderTarget} instances for post-effect processing.
 * Renderer-agnostic — the actual RenderTarget creation is delegated to a
 * factory function provided by the renderer (WebGL, WebGPU, etc.).
 *
 * Camera effects use pool indices 0 and 1 (capture + ping-pong); sprite
 * effects use indices 2 and 3, and each NESTED sprite pass (a multi-effect
 * renderable drawn inside another multi-effect renderable) gets its own pair
 * above that (4/5, 6/7, …), tracked by a stack of active bases so begin/end
 * pairs compose like save/restore.
 * What is drawn into a target of the caller's (see `enter()`) has the same pairs
 * again, `LEVEL` above, both for the camera pair not to be the one being drawn
 * into around it, and for a frame that draws on and off the screen not to
 * resize them each time it goes from one to the other.
 * Render targets are lazily created and resized to match the required dimensions.
 * @ignore
 * @internal
 */
export default class RenderTargetPool {
	/**
	 * @param {(width: number, height: number, options: {antiAlias: boolean, hdr: boolean}) => RenderTarget} factory - creates a RenderTarget of the given width and height, `antiAlias` when shapes and meshes are drawn into it, `hdr` when it keeps colors brighter than white
	 */
	constructor(factory) {
		/**
		 * @type {(width: number, height: number, options: {antiAlias: boolean, hdr: boolean}) => RenderTarget}
		 * @ignore
		 * @internal
		 */
		this._factory = factory;
		/**
		 * @type {RenderTarget[]}
		 * @ignore
		 * @internal
		 */
		this._pool = [];
		/**
		 * active pass bases, innermost last — a STACK, so nested begin/end
		 * pairs unwind correctly (two scalars silently corrupted the pool on
		 * nested passes: the inner end() popped the outer pass's slot)
		 * @type {number[]}
		 * @ignore
		 * @internal
		 */
		this._baseStack = [];
		/**
		 * the targets given to `enter()`, each at the place of its pass in
		 * `_baseStack`
		 * @type {RenderTarget[]}
		 * @ignore
		 * @internal
		 */
		this._entered = [];
	}

	/**
	 * The base index of the innermost active pass, or -1 when none.
	 * @returns {number}
	 */
	get activeBase() {
		return this._baseStack.length > 0
			? this._baseStack[this._baseStack.length - 1]
			: -1;
	}

	/**
	 * How many passes are open, one inside another.
	 * @returns {number} their number, 0 when none
	 */
	get depth() {
		return this._baseStack.length;
	}

	/**
	 * Get or create a render target at the given pool index, resized to the given dimensions.
	 * @param {number} index - pool index
	 * @param {number} width - desired width in pixels
	 * @param {number} height - desired height in pixels
	 * @returns {RenderTarget} the render target
	 */
	get(index, width, height) {
		if (!this._pool[index]) {
			// even indices are CAPTURE targets (the scene rasterizes into
			// them — factories may give those MSAA); odd indices are
			// ping-pong intermediates (screen-aligned effect quads only,
			// nothing to antialias — always single-sampled).
			// Only the camera pair takes HDR: a sprite's chain is blended
			// source-over, and additive content takes ALPHA past 1 in such a
			// target, which would subtract what is behind
			this._pool[index] = this._factory(width, height, {
				antiAlias: index % 2 === 0,
				hdr: index % LEVEL < 2,
			});
		} else {
			this._pool[index].resize(width, height);
		}
		return this._pool[index];
	}

	/**
	 * Prepare render targets for a post-effect pass.
	 * Allocates/resizes the capture target and optionally the ping-pong target.
	 * @param {boolean} isCamera - true for camera effects (indices 0+1), false for sprite (indices 2+3)
	 * @param {number} effectCount - number of enabled effects
	 * @param {number} width - target width in pixels
	 * @param {number} height - target height in pixels
	 * @returns {RenderTarget} the capture target (ready to bind)
	 */
	begin(isCamera, effectCount, width, height) {
		const newBase = isCamera ? this._levelBase() : this._nextSpriteBase();
		this._baseStack.push(newBase);
		const rt = this.get(newBase, width, height);
		if (effectCount > 1) {
			this.get(newBase + 1, width, height);
		}
		return rt;
	}

	/**
	 * Begin a pass into a target of the caller's, which the pool neither
	 * resizes nor destroys.
	 * @param {RenderTarget} target - the target the pass draws into
	 */
	enter(target) {
		this._entered[this._baseStack.length] = target;
		this._baseStack.push(this._levelBase());
	}

	/**
	 * Whether what is drawn goes into a target of the caller's, if only in the
	 * end.
	 * @returns {boolean} true when it does
	 */
	get isOffScreen() {
		return this._entered.length > 0;
	}

	/**
	 * The index of the camera pair where what is drawn goes: on the screen, or
	 * in a target of the caller's.
	 * @returns {number}
	 * @ignore
	 * @internal
	 */
	_levelBase() {
		let level = 0;
		for (const target of this._entered) {
			if (target !== undefined) {
				level++;
			}
		}
		return level * LEVEL;
	}

	/**
	 * The base of the next sprite pass: each nested one gets its own
	 * capture/ping-pong pair (2/3, then 4/5, 6/7, … — lazily allocated).
	 * @returns {number}
	 * @ignore
	 * @internal
	 */
	_nextSpriteBase() {
		// those of this level come after the last target entered
		let base = this._levelBase() + 2;
		for (let i = this._entered.length; i < this._baseStack.length; i++) {
			if (this._baseStack[i] % LEVEL >= 2) {
				base += 2;
			}
		}
		return base;
	}

	/**
	 * Create, ahead of the pass that will use them, the targets a top-level
	 * chain needs: the camera pair, or the first sprite pair. Targets that
	 * already exist are left as they are (the pass resizes them when it
	 * begins), and the active-pass stack is not touched, so this is safe
	 * outside any pass.
	 * @param {boolean} isCamera - true for the camera pair (0/1), false for the first sprite pair (2/3)
	 * @param {number} effectCount - the number of effects in the chain
	 * @param {number} width - target width in pixels
	 * @param {number} height - target height in pixels
	 */
	reserve(isCamera, effectCount, width, height) {
		const base = isCamera ? 0 : 2;
		if (!this._pool[base]) {
			this.get(base, width, height);
		}
		if (effectCount > 1 && !this._pool[base + 1]) {
			this.get(base + 1, width, height);
		}
	}

	/**
	 * Get the capture render target for the current active pass.
	 * @returns {RenderTarget|undefined} the capture target, or undefined if no active pass
	 */
	getCaptureTarget() {
		const base = this.activeBase;
		if (base < 0) {
			return undefined;
		}
		return this._entered[this._baseStack.length - 1] ?? this._pool[base];
	}

	/**
	 * Get the ping-pong render target for the current active pass.
	 * @returns {RenderTarget|undefined} the ping-pong target, or undefined if no active pass
	 */
	getPingPongTarget() {
		const base = this.activeBase;
		if (base < 0) {
			return undefined;
		}
		return this._pool[base + 1];
	}

	/**
	 * Get what the current pass is headed for, once it is drawn.
	 * @returns {RenderTarget|null} the capture target of the pass around it, or null for the screen
	 */
	getParentTarget() {
		const at = this._baseStack.length - 2;
		return this._entered[at] ?? this._pool[this._baseStack[at]] ?? null;
	}

	/**
	 * End the current pass and restore the previous active base.
	 * Returns the parent render target to rebind (or null for screen).
	 * @returns {RenderTarget|null} the parent target, or null if returning to screen
	 */
	end() {
		const parent = this.getParentTarget();
		this._baseStack.pop();
		if (this._entered.length > this._baseStack.length) {
			// back to the one entered before it, if there is one
			do {
				this._entered.pop();
			} while (
				this._entered.length > 0 &&
				this._entered[this._entered.length - 1] === undefined
			);
		}
		return parent;
	}

	/**
	 * Forget the passes that are open, and keep the targets.
	 */
	reset() {
		this._baseStack.length = 0;
		this._entered.length = 0;
	}

	/**
	 * Resize the render targets of what is drawn on the screen. The others are
	 * of the size of what was drawn into, and are resized as they are used.
	 * @param {number} width - new width in pixels
	 * @param {number} height - new height in pixels
	 */
	resizeAll(width, height) {
		this._pool.forEach((target, index) => {
			if (index < LEVEL) {
				target?.resize(width, height);
			}
		});
	}

	/**
	 * Destroy all render targets and clear the pool.
	 */
	destroy() {
		this._pool.forEach((target) => {
			target?.destroy();
		});
		this._pool.length = 0;
		this.reset();
	}
}
