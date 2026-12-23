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
	 * The place at an offset.
	 * @param offset - how far from the start, in pixels. Past an end a closed curve goes round, and an open one stays at that end
	 * @param out - the vector to write into; a new one when omitted
	 * @returns `out`
	 */
	sample(offset: number, out = new Vector2d()): Vector2d {
		const [x, y] = this.line.sample(offset, scratch);
		return out.set(x, y);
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
	 * @param point - a point of the world, on the curve or not
	 * @param point.x - its x
	 * @param point.y - its y
	 * @returns how far from the start, in pixels
	 */
	getClosestOffset({ x, y }: XYPoint): number {
		return this.line.closest(x, y, 0);
	}
}
