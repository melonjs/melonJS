import type { Gradient } from "./gradient.js";
import type Renderer from "./renderer.js";
import CanvasRenderTarget from "./rendertarget/canvasrendertarget.js";
import { markPaintedOnce } from "./texture/revision.js";

/**
 * The size gradients are painted at, whatever the size they are drawn at: the
 * quad stretches them. A gradient is linear between its stops, and the GPU
 * linear between texels, so it looks the same as one painted at full size. A
 * canvas is allocated once, and painting it again is an update of the same size.
 */
export const GRADIENT_BAKE_SIZE = 256;

/** how many frames a canvas stays unused before it is let go */
const IDLE_FRAMES = 600;

/** how many of the last areas a gradient was drawn over are remembered */
const REMEMBERED = 32;

/** a gradient, and the area it covers */
class Request {
	gradient: Gradient | null = null;
	revision = 0;
	x = 0;
	y = 0;
	width = 0;
	height = 0;
	/** the last frame it was drawn in */
	frame = 0;

	set(from: Request) {
		this.gradient = from.gradient;
		this.revision = from.revision;
		this.x = from.x;
		this.y = from.y;
		this.width = from.width;
		this.height = from.height;
	}

	equals(other: Request) {
		return (
			this.gradient === other.gradient &&
			this.revision === other.revision &&
			this.x === other.x &&
			this.y === other.y &&
			this.width === other.width &&
			this.height === other.height
		);
	}
}

/** a canvas, and what is painted on it */
class Bake {
	readonly target = new CanvasRenderTarget(
		GRADIENT_BAKE_SIZE,
		GRADIENT_BAKE_SIZE,
	);
	readonly content = new Request();
	/** false when it has to be painted */
	painted = false;
	/** the last frame it was drawn in */
	frame = 0;
}

/**
 * The canvases a renderer paints gradients on, to draw them as images.
 *
 * Painting one and copying it to the GPU is slow. A gradient that does not
 * change is kept on a canvas of its own, and painted once. The others are
 * painted one after the other on a shared canvas, which is the fastest for them.
 *
 * With WebGPU, none is shared: Safari copies a canvas later in the frame than it
 * is asked to, and may find on it a gradient painted since. There, a canvas is
 * painted once a frame at most.
 * @ignore
 * @internal
 */
export default class GradientBakes {
	#renderer: Renderer;
	#frame: () => number;
	#max: number;
	#kept: Bake[] = [];
	#shared: Bake | undefined;
	/** what each gradient painted on the shared canvas was last drawn over */
	#seen = new WeakMap<Gradient, { requests: Request[]; next: number }>();
	#request = new Request();

	/**
	 * @param renderer - the renderer they are drawn with
	 * @param max - how many gradients are kept, each on its own canvas. With no
	 * limit, none is painted on the shared one
	 * @param [frame] - gives the current frame, not needed when none is kept
	 */
	constructor(
		renderer: Renderer,
		max: number,
		frame: () => number = () => {
			return 0;
		},
	) {
		this.#renderer = renderer;
		this.#max = max;
		this.#frame = frame;
	}

	/** how many canvases there are */
	get length() {
		return this.#kept.length + (this.#shared === undefined ? 0 : 1);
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
	): Bake {
		const request = this.#request;
		request.gradient = gradient;
		request.revision = gradient._revision;
		request.x = x;
		request.y = y;
		request.width = width;
		request.height = height;

		const frame = this.#frame();
		let bake = this.#kept.find((b) => {
			return b.content.equals(request);
		});
		// one still on the shared canvas is drawn from there
		if (bake === undefined && this.#shared?.content.equals(request) !== true) {
			if (
				this.#max === Infinity ||
				(this.#max > 0 && this.#isStill(gradient, request, frame))
			) {
				bake = this.#free(gradient, frame);
			}
		}
		bake ??= this.#shared ??= new Bake();
		bake.painted = bake.content.equals(request);
		bake.content.set(request);
		bake.frame = frame;
		return bake;
	}

	/**
	 * Whether a gradient is drawn as it was in the last frame. One that is
	 * animated in a loop comes back to the same area, but later.
	 * @param gradient - the gradient
	 * @param request - the same, and the area it covers
	 * @param frame - the current frame
	 * @returns true if it is
	 */
	#isStill(gradient: Gradient, request: Request, frame: number) {
		let seen = this.#seen.get(gradient);
		if (seen === undefined) {
			seen = { requests: [], next: 0 };
			this.#seen.set(gradient, seen);
		}
		const { requests, next } = seen;
		if (
			requests.some((r) => {
				return r.frame === frame - 1 && r.equals(request);
			})
		) {
			return true;
		}
		// the oldest makes place for it
		const last = (requests[next] ??= new Request());
		last.set(request);
		last.frame = frame;
		seen.next = (next + 1) % REMEMBERED;
		return false;
	}

	/**
	 * A canvas to keep a gradient on.
	 * @param gradient - the gradient
	 * @param frame - the current frame
	 * @returns one that is not used anymore or a new one, undefined if there are
	 * as many as there may be
	 */
	#free(gradient: Gradient, frame: number): Bake | undefined {
		const kept = this.#kept;
		this.#releaseIdle(frame);
		// one that was not drawn in the last frame, or the one this gradient had
		// then if it changes all the time
		let bake = kept.find((b) => {
			return (
				b.frame < frame - 1 ||
				(b.content.gradient === gradient && b.frame !== frame && !b.painted)
			);
		});
		if (bake === undefined && kept.length < this.#max) {
			bake = new Bake();
			markPaintedOnce(bake.target.canvas);
			kept.push(bake);
		}
		return bake;
	}

	/**
	 * Let go of the canvases not drawn for a while.
	 * @param frame - the current frame
	 */
	#releaseIdle(frame: number) {
		const kept = this.#kept;
		for (let i = kept.length - 1; i >= 0; i--) {
			if (kept[i].frame < frame - IDLE_FRAMES) {
				kept[i].target.destroy(this.#renderer);
				kept.splice(i, 1);
			}
		}
	}
}
