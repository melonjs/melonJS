import { getBinary, getImage } from "../../loader/loader.js";
import { Color } from "../../math/color.ts";
import { vector2dPool } from "../../math/vector2d.ts";
import { Gradient } from "../../video/gradient.js";
import { resolveAnchorPoint } from "../anchorPoint.ts";
import Renderable from "../renderable.js";
import { bitmapTextDataPool } from "./bitmaptextdata.ts";
import GradientGlyphs from "./gradientglyphs.ts";
import TextMetrics, { sameLines, toLines } from "./textmetrics.js";
import { isDownward, isSameAlongLine } from "./textstyle.js";

/**
 * What a letter painted with a gradient is found by.
 * @param {boolean} shared - whether two of the same letter look the same
 * @param {number} code - its character code
 * @param {number} index - its place in the text
 * @returns {number} the key
 * @ignore
 * @internal
 */
const keyOf = (shared, code, index) => {
	return shared ? code : -1 - index;
};

/**
 * additional import for TypeScript
 * @import CanvasRenderer from "../../video/canvas/canvas_renderer.js";
 * @import {Vector2d} from "../../math/vector2d.ts";
 * @import WebGLRenderer from "../../video/webgl/webgl_renderer.js";
 * @import {Bounds} from "../../physics/bounds.ts";
 * @import Renderer from "../../video/renderer.js";
 * @import {GlyphEffect, GlyphEffectContext, GlyphEffectOutput} from "./glypheffect.ts";
 */
/**
 * a bitmap font object.
 *
 * The font descriptor uses the AngelCode BMFont format and may be supplied in
 * either flavour — the **text** (`.fnt`) or the **XML** form — the
 * serialisation is auto-detected, so packs that ship an `.xml` descriptor load
 * as-is, with no conversion step. Load the descriptor as a `binary` asset and
 * its page image as an `image` asset, then reference both by the same name.
 * @category Text
 */
