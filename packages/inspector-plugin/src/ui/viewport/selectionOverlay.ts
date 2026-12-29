import type { Renderable } from "melonjs";
import type { CanvasSpace } from "../../geometry/canvasSpace.ts";
import type { LightIcon } from "../../geometry/lightGizmos.ts";
import type { ScreenLine } from "../../geometry/sceneOverlays.ts";
import type {
	ScreenFrustum,
	ScreenPoint,
	ScreenRect,
} from "../../geometry/screenBounds.ts";
import { lightGlyph, svg } from "./lightGlyph.ts";

const SVG = "http://www.w3.org/2000/svg";

/** the elements the overlay draws into */
interface OverlayParts {
	/** covers the canvas exactly, and clips the outline to it */
	element: HTMLElement;
	outline: HTMLElement;
	label: HTMLElement;
	frame: HTMLElement;
	/** lines in the game's own pixels: collision shapes, the game's camera */
	lines: SVGSVGElement;
	bounds: SVGGElement;
	boundsPath: SVGPathElement;
	allShapesPath: SVGPathElement;
	velocityPath: SVGPathElement;
	shapesPath: SVGPathElement;
	gameCamera: SVGGElement;
	/** how far the selected light reaches */
	lightReachPath: SVGPathElement;
	/** an icon where each light stands */
	lights: SVGGElement;
}

/**
 * What the inspector draws over the game: the outline around the selected
 * renderable, its collision shapes, and the game's own view (a frame in 2D,
 * a camera in 3D), drawn by the page over
 * the canvas rather than by the renderer: nothing is added to the game's frame,
 * and it looks the same on Canvas, WebGL and WebGPU.
 *
 * It draws by hand, a frame at a time, into the elements a component laid
 * out for it (see `ViewportOverlay`): until it is given them, and after
 * they are taken away, drawing does nothing. It is told what to draw at
 * every frame, and writes only what is not already there: a page that is
 * written to is laid out and painted again.
 */
export class SelectionOverlay {
	private readonly space: CanvasSpace;
	/** what is drawn into, while it is on the page */
	private parts: OverlayParts | null = null;
	/** what each part shows, as a text */
	private readonly drawn = new Map<string, string>();

	/** @param space - the canvas the outline is drawn over */
	constructor(space: CanvasSpace) {
		this.space = space;
	}

	/**
	 * Take the elements to draw into, or let go of them.
	 * @param element - the layer over the canvas, as `ViewportOverlay` lays
	 * it out; `null` once it is off the page
	 */
	attach(element: HTMLElement | null): void {
		this.drawn.clear();
		if (element === null) {
			this.parts = null;
			return;
		}
		// each part is where `ViewportOverlay` put it
		const find = (selector: string): Element => {
			const found = element.querySelector(selector);
			if (found === null) {
				throw new Error(`the overlay has no ${selector}`);
			}
			return found;
		};
		this.parts = {
			element,
			outline: find(".mji-outline") as HTMLElement,
			label: find(".mji-outline-label") as HTMLElement,
			frame: find(".mji-gameframe") as HTMLElement,
			lines: find(".mji-lines") as SVGSVGElement,
			bounds: find(".mji-bounds") as SVGGElement,
			boundsPath: find(".mji-bounds path") as SVGPathElement,
			allShapesPath: find(".mji-allshapes path") as SVGPathElement,
			velocityPath: find(".mji-velocity path") as SVGPathElement,
			shapesPath: find(".mji-shapes path") as SVGPathElement,
			gameCamera: find(".mji-gamecamera") as SVGGElement,
			lightReachPath: find(".mji-lightreach path") as SVGPathElement,
			lights: find(".mji-lights") as SVGGElement,
		};
	}

	// Whether a part is to show something else than it does. It is taken as
	// shown from there on.
	private changes(part: string, shown: string): boolean {
		if (this.drawn.get(part) === shown) {
			return false;
		}
		this.drawn.set(part, shown);
		return true;
	}

	/**
	 * Draw the bounding box of everything on screen, or none.
	 * @param boxes - the boxes, in renderer pixels
	 */
	showBounds(boxes: ScreenRect[]): void {
		const parts = this.parts;
		if (parts === null) {
			return;
		}
		if (boxes.length > 0) {
			this.place();
		}
		// one path for all of them: a frame of a running game redraws it
		let path = "";
		for (const box of boxes) {
			path += `M${String(box.x)} ${String(box.y)}h${String(box.width)}v${String(box.height)}h${String(-box.width)}z`;
		}
		this.write("bounds", parts.boundsPath, path, boxes.length);
	}

	/**
	 * Draw the collision shapes of the selection, or none.
	 * @param lines - the lines of its shapes, in renderer pixels
	 */
	showShapes(lines: ScreenLine[]): void {
		this.draw("shapes", this.parts?.shapesPath, lines);
	}

	/**
	 * Draw the collision shapes of every body, or none.
	 * @param lines - their lines, in renderer pixels
	 */
	showAllShapes(lines: ScreenLine[]): void {
		this.draw("allShapes", this.parts?.allShapesPath, lines);
	}

	/**
	 * Draw the velocity of every moving body, or none.
	 * @param lines - the arrows, in renderer pixels
	 */
	showVelocities(lines: ScreenLine[]): void {
		this.draw("velocity", this.parts?.velocityPath, lines);
	}

	/**
	 * Draw how far the selected light reaches, or nothing.
	 * @param lines - its sphere, cone or radius, in renderer pixels
	 */
	showLightReach(lines: ScreenLine[]): void {
		this.draw("lightReach", this.parts?.lightReachPath, lines);
	}

