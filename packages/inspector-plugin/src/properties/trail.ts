import { type Renderable, Trail, Trail3d } from "melonjs";
import type { InspectorProperty } from "../types.ts";
import { formatSize, formatValue } from "../util/format.ts";
import { asNumber, asObject, read } from "../util/read.ts";
import { field } from "./rows.ts";

/** a point of a trail: where it was laid */
interface TrailPoint {
	x: number;
	y: number;
}

/** how far from a thin ribbon a click still finds it, in pixels */
const REACH = 4;

/**
 * Whether a renderable is a ribbon, 2D or 3D.
 * @param target - the renderable
 */
export function isTrail(target: Renderable): boolean {
	return target instanceof Trail || target instanceof Trail3d;
}

// the points it is drawn through at the moment, the oldest first
function pointsOf(target: Renderable): TrailPoint[] {
	const points = read(target, "_points");
	return Array.isArray(points) ? (points as TrailPoint[]) : [];
}

// "#FF0000FF, #FF880000": from the head to the tail
function colorsOf(target: Renderable): string | undefined {
	const stops = read(asObject(read(target, "_gradient")), "colorStops");
	return Array.isArray(stops)
		? stops.map((stop) => formatValue(read(asObject(stop), "color"))).join(", ")
		: undefined;
}

// the size of the image along the ribbon, or of its part of an atlas
function textureOf(target: Renderable): string | undefined {
	const image = read(target, "_image");
	if (image === undefined) {
		// a Trail3d has none, nor a Trail before melonJS 20.25
		return undefined;
	}
	const frame = asObject(read(target, "_frame"));
	return image === null
		? "none"
		: formatSize(
				asNumber(read(frame, "width")),
				asNumber(read(frame, "height")),
			);
}

/** The rows of the Trail section. */
export const TRAIL: InspectorProperty[] = [
	{
		label: "Points",
		get: (target) =>
			`${String(pointsOf(target).length)} of ${formatValue(read(target, "maxPoints"))}`,
	},
	field("Thickness", "width"),
	{ label: "Colors", get: colorsOf },
	{ label: "Texture", get: textureOf },
	{
		label: "Texture mode",
		get: (target) =>
			asObject(read(target, "_image")) === undefined
				? undefined
				: read(target, "textureMode"),
	},
];

/**
 * Whether a point is on a 2D ribbon, and not only in the box around it: the
 * box of one that turns back on itself is mostly empty.
 * @param trail - the ribbon
 * @param x - the point, in the world, as bounds are measured
 * @param y - as `x`
 */
export function isOnRibbon(trail: Trail, x: number, y: number): boolean {
	if (!trail.currentTransform.isIdentity()) {
		// turned or scaled: its box is close enough
		return true;
	}
	const origin = trail.getAbsolutePosition();
	// its points are in its parent: its own position does not move them
	const px = x - origin.x + trail.pos.x;
	const py = y - origin.y + trail.pos.y;
	const reach = Math.max(trail.width / 2, REACH);
	const points = pointsOf(trail);
	return points.some((to, index) => {
		const from = points[Math.max(0, index - 1)];
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const length = dx * dx + dy * dy;
		const along =
			length === 0
				? 0
				: Math.min(
						1,
						Math.max(0, ((px - from.x) * dx + (py - from.y) * dy) / length),
					);
		return (
			Math.hypot(px - from.x - dx * along, py - from.y - dy * along) <= reach
		);
	});
}
