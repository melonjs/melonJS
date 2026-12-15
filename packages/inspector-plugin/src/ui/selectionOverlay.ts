import type { CanvasSpace } from "../canvasSpace.ts";
import type { ScreenRect } from "../screenBounds.ts";
import { el } from "./dom.ts";

/**
 * What the inspector draws over the game: the outline around the selected
 * renderable and the frame of the game's own view, drawn by the page over
 * the canvas rather than by the renderer: nothing is added to the game's frame,
 * and it looks the same on Canvas, WebGL and WebGPU.
 */
export class SelectionOverlay {
	/** covers the canvas exactly, and clips the outline to it */
	readonly element: HTMLElement;
	private readonly space: CanvasSpace;
	private readonly outline: HTMLElement;
	private readonly label: HTMLElement;
	private readonly frame: HTMLElement;

	/** @param space - the canvas the outline is drawn over */
	constructor(space: CanvasSpace) {
		this.space = space;
		this.element = el("div", "mji-viewport");
		this.outline = el("div", "mji-outline");
		this.label = el("div", "mji-outline-label");
		this.outline.append(this.label);
		this.outline.hidden = true;
		this.frame = el("div", "mji-gameframe");
		this.frame.append(el("div", "mji-gameframe-label", "Game view"));
		this.frame.hidden = true;
		this.element.append(this.frame, this.outline);
	}

	/**
	 * Draw the frame of what the game's own camera shows, or nothing.
	 * @param rect - the rectangle, in renderer pixels; `null` hides the frame
	 */
	showGameFrame(rect: ScreenRect | null): void {
		if (rect === null) {
			this.frame.hidden = true;
			return;
		}
		const scale = this.place();
		const frame = this.frame.style;
		frame.left = `${String(rect.x * scale.x)}px`;
		frame.top = `${String(rect.y * scale.y)}px`;
		frame.width = `${String(rect.width * scale.x)}px`;
		frame.height = `${String(rect.height * scale.y)}px`;
		this.frame.hidden = false;
	}

	// lay the clipping layer over the canvas, where it is now
	private place(): { x: number; y: number } {
		const canvas = this.space.rect();
		const viewport = this.element.style;
		viewport.left = `${String(canvas.left)}px`;
		viewport.top = `${String(canvas.top)}px`;
		viewport.width = `${String(canvas.width)}px`;
		viewport.height = `${String(canvas.height)}px`;
		return this.space.scale(canvas);
	}

	/**
	 * Outline a rectangle of the game's screen, or nothing.
	 * @param rect - the rectangle, in renderer pixels; `null` hides the outline
	 * @param label - the name written over it
	 */
	show(rect: ScreenRect | null, label = ""): void {
		if (rect === null) {
			this.outline.hidden = true;
			return;
		}
		const scale = this.place();
		const outline = this.outline.style;
		outline.left = `${String(rect.x * scale.x)}px`;
		outline.top = `${String(rect.y * scale.y)}px`;
		outline.width = `${String(Math.max(rect.width * scale.x, 1))}px`;
		outline.height = `${String(Math.max(rect.height * scale.y, 1))}px`;
		this.label.textContent = label;
		this.outline.hidden = false;
	}
}
