import { warnOnce } from "../../lang/console.ts";
import { isAdvancedBlendMode } from "../blendmodes.js";
import BlendEffect from "../effects/blendEffect.js";

/**
 * Draws the blend modes a GPU cannot do by itself (`overlay`, `difference`…,
 * see `ADVANCED_BLEND_MODES`), for both GPU renderers.
 *
 * Each draw in one of those modes is bracketed. {@link AdvancedBlend#open}
 * copies what is already drawn and sends the draw to a target of its own;
 * {@link AdvancedBlend#close} mixes the two through {@link BlendEffect}, back
 * where the draw was headed. Everything is made on first use: a game that
 * never asks for one of these modes pays nothing.
 *
 * What a renderer does its own way is left to its subclass: `createTarget`,
 * `redirect`, `restore`, `source` and `warm`.
 * @ignore
 * @internal
 */
export default class AdvancedBlend {
	/**
	 * @param {object} renderer - the renderer this belongs to
	 */
	constructor(renderer) {
		this.renderer = renderer;
		/** the shader that mixes the draw with what was there */
		this.effect = undefined;
		/** the copy of what was there */
		this.capture = undefined;
		/** the target the draw goes to */
		this.target = undefined;
		/** the target the draw was headed to, `null` for the screen */
		this.parent = null;
		/** whether a draw is waiting to be mixed */
		this.isOpen = false;
		// A count, not a flag: the renderer's own copies and blits run inside
		// one another, and the inner one must not end the outer one's.
		this.suspended = 0;
	}

	/**
	 * Called ahead of every draw, by the renderer's `setBatcher`: ends the
	 * draw that was waiting, and brackets this one if its mode needs it.
	 * @param {string} batcherName - the batcher about to draw
	 * @param {boolean} flatMesh - whether it draws a mesh that neither tests
	 * nor writes depth, which is bracketed as a sprite is
	 */
	beforeDraw(batcherName, flatMesh) {
		if (this.suspended !== 0) {
			return;
		}
		if (this.isOpen === true) {
			this.close();
		}
		if (isAdvancedBlendMode(this.renderer.currentBlendMode) === false) {
			return;
		}
		if (
			(batcherName === "mesh" || batcherName === "litMesh") &&
			flatMesh !== true
		) {
			// it would be mixed as a flat picture that writes no depth, and
			// later meshes would not test against it
			this.warnFallback("3D meshes");
		} else {
			this.open();
		}
	}

	/**
	 * Mix the draw that is waiting, if there is one: for whatever is about to
	 * change the mode, the destination, or end the frame.
	 * @returns {boolean} whether one was waiting
	 */
	drain() {
		if (this.isOpen === true && this.suspended === 0) {
			this.close();
			return true;
		}
		return false;
	}

	/**
	 * Stop bracketing draws until {@link AdvancedBlend#resume}: for the
	 * renderer's own copies and blits, which are not draws of the game.
	 */
	suspend() {
		this.suspended++;
	}

	/**
	 * End what {@link AdvancedBlend#suspend} began.
	 */
	resume() {
		this.suspended--;
	}

	/**
	 * Say, once for each case and mode, that the current mode is drawn as
	 * `"normal"`.
	 * @param {string} what - what cannot be drawn with it
	 */
	warnFallback(what) {
		warnOnce(
			`melonJS: blend mode "${this.renderer.currentBlendMode}" is not supported for ${what} and falls back to "normal"`,
		);
	}

	/**
	 * Copy what is already drawn, and send the coming draw to a target of its
	 * own.
	 * @returns {boolean} false when the shader cannot run on this device: the
	 * draw then goes ahead as `"normal"`
	 */
	open() {
		const renderer = this.renderer;
		const { width, height } = renderer.getCanvas();

		this.suspend();
		this.effect ??= new BlendEffect(renderer);
		if (this.effect.enabled !== true) {
			this.resume();
			this.warnFallback("this device");
			return false;
		}
		this.effect.setBlendMode(renderer.currentBlendMode);

		// What is queued is drawn first, as for any copy. It is a copy of its
		// own, not the shared one: a custom shader that samples the screen
		// refreshes that one, and may well draw in such a mode.
		this.capture = renderer.toFrameTexture({ target: this.capture ?? null });
		this.effect.setTexture("backdrop", this.capture);

		if (this.target === undefined) {
			this.target = this.createTarget(width, height);
		} else {
			this.target.resize(width, height);
		}
		this.redirect(width, height);

		this.isOpen = true;
		this.resume();
		return true;
	}

	/**
	 * Mix the draw with what was there, back where it was headed.
	 */
	close() {
		const renderer = this.renderer;
		const { width, height } = renderer.getCanvas();

		this.suspend();
		this.isOpen = false;
		this.restore(width, height);
		this.parent = null;

		// The effect gives premultiplied colour, which `"normal"` finishes.
		// The mode is put back without setting it again: the next bracketed
		// draw wants "normal" too, and another mode will be set as it comes.
		const mode = renderer.currentBlendMode;
		renderer.setBlendMode("normal", true);
		renderer.blitEffect(this.source(), 0, 0, width, height, this.effect, true);
		renderer.currentBatcher?.flush();
		renderer.currentBlendMode = mode;
		this.resume();
	}

	/**
	 * Make the target the draws go to.
	 *
	 * It has 8 bits per channel even when the renderer draws in `hdr`: the
	 * blend formulas recover the colour from its premultiplied form, which
	 * needs `rgb <= a`, and a half-float target would let that go.
	 * @param {number} width - the width in pixels
	 * @param {number} height - the height in pixels
	 * @returns {object} the render target
	 * @abstract
	 */
	createTarget(width, height) {
		throw new Error(
			`${this.constructor.name} does not implement createTarget(${width}, ${height})`,
		);
	}

	/**
	 * Remember where the draw is headed in `parent`, and draw into a cleared
	 * `target` instead.
	 * @param {number} width - the width in pixels
	 * @param {number} height - the height in pixels
	 * @abstract
	 */
	redirect(width, height) {
		throw new Error(
			`${this.constructor.name} does not implement redirect(${width}, ${height})`,
		);
	}

	/**
	 * Finish what is drawn into `target`, and draw into `parent` again.
	 * @param {number} width - the width in pixels
	 * @param {number} height - the height in pixels
	 * @abstract
	 */
	restore(width, height) {
		throw new Error(
			`${this.constructor.name} does not implement restore(${width}, ${height})`,
		);
	}

	/**
	 * What `blitEffect` reads the finished draw from.
	 * @returns {object} the target, or its texture
	 * @abstract
	 */
	source() {
		throw new Error(`${this.constructor.name} does not implement source()`);
	}

	/**
	 * Make the shader and the target ahead of the first draw that needs them.
	 * @abstract
	 */
	warm() {
		throw new Error(`${this.constructor.name} does not implement warm()`);
	}

	/**
	 * Release everything. It is made again if one of these modes is used.
	 */
	destroy() {
		this.effect?.destroy();
		this.effect = undefined;
		this.capture?.destroy();
		this.capture = undefined;
		this.target?.destroy();
		this.target = undefined;
		this.parent = null;
		this.isOpen = false;
		this.suspended = 0;
	}
}
