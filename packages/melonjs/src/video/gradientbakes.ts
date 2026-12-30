import type { Gradient } from "./gradient.js";
import type Renderer from "./renderer.js";
import CanvasRenderTarget from "./rendertarget/canvasrendertarget.js";

/**
 * The size gradients are painted at, whatever the size they are drawn at: the
 * quad stretches them. A gradient is linear between its stops, and the GPU
 * linear between texels, so it looks the same as one painted at full size. A
 * canvas is allocated once, and painting it again is an update of the same size.
 */
export const GRADIENT_BAKE_SIZE = 256;

/** how many frames a canvas stays unused before it is let go */
const IDLE_FRAMES = 600;

/** a canvas, and the gradient painted on it */
export interface GradientBake {
	target: CanvasRenderTarget;
	/** false when it has to be painted */
	painted: boolean;
	gradient: Gradient | null;
	revision: number;
	x: number;
	y: number;
	width: number;
	height: number;
	/** the last frame it was drawn in */
	frame: number;
}

/**
 * The canvases a renderer paints gradients on, to draw them as images.
 *
 * One is enough where a canvas is copied as it is drawn, as Canvas and WebGL
 * do: it is painted again for each gradient. With WebGPU, Safari copies it
 * later in the frame, and may find on it a gradient painted since. There, a
 * canvas is painted only once a frame. One left as it was is drawn again as it
 * is, whichever frame it was painted in.
 * @ignore
 * @internal
 */
export default class GradientBakes {
	#renderer: Renderer;
	#frame: (() => number) | null;
	#bakes: GradientBake[] = [];

	/**
	 * @param renderer - the renderer they are drawn with
	 * @param [frame] - the current frame, for a renderer that may copy a canvas
	 * later than it is drawn
	 */
	constructor(renderer: Renderer, frame: (() => number) | null = null) {
		this.#renderer = renderer;
		this.#frame = frame;
	}

	/** how many canvases there are */
	get length() {
		return this.#bakes.length;
	}

	/**
	 * The canvas to draw a gradient from.
	 * @param gradient - the gradient
	 * @param x - left edge of the area it covers
	 * @param y - top edge of the area it covers
	 * @param width - width of the area it covers
	 * @param height - height of the area it covers
	 * @returns its canvas, to paint first unless `painted`
	 */
	get(
		gradient: Gradient,
		x: number,
		y: number,
		width: number,
		height: number,
	): GradientBake {
		const frame = this.#frame?.() ?? 0;
		const revision = gradient._revision;
		let bake = this.#bakes.find((b) => {
			return (
				b.gradient === gradient &&
				b.revision === revision &&
				b.x === x &&
				b.y === y &&
				b.width === width &&
				b.height === height
			);
		});
		if (bake !== undefined) {
			bake.painted = true;
		} else {
			bake = this.#free(gradient, frame);
			bake.painted = false;
			bake.gradient = gradient;
			bake.revision = revision;
			bake.x = x;
			bake.y = y;
			bake.width = width;
			bake.height = height;
		}
		bake.frame = frame;
		return bake;
	}

	/**
	 * A canvas that may be painted now.
	 * @param gradient - the gradient to paint on it
	 * @param frame - the current frame
	 * @returns one of those there are, or a new one
	 */
	#free(gradient: Gradient, frame: number): GradientBake {
		const bakes = this.#bakes;
		let bake: GradientBake | undefined;
		if (this.#frame === null) {
			bake = bakes[0];
		} else {
			this.#releaseIdle(frame);
			// its own from the last frame, or one no other gradient drew then:
			// those that do not change keep theirs
			bake =
				bakes.find((b) => {
					return b.gradient === gradient && b.frame !== frame;
				}) ??
				bakes.find((b) => {
					return b.frame < frame - 1;
				});
		}
		if (bake === undefined) {
			bake = {
				target: new CanvasRenderTarget(GRADIENT_BAKE_SIZE, GRADIENT_BAKE_SIZE),
				painted: false,
				gradient: null,
				revision: 0,
				x: 0,
				y: 0,
				width: 0,
				height: 0,
				frame,
			};
			bakes.push(bake);
		}
		return bake;
	}

	/**
	 * Let go of the canvases not drawn for a while.
	 * @param frame - the current frame
	 */
	#releaseIdle(frame: number) {
		const bakes = this.#bakes;
		for (let i = bakes.length - 1; i >= 0; i--) {
			if (bakes[i].frame < frame - IDLE_FRAMES) {
				bakes[i].target.destroy(this.#renderer);
				bakes.splice(i, 1);
			}
		}
	}
}
