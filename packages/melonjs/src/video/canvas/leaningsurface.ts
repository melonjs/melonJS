import type { Matrix3d } from "../../math/matrix3d.ts";
import { createCanvas } from "../canvas_factory.js";

type Context = CanvasRenderingContext2D;

/** no larger than this many times the screen, in pixels: past it, less sharp */
const LARGEST = 4;
/** a row farther than this many times the middle of the view is left out */
const FARTHEST = 16;
/** how many rows are cleared at once, where they are written */
const STRIP = 64;

// Carry over what a 2D context draws with, but for its transform and clip.
const copyState = (from: Context, to: Context): void => {
	to.globalAlpha = from.globalAlpha;
	to.globalCompositeOperation = from.globalCompositeOperation;
	to.fillStyle = from.fillStyle;
	to.strokeStyle = from.strokeStyle;
	to.lineWidth = from.lineWidth;
	to.lineJoin = from.lineJoin;
	to.miterLimit = from.miterLimit;
	to.lineCap = from.lineCap;
	to.setLineDash(from.getLineDash());
	to.imageSmoothingEnabled = from.imageSmoothingEnabled;
};

/**
 * What a view that leans back (`Camera2d#pitch`) is drawn on by the Canvas
 * renderer, whose context has no perspective: the world is drawn flat here, as
 * much of it as the view sees, then put on the screen row by row. Leaning
 * keeps each row of the ground a row of the screen, so that is exact.
 *
 * Two contexts take turns: this one for the world, the screen's for what
 * floats over it. Each keeps its own stack of saved states, and its own clip:
 * what floats in a clipped container of the world is not clipped by it.
 * @ignore
 */
export default class LeaningSurface {
	/** the context the world is drawn with */
	readonly context: Context;
	/** whether anything was drawn since it was last put on the screen */
	dirty = false;
	/** whether the world is being drawn, not what floats over it */
	active = false;
	/** whether a container clips what is drawn here */
	clipped = false;
	/** from the units of the view to the pixels of this surface */
	scale = 1;
	left = 0;
	top = 0;

	private open = false;
	/** the part of the screen drawn on, as [x, y, width, height] */
	private readonly clip = new Int32Array(4);
	/** the width and the height drawn on: the canvas may be larger */
	private width = 1;
	private height = 1;
	/** the rows of the screen it goes on, and across, from `x0` to `x1` */
	private x0 = 0;
	private x1 = 0;
	private y0 = 0;
	private y1 = 0;
	/** for each edge of a row: how far down the view, and how far away */
	private down = new Float64Array(0);
	private away = new Float64Array(0);
	/** how far across the view a pixel of the screen is, at a distance of 1 */
	private across = 1;
	private startAt = 0;
	private skew = 0;
	private shift = 0;

	/** @param screen - the context of the screen */
	constructor(private readonly screen: Context) {
		const canvas = createCanvas(1, 1) as HTMLCanvasElement;
		this.context = canvas.getContext("2d") as Context;
	}

	/**
	 * Whether a projection leans: the farther up, the farther away.
	 * @param matrix - the projection
	 */
	static leans(matrix: Matrix3d): boolean {
		const { val } = matrix;
		return val[7] !== 0 && val[3] === 0 && val[11] === 0;
	}

	/**
	 * Draw the world from here on: with the transform a leaning projection
	 * gives, on a context of its own.
	 * @param matrix - the projection
	 * @param scissor - the clip the renderer remembers, as [x, y, width,
	 * height]: the screen's, so what the view covers on it, then this one's
	 */
	enter(matrix: Matrix3d, scissor: Int32Array): void {
		if (this.active) {
			return;
		}
		if (this.open) {
			// back from what floats
			this.screen.restore();
		} else {
			this.clip.set(scissor);
			this.measure(matrix);
			this.context.save();
			copyState(this.screen, this.context);
			this.clipped = false;
			this.open = true;
		}
		this.active = true;
		const { width, height } = this.context.canvas;
		scissor.set([0, 0, width, height]);
	}

	/**
	 * Draw on the screen from here on, over the world drawn so far.
	 * @param scissor - the clip the renderer remembers: the screen's again
	 * @param masked - whether a mask is set on this context
	 */
	leave(scissor: Int32Array, masked: boolean): void {
		if (!this.active) {
			return;
		}
		this.flush(masked);
		this.active = false;
		this.screen.save();
		copyState(this.context, this.screen);
		scissor.set(this.clip);
	}

	/**
	 * The world is all drawn: put it on the screen, and give that back.
	 * @param scissor - the clip the renderer remembers: the screen's again
	 */
	close(scissor: Int32Array): void {
		if (!this.open) {
			return;
		}
		if (this.active) {
			this.flush();
			scissor.set(this.clip);
		} else {
			this.screen.restore();
		}
		this.active = this.open = false;
		this.context.restore();
	}

