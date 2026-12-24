import { convexPieces } from "../../geometries/convexpieces.ts";
import { type Ellipse, ellipsePool } from "../../geometries/ellipse.ts";
import { type Line, linePool } from "../../geometries/line.ts";
import {
	type Polygon,
	type PolygonVertices,
	polygonPool,
} from "../../geometries/polygon.ts";
import { roundedRectanglePool } from "../../geometries/roundrect.ts";
import { degToRad } from "../../math/math.ts";
import { Matrix2d } from "../../math/matrix2d.ts";
import { type Vector2d, vector2dPool } from "../../math/vector2d.ts";

/**
 * A shape drawn on a tile in Tiled's collision editor, as the tileset gives
 * it: an object, placed from the top left of the tile's image.
 * @ignore
 */
export interface DrawnShape {
	// numbers, or how an XML map writes them
	x?: number | string;
	y?: number | string;
	width?: number | string;
	height?: number | string;
	/** in degrees, clockwise, about its position */
	rotation?: number | string;
	ellipse?: unknown;
	capsule?: unknown;
	point?: unknown;
	polygon?: { x: number; y: number }[];
	polyline?: { x: number; y: number }[];
}

/** what a body collides with */
type TileShape = Polygon | Ellipse | Line;

/** as many points as an ellipse takes to collide as a polygon */
const ELLIPSE_POINTS = 16;

/**
 * The collision shapes of a tile object, from those drawn on its tile.
 * @param drawn - the shapes, as drawn on the tile
 * @param placed - what takes a point of the tile's image to where the object
 * draws it, from the object's top left: turned, stretched and flipped with it
 * @returns the shapes that have a size: none when nothing drawn can collide
 * @ignore
 */
export function tileShapes(
	drawn: readonly DrawnShape[],
	placed: Matrix2d,
): TileShape[] {
	return drawn.flatMap((shape): TileShape[] => {
		// a point marks a place: nothing collides with it
		if (shape.point !== undefined) {
			return [];
		}
		const transform = new Matrix2d()
			.copy(placed)
			.translate(Number(shape.x ?? 0), Number(shape.y ?? 0))
			.rotate(degToRad(Number(shape.rotation ?? 0)));
		const place = ({ x, y }: { x: number; y: number }): Vector2d => {
			return transform.apply(vector2dPool.get(x, y));
		};

		if (shape.polyline !== undefined) {
			const points = shape.polyline;
			return points.slice(1).map((end, i) => {
				return linePool.get(0, 0, [place(points[i]), place(end)]);
			});
		}
		if (shape.polygon !== undefined) {
			const polygon = polygonPool.get(
				0,
				0,
				shape.polygon.map(place) as PolygonVertices,
			);
			// collision is only tested between convex shapes
			return polygon.isConvex() === false ? convexPieces(polygon) : [polygon];
		}

		const width = Number(shape.width ?? 0);
		const height = Number(shape.height ?? 0);
		if (!(width > 0 && height > 0)) {
			return [];
		}
		if (shape.ellipse !== undefined) {
			return [placeEllipse(width / 2, height / 2, place)];
		}
		if (shape.capsule !== undefined) {
			const radius = Math.min(width, height) / 2;
			const capsule = roundedRectanglePool.get(0, 0, width, height, radius);
			const polygon = polygonPool.get(
				0,
				0,
				capsule.points.map(place) as PolygonVertices,
			);
			roundedRectanglePool.release(capsule);
			return [polygon];
		}
		return [
			polygonPool.get(0, 0, [
				place({ x: 0, y: 0 }),
				place({ x: width, y: 0 }),
				place({ x: width, y: height }),
				place({ x: 0, y: height }),
			]),
		];
	});
}

/**
 * An ellipse drawn on a tile, where its object puts it.
 * @param rx - half its width, as drawn
 * @param ry - half its height, as drawn
 * @param place - takes one of its points to where the object draws it
 * @returns an ellipse, or a polygon around one that leans, which an `Ellipse`
 * cannot do
 */
function placeEllipse(
	rx: number,
	ry: number,
	place: (point: { x: number; y: number }) => Vector2d,
): Ellipse | Polygon {
	const centre = place({ x: rx, y: ry });
	// half its width and half its height, as they are now
	const across = place({ x: 2 * rx, y: ry }).sub(centre);
	const down = place({ x: rx, y: 2 * ry }).sub(centre);
	const [long, short] = [across.length(), down.length()];
	// what rounding leaves of a 0
	const nothing = 1e-6 * (long + short);

	const square = Math.abs(across.dot(down)) <= nothing * (long + short);
	if (square && Math.abs(long - short) <= nothing) {
		return ellipsePool.get(centre.x, centre.y, 2 * long, 2 * long);
	}
	const upright = Math.abs(across.y) <= nothing && Math.abs(down.x) <= nothing;
	const onItsSide =
		Math.abs(across.x) <= nothing && Math.abs(down.y) <= nothing;
	if (upright || onItsSide) {
		return ellipsePool.get(
			centre.x,
			centre.y,
			2 * (upright ? long : short),
			2 * (upright ? short : long),
		);
	}
	const points: Vector2d[] = [];
	for (let i = 0; i < ELLIPSE_POINTS; i++) {
		const angle = (i * 2 * Math.PI) / ELLIPSE_POINTS;
		const cos = Math.cos(angle);
		const sin = Math.sin(angle);
		points.push(
			vector2dPool.get(
				centre.x + across.x * cos + down.x * sin,
				centre.y + across.y * cos + down.y * sin,
			),
		);
	}
	return polygonPool.get(0, 0, points as PolygonVertices);
}
