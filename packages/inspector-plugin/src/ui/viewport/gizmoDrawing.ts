import type { Sun } from "../../geometry/lightGizmos.ts";
import type { Axis, Orientation } from "../../geometry/orientation.ts";
import { lightGlyph, svg } from "./lightGlyph.ts";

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
/** a sun's icon, smaller than a light's in the scene: its ring stays inside */
const SUN_SCALE = 0.87;
/** how far toward the middle a sun's ray reaches */
const SUN_INWARD = 0.3;

// A directional light where it shines from, its ray going toward the
// middle as its light does, with a ring when it is the selection.
function sunNode(sun: Sun, x: number, y: number): SVGGElement {
	const ray = svg("line", {
		x1: x,
		y1: y,
		x2: x * SUN_INWARD,
		y2: y * SUN_INWARD,
		stroke: sun.color,
		"stroke-dasharray": "3 2",
	});
	ray.classList.add("mji-gizmo-sun-ray");
	const node = lightGlyph(x, y, {
		color: sun.color,
		title: `${sun.name}: its light comes from here`,
		selected: sun.selected,
		scale: SUN_SCALE,
		under: [ray],
	});
	node.classList.add("mji-gizmo-sun");
	return node;
}

/**
 * Draw the three axes of the world as the view sees them: both ends of
 * each, the furthest first, what points away from the viewer dimmed. Drawn
 * by hand: it turns with every move of the view. A directional light is
 * drawn as a sun where its light comes from, its ray toward the middle.
 * @param drawing - the gizmo's drawing
 * @param orientation - where the world's axes point in the view
 * @param suns - the directional lights
 */
export function drawGizmo(
	drawing: SVGSVGElement,
	orientation: Orientation,
	suns: Sun[] = [],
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

	// where each sun shines from: against its light, in the view
	const sunsAt = suns.map((sun) => {
		const from = (key: "x" | "y" | "depth"): number =>
			-(
				sun.x * orientation.x[key] +
				sun.y * orientation.y[key] +
				sun.z * orientation.z[key]
			);
		return { sun, x: from("x"), y: from("y"), depth: from("depth") };
	});
	const drawn: { depth: number; node: SVGElement }[] = sunsAt.map((at) => {
		const node = sunNode(at.sun, at.x * REACH, at.y * REACH);
		// what is behind is dimmed, as an axis is
		node.setAttribute("opacity", at.depth > 0 ? "0.55" : "1");
		return { depth: at.depth, node };
	});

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
				fill: "#141414",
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
		drawn.push({ depth: end.depth, node: group });
	}
	// the furthest first
	drawn.sort((a, b) => b.depth - a.depth);
	drawing.replaceChildren(...drawn.map((item) => item.node));
}