	// How much of the world the view sees, and where each row of it goes.
	private measure({ val: m }: Matrix3d): void {
		const { width, height } = this.screen.canvas;
		// (a width under 0 is a clip that was turned: the whole screen then)
		const [x, y, w, h] = this.clip[2] < 0 ? [0, 0, width, height] : this.clip;
		this.x0 = Math.max(x, 0);
		this.x1 = Math.min(x + w, width);
		const first = Math.max(y, 0);
		const last = Math.min(y + h, height);
		if (this.down.length <= height) {
			this.down = new Float64Array(height + 1);
			this.away = new Float64Array(height + 1);
		}
		this.across = 2 / (width * m[0]);
		this.startAt = -1 / m[0];
		this.skew = m[4] / m[0];
		this.shift = m[12] / m[0];
		this.y0 = last;
		this.y1 = first;
		let left = Infinity;
		let right = -Infinity;
		let top = Infinity;
		let bottom = -Infinity;
		for (let row = first; row <= last; row++) {
			const up = 1 - (2 * row) / height;
			const down = (m[13] - up * m[15]) / (up * m[7] - m[5]);
			const away = m[7] * down + m[15];
			this.down[row] = down;
			this.away[row] = away;
			if (away > 0 && away < FARTHEST) {
				this.y0 = Math.min(this.y0, row);
				this.y1 = Math.max(this.y1, row);
				left = Math.min(left, this.acrossAt(this.x0, down, away));
				right = Math.max(right, this.acrossAt(this.x1, down, away));
				top = Math.min(top, down);
				bottom = Math.max(bottom, down);
			}
		}
		if (this.y1 <= this.y0 || right <= left) {
			// nothing of it on the screen
			this.y1 = this.y0;
			left = right = top = bottom = 0;
		}
		// as sharp as the screen in the middle of the view, unless it is huge
		let scale = 1 / this.across;
		const size = (right - left) * (bottom - top) * scale * scale;
		scale *= Math.min(1, Math.sqrt((LARGEST * width * height) / size));
		this.scale = scale;
		// a pixel to spare all round, for the smoothing
		this.left = left - 1 / scale;
		this.top = top - 1 / scale;
		this.width = Math.ceil((right - left) * scale) + 2;
		this.height = Math.ceil((bottom - top) * scale) + 2;
		const { canvas } = this.context;
		if (canvas.width < this.width || canvas.height < this.height) {
			canvas.width = Math.max(canvas.width, this.width);
			canvas.height = Math.max(canvas.height, this.height);
		} else {
			this.clear();
		}
		this.dirty = false;
	}

	// how far across the view a place on the screen is, in a row of it
	private acrossAt(x: number, down: number, away: number): number {
		return (
			(this.startAt + x * this.across) * away - this.skew * down - this.shift
		);
	}

	/**
	 * Put what is drawn on the screen, a row at a time, and start afresh.
	 * @param [masked=false] - whether a mask is set on this context
	 */
	flush(masked = false): void {
		if (!this.dirty) {
			return;
		}
		this.dirty = false;
		const { screen, scale, left, top, x0, down, away } = this;
		const { canvas } = this.context;
		const width = this.x1 - x0;
		screen.save();
		screen.setTransform(1, 0, 0, 1, 0, 0);
		screen.globalAlpha = 1;
		screen.globalCompositeOperation = "source-over";
		for (let y = this.y0; y < this.y1; y++) {
			const middle = (down[y] + down[y + 1]) / 2;
			const distance = (away[y] + away[y + 1]) / 2;
			screen.drawImage(
				canvas,
				(this.acrossAt(x0, middle, distance) - left) * scale,
				(down[y] - top) * scale,
				width * this.across * distance * scale,
				(down[y + 1] - down[y]) * scale,
				x0,
				y,
				width,
				1,
			);
		}
		screen.restore();
		if (masked || this.clipped) {
			this.clearUnclipped();
		} else {
			this.clear();
		}
	}

	private clear(): void {
		const { context } = this;
		context.save();
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.clearRect(0, 0, this.width, this.height);
		context.restore();
	}

	// `clearRect` keeps to the clip, which a context cannot leave but by a
	// `restore` that is not ours to call: writing pixels does not
	private clearUnclipped(): void {
		const { context, width, height } = this;
		const strip = context.createImageData(width, Math.min(height, STRIP));
		for (let y = 0; y < height; y += STRIP) {
			context.putImageData(strip, 0, y);
		}
	}
}
