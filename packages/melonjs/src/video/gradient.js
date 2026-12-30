import { colorPool } from "../math/color.ts";

/**
 * @import {Color} from "../math/color.ts";
 */
import { GRADIENT_BAKE_SIZE } from "./gradientbakes.ts";

/**
 * A Gradient object representing a linear or radial gradient fill.
 * Created via {@link Renderer#createLinearGradient} or {@link Renderer#createRadialGradient}.
 * Can be passed to {@link Renderer#setColor} as a fill style, and to the
 * `fillStyle` of a {@link Text} or a {@link BitmapText}.
 *
 * It is the `CanvasGradient` of the HTML standard, on every renderer. Once a
 * gradient has been created, stops are placed along it to define how the colors
 * are distributed along the gradient. The color of the gradient at each stop is
 * the color specified for that stop. Between each such stop, the colors and the
 * alpha component are linearly interpolated, without premultiplying the alpha
 * value. Before the first stop, the color is the color of the first stop. After
 * the last stop, it is the color of the last stop. When there are no stops, the
 * gradient is transparent black.
 *
 * Its points are transformed as described by the current transformation matrix
 * when rendering: with the renderer translated, turned or scaled, the gradient
 * is as well.
 *
 * Make one once and keep it, rather than in `draw()`. With WebGL and WebGPU a
 * gradient is painted on a small canvas, then drawn as an image: one that does
 * not change, filling an area that does not either, is painted once. To move
 * one, use the renderer's transform, which does not paint it again.
 * @example
 * class Glow extends Renderable {
 *     onActivateEvent() {
 *         const { renderer } = this.parentApp;
 *         this.glow = renderer.createRadialGradient(0, 0, 0, 0, 0, 100);
 *         this.glow.addColorStop(0, "rgba(255, 220, 140, 1)");
 *         this.glow.addColorStop(1, "rgba(255, 220, 140, 0)");
 *     }
 *     draw(renderer) {
 *         renderer.translate(this.pos.x, this.pos.y);
 *         renderer.setColor(this.glow);
 *         renderer.fillRect(-100, -100, 200, 200);
 *     }
 * }
 * @see https://html.spec.whatwg.org/multipage/canvas.html#fill-and-stroke-styles
 */
export class Gradient {
	/**
	 * @param {"linear"|"radial"} type - the gradient type
	 * @param {number[]} coords - gradient coordinates [x0, y0, x1, y1] for linear, [x0, y0, r0, x1, y1, r1] for radial
	 */
	constructor(type, coords) {
		/**
		 * gradient type
		 * @type {"linear"|"radial"}
		 */
		this.type = type;

		/**
		 * gradient coordinates
		 * @type {number[]}
		 * @ignore
		 * @internal
		 */
		this.coords = coords;

		/**
		 * color stops
		 * @type {Array<{offset: number, color: string}>}
		 * @ignore
		 * @internal
		 */
		this.colorStops = [];

		/**
		 * cached canvas gradient (for Canvas renderer)
		 * @type {CanvasGradient|undefined}
		 * @ignore
		 * @internal
		 */
		this._canvasGradient = undefined;

		/**
		 * changes with each stop added: what was painted before is out of date
		 * @type {number}
		 * @ignore
		 * @internal
		 */
		this._revision = 0;

		/**
		 * cached parsed Color objects for sampling (lazily built)
		 * @type {{offset: number, color: Color}[]|null}
		 * @ignore
		 * @internal
		 */
		this._parsedStops = null;
	}

	/**
	 * Adds a color stop with the given color to the gradient at the given offset.
	 * 0.0 is the offset at one end of the gradient, 1.0 is the offset at the
	 * other end.
	 *
	 * If multiple stops are added at the same offset, they are placed in the
	 * order added, with the first one closest to the start of the gradient: two
	 * of them there make a hard edge between two colors.
	 * @param {number} offset - value between 0.0 and 1.0
	 * @param {Color|string} color - a CSS color string or Color object
	 * @returns {Gradient} this gradient for chaining
	 * @throws {Error} if the offset is out of range
	 * @example
	 * gradient.addColorStop(0, "#FF0000");
	 * gradient.addColorStop(0.5, "green");
	 * gradient.addColorStop(1, "blue");
	 */
	addColorStop(offset, color) {
		if (offset < 0.0 || offset > 1.0) {
			throw new Error("offset must be between 0.0 and 1.0");
		}
		this.colorStops.push({
			offset,
			color: typeof color === "string" ? color : color.toRGBA(),
		});
		this._revision++;
		this._canvasGradient = undefined;
		// invalidate parsed Color cache so getColorAt() rebuilds on next call
		if (this._parsedStops) {
			for (const stop of this._parsedStops) {
				colorPool.release(stop.color);
			}
			this._parsedStops = null;
		}
		return this;
	}

