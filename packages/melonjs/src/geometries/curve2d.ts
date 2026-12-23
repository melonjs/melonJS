import { Vector2d } from "../math/vector2d.ts";
import type { XYPoint } from "../utils/types.ts";
import { BakedLine, type CurveSettings } from "./bakedline.ts";

const scratch: [number, number, number] = [0, 0, 0];

/**
 * A path through points, measured along its length: a race track's middle
 * line, the way a guard patrols, the wave an enemy flies in. The points can
 * come from anywhere: a polyline drawn in Tiled, a {@link Path2D}'s `points`,
 * or plain `{ x, y }` objects.
 *
 * Every place on it is an **offset**, how far it is from the start in pixels,
 * so something moved along by `speed * dt` goes at that speed whatever the
 * points' spacing. See {@link Curve3d} for the same in three dimensions.
 * @category Geometry
 * @since 20.24.0
 * @example
 * const patrol = new Curve2d(
 *     [{ x: 0, y: 0 }, { x: 200, y: 40 }, { x: 100, y: 160 }],
 *     { closed: true, smooth: true },
 * );
 * // in update(): walk along it, facing the way it goes
 * this.offset += this.speed * dt / 1000;
 * const place = patrol.sample(this.offset);
 * this.pos.set(place.x, place.y);
 * const ahead = patrol.sampleDirection(this.offset);
 * this.flipX(ahead.x < 0);
 */
export class Curve2d {
	private readonly line: BakedLine;

	/**
	 * @param points - the points it goes through, at least 2 different ones. They are read once: a change to them afterwards does not move the curve
	 * @param settings - whether it is closed, and whether it is smooth
	 */
	constructor(points: Iterable<XYPoint>, settings: CurveSettings = {}) {
		this.line = new BakedLine(
			Array.from(points, ({ x, y }) => {
				return [x, y, 0];
			}),
			settings,
		);
	}

	/** Whether the last point leads back to the first. */
	get closed(): boolean {
		return this.line.closed;
	}

	/**
	 * How long it is, in pixels, the way back to the start included when it is
	 * closed.
	 * @returns the length
	 */
	getLength(): number {
		return this.line.length;
	}

	/**
	 * The place at an offset, on the curve or beside it.
	 * @param offset - how far from the start, in pixels. Past an end a closed curve goes round, and an open one stays at that end
	 * @param aside - how far to its right, as seen by who goes along it, in pixels; below 0, to its left.
	 * @param out - the vector to write into; a new one when omitted
	 * @returns `out`
	 * @example
	 * // a car that keeps to the right-hand lane
	 * road.sample(offset, 40, place);
	 */
	sample(offset: number, aside = 0, out = new Vector2d()): Vector2d {
		const [x, y] = this.line.sample(offset, scratch);
		const [dx, dy] = this.line.direction(offset, scratch);
		return out.set(x - dy * aside, y + dx * aside);
	}

	/**
	 * Which way the curve goes at an offset.
	 * @param offset - how far from the start, as for {@link Curve2d#sample}
	 * @param out - the vector to write into; a new one when omitted
	 * @returns `out`, one unit long
	 */
	sampleDirection(offset: number, out = new Vector2d()): Vector2d {
		const [x, y] = this.line.direction(offset, scratch);
		return out.set(x, y);
	}

	/**
	 * The offset of the place on the curve nearest a point.
	 *
	 * Given where the point was a moment ago, it looks only that near: not on a
	 * stretch that crosses this one, or runs beside it. The offset is then
	 * counted on from `near`, so on a closed curve it goes on growing from lap to
	 * lap.
	 * @param point - a point of the world, on the curve or not
	 * @param point.x - its x
	 * @param point.y - its y
	 * @param near - the offset to look around; the whole curve when omitted
	 * @param reach - how far from `near` to look, in pixels, either way; as far as the curve goes when omitted
	 * @returns how far from the start, in pixels
	 * @example
	 * // in update(): how far round the track a car has come, laps included
	 * this.progress = road.getClosestOffset(this.pos, this.progress, 100);
	 * const lap = Math.floor(this.progress / road.getLength()) + 1;
	 */
	getClosestOffset({ x, y }: XYPoint, near?: number, reach?: number): number {
		return this.line.closest(x, y, 0, near, reach);
	}

	/**
	 * How far a point is to the side of the curve.
	 * @param point - a point of the world
	 * @param point.x - its x
	 * @param point.y - its y
	 * @param offset - where on the curve to measure from; the place nearest the point when omitted
	 * @returns in pixels: above 0 to its right, as seen by who goes along it, below 0 to its left
	 * @example
	 * // off the road?
	 * const lost = Math.abs(road.getAside(car.pos)) > ROAD_WIDTH / 2;
	 */
	getAside(point: XYPoint, offset = this.getClosestOffset(point)): number {
		const [x, y] = this.line.sample(offset, scratch);
		const [dx, dy] = this.line.direction(offset, scratch);
		return (point.y - y) * dx - (point.x - x) * dy;
	}
}