	/**
	 * Draw an icon where each light stands, in its colour, or none: a disc
	 * and its rays, a spot's with a tick where it shines, and a ring around
	 * the selected one's. They keep their size on the screen whatever the
	 * size of the canvas.
	 * @param icons - the icons, in renderer pixels
	 * @param selected - what is selected
	 */
	showLights(icons: LightIcon[], selected: Renderable | null): void {
		const group = this.parts?.lights;
		if (group === undefined) {
			return;
		}
		// renderer pixels per screen pixel
		const k = icons.length > 0 ? 1 / Math.max(this.place().x, 0.01) : 1;
		const shown = icons.map((icon) => [
			icon.at,
			icon.aim,
			icon.color,
			icon.light.name,
			icon.light === selected,
		]);
		if (!this.changes("lights", JSON.stringify([k, shown]))) {
			return;
		}
		group.dataset.count = String(icons.length);
		group.replaceChildren(
			...icons.map((icon) => this.lightIcon(icon, icon.light === selected, k)),
		);
	}

	private lightIcon(
		icon: LightIcon,
		selected: boolean,
		k: number,
	): SVGGElement {
		const { x, y } = icon.at;
		const under: SVGElement[] = [];
		if (icon.aim !== null) {
			const aim = svg("line", {
				x1: x,
				y1: y,
				x2: x + (icon.aim.x - x) * k,
				y2: y + (icon.aim.y - y) * k,
				stroke: icon.color,
			});
			aim.classList.add("mji-light-aim");
			under.push(aim);
		}
		return lightGlyph(x, y, {
			color: icon.color,
			title: icon.light.name || "Light",
			selected,
			scale: k,
			under,
		});
	}

	// One path for all the lines: a frame of a running game redraws it.
	private draw(
		part: string,
		path: SVGPathElement | undefined,
		lines: ScreenLine[],
	): void {
		if (path === undefined) {
			return;
		}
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
		this.write(part, path, d, lines.length);
	}

	private write(
		part: string,
		path: SVGPathElement,
		d: string,
		count: number,
	): void {
		if (this.changes(part, d)) {
			path.setAttribute("d", d);
			(path.parentNode as SVGGElement).dataset.count = String(count);
		}
	}

	/**
	 * Draw the game's own camera in a 3D view, or nothing.
	 * @param frustum - where it stands and the corners it sees; `null` hides it
	 */
	showGameCamera(frustum: ScreenFrustum | null): void {
		const gameCamera = this.parts?.gameCamera;
		if (gameCamera === undefined) {
			return;
		}
		if (frustum !== null) {
			this.place();
		}
		if (!this.changes("gameCamera", JSON.stringify(frustum))) {
			return;
		}
		if (frustum === null) {
			gameCamera.replaceChildren();
			return;
		}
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
		gameCamera.replaceChildren(...edges, this.polygon(frustum.corners), dot);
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
		const parts = this.parts;
		if (parts === null) {
			return;
		}
		this.lay("frame", parts.frame, rect, 0);
	}

	// Lay a frame over a rectangle of the game's screen, or hide it.
	private lay(
		part: string,
		element: HTMLElement,
		rect: ScreenRect | null,
		smallest: number,
	): void {
		if (this.changes(`${part} hidden`, String(rect === null))) {
			element.hidden = rect === null;
		}
		if (rect === null) {
			return;
		}
		const scale = this.place();
		// It is moved by a transform, which paints nothing again: the page
		// around it would be, at every frame of a game where the selection
		// moves. On a whole pixel of the screen, or its lines would be blurred.
		const ratio = globalThis.devicePixelRatio;
		const snap = (at: number): string =>
			`${String(Math.round(at * ratio) / ratio)}px`;
		const at = `translate(${snap(rect.x * scale.x)}, ${snap(rect.y * scale.y)})`;
		if (this.changes(`${part} at`, at)) {
			element.style.transform = at;
		}
		const width = `${String(Math.max(rect.width * scale.x, smallest))}px`;
		const height = `${String(Math.max(rect.height * scale.y, smallest))}px`;
		if (this.changes(`${part} size`, `${width} ${height}`)) {
			element.style.width = width;
			element.style.height = height;
		}
	}

	// lay the clipping layer over the canvas, where it is now
	private place(): { x: number; y: number } {
		const canvas = this.space.rect();
		const parts = this.parts;
		if (parts === null) {
			return this.space.scale(canvas);
		}
		const { left, top, width, height } = canvas;
		if (this.changes("place", [left, top, width, height].join(" "))) {
			const viewport = parts.element.style;
			viewport.left = `${String(left)}px`;
			viewport.top = `${String(top)}px`;
			viewport.width = `${String(width)}px`;
			viewport.height = `${String(height)}px`;
		}
		// the lines are drawn in the renderer's pixels, and stretched over it
		const size = this.space.size();
		const viewBox = `0 0 ${String(Math.max(size.width, 1))} ${String(Math.max(size.height, 1))}`;
		if (this.changes("viewBox", viewBox)) {
			parts.lines.setAttribute("viewBox", viewBox);
		}
		return this.space.scale(canvas);
	}

	/**
	 * Outline a rectangle of the game's screen, or nothing.
	 * @param rect - the rectangle, in renderer pixels; `null` hides the outline
	 * @param label - the name written over it
	 */
	show(rect: ScreenRect | null, label = ""): void {
		const parts = this.parts;
		if (parts === null) {
			return;
		}
		if (rect !== null && this.changes("label", label)) {
			parts.label.textContent = label;
		}
		this.lay("outline", parts.outline, rect, 1);
	}
}
