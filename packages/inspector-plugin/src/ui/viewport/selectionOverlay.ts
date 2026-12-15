import type { CanvasSpace } from "../../geometry/canvasSpace.ts";
import type { ScreenLine } from "../../geometry/sceneOverlays.ts";
import type {
	ScreenFrustum,
	ScreenPoint,
	ScreenRect,
} from "../../geometry/screenBounds.ts";
import { el } from "../widgets/dom.ts";

const SVG = "http://www.w3.org/2000/svg";

/**
 * What the inspector draws over the game: the outline around the selected
 * renderable, its collision shapes, and the game's own view (a frame in 2D,
 * a camera in 3D), drawn by the page over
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
	/** lines in the game's own pixels: collision shapes, the game's camera */
	private readonly lines: SVGSVGElement;
	private readonly bounds: SVGGElement;
	private readonly boundsPath: SVGPathElement;
	private readonly allShapesPath: SVGPathElement;
	private readonly velocityPath: SVGPathElement;
	private readonly shapesPath: SVGPathElement;
	private readonly gameCamera: SVGGElement;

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
		this.lines = document.createElementNS(SVG, "svg");
		this.lines.classList.add("mji-lines");
		this.lines.setAttribute("preserveAspectRatio", "none");
		this.bounds = document.createElementNS(SVG, "g");
		this.bounds.classList.add("mji-bounds");
		this.boundsPath = document.createElementNS(SVG, "path");
		this.bounds.append(this.boundsPath);
		this.allShapesPath = this.layer("mji-allshapes");
		this.velocityPath = this.layer("mji-velocity");
		this.shapesPath = this.layer("mji-shapes");
		this.gameCamera = document.createElementNS(SVG, "g");
		this.gameCamera.classList.add("mji-gamecamera");
		this.lines.append(
			this.bounds,
			this.parentOf(this.allShapesPath),
			this.parentOf(this.velocityPath),
			this.gameCamera,
			this.parentOf(this.shapesPath),
		);
		this.element.append(this.frame, this.lines, this.outline);
	}

	/**
	 * Draw the bounding box of everything on screen, or none.
	 * @param boxes - the boxes, in renderer pixels
	 */
	showBounds(boxes: ScreenRect[]): void {
		if (boxes.length > 0) {
			this.place();
		}
		// one path for all of them: a frame of a running game redraws it
		let path = "";
		for (const box of boxes) {
			path += `M${String(box.x)} ${String(box.y)}h${String(box.width)}v${String(box.height)}h${String(-box.width)}z`;
		}
		this.boundsPath.setAttribute("d", path);
		this.bounds.dataset.count = String(boxes.length);
	}

	/**
	 * Draw the collision shapes of the selection, or none.
	 * @param lines - the lines of its shapes, in renderer pixels
	 */
	showShapes(lines: ScreenLine[]): void {
		this.draw(this.shapesPath, lines);
	}

	/**
	 * Draw the collision shapes of every body, or none.
	 * @param lines - their lines, in renderer pixels
	 */
	showAllShapes(lines: ScreenLine[]): void {
		this.draw(this.allShapesPath, lines);
	}

	/**
	 * Draw the velocity of every moving body, or none.
	 * @param lines - the arrows, in renderer pixels
	 */
	showVelocities(lines: ScreenLine[]): void {
		this.draw(this.velocityPath, lines);
	}

	// a group holding one path, for a set of lines drawn in one go
	private layer(className: string): SVGPathElement {
		const group = document.createElementNS(SVG, "g");
		group.classList.add(className);
		const path = document.createElementNS(SVG, "path");
		group.append(path);
		return path;
	}

	private parentOf(path: SVGPathElement): SVGGElement {
		return path.parentNode as SVGGElement;
	}

	// One path for all the lines: a frame of a running game redraws it.
	private draw(path: SVGPathElement, lines: ScreenLine[]): void {
		if (lines.length > 0) {
			this.place();
		}
		let d = "";
		for (const line of lines) {
			line.points.forEach((point, index) => {
				d += `${index === 0 ? "M" : "L"}${String(Math.round(point.x * 10) / 10)} ${String(Math.round(point.y * 10) / 10)}`;
			});
			if (line.closed) {
				d += "z";
			}
		}
		path.setAttribute("d", d);
		(path.parentNode as SVGGElement).dataset.count = String(lines.length);
	}

	/**
	 * Draw the game's own camera in a 3D view, or nothing.
	 * @param frustum - where it stands and the corners it sees; `null` hides it
	 */
	showGameCamera(frustum: ScreenFrustum | null): void {
		if (frustum === null) {
			this.gameCamera.replaceChildren();
			return;
		}
		this.place();
		const edges = frustum.corners.map((corner) => {
			const line = document.createElementNS(SVG, "line");
			line.setAttribute("x1", String(frustum.apex.x));
			line.setAttribute("y1", String(frustum.apex.y));
			line.setAttribute("x2", String(corner.x));
			line.setAttribute("y2", String(corner.y));
			return line;
		});
		const dot = document.createElementNS(SVG, "circle");
		dot.setAttribute("cx", String(frustum.apex.x));
		dot.setAttribute("cy", String(frustum.apex.y));
		dot.setAttribute("r", "4");
		const title = document.createElementNS(SVG, "title");
		title.textContent = "The game's camera";
		dot.append(title);
		this.gameCamera.replaceChildren(
			...edges,
			this.polygon(frustum.corners),
			dot,
		);
	}

	private polygon(points: ScreenPoint[]): SVGPolygonElement {
		const polygon = document.createElementNS(SVG, "polygon");
		polygon.setAttribute(
			"points",
			points.map((point) => `${String(point.x)},${String(point.y)}`).join(" "),
		);
		return polygon;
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
		// the lines are drawn in the renderer's pixels, and stretched over it
		const { width, height } = this.space.size();
		this.lines.setAttribute(
			"viewBox",
			`0 0 ${String(Math.max(width, 1))} ${String(Math.max(height, 1))}`,
		);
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
