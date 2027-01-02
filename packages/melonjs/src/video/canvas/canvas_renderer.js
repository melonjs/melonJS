import { Color } from "./../../math/color.ts";
import {
	emit,
	GAME_RESET,
	ONCONTEXT_LOST,
	ONCONTEXT_RESTORED,
	off,
	on,
} from "../../system/event.ts";
import { createCanvas } from "./../canvas_factory.js";
import Renderer from "./../renderer.js";
import TextureCache from "./../texture/cache.js";
import { CanvasFrameTexture } from "./../texture/frametexture.js";
import { drawnType } from "./../utils/drawn_type.js";
import { pixelSnap, pointsBox } from "./../utils/pixel_snap.js";
import LeaningSurface from "./leaningsurface.ts";

/** no projection set: [sx, sy, tx, ty] */
const NO_PROJECTION = [1, 1, 0, 0];

/**
 * The box a mask shape covers, as `fill` would snap it on a GPU renderer.
 * @ignore
 * @param {Rect|RoundRect|Polygon|Ellipse|Bounds} mask - the mask
 * @returns {number[]|null} `[x, y, w, h]`, or null for a rotated ellipse, which
 * is not snapped, and any other shape
 */
function maskBox(mask) {
	switch (drawnType(mask)) {
		case "RoundRect":
		case "Rectangle":
		case "Bounds":
			return [mask.left, mask.top, mask.width, mask.height];
		case "Polygon": {
			const box = pointsBox(mask.points);
			return [mask.pos.x + box[0], mask.pos.y + box[1], box[2], box[3]];
		}
		case "Ellipse":
			if (mask.angle !== 0) {
				return null;
			}
			return [
				mask.pos.x - mask.radiusV.x,
				mask.pos.y - mask.radiusV.y,
				mask.radiusV.x * 2,
				mask.radiusV.y * 2,
			];
		default:
			return null;
	}
}

/**
 * Below this, a mesh triangle's UVs cover no area worth mapping an image
 * onto: twice the UV triangle's area, in texels², so a quarter of a texel.
 * Mapping one would scale the image by its inverse, smearing a few texels
 * across the triangle.
 */
const UV_DEGENERATE = 0.5;

/**
 * The CSS color of the texel at (`u`, `v`), in texels, as the nearest
 * sampler reads it: clamped to the edge.
 * @param {{width: number, height: number, data: Uint8ClampedArray, css: string[]}} texels - from `CanvasRenderer#_texels`
 * @param {number} u - x, in texels
 * @param {number} v - y, in texels
 * @returns {string} an `rgba()` color
 */
function texelColor(texels, u, v) {
	const x = Math.min(Math.max(Math.floor(u), 0), texels.width - 1);
	const y = Math.min(Math.max(Math.floor(v), 0), texels.height - 1);
	const i = y * texels.width + x;
	let css = texels.css[i];
	if (css === undefined) {
		const d = texels.data;
		const p = i * 4;
		css = `rgba(${d[p]},${d[p + 1]},${d[p + 2]},${d[p + 3] / 255})`;
		texels.css[i] = css;
	}
	return css;
}

/**
 * Fill the current mesh triangle path. Both neighbours of a shared edge
 * antialias it, so the background shows through as a faint line between
 * them: an opaque triangle also strokes its edge in its own fill, which
 * covers that. A translucent one does not, as the stroke would darken it.
 * @param {CanvasRenderingContext2D} context - the target context
 * @param {boolean} opaque - whether the fill color itself is opaque
 */
function fillTriangle(context, opaque) {
	context.fill();
	if (opaque && context.globalAlpha === 1) {
		context.strokeStyle = context.fillStyle;
		context.lineWidth = 1;
		context.stroke();
	}
}

/**
 * additional import for TypeScript
 * @import {Rect} from "./../../geometries/rectangle.ts";
 * @import {RoundRect} from "./../../geometries/roundrect.ts";
 * @import {Polygon} from "../../geometries/polygon.ts";
 * @import {Line} from "./../../geometries/line.ts";
 * @import {Ellipse} from "./../../geometries/ellipse.ts";
 * @import {Matrix2d} from "../../math/matrix2d.ts";
 * @import {Bounds} from "../../physics/bounds.ts";
 * @import {default as Texture2d} from "../texture/texture2d.ts";
 * @import {Matrix3d} from "../../math/matrix3d.ts";
 * @import Mesh from "../../renderable/mesh.js";
 * @import {ApplicationSettings} from "../../application/settings.ts";
 * @import {Box3d} from "../../geometries/box3d.ts";
 * @import {Sphere} from "../../geometries/sphere.ts";
 * @import {Capsule3d} from "../../geometries/capsule3d.ts";
 * @import {TriangleMesh3d} from "../../geometries/trianglemesh3d.ts";
 */

/**
 * a canvas renderer object
 * @category Rendering
 */
export default class CanvasRenderer extends Renderer {
	/**
	 * @param {ApplicationSettings} [options] - optional parameters for the renderer
	 */
	constructor(options) {
		// parent constructor. `context` is stamped explicitly (same as the
		// WebGL/WebGPU backends stamp theirs) so a retried `app.init()` —
		// e.g. falling back to Canvas after a WebGPU rejection — does not
		// inherit the failed attempt's context type from the shared settings
		super(Object.assign(options, { context: "2d" }));

		this._syncSmoothing();
		this.setBlendMode(this.settings.blendMode);

		// apply the default color to the 2d context
		this.setColor(this.currentColor);

		// create a texture cache
		/**
		 * @ignore
		 * @internal
		 */
		this.cache = new TextureCache(this);

		// set the renderer type
		this.type = "CANVAS";

		/**
		 * the projection in the context's transform
		 * @ignore
		 * @internal
		 */
		this._projection = NO_PROJECTION;
		/**
		 * how many states are saved
		 * @ignore
		 * @internal
		 */
		this._saves = 0;
		/**
		 * what `restore` has to put back: see `_remember`
		 * @ignore
		 * @internal
		 */
		this._changed = [];
		/**
		 * the masks set on the context that is waiting: see `_swapMasks`
		 * @ignore
		 * @internal
		 */
		this._otherMasks = { level: 0, base: 0, bases: [] };
		/**
		 * whether the current path has the rect an inverted mask puts around it
		 * @ignore
		 * @internal
		 */
		this._maskOuterInPath = false;

		// context lost & restore event for canvas
		this.getCanvas().addEventListener(
			"contextlost",
			(e) => {
				e.preventDefault();
				this.isContextValid = false;
				emit(ONCONTEXT_LOST, this);
			},
			false,
		);
		// ctx.restoreContext()
		this.getCanvas().addEventListener(
			"contextrestored",
			() => {
				this.isContextValid = true;
				emit(ONCONTEXT_RESTORED, this);
			},
			false,
		);

		// Held as a bound field, not an inline arrow, so `destroy()` can
		// unregister it — an anonymous handler cannot be passed to `off()`,
		// and the closure would otherwise pin this renderer forever.
		this.onGameReset = () => {
			this.reset();
		};

		// reset the renderer on game reset
		on(GAME_RESET, this.onGameReset);
	}

	/**
	 * Release the resources held by this renderer. The Canvas backend owns
	 * no GPU objects, but it does hold an event subscription whose closure
	 * keeps the renderer (and its canvas) reachable — so a torn-down
	 * application would otherwise leak one listener per teardown and keep
	 * reacting to `GAME_RESET` after it was destroyed.
	 */
	destroy() {
		off(GAME_RESET, this.onGameReset);
		this._leaning = undefined;
	}

	/**
	 * return a reference to the context this renderer draws with: the
	 * canvas's, or while it draws the world of a view that leans back
	 * ({@link Camera2d#pitch}), the one of the surface that view is drawn on
	 * @returns {CanvasRenderingContext2D}
	 */
	getContext() {
		if (this._leaning?.active === true) {
			// asked for to draw with
			this._leaning.dirty = true;
			return this._leaning.context;
		}
		return super.getContext();
	}

	/**
	 * the same context, to read or change its state: nothing gets drawn
	 * @ignore
	 * @internal
	 */
	_stateContext() {
		return this._leaning?.active === true
			? this._leaning.context
			: super.getContext();
	}

	/**
	 * The world of a leaning view is drawn: put it on the canvas. Before the
	 * `restore()` of what was saved ahead of its projection.
	 * @ignore
	 * @internal
	 */
	_endLeaning() {
		if (this._leaning?.active === true) {
			this._swapMasks();
		}
		this._leaning?.close(this.currentScissor);
	}

	/**
	 * Resize the canvas, keeping the drawing state this renderer set on it
	 * (image smoothing, blend mode, color or gradient, line width, join and
	 * dash).
	 * Resizing a canvas resets its 2D context to the defaults, image
	 * smoothing on among them: without this, a game created with
	 * `antiAlias: false` drew smoothed from its first resize on, with seams
	 * between its tiles where smoothing took in the spacing of their tileset.
	 * @param {number} width - new width of the canvas
	 * @param {number} height - new height of the canvas
	 */
	resize(width, height) {
		const canvas = this.getCanvas();
		if (width === canvas.width && height === canvas.height) {
			return;
		}
		const { lineWidth, lineJoin, miterLimit } = this;
		super.resize(width, height);
		this._syncSmoothing();
		this.setBlendMode(this.currentBlendMode);
		this.setColor(this.renderState.currentGradient ?? this.currentColor);
		this.lineWidth = lineWidth;
		this.lineJoin = lineJoin;
		this.miterLimit = miterLimit;
		this.getContext().setLineDash(this.renderState.lineDash);
	}

	/**
	 * Set how images are scaled, from the `textureFilter` setting, and how the
	 * browser stretches the frame, from `antiAlias`.
	 * @ignore
	 * @internal
	 */
	_syncSmoothing() {
		this.renderTarget.setAntiAlias(this.settings.antiAlias);
		this.getContext().imageSmoothingEnabled =
			this.getDefaultTextureFilter() === "linear";
	}

	/**
	 * enable/disable image smoothing (scaling interpolation)
	 * @param {boolean} [enable=false]
	 */
	setAntiAlias(enable = false) {
		if (this.settings.antiAlias !== enable) {
			super.setAntiAlias(enable);
			this._syncSmoothing();
		}
	}

	/**
	 * Set how images are scaled, at runtime: crisp, or smooth.
	 * @param {"auto"|"nearest"|"linear"|"linear-mipmap"} [mode="auto"] - `"auto"`
	 * follows `antiAlias`, `"linear-mipmap"` is the same as `"linear"`
	 */
	setTextureFilter(mode = "auto") {
		super.setTextureFilter(mode);
		this._syncSmoothing();
	}

