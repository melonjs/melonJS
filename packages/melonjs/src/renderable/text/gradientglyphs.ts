import { Color } from "../../math/color.ts";
import type { Gradient } from "../../video/gradient.js";
import type Renderer from "../../video/renderer.js";
import CanvasRenderTarget from "../../video/rendertarget/canvasrendertarget.js";
import type Glyph from "./glyph.ts";

/** the empty pixels around each letter, for the next one not to show in it */
const GAP = 2;
/** the smallest side of the canvas, in pixels */
const SMALLEST = 64;

/** a letter painted with the gradient, or to be painted */
interface Cell {
	glyph: Glyph;
	/** where the letter is in the label, which is where the gradient is */
	left: number;
	top: number;
	/** where it is on the canvas */
	x: number;
	y: number;
}

/**
 * How far from vertical a linear gradient may lean and still be treated as a
 * per-line ramp. A gradient running mostly across the label is one the caller
 * meant to span it, not one to repeat.
 */
const VERTICAL_TOLERANCE = 0.1;

/**
 * Whether a gradient goes (nearly) straight down, and may start again with each
 * line: a horizontal one has nothing to say about lines, and a diagonal one was
 * authored for the whole block.
 * @param gradient - the gradient
 * @returns true if it does
 */
export function isDownward(gradient: Gradient) {
	const [x0, y0, x1, y1] = gradient.coords;
	return (
		gradient.type === "linear" &&
		y0 !== y1 &&
		Math.abs(x1 - x0) <= Math.abs(y1 - y0) * VERTICAL_TOLERANCE
	);
}

/**
 * Whether every letter has the same colors wherever it is on its line: the
 * gradient goes straight down, and starts again with each line.
 * @param gradient - the gradient
 * @param lines - how many lines there are
 * @param perLine - whether a vertical gradient starts again with each line
 * @returns true if it does
 */
export function isSameAlongLine(
	gradient: Gradient,
	lines: number,
	perLine: boolean,
) {
	const [x0, , x1] = gradient.coords;
	return isDownward(gradient) && x0 === x1 && (perLine || lines <= 1);
}

/**
 * The letters of a `BitmapText` painted with its gradient, on a canvas they are
 * drawn from in place of the picture of the font. They are painted once, and
 * again only when the gradient, the size or the letters change.
 *
 * They are all asked for before the first one is drawn, so the canvas is painted
 * once a frame at most: see `GradientBakes` for what happens otherwise.
 * @ignore
 * @internal
 */
export default class GradientGlyphs {
	#target: CanvasRenderTarget | null = null;
	#renderer: Renderer | null = null;
	#cells = new Map<number, Cell>();
	/** those of the cells still to be painted */
	#missing: Cell[] = [];

	// what the cells were painted from
	#gradient: Gradient | null = null;
	#revision = 0;
	#font: CanvasImageSource | null = null;
	#scaleX = 0;
	#scaleY = 0;

	// where the next cell goes: along a row as high as its highest letter
	#x = 0;
	#y = 0;
	#row = 0;

	/** the canvas the letters are on */
	get canvas() {
		return this.#target?.canvas;
	}

	/**
	 * Start asking for the letters of a label.
	 * @param gradient - its gradient
	 * @param font - the picture of its font
	 * @param scaleX - how much wider than on it the letters are drawn
	 * @param scaleY - how much taller
	 */
	begin(
		gradient: Gradient,
		font: CanvasImageSource,
		scaleX: number,
		scaleY: number,
	) {
		if (
			gradient !== this.#gradient ||
			gradient._revision !== this.#revision ||
			font !== this.#font ||
			scaleX !== this.#scaleX ||
			scaleY !== this.#scaleY
		) {
			this.#gradient = gradient;
			this.#revision = gradient._revision;
			this.#font = font;
			this.#scaleX = scaleX;
			this.#scaleY = scaleY;
			this.#cells.clear();
			this.#x = this.#y = this.#row = 0;
		}
	}

	/**
	 * Ask for a letter.
	 * @param key - what it is found by: the same for two that look the same
	 * @param glyph - the letter
	 * @param left - its left edge in the label
	 * @param top - its top edge in the label
	 */
	add(key: number, glyph: Glyph, left: number, top: number) {
		const cell = this.#cells.get(key);
		if (cell === undefined) {
			const added = { glyph, left, top, x: 0, y: 0 };
			this.#cells.set(key, added);
			this.#missing.push(added);
		} else if (cell.glyph !== glyph || cell.left !== left || cell.top !== top) {
			// another letter in its place: the size of its cell may differ
			cell.glyph = glyph;
			cell.left = left;
			cell.top = top;
			this.#missing.push(cell);
		}
	}

