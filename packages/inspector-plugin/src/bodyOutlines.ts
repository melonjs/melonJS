import {
	type Camera2d,
	Camera3d,
	type Container,
	type Renderable,
	Vector2d,
} from "melonjs";
import type { ScreenPoint } from "./screenBounds.ts";

/** how many sides a round shape is drawn with */
const ROUND_SEGMENTS = 28;

/** a collision shape, as far as this reads one: a polygon, or an ellipse */
interface Shape {
	pos?: { x: number; y: number };
	points?: { x: number; y: number }[];
	radiusV?: { x: number; y: number };
}

/** the part of a physics adapter that hands out a body's shapes */
interface ShapeSource {
	getBodyShapes?: (renderable: Renderable) => readonly unknown[];
}

const point = new Vector2d();

/**
 * The collision shapes of a renderable's body, as outlines on the screen:
 * what it collides with, which is rarely what it looks like. They are asked
 * of the physics adapter, so this reads the same under any of them.
 *
 * Under a `Camera3d` there are none: shapes with depth are the debug
 * plugin's to draw.
 * @param target - the renderable
 * @param camera - the camera it is seen through
 * @param world - the root container, which holds the physics adapter
 * @returns one closed outline for each shape, in renderer pixels
 */
export function bodyOutlines(
	target: Renderable,
	camera: Camera2d,
	world: Container,
): ScreenPoint[][] {
	if (camera instanceof Camera3d || target.isFloating) {
		return [];
	}
	const source = (world as unknown as { adapter?: ShapeSource }).adapter;
	if (
		(target as unknown as { body?: unknown }).body === undefined ||
		typeof source?.getBodyShapes !== "function"
	) {
		return [];
	}
	// shapes are given from the renderable's own position
	const origin = target.getAbsolutePosition();
	const originX = origin.x - world.pos.x;
	const originY = origin.y - world.pos.y;
	const toScreen = (x: number, y: number): ScreenPoint => {
		camera.worldToLocal(originX + x, originY + y, point);
		return { x: point.x, y: point.y };
	};
	const outlines: ScreenPoint[][] = [];
	for (const shape of source.getBodyShapes(target) as readonly Shape[]) {
		const x = shape.pos?.x ?? 0;
		const y = shape.pos?.y ?? 0;
		if (shape.radiusV !== undefined) {
			const outline: ScreenPoint[] = [];
			for (let i = 0; i < ROUND_SEGMENTS; i++) {
				const angle = (i / ROUND_SEGMENTS) * Math.PI * 2;
				outline.push(
					toScreen(
						x + Math.cos(angle) * shape.radiusV.x,
						y + Math.sin(angle) * shape.radiusV.y,
					),
				);
			}
			outlines.push(outline);
		} else if (Array.isArray(shape.points) && shape.points.length > 1) {
			outlines.push(shape.points.map((p) => toScreen(x + p.x, y + p.y)));
		}
	}
	return outlines;
}
