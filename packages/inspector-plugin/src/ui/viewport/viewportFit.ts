/** the room the docks and the toolbar take on each side of the window */
export interface Insets {
	top: number;
	left: number;
	right: number;
	bottom: number;
}

/** the gap kept between the game and the docks, in CSS pixels */
const MARGIN = 8;

/**
 * Shows the game's canvas in the room the docks leave, as an editor shows
 * its viewport, by a CSS transform alone: the canvas keeps its size and its
 * place in the page, so the engine sees no resize and the page's own layout
 * is untouched. The transform is taken off when the inspector closes.
 */
export class ViewportFit {
	private readonly canvas: HTMLCanvasElement;
	private saved: { transform: string; origin: string } | null = null;

	/** @param canvas - the canvas the game draws to */
	constructor(canvas: HTMLCanvasElement) {
		this.canvas = canvas;
	}

	/**
	 * Move and shrink the canvas into the free part of the window. Call it
	 * again when the window or the canvas changes size.
	 * @param insets - the room taken on each side
	 */
	apply(insets: Insets): void {
		const style = this.canvas.style;
		this.saved ??= {
			transform: style.transform,
			origin: style.transformOrigin,
		};
		// measured as the page lays it out, without the inspector's transform
		style.transform = this.saved.transform;
		const rect = this.canvas.getBoundingClientRect();
		const freeWidth =
			globalThis.innerWidth - insets.left - insets.right - MARGIN * 2;
		const freeHeight =
			globalThis.innerHeight - insets.top - insets.bottom - MARGIN * 2;
		if (
			rect.width <= 0 ||
			rect.height <= 0 ||
			freeWidth <= 0 ||
			freeHeight <= 0
		) {
			return;
		}
		const scale = Math.min(freeWidth / rect.width, freeHeight / rect.height, 1);
		const x =
			insets.left + MARGIN + (freeWidth - rect.width * scale) / 2 - rect.left;
		const y =
			insets.top + MARGIN + (freeHeight - rect.height * scale) / 2 - rect.top;
		style.transformOrigin = "0 0";
		style.transform = `translate(${String(x)}px, ${String(y)}px) scale(${String(scale)}) ${this.saved.transform}`;
	}

	/** put the canvas back where the page has it */
	restore(): void {
		if (this.saved !== null) {
			this.canvas.style.transform = this.saved.transform;
			this.canvas.style.transformOrigin = this.saved.origin;
			this.saved = null;
		}
	}
}
