import { appleVendor, iOS } from "../../../system/platform.ts";
import { isPaintedOnce } from "../../texture/revision.js";

type Canvas = HTMLCanvasElement | OffscreenCanvas;
type Context =
	CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;

/** how many frames a copy stays unused before it is let go */
const IDLE_FRAMES = 60;

/** a canvas, and the last frame something was copied to it */
interface Copy {
	canvas: Canvas;
	context: Context;
	frame: number;
}

/**
 * Copies of the canvases uploaded in a frame.
 *
 * Safari reads a canvas later than it is asked to upload it. One painted again
 * in the same frame, as a `Text` set and drawn several times is, would be
 * uploaded with what was painted last. Each upload is made from a copy, that
 * nothing paints on again before the next frame.
 * @ignore
 * @internal
 */
export class CanvasCopies {
	#copies: Copy[] = [];
	#frame = 0;

	/** how many canvases there are */
	get length() {
		return this.#copies.length;
	}

	/**
	 * Copy a canvas as it is now.
	 * @param source - the canvas
	 * @param frame - the current frame
	 * @returns the copy, of the same size
	 */
	copy(source: Canvas, frame: number): Canvas {
		if (frame !== this.#frame) {
			this.#frame = frame;
			this.#releaseIdle();
		}
		const { width, height } = source;
		let copy = this.#copies.find((c) => {
			return (
				c.frame !== frame &&
				c.canvas.width === width &&
				c.canvas.height === height
			);
		});
		if (copy === undefined) {
			const canvas = document.createElement("canvas");
			canvas.width = width;
			canvas.height = height;
			const context = canvas.getContext("2d");
			if (context !== null) {
				// transparent pixels too take the place of the last ones
				context.globalCompositeOperation = "copy";
			}
			copy = { canvas, context, frame };
			this.#copies.push(copy);
		}
		copy.frame = frame;
		copy.context?.drawImage(source, 0, 0);
		return copy.canvas;
	}

	/** Let go of the canvases not used for a while. */
	#releaseIdle() {
		this.#copies = this.#copies.filter((c) => {
			if (c.frame >= this.#frame - IDLE_FRAMES) {
				return true;
			}
			// frees its pixels now, not when it is collected
			c.canvas.width = c.canvas.height = 0;
			return false;
		});
	}
}

const needsCopies = appleVendor || iOS;

/** the copies of each renderer: their frames are not the same */
const copies = new WeakMap<object, CanvasCopies>();

function isCanvas(source: unknown): source is Canvas {
	return (
		(typeof HTMLCanvasElement !== "undefined" &&
			source instanceof HTMLCanvasElement) ||
		(typeof OffscreenCanvas !== "undefined" &&
			source instanceof OffscreenCanvas)
	);
}

/**
 * Upload an image to a texture, as it is now.
 * @param renderer - the WebGPU renderer
 * @param renderer.device - its device
 * @param renderer.frameId - its current frame
 * @param source - the image
 * @param destination - the texture, and whether it takes multiplied colors
 * @param size - the size of the image, in pixels
 * @ignore
 * @internal
 */
export function uploadImage(
	renderer: { device: GPUDevice; frameId: number },
	source: GPUCopyExternalImageSource,
	destination: GPUCopyExternalImageDestInfo,
	size: [number, number],
) {
	if (
		needsCopies &&
		isCanvas(source) &&
		source.width > 0 &&
		source.height > 0 &&
		!isPaintedOnce(source)
	) {
		let own = copies.get(renderer);
		if (own === undefined) {
			own = new CanvasCopies();
			copies.set(renderer, own);
		}
		source = own.copy(source, renderer.frameId);
	}
	renderer.device.queue.copyExternalImageToTexture(
		{ source },
		destination,
		size,
	);
}