export default class BitmapText extends Renderable {
	/**
	 * @param {number} x - position of the text object
	 * @param {number} y - position of the text object
	 * @param {object} settings - the text configuration
	 * @param {string|Image} settings.font - a font name to identify the corresponding source image
	 * @param {string} [settings.fontData=settings.font] - the bitmap font data corresponding name, or the bitmap font data itself (AngelCode BMFont, `.fnt` text or `.xml`)
	 * @param {number} [settings.size=1.0] - a scaling RATIO applied to the font's authored size, not a pixel size: `2` draws it at double. ({@link Text} takes pixels here; this one does not.)
	 * @param {Color|Gradient|string} [settings.fillStyle] - a CSS color value used to tint the glyphs, see {@link Renderable#tint}, or a {@link Gradient} to ramp them
	 * @param {boolean} [settings.gradientPerLine=true] - restart a gradient fill on every line; `false` spans one ramp across the whole block
	 * @param {string} [settings.textAlign="left"] - horizontal text alignment
	 * @param {string} [settings.textBaseline="top"] - the text baseline
	 * @param {number} [settings.lineHeight=1.0] - line spacing height
	 * @param {string|Vector2d|{x:number,y:number}} [settings.anchorPoint={x:0.0, y:0.0}] - anchor point to draw the text at. Also accepts the named presets `"center"`, `"top"`, `"bottom"`, `"left"`, `"right"`, `"top-left"`, `"top-right"`, `"bottom-left"`, `"bottom-right"`.
	 * @param {number} [settings.wordWrapWidth] - the maximum length in CSS pixel for a single segment of text
	 * @param {GlyphEffect|null} [settings.glyphEffect=null] - a per-glyph offset and tint callback
	 * @param {(string|string[])} [settings.text] - a string, or an array of strings
	 * @example
	 * // Load the BMFont descriptor as a "binary" asset and its page as an "image".
	 * // Both the text (.fnt) and XML (.xml) BMFont flavours are accepted and
	 * // auto-detected, so an .xml descriptor can be used directly:
	 * loader.preload([
	 *     // text (.fnt) BMFont
	 *     { name: "arial", type: "binary", src: "data/font/arial.fnt" },
	 *     { name: "arial", type: "image",  src: "data/font/arial.png" },
	 *     // XML BMFont (exported by many bitmap-font tools) — loaded as-is
	 *     { name: "pixel", type: "binary", src: "data/font/pixel.xml" },
	 *     { name: "pixel", type: "image",  src: "data/font/pixel.png" },
	 * ])
	 * // Then create an instance of your bitmap font:
	 * let myFont = new BitmapText(x, y, { font: "arial", text: "Hello" });
	 * // add it to the world container
	 * app.world.addChild(myFont);
	 * @example
	 * // a gradient fill, as `Text` takes one. Its coordinates are those of the
	 * // label: (0, 0) is the top left of its letters, whatever its alignment
	 * const title = new BitmapText(x, y, { font: "arial", text: "GAME OVER" });
	 * const gold = app.renderer.createLinearGradient(0, 0, 0, title.metrics.height);
	 * gold.addColorStop(0, "#fff6c8");
	 * gold.addColorStop(0.5, "#ffb52e");
	 * gold.addColorStop(1, "#a34700");
	 * title.fillStyle = gold;
	 */
	constructor(x, y, settings) {
		// call the parent constructor
		super(x, y, settings.width || 0, settings.height || 0);

		/**
		 * Set the default text alignment (or justification),<br>
		 * possible values are "left", "right", and "center".
		 * @public
		 * @type {string}
		 * @default "left"
		 */
		this.textAlign = settings.textAlign || "left";

		/**
		 * Set the text baseline (e.g. the Y-coordinate for the draw operation), <br>
		 * possible values are "top", "hanging", "middle", "alphabetic", "ideographic", "bottom"<br>
		 * A multi-line text is placed as one block: its top, middle or bottom is at
		 * `pos.y` ("alphabetic" and "ideographic" place it like "bottom").
		 * @public
		 * @type {string}
		 * @default "top"
		 */
		this.textBaseline = settings.textBaseline || "top";

		/**
		 * Set the line spacing height (when displaying multi-line strings). <br>
		 * Current font height will be multiplied with this value to set the line height.
		 * @public
		 * @type {number}
		 * @default 1.0
		 */
		this.lineHeight = settings.lineHeight || 1.0;

		/**
		 * the maximum length in CSS pixel for a single segment of text.
		 * (use -1 to disable word wrapping)
		 * Each `\n`-separated line is wrapped on its own, so explicit line breaks
		 * are kept; a word wider than this gets a line of its own.
		 * @public
		 * @type {number}
		 * @default -1
		 */
		this.wordWrapWidth = settings.wordWrapWidth || -1;

		/**
		 * the text to be displayed
		 * @private
		 * @ignore
		 * @internal
		 */
		this._text = [];

		/**
		 * the lines `setText` was given, before any word wrapping: what a new
		 * scale is wrapped from
		 * @type {string[]}
		 * @ignore
		 * @internal
		 */
		this._lines = [];

		/**
		 * scaled font size
		 * @private
		 */
		this.fontScale = vector2dPool.get(1.0, 1.0);
		this._pieceScale = this.fontScale;

		/**
		 * font image
		 * @private
		 */
		this.fontImage =
			typeof settings.font === "object"
				? settings.font
				: getImage(settings.font);

		if (typeof settings.fontData !== "string") {
			/**
			 * font data
			 * @private
			 */
			// use settings.font to retrieve the data from the loader
			this.fontData = bitmapTextDataPool.get(getBinary(settings.font));
		} else {
			this.fontData = bitmapTextDataPool.get(
				// if starting/includes "info face" the whole data string was passed as parameter
				settings.fontData.includes("info face")
					? settings.fontData
					: getBinary(settings.fontData),
			);
		}

		// if floating was specified through settings
		if (typeof settings.floating !== "undefined") {
			this.floating = !!settings.floating;
		}

		/**
		 * The gradient the glyphs are filled with, when `fillStyle` was given one
		 * instead of a color. Its coordinates are those of the label: `(0, 0)` is
		 * the top left of its letters, whatever the alignment and the baseline.
		 *
		 * It multiplies the colors of the font, as a tint does: author the page
		 * in white to see it as it is.
		 *
		 * The letters are painted with it once, and drawn from there. With one
		 * that goes straight down, changing the text only paints the letters that
		 * were not in it before. With any other the colors of a letter depend on
		 * its place, so those that move are painted again.
		 * @type {Gradient|undefined}
		 * @default undefined
		 */
		this.fillGradient = undefined;

		/**
		 * Whether a gradient fill restarts on every line. `false` spans one ramp
		 * across the whole block. See {@link Text#gradientPerLine}.
		 * @type {boolean}
		 * @default true
		 */
		this.gradientPerLine = settings.gradientPerLine ?? true;

		/**
		 * the letters painted with the gradient
		 * @type {GradientGlyphs|undefined}
		 * @ignore
		 * @internal
		 */
		this._gradientGlyphs = undefined;

		// apply given fillstyle
		if (typeof settings.fillStyle !== "undefined") {
			this.fillStyle = settings.fillStyle;
		}

		// update anchorPoint if provided
		if (typeof settings.anchorPoint !== "undefined") {
			const anchor = resolveAnchorPoint(settings.anchorPoint, "BitmapText", {
				x: 0,
				y: 0,
			});
			this.anchorPoint.set(anchor.x, anchor.y);
		} else {
			this.anchorPoint.set(0, 0);
		}

		/**
		 * @ignore
		 * @internal
		 */
		this._visibleCharacters = -1;

		// instance to text metrics functions
		this.metrics = new TextMetrics(this);

		// resize if necessary
		if (typeof settings.size === "number" && settings.size !== 1.0) {
			this.resize(settings.size);
		}

		/** @private @type {GlyphEffect|null} */
		this._glyphEffect = null;
		/** @private */
		this._glyphEffectTime = 0;
		/**
		 * Lazily allocated; plain bitmap text needs no effect scratch objects.
		 * @private
		 * @type {{out: GlyphEffectOutput, context: GlyphEffectContext, tint: Color}|undefined}
		 */
		this._glyphEffectState = undefined;

		// set the text
		this.setText(settings.text);
		this.glyphEffect = settings.glyphEffect;
	}