	/**
	 * Reset context state
	 */
	reset() {
		if (this._saves > 0) {
			// in the middle of a draw: what the context has saved goes too, or
			// the clip and the masks set since would stay for good. Nothing but
			// setting its size empties it in every browser.
			const canvas = this.getCanvas();
			canvas.width = Number(canvas.width);
			this._syncSmoothing();
			this._leaning = undefined;
			this._saves = 0;
			this._changed.length = 0;
			this._projection = NO_PROJECTION;
			this.maskLevel = 0;
			this._otherMasks = { level: 0, base: 0, bases: [] };
		}
		super.reset();
		this.clear();
		// drop the per-light gradient cache; entries will lazily re-bake on
		// the next `drawLight()` call.
		/**
		 * @ignore
		 * @internal
		 */
		this._lightCache = undefined;
	}

	/**
	 * Capture the current frame into a {@link Texture2d} — the Canvas-renderer
	 * counterpart of {@link WebGLRenderer#toFrameTexture}, keeping the
	 * `toDataURL` / `toBlob` / `toImageBitmap` family renderer-complete. Backed
	 * by an offscreen `<canvas>` copy of the drawing buffer (Canvas rendering is
	 * immediate, so no flush is needed). Custom shaders don't run under the
	 * Canvas renderer, so the result is a plain drawable for CPU-side reuse
	 * rather than a live shader input.
	 * @param {object} [options]
	 * @param {Texture2d|null} [options.target] - controls the destination: omit
	 *   for the shared renderer slot (default); pass a capture previously
	 *   returned by this method to refresh it in place; pass `null` to mint a
	 *   fresh, caller-owned capture (mirrors {@link WebGLRenderer#toFrameTexture})
	 * @param {Bounds|{x: number, y: number, width: number, height: number}} [options.region] - capture
	 *   only this sub-region (canvas pixels, top-left origin). A {@link Bounds}
	 *   (or any `{x, y, width, height}`); from a {@link Rect} pass `rect.getBounds()`.
	 * @returns {Texture2d} a texture holding the captured frame
	 */
	toFrameTexture(options = {}) {
		// a non-null `target` must be a capture this method previously returned
		// (a CanvasFrameTexture), or the frame.canvas dereference below throws a
		// confusing error — mirror the WebGLRenderer guard
		if (
			typeof options.target !== "undefined" &&
			options.target !== null &&
			!(options.target instanceof CanvasFrameTexture)
		) {
			throw new Error(
				"CanvasRenderer.toFrameTexture: `target` must be a capture returned by this method",
			);
		}

		// the world of a leaning view, as far as it is drawn
		this._leaning?.flush(this.maskLevel > 0);
		const src = this.getCanvas();
		let x = 0;
		let y = 0;
		let w = src.width;
		let h = src.height;
		const region = options.region;
		if (typeof region !== "undefined") {
			const rx = region.x;
			const ry = region.y;
			// clamp the origin into the canvas first, then size to what remains
			// (matches WebGLRenderer#toFrameTexture); missing width/height
			// defaults to "the rest of the canvas from x/y"
			x = Math.min(Math.max(0, Math.floor(rx || 0)), src.width - 1);
			y = Math.min(Math.max(0, Math.floor(ry || 0)), src.height - 1);
			const rw = Number.isFinite(region.width)
				? Math.ceil(region.width)
				: src.width - x;
			const rh = Number.isFinite(region.height)
				? Math.ceil(region.height)
				: src.height - y;
			w = Math.max(1, Math.min(src.width - x, rw));
			h = Math.max(1, Math.min(src.height - y, rh));
		}

		// no target → shared slot; target: null → mint owned; target: <capture>
		// → refresh in place (mirrors WebGLRenderer#toFrameTexture)
		const shared = typeof options.target === "undefined";
		let frame = shared
			? this._frameTexture
			: options.target === null
				? undefined
				: options.target;
		if (typeof frame === "undefined") {
			// mint a fresh capture (empty shared slot, or target: null). Route
			// through the engine's canvas factory so it honors the same
			// OffscreenCanvas capability gating as everything else.
			frame = new CanvasFrameTexture(Renderer.createCanvas(w, h));
			if (shared) {
				/**
				 * @ignore
				 * @internal
				 */
				this._frameTexture = frame;
			}
		} else if (frame.width !== w || frame.height !== h) {
			// resize the SAME capture in place (keep the object identity, like
			// the WebGL variant) rather than returning a different instance
			frame.canvas.width = w;
			frame.canvas.height = h;
			frame.width = w;
			frame.height = h;
		}

		const ctx = frame.canvas.getContext("2d");
		if (ctx === null) {
			throw new Error(
				"CanvasRenderer.toFrameTexture: 2D context unavailable on the capture canvas",
			);
		}
		ctx.clearRect(0, 0, w, h);
		ctx.drawImage(src, x, y, w, h, 0, 0, w, h);
		return frame;
	}

	/**
	 * How many pixels a unit is drawn with: the context has it all, the
	 * projection included.
	 * @returns {number} the number of pixels
	 * @ignore
	 * @internal
	 */
	_getPixelScale() {
		const { a, b, c, d } = this._stateContext().getTransform();
		return Math.max(Math.hypot(a, b), Math.hypot(c, d));
	}

	/**
	 * Reset the canvas transform to identity
	 */
	resetTransform() {
		this._remember();
		this._stateContext().setTransform(1, 0, 0, 1, 0, 0);
		this._projection = NO_PROJECTION;
	}

	/**
	 * set/change the current projection matrix.
	 * In Canvas mode, this applies the ortho projection as a canvas 2D transform
	 * (translate + scale) to map world coordinates to screen coordinates.
	 * @param {Matrix3d} matrix - the new projection matrix
	 */
	setProjection(matrix) {
		super.setProjection(matrix);
		this._remember();
		if (LeaningSurface.leans(matrix)) {
			this._leaning ??= new LeaningSurface(super.getContext());
			if (!this._leaning.active) {
				this._leaning.enter(matrix, this.currentScissor);
				this._swapMasks();
			}
			const { scale, left, top } = this._leaning;
			this._setProjectionTransform(scale, scale, -left * scale, -top * scale);
			return;
		}
		// flat: what floats over the world of a leaning view, or no such view
		if (this._leaning?.active === true) {
			this._leaning.leave(this.currentScissor, this.maskLevel > 0);
			this._swapMasks();
		}
		// convert the ortho projection matrix to a canvas 2D transform
		// ortho uses OpenGL convention (Y-up), canvas is Y-down, so negate Y scale
		const val = matrix.val;
		const w = this.getCanvas().width;
		const h = this.getCanvas().height;
		const sx = val[0] * w * 0.5;
		const sy = -val[5] * h * 0.5;
		const tx = (val[12] + 1) * w * 0.5;
		const ty = (1 - val[13]) * h * 0.5;
		this._setProjectionTransform(sx, sy, tx, ty);
	}

	/**
	 * @ignore
	 * @internal
	 */
	_setProjectionTransform(sx, sy, tx, ty) {
		this._stateContext().setTransform(sx, 0, 0, sy, tx, ty);
		// kept to snap draws in the renderer's units, before the projection,
		// as the GPU renderers do (see _pixelSnapBegin)
		this._projection = [sx, sy, tx, ty];
	}

	/**
	 * @inheritdoc
	 *
	 * The transform is the 2D context's, so the draws check it themselves; a
	 * view that leans back has no pixel grid to snap to, as on the GPU.
	 * @ignore
	 */
	_snapsToPixels() {
		return this.settings.subPixel === false && this._leaning?.active !== true;
	}

	/**
	 * @inheritdoc
	 *
	 * The 2D context holds the current transform with the projection applied
	 * (see setProjection); the box is snapped without it, in the same units
	 * as on the GPU renderers, and the corrected transform is set on the
	 * context until `_pixelSnapEnd`.
	 * @ignore
	 */
	_pixelSnapBegin(x, y, w, h, pad = 0) {
		if (!this._snapsToPixels()) {
			return false;
		}
		const context = this._stateContext();
		// read live: code holding the context may have changed it
		const t = context.getTransform();
		const p = this._projection;
		const sx = p[0];
		const sy = p[1];
		const tx = p[2];
		const ty = p[3];
		const k = pixelSnap(
			t.a / sx,
			t.b / sy,
			t.c / sx,
			t.d / sy,
			(t.e - tx) / sx,
			(t.f - ty) / sy,
			x,
			y,
			w,
			h,
			pad,
		);
		if (k === null) {
			return false;
		}
		this._pixelSnapStack[this._pixelSnapDepth++] = t;
		context.setTransform(
			k[0] * t.a,
			k[2] * t.b,
			k[0] * t.c,
			k[2] * t.d,
			k[0] * (t.e - tx) + sx * k[1] + tx,
			k[2] * (t.f - ty) + sy * k[3] + ty,
		);
		return true;
	}

	/**
	 * The rectangle a draw lands on, snapped as {@link _pixelSnapBegin} snaps
	 * it, given back in the draw's own units for the draw to use instead,
	 * rather than set on the context as a transform. A `setTransform` around
	 * every draw cost the canvas more than the draw itself, so the draws that
	 * take a rectangle (images, patterns, rectangles, clips) move their own
	 * corners; paths keep `_pixelSnapBegin`. It still reads the live
	 * transform, so a draw made after code that moved the context directly
	 * lands where that code put it.
	 * @param {number} x - left of the rectangle, in the draw's units
	 * @param {number} y - top of the rectangle
	 * @param {number} w - its width
	 * @param {number} h - its height
	 * @param {number} [pad=0] - how far a stroke reaches past the rectangle
	 * @returns {Float64Array|null} `[x, y, w, h]` to draw instead, or null to
	 *   draw as given (`subPixel` on, a rotated or skewed transform, or a
	 *   rectangle already on whole pixels)
	 * @ignore
	 */
	_pixelSnapRect(x, y, w, h, pad = 0) {
		if (!this._snapsToPixels()) {
			return null;
		}
		const t = this._stateContext().getTransform();
		const p = this._projection;
		const a = t.a / p[0];
		const d = t.d / p[1];
		if (a === 0 || d === 0) {
			return null;
		}
		const e = (t.e - p[2]) / p[0];
		const f = (t.f - p[3]) / p[1];
		const k = pixelSnap(a, t.b / p[1], t.c / p[0], d, e, f, x, y, w, h, pad);
		if (k === null) {
			return null;
		}
		// `_pixelSnapBegin` maps each axis X = a * x + e to k0 * X + k1;
		// solved for the x that the unchanged transform takes there
		if (this._snapRect === undefined) {
			/**
			 * @ignore
			 * @internal
			 */
			this._snapRect = new Float64Array(4);
		}
		const r = this._snapRect;
		r[0] = k[0] * x + (k[1] + (k[0] - 1) * e) / a;
		r[1] = k[2] * y + (k[3] + (k[2] - 1) * f) / d;
		r[2] = k[0] * w;
		r[3] = k[2] * h;
		return r;
	}

