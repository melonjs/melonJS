import type { Axis, Orientation } from "../../geometry/orientation.ts";

const SVG = "http://www.w3.org/2000/svg";
/** the gizmo's size, the length of an axis and the radius of its end */
export const GIZMO_SIZE = 92;
const REACH = 32;
const BUBBLE = 9;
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
 * Draw the three axes of the world as the view sees them: both ends of
 * each, the furthest first, what points away from the viewer dimmed. Drawn
 * by hand: it turns with every move of the view.
 * @param drawing - the gizmo's drawing
 * @param orientation - where the world's axes point in the view
 */
export function drawGizmo(
	drawing: SVGSVGElement,
	orientation: Orientation,
): void {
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
	drawing.replaceChildren(...nodes);
}