	/**
	 * change the font settings
	 * @param {string} textAlign - ("left", "center", "right")
	 * @param {number} [scale] - a scaling ratio, applied through {@link BitmapText#resize} when given
	 * @returns {BitmapText} this object for chaining
	 */
	set(textAlign, scale) {
		this.textAlign = textAlign;
		// updated scaled Size
		if (scale) {
			this.resize(scale);
		} else {
			// the box is placed by the alignment: `resize` does it too
			this.updateBounds();
		}
		this.isDirty = true;

		return this;
	}

	/**
	 * change the text to be displayed
	 * @param {number|string|string[]} value - a string, or an array of strings
	 * @returns {BitmapText} this object for chaining
	 */
	setText(value = "") {
		// compared as lines, not through `toString()`: an array's joins with
		// commas, so `setText("1,000")` after `["1", "000"]` (or the other way
		// round) looked like no change and the old lines stayed. `toLines`
		// copies an array — storing the caller's by reference would let
		// destroy() (`_text.length = 0`) wipe it, and external mutation would
		// change the rendered text without isDirty
		const lines = toLines(value);
		if (!sameLines(this._text, lines)) {
			this._text = lines;
			this.isDirty = true;
		}
		this._lines = lines;

		this._layout();

		return this;
	}

	/**
	 * Wrap and measure the text at the current scale, for a new text and for a
	 * new scale alike.
	 * @ignore
	 * @internal
	 */
	_layout() {
		// from the lines as they were given: those wrapped at another scale
		// would keep its line breaks
		if (this._text.length > 0) {
			this._text =
				this.wordWrapWidth > 0
					? this.metrics.wordWrap(this._lines, this.wordWrapWidth)
					: this._lines;
		}

		// measure text dimensions (cached for updateBounds)
		this.metrics.measureText(this._text);
		this.updateBounds();
	}