	/**
	 * @inheritdoc
	 * @ignore
	 */
	_pixelSnapEnd(snapped) {
		if (snapped !== true) {
			return;
		}
		const t = this._pixelSnapStack[--this._pixelSnapDepth];
		this._pixelSnapStack[this._pixelSnapDepth] = undefined;
		this._stateContext().setTransform(t);
	}

	/**
	 * set the current blend mode for this renderer. <br>
	 * This renderer supports every mode below except `"none"`: <br>
	 * - "normal" : draws new content on top of the existing content <br>
	 * <img src="../images/normal-blendmode.png" width="180"/> <br>
	 * - "add", "additive", or "lighter" : color values are added together <br>
	 * <img src="../images/add-blendmode.png" width="180"/> <br>
	 * - "multiply" : pixels are multiplied, resulting in a darker picture <br>
	 * <img src="../images/multiply-blendmode.png" width="180"/> <br>
	 * - "screen" : pixels are inverted, multiplied, and inverted again (opposite of multiply) <br>
	 * <img src="../images/screen-blendmode.png" width="180"/> <br>
	 * - "darken" : retains the darkest pixels of both layers <br>
	 * <img src="../images/darken-blendmode.png" width="180"/> <br>
	 * - "lighten" : retains the lightest pixels of both layers <br>
	 * <img src="../images/lighten-blendmode.png" width="180"/> <br>
	 * - "overlay" : multiplies or screens, depending on the backdrop <br>
	 * <img src="../images/overlay-blendmode.png" width="180"/> <br>
	 * - "hard-light" : overlay with the layers swapped — a harsh spotlight <br>
	 * <img src="../images/hard-light-blendmode.png" width="180"/> <br>
	 * - "soft-light" : a diffused spotlight, gentler than hard-light <br>
	 * <img src="../images/soft-light-blendmode.png" width="180"/> <br>
	 * - "color-dodge" : brightens the backdrop to reflect the source <br>
	 * <img src="../images/color-dodge-blendmode.png" width="180"/> <br>
	 * - "color-burn" : darkens the backdrop to reflect the source <br>
	 * <img src="../images/color-burn-blendmode.png" width="180"/> <br>
	 * - "difference" : the absolute difference of the two layers <br>
	 * <img src="../images/difference-blendmode.png" width="180"/> <br>
	 * - "exclusion" : like difference, but lower in contrast <br>
	 * <img src="../images/exclusion-blendmode.png" width="180"/> <br>
	 * - "none" : blending disabled — the source replaces the destination
	 * outright, alpha included. **GPU backends only**: there is no
	 * `globalCompositeOperation` that disables blending for the drawn area
	 * alone (`"copy"` clears the rest of the surface), so this renderer falls
	 * back to "normal" and reports it <br>
	 * `setBlendMode` returns what it actually applied, so comparing the result
	 * against your request detects that case.
	 * @see https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation
	 * @param {string} [mode="normal"] - blend mode
	 * @returns {string} the blend mode actually applied (may differ if the requested mode is unsupported)
	 */
	setBlendMode(mode = "normal") {
		const context = this._stateContext();
		this.currentBlendMode = mode;
		switch (mode) {
			case "lighter":
			case "additive":
			case "add":
				context.globalCompositeOperation = "lighter";
				break;

			case "multiply":
			case "screen":
			case "overlay":
			case "darken":
			case "lighten":
			case "color-dodge":
			case "color-burn":
			case "hard-light":
			case "soft-light":
			case "difference":
			case "exclusion":
				context.globalCompositeOperation = mode;
				// verify the browser accepted the mode
				if (context.globalCompositeOperation !== mode) {
					context.globalCompositeOperation = "source-over";
					this.currentBlendMode = "normal";
				}
				break;

			// "none" means "replace, alpha included", which needs blending
			// disabled for the drawn area alone — there is no
			// `globalCompositeOperation` that does that ("copy" clears the rest
			// of the surface). It resolves to "normal", the default every
			// backend shares, and `setBlendMode` reports that back.
			case "none":
			default: // normal
				context.globalCompositeOperation = "source-over";
				this.currentBlendMode = "normal";
				break;
		}
		return this.currentBlendMode;
	}

	/**
	 * prepare the framebuffer for drawing a new frame
	 */
	clear() {
		// takes the place of the last frame instead of being painted over it:
		// with `transparent: true` the background's alpha is 0, and painting
		// it would leave the last frame on the canvas
		this.clearColor(this.backgroundColor, true);
	}

	/**
	 * Clears the main framebuffer with the given color
	 * @param {Color|string} [color="#000000"] - CSS color.
	 * @param {boolean} [opaque=false] - Allow transparency [default] or clear the surface completely [true]
	 */
	clearColor(color = "#000000", opaque = false) {
		const context = this.getContext();
		const { canvas } = context;

		this.save();
		this.resetTransform();
		context.globalAlpha = 1;
		context.globalCompositeOperation = opaque === true ? "copy" : "source-over";
		context.fillStyle = color instanceof Color ? color.toRGBA() : color;
		this.fillRect(0, 0, canvas.width, canvas.height);
		this.restore();
	}

	/**
	 * Erase the pixels in the given rectangular area by setting them to transparent black (rgba(0,0,0,0)).
	 * @param {number} x - x axis of the coordinate for the rectangle starting point.
	 * @param {number} y - y axis of the coordinate for the rectangle starting point.
	 * @param {number} width - The rectangle's width.
	 * @param {number} height - The rectangle's height.
	 */
	clearRect(x, y, width, height) {
		this.getContext().clearRect(x, y, width, height);
	}

	/**
	 * Create a pattern with the specified repetition
	 * @param {HTMLImageElement|SVGImageElement|HTMLVideoElement|HTMLCanvasElement|ImageBitmap|OffscreenCanvas|VideoFrame} image - Source image to be used as the pattern's image
	 * @param {string} [repeat="no-repeat"] - Define how the pattern should be repeated. One of `"repeat"` / `"repeat-x"` / `"repeat-y"` / `"no-repeat"`.
	 * @returns {CanvasPattern}
	 * @see ImageLayer#repeat
	 * @example
	 * let tileable   = renderer.createPattern(image, "repeat");
	 * let horizontal = renderer.createPattern(image, "repeat-x");
	 * let vertical   = renderer.createPattern(image, "repeat-y");
	 * let basic      = renderer.createPattern(image, "no-repeat");
	 */
	createPattern(image, repeat = "no-repeat") {
		// DOM `CanvasRenderingContext2D.createPattern` throws a
		// TypeError when called without a `repeat` argument; defaulting
		// at the engine boundary matches the WebGL renderer's behaviour
		// (where TextureAtlas would have defaulted to "no-repeat"
		// internally anyway) so both renderers behave identically.
		return this.getContext().createPattern(image, repeat);
	}

	/**
	 * Draw an image, or a part of one, in the three forms a canvas has.
	 * - `drawImage(image, dx, dy)`: the whole image, at its own size
	 * - `drawImage(image, dx, dy, dw, dh)`: the whole image, stretched into a
	 *   rectangle
	 * - `drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh)`: a part of the
	 *   image, into a rectangle
	 * @param {HTMLImageElement|SVGImageElement|HTMLVideoElement|HTMLCanvasElement|ImageBitmap|OffscreenCanvas|VideoFrame} image - the source image
	 * @param {number} sx - the left edge of the part, in the image. In the two short forms, where the image's left edge goes
	 * @param {number} sy - the top edge of the part, in the image. In the two short forms, where the image's top edge goes
	 * @param {number} [sw] - the width of the part. In the 5-argument form, the width the image is drawn at
	 * @param {number} [sh] - the height of the part. In the 5-argument form, the height the image is drawn at
	 * @param {number} [dx] - the left edge of the rectangle the part is drawn into
	 * @param {number} [dy] - the top edge of that rectangle
	 * @param {number} [dw] - its width
	 * @param {number} [dh] - its height
	 * @example
	 * // the image, at a place
	 * renderer.drawImage(image, dx, dy);
	 * // the image, stretched into a rectangle
	 * renderer.drawImage(image, dx, dy, dWidth, dHeight);
	 * // a part of the image, into a rectangle
	 * renderer.drawImage(image, sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight);
	 */
	drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
		if (this.getGlobalAlpha() < 1 / 255) {
			// Fast path: don't draw fully transparent
			return;
		}
		// a sprite with a normal map, under lights it cannot be lit by here
		if (this.currentNormalMap !== null) {
			this._warnUnlitNormalMap();
		}
		const context = this.getContext();

		if (typeof sw === "undefined") {
			sw = dw = image.width;
			sh = dh = image.height;
			dx = sx;
			dy = sy;
			sx = 0;
			sy = 0;
		} else if (typeof dx === "undefined") {
			dx = sx;
			dy = sy;
			dw = sw;
			dh = sh;
			sw = image.width;
			sh = image.height;
			sx = 0;
			sy = 0;
		}

		// only an atlas can say its image has another size than it should
		if (this.cache.has(image)) {
			const uvs = this.cache.get(image)._resizedFrame(image, sx, sy, sw, sh);
			if (uvs !== null) {
				const width = image.width;
				const height = image.height;
				sx = uvs[0] * width;
				sy = uvs[1] * height;
				sw = uvs[2] * width - sx;
				sh = uvs[3] * height - sy;
			}
		}

