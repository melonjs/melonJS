import type { Axis, Orientation } from "../../geometry/orientation.ts";
import { el } from "../widgets/dom.ts";

/** what the gizmo asks for */
export interface AxisGizmoActions {
	/** look at the scene from one end of an axis */
	onAxis: (axis: Axis, positive: boolean) => void;
	/** a drag on the gizmo, in CSS pixels: turn the view */
	onDrag: (dx: number, dy: number) => void;
}

const SVG = "http://www.w3.org/2000/svg";
/** the gizmo's size, the length of an axis and the radius of its end */
const SIZE = 92;
const REACH = 32;
const BUBBLE = 9;
/** how far a press may move and still be a click */
const CLICK_SLOP = 3;
const COLORS: Record<Axis, string> = {
	x: "#f0506e",
	y: "#7fc241",
	z: "#4c8dff",
};
const AXES: Axis[] = ["x", "y", "z"];

function svg<K extends keyof SVGElementTagNameMap>(
	tag: K,
	attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
	const node = document.createElementNS(SVG, tag);
	for (const [name, value] of Object.entries(attributes)) {
		node.setAttribute(name, String(value));
	}
	return node;
}

/**
 * The orientation gizmo of a 3D view, as editors have in a corner of their
 * viewport: the three world axes, turning with the camera. A click on the
 * end of an axis asks for the view from that side, and a drag turns the
 * view. It holds no camera: it draws the orientation it is given and
 * reports what is done to it.
 */
export class AxisGizmo {
	readonly element: HTMLElement;
	private readonly actions: AxisGizmoActions;
	private readonly drawing: SVGSVGElement;
	/** the press being followed, and whether it has become a drag */
	private pointerId: number | null = null;
	private lastX = 0;
	private lastY = 0;
	private moved = 0;
	private pressed: { axis: Axis; positive: boolean } | null = null;

	/** @param actions - what a click and a drag do */
	constructor(actions: AxisGizmoActions) {
		this.actions = actions;
		this.element = el("div", "mji-gizmo");
		this.element.title =
			"Click the end of an axis to look from that side; drag to turn the view";
		this.element.hidden = true;
		this.drawing = svg("svg", {
			width: SIZE,
			height: SIZE,
			viewBox: `${String(-SIZE / 2)} ${String(-SIZE / 2)} ${String(SIZE)} ${String(SIZE)}`,
		});
		this.element.append(this.drawing);
		this.element.addEventListener("pointerdown", this.onDown);
		this.element.addEventListener("pointermove", this.onMove);
		this.element.addEventListener("pointerup", this.onUp);
		this.element.addEventListener("pointercancel", this.onCancel);
	}

	/**
	 * Draw an orientation, or hide the gizmo for a view that has none (2D).
	 * @param orientation - where the world's axes point in the view
	 */
	update(orientation: Orientation | null): void {
		this.element.hidden = orientation === null;
		if (orientation === null) {
			return;
		}
		// both ends of each axis, the furthest drawn first
		const ends = AXES.flatMap((axis) => {
			const direction = orientation[axis];
			return [
				{ axis, positive: true, ...direction },
				{
					axis,
					positive: false,
					x: -direction.x,
					y: -direction.y,
					depth: -direction.depth,
				},
			];
		}).sort((a, b) => b.depth - a.depth);

		const nodes: SVGElement[] = [];
		for (const end of ends) {
			const color = COLORS[end.axis];
			const x = end.x * REACH;
			const y = end.y * REACH;
			// what points away from the viewer is dimmed
			const opacity = end.depth > 0 ? 0.55 : 1;
			const group = svg("g", { opacity });
			group.dataset.axis = end.axis;
			group.dataset.positive = String(end.positive);
			group.classList.add("mji-gizmo-end");
			if (end.positive) {
				group.append(
					svg("line", {
						x1: 0,
						y1: 0,
						x2: x,
						y2: y,
						stroke: color,
						"stroke-width": 2.5,
						"stroke-linecap": "round",
					}),
					svg("circle", { cx: x, cy: y, r: BUBBLE, fill: color }),
				);
				const letter = svg("text", {
					x,
					y: y + 0.5,
					"text-anchor": "middle",
					"dominant-baseline": "central",
					"font-size": 10,
					"font-weight": 700,
					fill: "#14171c",
				});
				letter.textContent = end.axis.toUpperCase();
				group.append(letter);
			} else {
				group.append(
					svg("circle", {
						cx: x,
						cy: y,
						r: BUBBLE - 2,
						fill: color,
						"fill-opacity": 0.25,
						stroke: color,
						"stroke-width": 1.5,
					}),
				);
			}
			nodes.push(group);
		}
		this.drawing.replaceChildren(...nodes);
	}

	private readonly onDown = (event: PointerEvent): void => {
		if (this.pointerId !== null) {
			return;
		}
		this.pointerId = event.pointerId;
		this.lastX = event.clientX;
		this.lastY = event.clientY;
		this.moved = 0;
		const end =
			event.target instanceof Element
				? event.target.closest<SVGElement>(".mji-gizmo-end")
				: null;
		const axis = end?.dataset.axis;
		this.pressed =
			axis === "x" || axis === "y" || axis === "z"
				? { axis, positive: end?.dataset.positive === "true" }
				: null;
		try {
			// the drag goes on when the pointer leaves the gizmo
			this.element.setPointerCapture(event.pointerId);
		} catch {
			// not a pointer the browser can capture: the drag ends at the edge
		}
		event.preventDefault();
	};

	private readonly onMove = (event: PointerEvent): void => {
		if (event.pointerId !== this.pointerId) {
			return;
		}
		const dx = event.clientX - this.lastX;
		const dy = event.clientY - this.lastY;
		this.moved += Math.hypot(dx, dy);
		if (this.moved < CLICK_SLOP) {
			return;
		}
		this.lastX = event.clientX;
		this.lastY = event.clientY;
		this.actions.onDrag(dx, dy);
	};

	private readonly onUp = (event: PointerEvent): void => {
		if (event.pointerId !== this.pointerId) {
			return;
		}
		this.pointerId = null;
		if (this.moved < CLICK_SLOP && this.pressed !== null) {
			this.actions.onAxis(this.pressed.axis, this.pressed.positive);
		}
		this.pressed = null;
	};

	private readonly onCancel = (event: PointerEvent): void => {
		if (event.pointerId === this.pointerId) {
			this.pointerId = null;
			this.pressed = null;
		}
	};
}