	/**
	 * A per-glyph offset and multiplicative tint callback, or `null` to disable.
	 * The output and context are reused: do not retain them. Offsets start at
	 * zero and tint at opaque white on each call. Time advances through update,
	 * so drawing through multiple cameras does not advance the animation.
	 * Effects change drawing only: metrics, wrapping and bounds stay unchanged.
	 * Keep the measured text in view: effects do not extend the culling bounds.
	 * WebGL and WebGPU retain batching: the tint rides the per-vertex colour,
	 * so a whole animated line is still one draw call. Canvas realizes each
	 * DISTINCT tint as a cached, tinted copy of the entire font page, and that
	 * cache is unbounded for the life of the renderer, so a colour driven by
	 * `ctx.time` costs a font-page canvas per frame there. On Canvas, keep the
	 * palette finite or vary only the offsets.
	 *
	 * While an effect is set the renderable reports itself as changed every
	 * frame, since whether the callback reads `ctx.time` cannot be known.
	 *
	 * Two things decide whether a travelling effect reads as motion. Take the
	 * phase from `ctx.x` rather than `ctx.index`: a per-glyph step advances
	 * the wave as far across a narrow glyph as a wide one, so its wavelength
	 * changes with whatever the line spells. And round the offsets if the
	 * frame is upscaled, since they are applied unchanged and a fractional
	 * destination under nearest sampling makes the glyph's own pixels uneven,
	 * differently each frame.
	 * @type {GlyphEffect|null}
	 * @example
	 * // A wave travelling along the line, four pixels deep, about a 1.3s
	 * // cycle, with a wavelength of roughly ten times the font size.
	 * title.glyphEffect = (out, ctx) => {
	 *     out.offsetY = Math.round(Math.sin(ctx.time * 0.005 + ctx.x * 0.02) * 4);
	 * };
	 *
	 * // One hit, ringing down to nothing. A shake throws each glyph somewhere
	 * // unrelated to its neighbours; a sine would move the line as one body.
	 * // `ctx.time` counts from the moment the effect is ASSIGNED, so attach
	 * // this on the frame the hit lands, not when the label was built.
	 * const angle = (i, tick) => {
	 *     const h = Math.sin(i * 127.1 + tick * 311.7) * 43758.5453;
	 *     return (h - Math.floor(h)) * Math.PI * 2;
	 * };
	 * banner.glyphEffect = (out, ctx) => {
	 *     const left = 1 - ctx.time / 650;
	 *     if (left <= 0) return;               // settled; `out` is already zeroed
	 *     const amp = 3 * left * left;         // decays on the square
	 *     const tick = (ctx.time / 1000) * 24; // a new direction 24 times a second
	 *     const held = Math.floor(tick);
	 *     const k = tick - held;
	 *     const a = angle(ctx.index, held);
	 *     const b = angle(ctx.index, held + 1);
	 *     out.offsetX = Math.round((Math.sin(a) + (Math.sin(b) - Math.sin(a)) * k) * amp);
	 *     out.offsetY = Math.round((Math.cos(a) + (Math.cos(b) - Math.cos(a)) * k) * amp);
	 * };
	 */
	get glyphEffect() {
		return this._glyphEffect;
	}

	set glyphEffect(effect) {
		// Normalized, as the constructor's `settings.glyphEffect || null`
		// already was. `undefined` is how an unset option arrives and how a
		// caller spells "turn it off", and storing it left the draw path's
		// `!== null` test true with nothing callable behind it: a
		// `TypeError: effect is not a function` out of `draw()`, i.e. from
		// inside the frame loop.
		const next = effect || null;
		if (this._glyphEffect !== next) {
			this._glyphEffect = next;
			if (next !== null) {
				this._glyphEffectState ??= {
					out: { offsetX: 0, offsetY: 0, tint: new Color(255, 255, 255) },
					context: { index: 0, char: "", code: 0, time: 0, x: 0, y: 0 },
					tint: new Color(255, 255, 255),
				};
			}
			this.isDirty = true;
		}
	}

	/** @inheritdoc */
	update(dt) {
		if (this._glyphEffect !== null) {
			this._glyphEffectTime += dt;
			return true;
		}
		return super.update(dt);
	}

	/**
	 * the number of characters to display (use -1 to show all).
	 * Useful for typewriter effects combined with Tween.
	 * @public
	 * @type {number}
	 * @default -1
	 * @see BitmapText#visibleRatio
	 * @example
	 * // show only the first 5 characters
	 * bitmapText.visibleCharacters = 5;
	 * // typewriter effect
	 * bitmapText.visibleCharacters = 0;
	 * new Tween(bitmapText).to({ visibleRatio: 1.0 }, { duration: 2000 }).start();
	 */
	get visibleCharacters() {
		return this._visibleCharacters;
	}

	set visibleCharacters(value) {
		if (this._visibleCharacters !== value) {
			this._visibleCharacters = value;
			this.isDirty = true;
		}
	}

	/**
	 * the ratio of visible characters (0.0 to 1.0).
	 * Setting this automatically updates {@link visibleCharacters}.
	 * @public
	 * @type {number}
	 */
	get visibleRatio() {
		if (this._visibleCharacters === -1) {
			return 1.0;
		}
		const total = this._text.reduce((sum, line) => {
			return sum + line.length;
		}, 0);
		return total > 0 ? this._visibleCharacters / total : 1.0;
	}