		// apply a tint if required
		let source = image;
		const tint = this.currentTint.toArray();
		if (tint[0] !== 1.0 || tint[1] !== 1.0 || tint[2] !== 1.0) {
			// get a tinted version of this image from the texture cache
			source = this.cache.tint(image, this.currentTint.toRGB());
		}
		const r = this._pixelSnapRect(dx, dy, dw, dh);
		if (r !== null) {
			dx = r[0];
			dy = r[1];
			dw = r[2];
			dh = r[3];
		}
		context.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
	}

	/**
	 * @inheritdoc
	 *
	 * Renders the light by drawing a cached radial `Gradient` via
	 * `Gradient.toCanvas()`. The Gradient instance is cached per-Light2d
	 * in a `WeakMap` and rebuilt only when the light's radii / color /
	 * intensity change. `toCanvas` paints them all on the same canvas, so
	 * memory does not grow with the lights.
	 *
	 * The cached Gradient is always circular (outer radius =
	 * `max(radiusX, radiusY)`) — `drawImage`'s non-uniform stretch
	 * produces the elliptical falloff for non-square lights, matching
	 * the procedural shader's behavior on WebGL.
	 * @param {object} light - the Light2d instance to render
	 */
	drawLight(light) {
		if (this._lightCache === undefined) {
			this._lightCache = new WeakMap();
		}
		let entry = this._lightCache.get(light);
		const c = light.color;
		if (
			entry === undefined ||
			entry.radiusX !== light.radiusX ||
			entry.radiusY !== light.radiusY ||
			entry.r !== c.r ||
			entry.g !== c.g ||
			entry.b !== c.b ||
			entry.intensity !== light.intensity
		) {
			const r = Math.max(light.radiusX, light.radiusY);
			const gradient = this.createRadialGradient(r, r, 0, r, r, r);
			gradient.addColorStop(0, c.toRGBA(light.intensity));
			gradient.addColorStop(1, c.toRGBA(0.0));
			entry = {
				gradient,
				radius: r,
				radiusX: light.radiusX,
				radiusY: light.radiusY,
				r: c.r,
				g: c.g,
				b: c.b,
				intensity: light.intensity,
			};
			this._lightCache.set(light, entry);
		}
		const r2 = entry.radius * 2;
		// painted at a fixed size, on the canvas every gradient shares:
		// `drawImage` with the returned source rect crops the
		// padding and stretches the circular gradient into the elliptical
		// bounding box `(light.width × light.height)`.
		const baked = entry.gradient.toCanvas(this, 0, 0, r2, r2);
		this.drawImage(
			baked.canvas,
			0,
			0,
			baked.width,
			baked.height,
			light.pos.x,
			light.pos.y,
			light.width,
			light.height,
		);
	}

	/**
	 * Draw the ambient darkness with a hole per light: filled into an
	 * offscreen canvas at the view's resolution, each light erased from it
	 * along its falloff (`destination-out` leaves `1 - cut` of what was
	 * there, so overlapping lights multiply), then drawn over the view.
	 * @ignore
	 * @internal
	 */
	drawAmbientLight(
		color,
		lights,
		x,
		y,
		width,
		height,
		pixelWidth,
		pixelHeight,
	) {
		const pw = Math.max(1, Math.ceil(pixelWidth));
		const ph = Math.max(1, Math.ceil(pixelHeight));
		// one canvas, kept and resized, so a frame allocates nothing
		if (this._ambientCanvas === undefined) {
			this._ambientCanvas = createCanvas(pw, ph, true);
		} else if (
			this._ambientCanvas.width !== pw ||
			this._ambientCanvas.height !== ph
		) {
			this._ambientCanvas.width = pw;
			this._ambientCanvas.height = ph;
		}
		const canvas = this._ambientCanvas;
		const context = canvas.getContext("2d");
		const sx = pw / width;
		const sy = ph / height;

		context.setTransform(1, 0, 0, 1, 0, 0);
		context.globalCompositeOperation = "copy";
		context.fillStyle = color.toRGBA();
		context.fillRect(0, 0, pw, ph);
		context.globalCompositeOperation = "destination-out";
		for (const light of lights) {
			const area = light.getVisibleArea();
			const cx = (area.pos.x - x) * sx;
			const cy = (area.pos.y - y) * sy;
			const rx = area.radiusV.x * sx;
			const ry = area.radiusV.y * sy;
			if (
				!(rx > 0) ||
				!(ry > 0) ||
				cx + rx < 0 ||
				cx - rx > pw ||
				cy + ry < 0 ||
				cy - ry > ph
			) {
				continue;
			}
			// a circle of radius `rx`, squashed to the light's ellipse: fully
			// erased out to the core, then straight back to nothing at the edge
			context.setTransform(1, 0, 0, ry / rx, cx, cy);
			const fill = context.createRadialGradient(0, 0, 0, 0, 0, rx);
			fill.addColorStop(0, "rgba(0, 0, 0, 1)");
			fill.addColorStop(1 - light.softness, "rgba(0, 0, 0, 1)");
			fill.addColorStop(1, "rgba(0, 0, 0, 0)");
			context.fillStyle = fill;
			context.fillRect(-rx, -rx, rx * 2, rx * 2);
		}
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.globalCompositeOperation = "source-over";

		// over the view, straight onto the context: no tint, no blend mode
		const target = this.getContext();
		target.save();
		target.globalAlpha = 1;
		target.globalCompositeOperation = "source-over";
		target.drawImage(canvas, 0, 0, pw, ph, x, y, width, height);
		target.restore();
	}

	/**
	 * Draw a pattern within the given rectangle.
	 * @param {CanvasPattern} pattern - Pattern object
	 * @param {number} x
	 * @param {number} y
	 * @param {number} width
	 * @param {number} height
	 * @see CanvasRenderer#createPattern
	 */
	drawPattern(pattern, x, y, width, height) {
		if (this.getGlobalAlpha() < 1 / 255) {
			// Fast path: don't draw fully transparent
			return;
		}
		const context = this.getContext();
		const fillStyle = context.fillStyle;
		context.fillStyle = pattern;
		// translate so the pattern origin aligns with the draw position, and
		// snap the fill as any other draw: the origin as well, so the
		// pattern's texels land on whole pixels with it
		const r = this._pixelSnapRect(x, y, width, height);
		if (r !== null) {
			x = r[0];
			y = r[1];
			width = r[2];
			height = r[3];
		}
		context.save();
		context.translate(x, y);
		context.fillRect(0, 0, width, height);
		context.restore();
		context.fillStyle = fillStyle;
	}

	/**
	 * Draw a textured triangle mesh: the Canvas fallback for a {@link Mesh}
	 * under a 2D camera, for a device with no GPU backend. Meshes are built
	 * for WebGL 2 and WebGPU; this keeps one visible without them, and is
	 * not a target to design for.
	 * Uses per-triangle affine texture mapping with back-to-front depth
	 * sorting (painter's algorithm) and optional backface culling.
	 * Note: the painter's algorithm works well for convex shapes but
	 * may produce visual artifacts with concave or self-overlapping
	 * geometry (e.g. a torus), as Canvas 2D has no hardware depth
	 * buffer, and the cost grows with the triangle count. A triangle whose
	 * UVs collapse to a line (a palette model) is filled with the texels
	 * along that line, as the GPU renderers interpolate them.
	 *
	 * A mesh with baked material colors (`mesh.vertexColors`, from an
	 * MTL) draws its texture multiplied by each triangle's color and by
	 * `currentTint`, as the GPU backends do; the three vertices of a
	 * triangle share one material color, so `vertexColors[v0]` is read.
	 * A mesh with no texture (Kd-only materials, which carry the 1×1
	 * white-pixel fallback) is filled with that color per triangle
	 * instead. Canvas can't do per-material textures; if you need that,
	 * use the WebGL renderer.
	 * @param {Mesh} mesh - a Mesh renderable or compatible object
	 */
	drawMesh(mesh) {
		if (this.getGlobalAlpha() < 1 / 255) {
			return;
		}

		const vertices = mesh.vertices;
		const uvs = mesh.uvs;
		const indices = mesh.indices;
		const vertexColors = mesh.vertexColors;

		// apply tint if set. With `vertexColors` the tint is folded into
		// each triangle's color below instead, so skip the tint cache
		// allocation entirely in that case.
		let image = mesh.texture.getTexture();
		const tint = this.currentTint.toArray();
		if (
			!vertexColors &&
			(tint[0] !== 1.0 || tint[1] !== 1.0 || tint[2] !== 1.0)
		) {
			image = this.cache.tint(image, this.currentTint.toRGB());
		}
		const imgW = image.width;
		const imgH = image.height;
		// Solid-fill path: a mesh with no texture to draw, whose Kd-only
		// materials carry the 1×1 white-pixel fallback. Its color comes
		// from the baked `vertexColors` (multi-material) or from that
		// pixel. It bypasses Canvas's per-triangle affine drawImage
		// (which produces sub-pixel artifacts mapping a 1×1 source onto
		// large triangles) and falls back to `fill()`. A textured mesh
		// always draws its texture, modulated by `vertexColors` if any.
		const solidFillKd = imgW === 1 && imgH === 1;
		const solidFill = solidFillKd;
		const modulate = !solidFill && vertexColors !== undefined;
		// pre-extract tint as 0..1 floats for per-vertex color modulation
		const tintR = tint[0];
		const tintG = tint[1];
		const tintB = tint[2];
		let solidFillStyle = null;
		let solidFillOpaque = true;
		if (solidFillKd && !vertexColors) {
			// Single-material 1×1 path — one fill color for the whole
			// mesh, the pixel of the pre-tinted image (read once, cached)
			const texels = this._texels(image);
			solidFillStyle = texelColor(texels, 0, 0);
			solidFillOpaque = texels.data[3] === 255;
		}
		const cullBack = mesh.cullBackFaces === true;
		const triCount = indices.length / 3;

		// pre-allocate flat sort array (reuse across frames via closure)
		// each entry stores: [sortKey, originalIndex]
		if (!this._meshSortBuf || this._meshSortBuf.length < triCount * 2) {
			/**
			 * @ignore
			 * @internal
			 */
			this._meshSortBuf = new Float64Array(triCount * 2);
		}
		const sortBuf = this._meshSortBuf;
		let visCount = 0;

		// build sort keys for visible triangles (no object allocation)
		for (let j = 0; j < indices.length; j += 3) {
			const i0 = indices[j];
			const i1 = indices[j + 1];
			const i2 = indices[j + 2];

			// backface culling
			if (cullBack) {
				const x0 = vertices[i0 * 3];
				const y0 = vertices[i0 * 3 + 1];
				const cross =
					(vertices[i1 * 3] - x0) * (vertices[i2 * 3 + 1] - y0) -
					(vertices[i2 * 3] - x0) * (vertices[i1 * 3 + 1] - y0);
				if (cross > 0) {
					continue;
				}
			}

			// store the triangle's farthest point as sort key, and its start
			// index. The projected Z grows toward the viewer
			// (`projectVertices` puts the far plane at -zScale and the near
			// plane at +zScale), so the farthest point is the smallest Z.
			const z0 = vertices[i0 * 3 + 2];
			const z1 = vertices[i1 * 3 + 2];
			const z2 = vertices[i2 * 3 + 2];
			const idx = visCount * 2;
			sortBuf[idx] = z0 < z1 ? (z0 < z2 ? z0 : z2) : z1 < z2 ? z1 : z2;
			sortBuf[idx + 1] = j; // original index into indices array
			visCount++;
		}

		// sort back-to-front (smallest Z = farthest = drawn first)
		for (let i = 1; i < visCount; i++) {
			const keyZ = sortBuf[i * 2];
			const keyJ = sortBuf[i * 2 + 1];
			let k = i - 1;
			while (k >= 0 && sortBuf[k * 2] > keyZ) {
				sortBuf[(k + 1) * 2] = sortBuf[k * 2];
				sortBuf[(k + 1) * 2 + 1] = sortBuf[k * 2 + 1];
				k--;
			}
			sortBuf[(k + 1) * 2] = keyZ;
			sortBuf[(k + 1) * 2 + 1] = keyJ;
		}

		// draw sorted triangles using raw context
		const context = this.getContext();
		const seeThrough =
			mesh.transparent === true &&
			(context.globalAlpha < 0.94 ||
				context.globalCompositeOperation !== "source-over");

		for (let t = 0; t < visCount; t++) {
			const j = sortBuf[t * 2 + 1];
			const i0 = indices[j];
			const i1 = indices[j + 1];
			const i2 = indices[j + 2];

			const x0 = vertices[i0 * 3];
			const y0 = vertices[i0 * 3 + 1];
			const x1 = vertices[i1 * 3];
			const y1 = vertices[i1 * 3 + 1];
			const x2 = vertices[i2 * 3];
			const y2 = vertices[i2 * 3 + 1];

			// UV coordinates scaled to pixel space
			const u0 = uvs[i0 * 2] * imgW;
			const v0 = uvs[i0 * 2 + 1] * imgH;
			const u1 = uvs[i1 * 2] * imgW;
			const v1 = uvs[i1 * 2 + 1] * imgH;
			const u2 = uvs[i2 * 2] * imgW;
			const v2 = uvs[i2 * 2 + 1] * imgH;

			const du1 = u1 - u0;
			const dv1 = v1 - v0;
			const du2 = u2 - u0;
			const dv2 = v2 - v0;
			const rawDet = du1 * dv2 - du2 * dv1;

			// expand triangle by 0.5px to cover seams, which would show twice
			// as strong in a see-through one: those meet edge to edge
			const grow =
				seeThrough ||
				(mesh.transparent === true &&
					vertexColors !== undefined &&
					vertexColors[i0] >>> 24 < 0xf0)
					? 0
					: 0.5;
			const cx = (x0 + x1 + x2) * 0.333333;
			const cy = (y0 + y1 + y2) * 0.333333;

			context.save();

			// the texture this triangle samples: multiplied by its baked
			// material color (and the tint), unless that is white
			let src = image;
			if (modulate) {
				const c = vertexColors[i0];
				const cr = Math.round(((c >>> 16) & 0xff) * tintR);
				const cg = Math.round(((c >>> 8) & 0xff) * tintG);
				const cb = Math.round((c & 0xff) * tintB);
				if (cr !== 255 || cg !== 255 || cb !== 255) {
					src = this.cache.tint(image, `rgb(${cr},${cg},${cb})`);
				}
				const ca = (c >>> 24) & 0xff;
				if (ca !== 0xff) {
					context.globalAlpha *= ca / 255;
				}
			}

			context.beginPath();
			context.moveTo(
				x0 + (x0 > cx ? grow : x0 < cx ? -grow : 0),
				y0 + (y0 > cy ? grow : y0 < cy ? -grow : 0),
			);
			context.lineTo(
				x1 + (x1 > cx ? grow : x1 < cx ? -grow : 0),
				y1 + (y1 > cy ? grow : y1 < cy ? -grow : 0),
			);
			context.lineTo(
				x2 + (x2 > cx ? grow : x2 < cx ? -grow : 0),
				y2 + (y2 > cy ? grow : y2 < cy ? -grow : 0),
			);

			if (solidFill) {
				// Solid-fill path. Either the texture is 1×1 (Kd-only
				// single-material — `solidFillStyle` is pre-computed) or
				// the mesh has per-vertex baked colors (multi-material
				// — read color from `vertexColors[v0]` since all 3
				// vertices of a triangle share a material color).
				context.closePath();
				let opaque;
				if (vertexColors) {
					// ARGB-packed: A R G B in 4 bytes MSB→LSB. Carries
					// the per-material opacity (MTL `d`) baked at
					// construction time — emit as `rgba(...)` so it
					// reaches the canvas alpha channel rather than
					// silently dropping to fully opaque.
					const c = vertexColors[indices[j]];
					const cr = Math.round(((c >>> 16) & 0xff) * tintR);
					const cg = Math.round(((c >>> 8) & 0xff) * tintG);
					const cb = Math.round((c & 0xff) * tintB);
					const ca = ((c >>> 24) & 0xff) / 255;
					context.fillStyle = `rgba(${cr},${cg},${cb},${ca})`;
					opaque = ca === 1;
				} else {
					context.fillStyle = solidFillStyle;
					opaque = solidFillOpaque;
				}
				fillTriangle(context, opaque);
			} else if (rawDet > -UV_DEGENERATE && rawDet < UV_DEGENERATE) {
				// The UVs collapse to a line or a point, as in most
				// low-poly palette models (each face maps onto a strip of a
				// color swatch). There is no area to map the image onto, so
				// fill the triangle with what the GPU interpolates there:
				// the texels along that line, as a gradient across it.
				context.closePath();
				context.fillStyle = this._uvLineFill(
					context,
					src,
					x0,
					y0,
					x1,
					y1,
					x2,
					y2,
					u0,
					v0,
					u1,
					v1,
					u2,
					v2,
				);
				fillTriangle(context, true);
			} else {
				const dx1 = x1 - x0;
				const dy1 = y1 - y0;
				const dx2 = x2 - x0;
				const dy2 = y2 - y0;
				const det = 1 / rawDet;
				const a = (dv2 * dx1 - dv1 * dx2) * det;
				const b = (dv2 * dy1 - dv1 * dy2) * det;
				const c = (du1 * dx2 - du2 * dx1) * det;
				const d = (du1 * dy2 - du2 * dy1) * det;

				context.clip();
				context.transform(
					a,
					b,
					c,
					d,
					x0 - a * u0 - c * v0,
					y0 - b * u0 - d * v0,
				);
				context.drawImage(src, 0, 0);
			}
			context.restore();
		}
	}

	/**
	 * The fill for a mesh triangle whose UVs lie on a line (or a point):
	 * a linear gradient through the texels along that line, laid across
	 * the triangle the way the UVs vary over it, or one color for a point.
	 * Coordinates are in pixels: screen for `x`/`y`, texels for `u`/`v`.
	 * @ignore
	 * @internal
	 */
	_uvLineFill(context, src, x0, y0, x1, y1, x2, y2, u0, v0, u1, v1, u2, v2) {
		const texels = this._texels(src);

		// the line: through the two UVs that are farthest apart
		let bu = u0;
		let bv = v0;
		let au = u1 - u0;
		let av = v1 - v0;
		let len2 = au * au + av * av;
		const l02 = (u2 - u0) * (u2 - u0) + (v2 - v0) * (v2 - v0);
		if (l02 > len2) {
			au = u2 - u0;
			av = v2 - v0;
			len2 = l02;
		}
		const l12 = (u2 - u1) * (u2 - u1) + (v2 - v1) * (v2 - v1);
		if (l12 > len2) {
			bu = u1;
			bv = v1;
			au = u2 - u1;
			av = v2 - v1;
			len2 = l12;
		}
		const cu = (u0 + u1 + u2) / 3;
		const cv = (v0 + v1 + v2) / 3;
		if (len2 < 1) {
			// a point, or less than a texel apart: one color
			return texelColor(texels, cu, cv);
		}

		// where each vertex sits along the line, and the screen direction in
		// which that changes (it is affine over the triangle)
		const t0 = ((u0 - bu) * au + (v0 - bv) * av) / len2;
		const t1 = ((u1 - bu) * au + (v1 - bv) * av) / len2;
		const t2 = ((u2 - bu) * au + (v2 - bv) * av) / len2;
		const ex1 = x1 - x0;
		const ey1 = y1 - y0;
		const ex2 = x2 - x0;
		const ey2 = y2 - y0;
		const area = ex1 * ey2 - ey1 * ex2;
		if (area === 0) {
			return texelColor(texels, cu, cv);
		}
		const gx = ((t1 - t0) * ey2 - (t2 - t0) * ey1) / area;
		const gy = ((t2 - t0) * ex1 - (t1 - t0) * ex2) / area;
		const g2 = gx * gx + gy * gy;
		const tMin = Math.min(t0, t1, t2);
		const tMax = Math.max(t0, t1, t2);
		if (g2 === 0 || tMax === tMin) {
			return texelColor(texels, cu, cv);
		}

		// the gradient runs from where the line's first texel lands on screen
		// to where its last one does, one stop per texel crossed (at most 16)
		const s = (tMin - t0) / g2;
		const e = (tMax - t0) / g2;
		const gradient = context.createLinearGradient(
			x0 + gx * s,
			y0 + gy * s,
			x0 + gx * e,
			y0 + gy * e,
		);
		const steps = Math.min(
			16,
			Math.max(1, Math.ceil(Math.sqrt(len2) * (tMax - tMin))),
		);
		for (let i = 0; i <= steps; i++) {
			const f = i / steps;
			const t = tMin + f * (tMax - tMin);
			gradient.addColorStop(f, texelColor(texels, bu + au * t, bv + av * t));
		}
		return gradient;
	}

	/**
	 * The pixels of a mesh texture, read once and kept for as long as the
	 * image lives. Like the tint cache, it treats a texture as unchanging.
	 * @ignore
	 * @internal
	 */
	_texels(src) {
		if (this._texelCache === undefined) {
			/**
			 * @ignore
			 * @internal
			 */
			this._texelCache = new WeakMap();
		}
		let entry = this._texelCache.get(src);
		if (
			entry === undefined ||
			entry.width !== src.width ||
			entry.height !== src.height
		) {
			const width = src.width;
			const height = src.height;
			const canvas = Renderer.createCanvas(width, height, true);
			const ctx = canvas.getContext("2d", { willReadFrequently: true });
			ctx.drawImage(src, 0, 0);
			entry = {
				width,
				height,
				data: ctx.getImageData(0, 0, width, height).data,
				// the CSS color of each texel, made when first used
				css: [],
			};
			this._texelCache.set(src, entry);
		}
		return entry;
	}

	/**
	 * Resets the current path. The path methods ({@link Renderer#moveTo},
	 * {@link Renderer#lineTo}, {@link Renderer#rect}, {@link Renderer#arc}…) then
	 * add to it, and {@link Renderer#fill} or {@link Renderer#stroke}, called
	 * without a shape, draws it: they are those of a 2D context.
	 *
	 * The methods with `fill` or `stroke` in their name, such as
	 * {@link Renderer#fillArc}, draw one shape at once instead. They may reset the
	 * current path: do not call one while building it.
	 * @see [beginPath in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-beginpath)
	 * @example
	 * // a pie: from its center, round, and back to it
	 * renderer.beginPath();
	 * renderer.moveTo(100, 100);
	 * renderer.arc(100, 100, 40, 0.5, Math.PI * 2 - 0.5);
	 * renderer.closePath();
	 * renderer.fill();
	 */
	beginPath() {
		this.getContext().beginPath();
		this._maskOuterInPath = false;
	}

	/**
	 * Creates a new subpath with the given point.
	 * @param {number} x - the x axis of the point
	 * @param {number} y - the y axis of the point
	 * @see [moveTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-moveto)
	 */
	moveTo(x, y) {
		this.getContext().moveTo(x, y);
	}

	/**
	 * Adds the given point to the current subpath, connected to the previous one
	 * by a straight line.
	 *
	 * This draws nothing by itself: {@link Renderer#stroke}, called without a
	 * shape, draws the whole path. To draw a line at once, without a path, use
	 * {@link Renderer#strokeLine}.
	 * @param {number} x - the x axis of the point
	 * @param {number} y - the y axis of the point
	 * @see [lineTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-lineto)
	 */
	lineTo(x, y) {
		this.getContext().lineTo(x, y);
	}

	/**
	 * Adds the given point to the current subpath, connected to the previous one
	 * by a quadratic Bézier curve with the given control point.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path.
	 * @param {number} cpx - the x axis of the control point
	 * @param {number} cpy - the y axis of the control point
	 * @param {number} x - the x axis of the end point
	 * @param {number} y - the y axis of the end point
	 * @see [quadraticCurveTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-quadraticcurveto)
	 */
	quadraticCurveTo(cpx, cpy, x, y) {
		this.getContext().quadraticCurveTo(cpx, cpy, x, y);
	}

	/**
	 * Adds the given point to the current subpath, connected to the previous one
	 * by a cubic Bézier curve with the given control points.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path.
	 * @param {number} cp1x - the x axis of the first control point
	 * @param {number} cp1y - the y axis of the first control point
	 * @param {number} cp2x - the x axis of the second control point
	 * @param {number} cp2y - the y axis of the second control point
	 * @param {number} x - the x axis of the end point
	 * @param {number} y - the y axis of the end point
	 * @see [bezierCurveTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-beziercurveto)
	 */
	bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
		this.getContext().bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
	}

	/**
	 * Adds an arc with the given control points and radius to the current subpath,
	 * connected to the previous point by a straight line. It rounds the corner at
	 * the first control point.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path.
	 * @param {number} x1 - the x axis of the first control point
	 * @param {number} y1 - the y axis of the first control point
	 * @param {number} x2 - the x axis of the second control point
	 * @param {number} y2 - the y axis of the second control point
	 * @param {number} radius - the radius of the arc
	 * @see [arcTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-arcto)
	 */
	arcTo(x1, y1, x2, y2, radius) {
		this.getContext().arcTo(x1, y1, x2, y2, radius);
	}

	/**
	 * Adds points to the current subpath such that the arc described by the
	 * circumference of the circle described by the arguments, starting at the
	 * given start angle and ending at the given end angle, going in the given
	 * direction (defaulting to clockwise), is added to the path, connected to the
	 * previous point by a straight line. An end angle before the start one wraps
	 * round, and a span of a full turn or more is the whole circle.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path. To
	 * draw one at once, without a path, use {@link Renderer#fillArc} or
	 * {@link Renderer#strokeArc}.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} radius - its radius
	 * @param {number} start - the start angle, in radians, clockwise from the positive x axis
	 * @param {number} end - the end angle, in radians, clockwise from the positive x axis
	 * @param {boolean} [antiClockwise=false] - go anti-clockwise from the start angle to the end angle
	 * @see [arc in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-arc)
	 * @example
	 * // half a disc, on two legs
	 * renderer.beginPath();
	 * renderer.moveTo(20, 80);
	 * renderer.arc(50, 50, 30, Math.PI, 0);
	 * renderer.lineTo(80, 80);
	 * renderer.stroke();
	 */
	arc(x, y, radius, start, end, antiClockwise = false) {
		this.getContext().arc(x, y, radius, start, end, antiClockwise);
	}

	/**
	 * Adds points to the current subpath such that the arc described by the
	 * circumference of the ellipse described by the arguments, starting at the
	 * given start angle and ending at the given end angle, going in the given
	 * direction (defaulting to clockwise), is added to the path, connected to the
	 * previous point by a straight line.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path. To
	 * draw one at once, without a path, use {@link Renderer#fillEllipse} or
	 * {@link Renderer#strokeEllipse}.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} w - its horizontal radius
	 * @param {number} h - its vertical radius
	 * @param {number} rotation - how far the ellipse is turned clockwise, in radians
	 * @param {number} start - the start angle, in radians, clockwise from its own horizontal axis
	 * @param {number} end - the end angle, in radians, clockwise from its own horizontal axis
	 * @param {boolean} [antiClockwise=false] - go anti-clockwise from the start angle to the end angle
	 * @see [ellipse in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-ellipse)
	 */
	ellipse(x, y, w, h, rotation, start, end, antiClockwise = false) {
		this.getContext().ellipse(x, y, w, h, rotation, start, end, antiClockwise);
	}

	/**
	 * Adds a new closed subpath to the path, representing the given rectangle.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path. To
	 * draw one at once, without a path, use {@link Renderer#fillRect} or
	 * {@link Renderer#strokeRect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @see [rect in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-rect)
	 */
	rect(x, y, width, height) {
		this.getContext().rect(x, y, width, height);
	}

	/**
	 * Adds a new closed subpath to the path, representing the given rounded
	 * rectangle.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path. To
	 * draw one at once, without a path, use {@link Renderer#fillRoundRect} or
	 * {@link Renderer#strokeRoundRect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @param {number} radii - the radius of its corners
	 * @see [roundRect in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-roundrect)
	 */
	roundRect(x, y, width, height, radii) {
		this.getContext().roundRect(x, y, width, height, radii);
	}

	/**
	 * Draws the outline of the current path, or of a shape, with the current
	 * color, at the current {@link Renderer#lineWidth}.
	 *
	 * With no argument, it strokes the subpaths of the current path, built since
	 * {@link Renderer#beginPath}.
	 *
	 * With a shape, it strokes that shape at once, as {@link Renderer#strokeRect}
	 * does a rectangle, and the path is not drawn.
	 * @param {Rect|RoundRect|Polygon|Line|Ellipse|Bounds|Box3d|Sphere|Capsule3d|TriangleMesh3d} [shape] - the shape to stroke, the current path if omitted
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 * @see [stroke in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-stroke)
	 */
	stroke(shape, fill) {
		if (typeof shape === "undefined") {
			if (this.path2D.points.length > 0) {
				// replay path2D interpolated points onto the native context
				const context = this.getContext();
				const points = this.path2D.points;
				const subPaths = this.path2D.subPaths;
				context.beginPath();
				context.moveTo(points[0].x, points[0].y);
				const closed = this.path2D.closed;
				let s = 0;
				let c = 0;
				for (let i = 1; i < points.length; i++) {
					// break at each sub-path boundary (moveTo) so sub-paths aren't
					// joined; native fill() then carves holes via its winding rule
					if (s < subPaths.length && i === subPaths[s]) {
						context.moveTo(points[i].x, points[i].y);
						s++;
					} else {
						context.lineTo(points[i].x, points[i].y);
					}
					if (i + 1 === closed[c + 1]) {
						context.closePath();
						c += 2;
					}
				}
				if (fill === true) {
					context.fill();
				} else {
					context.stroke();
				}
				this.path2D.beginPath();
			} else if (fill === true) {
				this.getContext().fill();
			} else {
				this.getContext().stroke();
			}
		} else {
			super.stroke(shape, fill);
		}
	}

	/**
	 * Marks the current subpath as closed, and starts a new subpath with a point
	 * the same as the start and end of the newly closed subpath. Its two ends are
	 * then joined as its other corners are, see {@link Renderer#lineJoin}.
	 * @see [closePath in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-closepath)
	 */
	closePath() {
		this.getContext().closePath();
		// a path built on `path2D` is the one drawn, when there is one
		this.path2D.closePath();
	}

	/**
	 * Draws the outline of an arc or, over a full turn, a circle with the current
	 * color, at the current {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#arc}.
	 *
	 * An end angle before the start one wraps round, and a span of a full turn or
	 * more is the whole circle.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} radius - its radius
	 * @param {number} start - the start angle, in radians, clockwise from the positive x axis
	 * @param {number} end - the end angle, in radians, clockwise from the positive x axis
	 * @param {boolean} [antiClockwise=false] - go anti-clockwise from the start angle to the end angle
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	strokeArc(x, y, radius, start, end, antiClockwise, fill = false) {
		if (this.getGlobalAlpha() < 1 / 255) {
			// Fast path: don't draw fully transparent
			return;
		}
		const context = this.getContext();
		const snapped = this._pixelSnapBegin(
			x - radius,
			y - radius,
			radius * 2,
			radius * 2,
			fill === true ? 0 : this.lineWidth / 2,
		);
		context.translate(x, y);
		context.beginPath();
		context.arc(0, 0, radius, start, end, antiClockwise || false);
		context[fill === true ? "fill" : "stroke"]();
		context.translate(-x, -y);
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Fills an arc or, over a full turn, a circle with the current color or
	 * gradient.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#arc}.
	 *
	 * An end angle before the start one wraps round, and a span of a full turn or
	 * more is the whole circle. A part of a circle is closed by a straight line
	 * between its ends with Canvas, and is a pie slice, from its center, with
	 * WebGL and WebGPU.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} radius - its radius
	 * @param {number} start - the start angle, in radians, clockwise from the positive x axis
	 * @param {number} end - the end angle, in radians, clockwise from the positive x axis
	 * @param {boolean} [antiClockwise=false] - go anti-clockwise from the start angle to the end angle
	 */
	fillArc(x, y, radius, start, end, antiClockwise) {
		this.strokeArc(x, y, radius, start, end, antiClockwise || false, true);
	}

	/**
	 * Draws the outline of a whole ellipse with the current color, at the current
	 * {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#ellipse}.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} w - its horizontal radius
	 * @param {number} h - its vertical radius
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	strokeEllipse(x, y, w, h, fill = false) {
		if (this.getGlobalAlpha() < 1 / 255) {
			// Fast path: don't draw fully transparent
			return;
		}
		const context = this.getContext();
		const snapped = this._pixelSnapBegin(
			x - w,
			y - h,
			w * 2,
			h * 2,
			fill === true ? 0 : this.lineWidth / 2,
		);
		context.beginPath();
		context.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
		context[fill === true ? "fill" : "stroke"]();
		context.closePath();
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Fills a whole ellipse with the current color or gradient.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#ellipse}.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} w - its horizontal radius
	 * @param {number} h - its vertical radius
	 */
	fillEllipse(x, y, w, h) {
		this.strokeEllipse(x, y, w, h, true);
	}

	/**
	 * Draws a line between two points with the current color, at the current
	 * {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#lineTo}.
	 * @param {number} startX - the x axis of the start point
	 * @param {number} startY - the y axis of the start point
	 * @param {number} endX - the x axis of the end point
	 * @param {number} endY - the y axis of the end point
	 */
	strokeLine(startX, startY, endX, endY) {
		if (this.getGlobalAlpha() < 1 / 255) {
			// Fast path: don't draw fully transparent
			return;
		}

		const context = this.getContext();
		const snapped = this._pixelSnapBegin(
			Math.min(startX, endX),
			Math.min(startY, endY),
			Math.abs(endX - startX),
			Math.abs(endY - startY),
			this.lineWidth / 2,
		);
		context.beginPath();
		context.moveTo(startX, startY);
		context.lineTo(endX, endY);
		context.stroke();
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Set the line dash pattern.
	 * @param {number[]} segments - dash pattern
	 */
	setLineDash(segments) {
		super.setLineDash(segments);
		this._stateContext().setLineDash(this.renderState.lineDash);
	}

	/**
	 * Get the current line dash pattern.
	 * @returns {number[]} dash pattern
	 */
	getLineDash() {
		return this._stateContext().getLineDash();
	}

	/**
	 * Draws the outline of a polygon with the current color, at the current
	 * {@link Renderer#lineWidth}.
	 * @param {Polygon} poly - the polygon
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	strokePolygon(poly, fill = false) {
		if (this.getGlobalAlpha() < 1 / 255) {
			// Fast path: don't draw fully transparent
			return;
		}
		const context = this.getContext();
		const points = poly.points;
		const pointsLength = points.length;
		const firstPoint = points[0];

		this.translate(poly.pos.x, poly.pos.y);
		// the box the points drawn cover, local to the polygon
		const box = pointsBox(poly.points);
		const snapped = this._pixelSnapBegin(
			box[0],
			box[1],
			box[2],
			box[3],
			fill === true ? 0 : this.lineWidth / 2,
		);

		context.beginPath();
		context.moveTo(firstPoint.x, firstPoint.y);
		for (let i = 1; i < pointsLength; i++) {
			const point = points[i];
			context.lineTo(point.x, point.y);
		}
		// closed first: the outline has a corner there like at the others
		context.closePath();
		context[fill === true ? "fill" : "stroke"]();

		this._pixelSnapEnd(snapped);
		this.translate(-poly.pos.x, -poly.pos.y);
	}

	/**
	 * Fills a polygon with the current color or gradient.
	 * @param {Polygon} poly - the polygon
	 */
	fillPolygon(poly) {
		this.strokePolygon(poly, true);
	}

	/**
	 * Draws the outline of a rectangle with the current color, at the current
	 * {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#rect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	strokeRect(x, y, width, height, fill = false) {
		if (this.getGlobalAlpha() < 1 / 255) {
			// Fast path: don't draw fully transparent
			return;
		}
		const context = this.getContext();
		const r = this._pixelSnapRect(
			x,
			y,
			width,
			height,
			fill === true ? 0 : this.lineWidth / 2,
		);
		if (r !== null) {
			x = r[0];
			y = r[1];
			width = r[2];
			height = r[3];
		}
		context[fill === true ? "fillRect" : "strokeRect"](x, y, width, height);
	}

	/**
	 * Fills a rectangle with the current color or gradient.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#rect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 */
	fillRect(x, y, width, height) {
		this.strokeRect(x, y, width, height, true);
	}

	/**
	 * Draws the outline of a rounded rectangle with the current color, at the
	 * current {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#roundRect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @param {number} radius - the radius of its corners
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	strokeRoundRect(x, y, width, height, radius, fill = false) {
		if (this.getGlobalAlpha() < 1 / 255) {
			// Fast path: don't draw fully transparent
			return;
		}
		const context = this.getContext();
		const r = this._pixelSnapRect(
			x,
			y,
			width,
			height,
			fill === true ? 0 : this.lineWidth / 2,
		);
		if (r !== null) {
			x = r[0];
			y = r[1];
			width = r[2];
			height = r[3];
		}
		context.beginPath();
		context.roundRect(x, y, width, height, radius);
		context[fill === true ? "fill" : "stroke"]();
	}

	/**
	 * Fills a rounded rectangle with the current color or gradient.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#roundRect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @param {number} radius - the radius of its corners
	 */
	fillRoundRect(x, y, width, height, radius) {
		this.strokeRoundRect(x, y, width, height, radius, true);
	}

	/**
	 * restores the most recently saved renderer state by popping the top entry in the drawing state stack
	 * @example
	 * // Save the current state
	 * renderer.save();
	 *
	 * // apply a transform and draw a rect
	 * renderer.tranform(matrix);
	 * renderer.fillRect(10, 10, 100, 100);
	 *
	 * // Restore to the state saved by the most recent call to save()
	 * renderer.restore();
	 */
	restore() {
		const context = this._stateContext();
		const { canvas } = context;
		// restore the native context state (transform, globalAlpha, fillStyle, clip, etc.)
		context.restore();
		// and the projection that transform has in it
		if (this._saves > 0) {
			const last = this._changed[this._changed.length - 1];
			if (last !== undefined && last.saves === this._saves) {
				this._changed.pop();
				this._projection = last.projection;
				if (this._leaning !== undefined) {
					this._leaning.clipped = last.clipped;
				}
			}
			this._saves--;
		}
		// restore JS-side state that the native context doesn't track (tint, blend mode)
		const result = this.renderState.restore(canvas.width, canvas.height);
		if (result !== null) {
			this.setBlendMode(result.blendMode);
		}
		// re-sync from the native context (which is authoritative for Canvas)
		// fillStyle may be a CanvasGradient/CanvasPattern — only sync if it's a color string
		if (typeof context.fillStyle === "string") {
			this.currentColor.copy(context.fillStyle);
		}
		// reset scissor cache so the next clipRect() won't skip
		this.currentScissor[0] = 0;
		this.currentScissor[1] = 0;
		this.currentScissor[2] = canvas.width;
		this.currentScissor[3] = canvas.height;
	}

	/**
	 * saves the entire state of the renderer by pushing the current state onto a stack.
	 * @example
	 * // Save the current state
	 * renderer.save();
	 *
	 * // apply a transform and draw a rect
	 * renderer.tranform(matrix);
	 * renderer.fillRect(10, 10, 100, 100);
	 *
	 * // Restore to the state saved by the most recent call to save()
	 * renderer.restore();
	 */
	save() {
		this._stateContext().save();
		this._saves++;
		this.renderState.save();
	}

	/**
	 * adds a rotation to the transformation matrix.
	 * @param {number} angle - the rotation angle, clockwise in radians
	 * @example
	 * // Rotated rectangle
	 * renderer.rotate((45 * Math.PI) / 180);
	 * renderer.setColor("red");
	 * renderer.fillRect(10, 10, 100, 100);
	 *
	 * // Reset transformation matrix to the identity matrix
	 * renderer.setTransform(1, 0, 0, 1, 0, 0);
	 */
	rotate(angle) {
		this._stateContext().rotate(angle);
	}

	/**
	 * adds a scaling transformation to the renderer units horizontally and/or vertically
	 * @param {number} x - Scaling factor in the horizontal direction. A negative value flips pixels across the vertical axis. A value of 1 results in no horizontal scaling.
	 * @param {number} y - Scaling factor in the vertical direction. A negative value flips pixels across the horizontal axis. A value of 1 results in no vertical scaling
	 */
	scale(x, y) {
		this._stateContext().scale(x, y);
	}

	/**
	 * Set the current fill & stroke style color.
	 * By default, or upon reset, the value is set to #000000.
	 * @param {Color|string|import("../gradient.js").Gradient} color - css color value or a Gradient object
	 */
	setColor(color) {
		super.setColor(color);
		const context = this._stateContext();
		const { currentGradient } = this.renderState;
		context.strokeStyle = context.fillStyle =
			currentGradient !== null
				? currentGradient.toCanvasGradient(context)
				: this.currentColor.toRGBA();
	}

	/**
	 * Set the global alpha
	 * @param {number} alpha - 0.0 to 1.0 values accepted.
	 */
	setGlobalAlpha(alpha) {
		// the context's own globalAlpha, apart from the colour's alpha (which
		// is the fillStyle's): getColor() keeps the colour as it was set
		this._stateContext().globalAlpha = alpha;
	}

	/**
	 * Return the global alpha
	 * @returns {number} global alpha value
	 */
	getGlobalAlpha() {
		return this._stateContext().globalAlpha;
	}

	/**
	 * sets or returns the thickness of lines for shape drawing
	 * @type {number}
	 * @default 1
	 */
	get lineWidth() {
		return this._stateContext().lineWidth;
	}

	/**
	 * @ignore
	 * @internal
	 */
	set lineWidth(value) {
		this._stateContext().lineWidth = value;
	}

	/**
	 * The type of corners that are placed where two lines meet: `"bevel"`,
	 * `"round"`, or `"miter"`. See {@link Renderer#lineJoin}.
	 * @type {string}
	 * @default "miter"
	 */
	get lineJoin() {
		return this._stateContext().lineJoin;
	}

	set lineJoin(value) {
		this._stateContext().lineJoin = value;
	}

	/**
	 * The miter limit ratio: how far a `"miter"` join may go. See
	 * {@link Renderer#miterLimit}.
	 * @type {number}
	 * @default 10
	 */
	get miterLimit() {
		return this._stateContext().miterLimit;
	}

	set miterLimit(value) {
		this._stateContext().miterLimit = value;
	}

	/**
	 * Reset (overrides) the renderer transformation matrix to the
	 * identity one, and then apply the given transformation matrix.
	 * @param {Matrix2d|Matrix3d|number} a - a matrix to transform by, or the a component to multiply the current matrix by
	 * @param {number} [b] - the b component to multiply the current matrix by; omitted when `a` is a matrix
	 * @param {number} [c] - the c component to multiply the current matrix by; omitted when `a` is a matrix
	 * @param {number} [d] - the d component to multiply the current matrix by; omitted when `a` is a matrix
	 * @param {number} [e] - the e component to multiply the current matrix by; omitted when `a` is a matrix
	 * @param {number} [f] - the f component to multiply the current matrix by; omitted when `a` is a matrix
	 */
	setTransform(a, b, c, d, e, f) {
		this.resetTransform();
		this.transform(a, b, c, d, e, f);
	}

	/**
	 * Multiply given matrix into the renderer tranformation matrix
	 * @see {@link CanvasRenderer.setTransform} which will reset the current transform matrix prior to performing the new transformation
	 * @param {Matrix2d|Matrix3d|number} a - a matrix to transform by, or the a component to multiply the current matrix by
	 * @param {number} [b] - the b component to multiply the current matrix by; omitted when `a` is a matrix
	 * @param {number} [c] - the c component to multiply the current matrix by; omitted when `a` is a matrix
	 * @param {number} [d] - the d component to multiply the current matrix by; omitted when `a` is a matrix
	 * @param {number} [e] - the e component to multiply the current matrix by; omitted when `a` is a matrix
	 * @param {number} [f] - the f component to multiply the current matrix by; omitted when `a` is a matrix
	 */
	transform(a, b, c, d, e, f) {
		if (typeof a === "object") {
			const m = a.val;
			if (m.length === 16) {
				// Matrix3d (column-major 4x4)
				b = m[1];
				c = m[4];
				d = m[5];
				e = m[12];
				f = m[13];
				a = m[0];
			} else {
				// Matrix2d (3x3)
				b = m[1];
				c = m[3];
				d = m[4];
				e = m[6];
				f = m[7];
				a = m[0];
			}
		}
		// else individual components

		this._stateContext().transform(a, b, c, d, e, f);
	}

	/**
	 * adds a translation transformation to the current matrix.
	 * @param {number} x - Distance to move in the horizontal direction. Positive values are to the right, and negative to the left.
	 * @param {number} y - Distance to move in the vertical direction. Positive values are down, and negative are up.
	 */
	translate(x, y) {
		this._stateContext().translate(x, y);
	}

	/**
	 * clip the given region from the original canvas. Once a region is clipped,
	 * all future drawing will be limited to the clipped region.
	 * You can however save the current region using the save(),
	 * and restore it (with the restore() method) any time in the future.
	 * (<u>this is an experimental feature !</u>)
	 * @param {number} x
	 * @param {number} y
	 * @param {number} width
	 * @param {number} height
	 */
	clipRect(x, y, width, height) {
		// with a size that has no end, as that of a `ColorLayer`, it is nowhere:
		// the context would take it for an empty one, and clip everything
		if (!Number.isFinite(x + y + width + height)) {
			return;
		}
		// clipped on whole pixels as anything drawn is, so a clipped
		// container keeps the edge its content is drawn to
		const r = this._pixelSnapRect(x, y, width, height);
		if (r !== null) {
			this.#clipRect(r[0], r[1], r[2], r[3]);
		} else {
			this.#clipRect(x, y, width, height);
		}
	}

	/**
	 * @ignore
	 */
	#clipRect(x, y, width, height) {
		const context = this._stateContext();
		const t = context.getTransform();

		// The two skip-optimizations below (full-viewport no-op and
		// same-as-last-clip) must reason in DEVICE space — the rect arrives
		// in LOCAL coordinates (e.g. Container clipping translates first,
		// then clips at (0, 0)), so comparing raw values against the canvas
		// box or the cache is wrong under any transform. The WebGL renderer
		// transforms the rect the same way (see the #1349 fix).
		if (t.b !== 0 || t.c !== 0) {
			// rotated/skewed: the axis-aligned skip logic can't reason about
			// the clipped region — always clip, and poison the cache so a
			// following axis-aligned call can't false-match. The cache is an
			// Int32Array (NaN would coerce to 0!) and widths are normalized
			// to >= 0 below, so -1 in the width slot can never match.
			context.beginPath();
			context.rect(x, y, width, height);
			context.clip();
			this._markClipped();
			this.currentScissor[2] = -1;
			return;
		}

		// axis-aligned device-space box (scale can be negative — normalize),
		// floored/ceiled to integers so the Int32Array cache is exact under
		// fractional transforms (same discipline as the WebGL clipRect)
		let dx = x * t.a + t.e;
		let dy = y * t.d + t.f;
		let dw = width * t.a;
		let dh = height * t.d;
		if (dw < 0) {
			dx += dw;
			dw = -dw;
		}
		if (dh < 0) {
			dy += dh;
			dh = -dh;
		}
		const ix = Math.floor(dx);
		const iy = Math.floor(dy);
		const iw = Math.ceil(dx + dw) - ix;
		const ih = Math.ceil(dy + dh) - iy;

		const { canvas } = context;
		// if the requested box is different from the full canvas;
		if (ix !== 0 || iy !== 0 || iw !== canvas.width || ih !== canvas.height) {
			const currentScissor = this.currentScissor;
			// if different from the current scissor box
			if (
				currentScissor[0] !== ix ||
				currentScissor[1] !== iy ||
				currentScissor[2] !== iw ||
				currentScissor[3] !== ih
			) {
				context.beginPath();
				context.rect(x, y, width, height);
				context.clip();
				this._markClipped();
				// save the new scissor box in device space
				currentScissor[0] = ix;
				currentScissor[1] = iy;
				currentScissor[2] = iw;
				currentScissor[3] = ih;
			}
		}
	}

	/**
	 * Keep the projection, and whether the surface of a leaning view is clipped,
	 * for the next `restore`. Called before they change, which is seldom, and
	 * not by `save`, which every renderable calls.
	 * @ignore
	 * @internal
	 */
	_remember() {
		const saves = this._saves;
		const last = this._changed[this._changed.length - 1];
		if (saves > 0 && last?.saves !== saves) {
			this._changed.push({
				saves,
				projection: this._projection,
				clipped: this._leaning?.clipped === true,
			});
		}
	}

	/**
	 * @ignore
	 * @internal
	 */
	_markClipped() {
		if (this._leaning?.active === true) {
			this._remember();
			this._leaning.clipped = true;
		}
	}

	/**
	 * The world of a leaning view and what floats over it are drawn on two
	 * contexts, each with masks of its own.
	 * @ignore
	 * @internal
	 */
	_swapMasks() {
		const { level, base, bases } = this._otherMasks;
		this._otherMasks = {
			level: this.maskLevel,
			base: this._maskBase,
			bases: this._maskBases,
		};
		this.maskLevel = level;
		this._maskBase = base;
		this._maskBases = bases;
	}

	/**
	 * A mask limits rendering elements to the shape and position of the given mask object.
	 * If the drawing or rendering area is larger than the mask, only the intersecting part of the renderable will be visible.
	 * (Note Mask are not preserved through renderer context save and restore and need so be manually cleared)
	 * @see CanvasRenderer#clearMask
	 * @param {Rect|RoundRect|Polygon|Line|Ellipse} [mask] - the shape defining the mask to be applied
	 * @param {boolean} [invert=false] - either the given shape should define what is visible (default) or the opposite
	 */
	setMask(mask, invert = false) {
		const context = this._stateContext();

		if (this.maskLevel === this._maskBase) {
			// the first of those `clearMask` removes together
			context.save();
		}

		// without a shape, the current path is the mask
		if (typeof mask !== "undefined") {
			// a path of its own, also inside another mask: `clip()` already
			// keeps what is in both, and in one path with the outer shape the
			// two would add up instead
			context.beginPath();
			this._maskOuterInPath = false;
			// on whole pixels as the shape is drawn (see _pixelSnapBegin), as the
			// GPU renderers draw a mask, with `fill`
			const box = maskBox(mask);
			const snapped =
				box !== null && this._pixelSnapBegin(box[0], box[1], box[2], box[3]);
			switch (drawnType(mask)) {
				// RoundRect
				case "RoundRect":
					context.roundRect(
						mask.left,
						mask.top,
						mask.width,
						mask.height,
						mask.radius,
					);
					break;

				// Rect or Bounds
				case "Rectangle":
				case "Bounds":
					context.rect(mask.left, mask.top, mask.width, mask.height);
					break;

				// Polygon or Line
				case "Polygon":
					{
						// polygon
						const _x = mask.pos.x;
						const _y = mask.pos.y;
						context.moveTo(_x + mask.points[0].x, _y + mask.points[0].y);
						for (let i = 1; i < mask.points.length; i++) {
							const point = mask.points[i];
							context.lineTo(_x + point.x, _y + point.y);
						}
					}
					break;

				case "Ellipse":
					{
						const { pos, radiusV, angle } = mask;
						// a path of its own: `ellipse` draws a line to where it starts
						context.moveTo(
							pos.x + radiusV.x * Math.cos(angle),
							pos.y + radiusV.x * Math.sin(angle),
						);
						context.ellipse(
							pos.x,
							pos.y,
							radiusV.x,
							radiusV.y,
							angle,
							0,
							Math.PI * 2,
						);
					}
					break;

				default:
					throw new Error("Invalid geometry for setMask");
			}
			this._pixelSnapEnd(snapped);
		}

		this.maskLevel++;

		if (invert === true) {
			// a rect of the whole canvas around the shape: clipping with
			// "evenodd" makes the shape a hole in it. Once per path: a second
			// one would cancel the first
			if (!this._maskOuterInPath) {
				// the whole canvas, in canvas pixels whatever the transform: a
				// path takes the transform current at each command, and a
				// scrolled or zoomed view put the outer edge somewhere in the
				// world, so the mask kept what it should have cut
				const transform = context.getTransform();
				context.setTransform(1, 0, 0, 1, 0, 0);
				context.rect(0, 0, context.canvas.width, context.canvas.height);
				context.setTransform(transform);
				this._maskOuterInPath = true;
			}
			context.clip("evenodd");
		} else {
			context.clip();
		}
	}

	/**
	 * disable (remove) the rendering mask set through setMask.
	 * @see CanvasRenderer#setMask
	 */
	clearMask() {
		if (this.maskLevel > this._maskBase) {
			this.maskLevel = this._maskBase;
			this._stateContext().restore();
		}
	}
}
