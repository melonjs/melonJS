import type { CanvasSpace } from "../canvasSpace.ts";
import type { ScreenRect } from "../screenBounds.ts";
import { el } from "./dom.ts";

/**
 * The outline around the selected renderable, drawn by the page over the
 * canvas rather than by the renderer: nothing is added to the game's frame,
 * and it looks the same on Canvas, WebGL and WebGPU.
 */
export class SelectionOverlay {
	/** covers the canvas exactly, and clips the outline to it */
	readonly element: HTMLElement;
	private readonly space: CanvasSpace;
	private readonly outline: HTMLElement;
	private readonly label: HTMLElement;

	/** @param space - the canvas the outline is drawn over */
	constructor(space: CanvasSpace) {
		this.space = space;
		this.element = el("div", "mji-viewport");
		this.outline = el("div", "mji-outline");
		this.label = el("div", "mji-outline-label");
		this.outline.append(this.label);
		this.outline.hidden = true;
		this.element.append(this.outline);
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
		const canvas = this.space.rect();
		const scale = this.space.scale(canvas);
		const viewport = this.element.style;
		viewport.left = `${String(canvas.left)}px`;
		viewport.top = `${String(canvas.top)}px`;
		viewport.width = `${String(canvas.width)}px`;
		viewport.height = `${String(canvas.height)}px`;

		const outline = this.outline.style;
		outline.left = `${String(rect.x * scale.x)}px`;
		outline.top = `${String(rect.y * scale.y)}px`;
		outline.width = `${String(Math.max(rect.width * scale.x, 1))}px`;
		outline.height = `${String(Math.max(rect.height * scale.y, 1))}px`;
		this.label.textContent = label;
		this.outline.hidden = false;
	}
}