	set visibleRatio(value) {
		const clamped = Math.max(0, Math.min(1, isFinite(value) ? value : 1));
		if (clamped >= 1.0) {
			this.visibleCharacters = -1;
		} else {
			const total = this._text.reduce((sum, line) => {
				return sum + line.length;
			}, 0);
			this.visibleCharacters = Math.floor(clamped * total);
		}
	}

	/**
	 * update the bounding box for this Bitmap Text.
	 * @param {boolean} [absolute=true] - update the bounds size and position in (world) absolute coordinates
	 * @returns {Bounds} this Bitmap Text bounding box Rectangle object
	 */
	updateBounds(absolute = true) {
		const bounds = this.getBounds();

		bounds.clear();

		if (typeof this.metrics !== "undefined") {
			const w = this.metrics.width;
			const h = this.metrics.height;

			// compute x offset based on textAlign
			let ax = 0;
			switch (this.textAlign) {
				case "right":
					ax = w;
					break;
				case "center":
					ax = w / 2;
					break;
			}

			// baseline shift based on total text height (matching draw code)
			const gy = this.metrics.glyphYOffset || 0;
			let ay = 0;
			switch (this.textBaseline) {
				case "middle":
					ay = gy + h * 0.5;
					break;
				case "ideographic":
				case "alphabetic":
				case "bottom":
					ay = gy + h;
					break;
			}

			bounds.addFrame(-ax, -ay + gy, w - ax, -ay + gy + h);
		}

		if (absolute === true) {
			const absPos = this.getAbsolutePosition();
			bounds.centerOn(
				absPos.x + bounds.x + bounds.width / 2,
				absPos.y + bounds.y + bounds.height / 2,
			);
		}

		return bounds;
	}

	/**
	 * defines the color used to tint the bitmap text.
	 *
	 * This is {@link Renderable#tint} under another name, so the same rule
	 * applies: white — `(255, 255, 255)` — is the absence of a tint, and any
	 * other colour tints away from there. A page image authored in white
	 * therefore keeps every colour available to it.
	 *
	 * It also takes a {@link Gradient}, kept in {@link BitmapText#fillGradient}:
	 * the tint goes back to white then, for the gradient to show as it is.
	 * Setting a color again removes it.
	 * @public
	 * @type {Color}
	 * @see Renderable#tint
	 * @example
	 * // tint at construction...
	 * const score = new BitmapText(8, 8, {
	 *     font: "arial",
	 *     text: "1000",
	 *     fillStyle: "#ffd700",        // gold
	 * });
	 * app.world.addChild(score);
	 *
	 * // ...or at any point after it, from a CSS string or a Color
	 * score.fillStyle = "#ff4040";                  // flash red on damage
	 * score.fillStyle = new Color(255, 255, 255);   // back to untinted
	 */
	get fillStyle() {
		return this.tint;
	}
	/** @param {Color|Gradient|string} value */
	set fillStyle(value) {
		if (value instanceof Gradient) {
			this.fillGradient = value;
			this.tint = "#ffffff";
			this.isDirty = true;
			return;
		}
		this.fillGradient = undefined;
		this._gradientGlyphs?.destroy();
		this._gradientGlyphs = undefined;
		// a Color, or a string (#RGB, #ARGB, #RRGGBB, #AARRGGBB)
		this.tint = value;
	}

	/**
	 * change the font display size. A text with a `wordWrapWidth`, which is in
	 * pixels, is wrapped again at the new size.
	 * @param {number} scale - a ratio against the font's authored size, NOT a
	 * pixel size: `1` is the page image at its native scale, `2` is double
	 * @returns {this} this object for chaining
	 * @example
	 * // a bitmap font is pixel art — whole-number ratios stay crisp, and
	 * // fractional ones resample the page image
	 * title.resize(3);                 // three times its authored size
	 * title.set("center", 2);          // align and rescale in one call
	 */
	resize(scale) {
		this.fontScale.set(scale, scale);

		this._layout();

		this.isDirty = true;

		return this;
	}