	/**
	 * Paint the letters asked for that were not on the canvas.
	 * @param renderer - the renderer they are drawn with
	 */
	paint(renderer: Renderer) {
		this.#renderer = renderer;
		if (this.#missing.length === 0) {
			return;
		}
		let toPaint: Iterable<Cell> = this.#missing;
		if (this.#target === null || !this.#place(this.#missing)) {
			this.#makeRoom();
			toPaint = this.#cells.values();
		}
		for (const cell of toPaint) {
			this.#paintCell(cell);
		}
		this.#missing.length = 0;
		this.#target!.invalidate(renderer);
	}

	/**
	 * Where a letter is on the canvas.
	 * @param key - what it was asked for by
	 * @returns its place
	 */
	get(key: number): Cell {
		return this.#cells.get(key)!;
	}

	/** Let go of the canvas */
	destroy() {
		this.#target?.destroy(this.#renderer ?? undefined);
		this.#target = null;
		this.#renderer = null;
		this.#gradient = null;
		this.#font = null;
		this.#cells.clear();
		this.#missing.length = 0;
	}

	/**
	 * Give each cell a place in what is left of the canvas.
	 * @param cells - the cells
	 * @returns false if they do not all fit
	 */
	#place(cells: Iterable<Cell>) {
		const { width, height } = this.#target!.canvas;
		for (const cell of cells) {
			const w = cell.glyph.width + GAP;
			const h = cell.glyph.height + GAP;
			if (this.#x + w > width) {
				this.#x = 0;
				this.#y += this.#row;
				this.#row = 0;
			}
			if (this.#x + w > width || this.#y + h > height) {
				return false;
			}
			cell.x = this.#x;
			cell.y = this.#y;
			this.#x += w;
			this.#row = Math.max(this.#row, h);
		}
		return true;
	}

	/** Place all the cells anew, on a canvas they fit on */
	#makeRoom() {
		let area = 0;
		let widest = 0;
		for (const { glyph } of this.#cells.values()) {
			area += (glyph.width + GAP) * (glyph.height + GAP);
			widest = Math.max(widest, glyph.width + GAP);
		}
		// with some of it left for the letters to come
		let width = SMALLEST;
		while (width < widest || width * width < area * 1.5) {
			width *= 2;
		}
		this.#target ??= new CanvasRenderTarget(width, width);
		for (let height = width; ; height *= 2) {
			this.#target.resize(width, height);
			this.#x = this.#y = this.#row = 0;
			if (this.#place(this.#cells.values())) {
				return;
			}
		}
	}

	/**
	 * Paint a letter.
	 * @param cell - its cell, already placed
	 */
	#paintCell(cell: Cell) {
		const { glyph, left, top, x, y } = cell;
		const { width, height } = glyph;
		const context = this.#target!.context as CanvasRenderingContext2D;
		const gradient = this.#gradient!;
		const letter = () => {
			context.setTransform(1, 0, 0, 1, x, y);
			context.drawImage(
				this.#font!,
				glyph.x,
				glyph.y,
				width,
				height,
				0,
				0,
				width,
				height,
			);
		};
		const ramp = (style: Gradient) => {
			// in the units of the label, from its top left corner
			const [sx, sy] = [1 / this.#scaleX, 1 / this.#scaleY];
			context.setTransform(sx, 0, 0, sy, x - left * sx, y - top * sy);
			context.fillStyle = style.toCanvasGradient(context);
			context.fillRect(left, top, width * this.#scaleX, height * this.#scaleY);
		};
		context.save();
		context.setTransform(1, 0, 0, 1, 0, 0);
		// what was there before, and around it
		context.clearRect(x, y, width + GAP, height + GAP);
		context.beginPath();
		context.rect(x, y, width, height);
		context.clip();
		context.imageSmoothingEnabled = false;
		// the colors of the font times those of the gradient, as a tint does
		letter();
		context.globalCompositeOperation = "multiply";
		const opaque = opaqueOf(gradient);
		ramp(opaque);
		context.globalCompositeOperation = "destination-in";
		letter();
		if (opaque !== gradient) {
			ramp(gradient);
		}
		context.restore();
	}
}

/** the opaque version of a gradient, and which revision of it */
const opaques = new WeakMap<Gradient, { of: Gradient; revision: number }>();

/**
 * A gradient without its transparency.
 * @param gradient - the gradient
 * @returns the same colors, opaque: the gradient itself if it already is
 */
function opaqueOf(gradient: Gradient): Gradient {
	const known = opaques.get(gradient);
	if (known?.revision === gradient._revision) {
		return known.of;
	}
	let of = gradient;
	const color = new Color();
	const stops = gradient.colorStops.map((stop) => {
		color.parseCSS(stop.color);
		const { alpha } = color;
		color.alpha = 1;
		return { offset: stop.offset, color: color.toRGBA(), alpha };
	});
	if (
		stops.some((stop) => {
			return stop.alpha < 1;
		})
	) {
		const Class = gradient.constructor as typeof Gradient;
		of = new Class(gradient.type, gradient.coords);
		for (const stop of stops) {
			of.addColorStop(stop.offset, stop.color);
		}
	}
	opaques.set(gradient, { of, revision: gradient._revision });
	return of;
}