	/**
	 * Get or create a native `CanvasGradient` for use with a 2D context.
	 *
	 * This is the one to reach for when baking a gradient into your own
	 * canvas — it hands back a value for `ctx.fillStyle` and touches no
	 * shared state, so two callers cannot clobber each other.
	 *
	 * The result is cached and reused until a stop changes.
	 * @param {CanvasRenderingContext2D} context - the 2D context to create the gradient on
	 * @returns {CanvasGradient} a native gradient bound to that context
	 * @example
	 * // bake a gradient into a standalone canvas
	 * const c = document.createElement("canvas");
	 * c.width = 64; c.height = 64;
	 * const ctx = c.getContext("2d");
	 * ctx.fillStyle = myGradient.toCanvasGradient(ctx);
	 * ctx.fillRect(0, 0, 64, 64);
	 */
	toCanvasGradient(context) {
		if (this._canvasGradient) {
			return this._canvasGradient;
		}

		const c = this.coords;
		if (this.type === "linear") {
			this._canvasGradient = context.createLinearGradient(
				c[0],
				c[1],
				c[2],
				c[3],
			);
		} else {
			this._canvasGradient = context.createRadialGradient(
				c[0],
				c[1],
				c[2],
				c[3],
				c[4],
				c[5],
			);
		}

		for (const stop of this.colorStops) {
			this._canvasGradient.addColorStop(stop.offset, stop.color);
		}

		return this._canvasGradient;
	}

	/**
	 * Paint the gradient on a canvas of the renderer, at a fixed size, for the
	 * given area: its coordinates are those of the area, so it matches what
	 * Canvas draws there. An area larger than the canvas is painted scaled down,
	 * and drawing the canvas over the area stretches it back.
	 *
	 * The canvas is only valid until the next call. The public way to rasterise a
	 * gradient is {@link Gradient#toCanvasGradient}.
	 * @param {Renderer} renderer - the renderer it is drawn with
	 * @param {number} x - left edge of the area
	 * @param {number} y - top edge of the area
	 * @param {number} width - width of the area
	 * @param {number} height - height of the area
	 * @returns {{canvas: HTMLCanvasElement|OffscreenCanvas, width: number, height: number}} the canvas, and the part of it to draw
	 * @ignore
	 * @internal
	 */
	toCanvas(renderer, x, y, width, height) {
		const w = Math.max(1, width);
		const h = Math.max(1, height);
		// as large as it fits, for one drawn scaled up to stay smooth. A whole
		// number of times when it is enlarged, for a hard edge to stay in place
		const fit = (size) => {
			const ratio = GRADIENT_BAKE_SIZE / size;
			return ratio > 1 ? Math.floor(ratio) : ratio;
		};
		const sx = fit(w);
		const sy = fit(h);
		const sw = w * sx;
		const sh = h * sy;

		const { target, painted } = renderer._gradientBakes.get(this, x, y, w, h);
		const baked = { canvas: target.canvas, width: sw, height: sh };
		if (painted) {
			return baked;
		}

		const ctx = target.context;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, GRADIENT_BAKE_SIZE, GRADIENT_BAKE_SIZE);

		// bake through the scale so gradient coordinates stay in draw-rect
		// (logical) space; the destination quad's stretch inverts it exactly
		ctx.setTransform(sx, 0, 0, sy, 0, 0);

		// create gradient with coordinates offset to the draw rect origin
		const c = this.coords;
		let gradient;

		if (this.type === "linear") {
			gradient = ctx.createLinearGradient(
				c[0] - x,
				c[1] - y,
				c[2] - x,
				c[3] - y,
			);
		} else {
			gradient = ctx.createRadialGradient(
				c[0] - x,
				c[1] - y,
				c[2],
				c[3] - x,
				c[4] - y,
				c[5],
			);
		}

		for (const stop of this.colorStops) {
			gradient.addColorStop(stop.offset, stop.color);
		}

		ctx.fillStyle = gradient;
		// fill the WHOLE canvas (in logical units) so the padding beyond the
		// used region carries the extended gradient — linear filtering at the
		// source-rect edge then samples gradient-colored texels, not
		// transparent ones (same edge behavior as the old full-canvas bake)
		ctx.fillRect(0, 0, GRADIENT_BAKE_SIZE / sx, GRADIENT_BAKE_SIZE / sy);
		ctx.setTransform(1, 0, 0, 1, 0, 0);