	/**
	 * measure the given text size in pixels.
	 *
	 * With no argument it measures the label's own text and returns the
	 * label's own metrics. Given another text, it measures it in this label's
	 * font and scale and returns a new TextMetrics for it, leaving the label's
	 * own metrics, bounds and drawing as they were.
	 * @param {string|string[]} [text] - the text to be measured, the label's own by default
	 * @returns {TextMetrics} a TextMetrics object with two properties: `width` and `height`, defining the output dimensions
	 * @example
	 * // size a panel around a label, at the label's CURRENT scale
	 * const size = label.measureText();
	 * panel.resize(size.width + 16, size.height + 16);
	 */
	measureText(text = this._text) {
		// the label's own text refreshes its own metrics; any other is measured
		// into a TextMetrics of its own, so the label's width and height — which
		// it is aligned, drawn and bounded with — are not replaced by another
		// string's
		const metrics = text === this._text ? this.metrics : new TextMetrics(this);
		return metrics.measureText(text);
	}

	/**
	 * Go through the characters, from the position of the label.
	 * @param {number} x - where the label is
	 * @param {number} y - where the label is
	 * @param {Function} visit - called with each glyph (undefined if the font has
	 * none), its index, character code, character, left and top edge, and line.
	 * Returns false to stop there
	 * @ignore
	 * @internal
	 */
	_eachGlyph(x, y, visit) {
		const lX = x;
		const stringHeight = this.metrics.lineHeight();
		const gy = this.metrics.glyphYOffset || 0;
		const h = this.metrics.height;
		const scaleX = this.fontScale.x;
		const scaleY = this.fontScale.y;

		// apply baseline shift once for the entire text block
		switch (this.textBaseline) {
			case "middle":
				y -= gy + h * 0.5;
				break;

			case "ideographic":
			case "alphabetic":
			case "bottom":
				y -= gy + h;
				break;

			default:
				break;
		}

		// running character counter for visibleCharacters
		let charCount = 0;

		for (let i = 0; i < this._text.length; i++) {
			x = lX;
			const string = this._text[i].trimEnd();
			// adjust x pos based on alignment value
			const stringWidth = this.metrics.lineWidth(string);
			switch (this.textAlign) {
				case "right":
					x -= stringWidth;
					break;

				case "center":
					x -= stringWidth * 0.5;
					break;

				default:
					break;
			}

			let lastGlyph = null;
			for (let c = 0, len = string.length; c < len; c++) {
				// calculate the char index
				const ch = string.charCodeAt(c);
				const glyph = this.fontData.glyphs[ch];
				let left = x;
				let top = y;

				if (typeof glyph !== "undefined") {
					const kerning =
						lastGlyph && lastGlyph.kerning ? lastGlyph.getKerning(ch) : 0;
					x += kerning * scaleX;
					left = x + glyph.xoffset * scaleX;
					top = y + glyph.yoffset * scaleY;
				}

				if (
					visit(glyph, charCount, ch, string.charAt(c), left, top, i) === false
				) {
					return;
				}

				if (typeof glyph !== "undefined") {
					// increment position
					x += glyph.xadvance * scaleX;
					lastGlyph = glyph;
				}
				charCount++;
			}
			// increment line
			y += stringHeight;
		}
	}

	/**
	 * Paint the letters of the label with its gradient, those that are not yet.
	 * @param {Renderer} renderer - the renderer they are drawn with
	 * @returns {boolean} whether two of the same letter look the same: they are
	 * then found by their character code, and by their index otherwise
	 * @ignore
	 * @internal
	 */
	_paintGradient(renderer) {
		const gradient = this.fillGradient;
		const glyphs = (this._gradientGlyphs ??= new GradientGlyphs());
		const { x: scaleX, y: scaleY } = this.fontScale;
		const { width, glyphYOffset } = this.metrics;
		const lineHeight = this.metrics.lineHeight();
		const lines = this._text.length;
		const shared = isSameAlongLine(gradient, lines, this.gradientPerLine);
		const perLine = this.gradientPerLine && isDownward(gradient);
		// from the left edge of the block, whatever the alignment
		let edge = 0;
		if (this.textAlign === "right") {
			edge = width;
		} else if (this.textAlign === "center") {
			edge = width / 2;
		}

		glyphs.begin(gradient, this.fontImage, scaleX, scaleY);
		this._eachGlyph(edge, 0, (glyph, index, code, char, left, _top, line) => {
			if (glyph !== undefined && glyph.width !== 0 && glyph.height !== 0) {
				glyphs.add(
					keyOf(shared, code, index),
					glyph,
					shared ? 0 : left,
					(perLine ? 0 : line * lineHeight) +
						glyph.yoffset * scaleY -
						(glyphYOffset || 0),
				);
			}
		});
		glyphs.paint(renderer);
		return shared;
	}

