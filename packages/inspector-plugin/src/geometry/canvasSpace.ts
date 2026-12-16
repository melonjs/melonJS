import type { Application, Vector2d } from "melonjs";

/**
 * Conversions between the page, in CSS pixels, and the game's screen, in the
 * renderer's pixels: the coordinates a camera's `localToWorld` takes.
 */
export class CanvasSpace {
	private readonly app: Application;

	/** @param app - the application whose canvas is measured */
	constructor(app: Application) {
		this.app = app;
	}

	/** the canvas the game draws to */
	get canvas(): HTMLCanvasElement {
		return this.app.renderer.getCanvas();
	}

	/** where the canvas is on the page */
	rect(): DOMRect {
		return this.canvas.getBoundingClientRect();
	}

	/** the size of the game's screen, in renderer pixels */
	size(): { width: number; height: number } {
		const { width, height } = this.app.renderer;
		return { width, height };
	}

	// CSS pixels for one screen pixel, on each axis
	scale(rect: DOMRect = this.rect()): { x: number; y: number } {
		const { width, height } = this.app.renderer;
		return {
			x: width > 0 ? rect.width / width : 1,
			y: height > 0 ? rect.height / height : 1,
		};
	}

	/**
	 * A point of the page as a point of the game's screen.
	 * @param clientX - x, in CSS pixels from the left of the window
	 * @param clientY - y, in CSS pixels from the top of the window
	 * @param out - the vector to write into
	 * @returns `out`
	 */
	toScreen(clientX: number, clientY: number, out: Vector2d): Vector2d {
		const rect = this.rect();
		const scale = this.scale(rect);
		return out.set(
			(clientX - rect.left) / scale.x,
			(clientY - rect.top) / scale.y,
		);
	}
}