		target.invalidate(renderer);
		return baked;
	}

	/**
	 * Get the interpolated color at a given position along the gradient.
	 * Useful for procedural effects like trails that need per-segment colors.
	 * @param {number} position - position along the gradient (0.0–1.0)
	 * @param {Color} out - output Color object to write into
	 * @returns {Color} the output Color object
	 * @example
	 * const gradient = new Gradient("linear", [0, 0, 1, 0]);
	 * gradient.addColorStop(0, "#ff0000");
	 * gradient.addColorStop(1, "#0000ff");
	 * gradient.getColorAt(0.5, myColor); // myColor is now purple
	 */
	getColorAt(position, out) {
		if (!this._parsedStops) {
			this._buildParsedStops();
		}

		const stops = this._parsedStops;
		const len = stops.length;

		// no stops defined
		if (len === 0) {
			return out;
		}

		// single stop or before first
		if (len === 1 || position <= stops[0].offset) {
			return out.copy(stops[0].color);
		}

		// at or past last stop
		if (position >= stops[len - 1].offset) {
			return out.copy(stops[len - 1].color);
		}

		// find surrounding stops and interpolate in float space
		for (let i = 0; i < len - 1; i++) {
			if (position >= stops[i].offset && position <= stops[i + 1].offset) {
				const range = stops[i + 1].offset - stops[i].offset;
				const frac = range > 0 ? (position - stops[i].offset) / range : 0;
				const a = stops[i].color.toArray();
				const b = stops[i + 1].color.toArray();
				return out.setFloat(
					a[0] + (b[0] - a[0]) * frac,
					a[1] + (b[1] - a[1]) * frac,
					a[2] + (b[2] - a[2]) * frac,
					a[3] + (b[3] - a[3]) * frac,
				);
			}
		}

		return out;
	}

	/**
	 * Build the parsed Color cache from colorStops strings.
	 * @ignore
	 * @internal
	 */
	_buildParsedStops() {
		this._parsedStops = this.colorStops
			.map((stop) => {
				return {
					offset: stop.offset,
					color: colorPool.get(stop.color),
				};
			})
			.sort((a, b) => {
				return a.offset - b.offset;
			});
	}

	/**
	 * Release pooled resources held by this gradient.
	 */
	destroy() {
		if (this._parsedStops) {
			for (const stop of this._parsedStops) {
				colorPool.release(stop.color);
			}
			this._parsedStops = null;
		}
	}
}

/**
 * Build a {@link Gradient} from the colour options a trail accepts.
 *
 * Here rather than on `Trail`, because `Trail` and `Trail3d` document the
 * SAME option format and parse it the same way. Two hand-maintained parsers
 * for one documented format drift, and the symptom reads as a rendering bug
 * on whichever class was not updated.
 *
 * Accepts, in order of precedence: `gradient`, an array of either plain
 * colours spread evenly or `{ pos, color }` stops; `color`, one colour faded
 * to transparent; or nothing, which is white faded to transparent.
 * @param {object} options - the colour options
 * @param {Array<string|Color|{pos: number, color: string|Color}>} [options.gradient] - the stops
 * @param {Color|string} [options.color] - a single colour, faded out along the ribbon
 * @returns {Gradient} a horizontal gradient, 0 at the head and 1 at the tail
 * @ignore
 * @internal
 */
export function gradientFromOptions(options) {
	const gradient = new Gradient("linear", [0, 0, 1, 0]);

	if (options.gradient) {
		const entries = options.gradient;
		for (let i = 0; i < entries.length; i++) {
			const entry = entries[i];
			if (typeof entry === "string" || (entry && entry.toRGBA)) {
				// plain color: evenly distribute
				const offset = entries.length > 1 ? i / (entries.length - 1) : 0;
				gradient.addColorStop(offset, entry);
			} else {
				// positioned stop: { pos, color }
				gradient.addColorStop(entry.pos, entry.color);
			}
		}
	} else if (options.color) {
		// parse into a Color to handle CSS names, rgba(), hex, or Color objects
		const parsed = colorPool.get(options.color);
		const hex = parsed.toHex();
		colorPool.release(parsed);
		gradient.addColorStop(0, `${hex}ff`);
		gradient.addColorStop(1, `${hex}00`);
	} else {
		gradient.addColorStop(0, "#ffffffff");
		gradient.addColorStop(1, "#ffffff00");
	}

	return gradient;
}