	/**
	 * draw the bitmap font
	 * @param {Renderer} renderer - Reference to the destination renderer instance
	 */
	draw(renderer) {
		const maxChars = this.visibleCharacters;
		const { x: scaleX, y: scaleY } = this.fontScale;
		// the page of the font, or the letters painted with the gradient
		let image = this.fontImage;
		const painted = this.fillGradient !== undefined;
		let shared = false;
		if (painted) {
			shared = this._paintGradient(renderer);
			// not there for a text without any letter
			image = this._gradientGlyphs.canvas ?? image;
		}

		this._eachGlyph(
			this.pos.x,
			this.pos.y,
			(glyph, index, code, char, x, y) => {
				// stop drawing when visibleCharacters limit is reached
				if (maxChars !== -1 && index >= maxChars) {
					return false;
				}
				if (glyph === undefined) {
					console.warn("BitmapText: no defined Glyph in for " + char);
					return true;
				}
				// some browser throw an exception when drawing a 0 width or height image
				const empty = glyph.width === 0 || glyph.height === 0;
				const source =
					painted && !empty
						? this._gradientGlyphs.get(keyOf(shared, code, index))
						: glyph;
				if (this._glyphEffect !== null) {
					this._drawGlyphEffect(
						renderer,
						image,
						source,
						glyph,
						index,
						code,
						char,
						x,
						y,
					);
				} else if (!empty) {
					renderer.drawImage(
						image,
						source.x,
						source.y,
						glyph.width,
						glyph.height,
						x,
						y,
						glyph.width * scaleX,
						glyph.height * scaleY,
					);
				}
				return true;
			},
		);
	}

	/**
	 * Draw a glyph without changing the pen advance or renderer state.
	 * @private
	 * @param {Renderer} renderer
	 * @param {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas} image - what it is drawn from
	 * @param {{x: number, y: number}} source - where it is on that image
	 * @param {import("./glyph.ts").default} glyph
	 * @param {number} index
	 * @param {number} code
	 * @param {string} char
	 * @param {number} x
	 * @param {number} y
	 */
	_drawGlyphEffect(renderer, image, source, glyph, index, code, char, x, y) {
		const { out, context, tint } = this._glyphEffectState;
		out.offsetX = out.offsetY = 0;
		out.tint.setFloat(1, 1, 1, 1);
		context.index = index;
		context.char = char;
		context.code = code;
		context.time = this._glyphEffectTime;
		context.x = x;
		context.y = y;
		tint.copy(renderer.currentTint);
		const alpha = renderer.getGlobalAlpha();
		try {
			const effect = this._glyphEffect;
			effect(out, context);
			const base = tint.toArray();
			const color = out.tint.toArray();
			renderer.currentTint.setFloat(
				base[0] * color[0],
				base[1] * color[1],
				base[2] * color[2],
				base[3],
			);
			// Global alpha is shared by Canvas and both GPU backends.
			renderer.setGlobalAlpha(alpha * color[3]);
			if (glyph.width !== 0 && glyph.height !== 0) {
				renderer.drawImage(
					image,
					source.x,
					source.y,
					glyph.width,
					glyph.height,
					x + out.offsetX,
					y + out.offsetY,
					glyph.width * this.fontScale.x,
					glyph.height * this.fontScale.y,
				);
			}
		} finally {
			renderer.currentTint.copy(tint);
			renderer.setGlobalAlpha(alpha);
		}
	}

	/**
	 * Destroy function
	 * @ignore
	 * @internal
	 */
	destroy() {
		this._glyphEffect = null;
		this._glyphEffectState = undefined;
		this._gradientGlyphs?.destroy();
		this._gradientGlyphs = undefined;
		this.fillGradient = undefined;
		vector2dPool.release(this.fontScale);
		this.fontScale = undefined;
		this._pieceScale = null;
		bitmapTextDataPool.release(this.fontData);
		this.fontData = undefined;
		this._text.length = 0;
		this._lines.length = 0;
		this.metrics = undefined;
		super.destroy();
	}
}
