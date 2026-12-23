import { Vector3d } from "../math/vector3d.ts";
import { BakedLine, type CurveSettings } from "./bakedline.ts";

const scratch: [number, number, number] = [0, 0, 0];

/**
 * A path through points of a 3D world, measured along its length: a race
 * track's middle line, a camera's rail, the way a guard patrols.
 *
 * Every place on it is an **offset**, how far it is from the start in world
 * units, so something moved along by `speed * dt` goes at that speed whatever
 * the points' spacing. See {@link Curve2d} for the same in two dimensions.
 * @category Geometry
 * @since 20.24.0
 * @example
 * const road = new Curve3d(
 *     [new Vector3d(0, 0, 0), new Vector3d(400, 0, 300), new Vector3d(0, 0, 600)],
 *     { closed: true, smooth: true },
 * );
 * // drive along it, facing the way it goes
 * offset += speed * dt / 1000;
 * const place = road.sample(offset);
 * const ahead = road.sampleDirection(offset);
 * car.pos.set(place.x, place.y, place.z);
 * car.yaw = Math.atan2(ahead.x, ahead.z);
 * @example
 * // how far round the track a car driven by the player is, from 0 to 1
 * const { x, y } = car.pos;
 * const lap = road.getClosestOffset({ x, y, z: car.depth }) / road.getLength();
 */
export class Curve3d {
	private readonly line: BakedLine;

	/**
	 * @param points - the points it goes through, at least 2 different ones. They are read once: a change to them afterwards does not move the curve
	 * @param settings - whether it is closed, and whether it is smooth
	 */
	constructor(
		points: Iterable<{ x: number; y: number; z: number }>,
		settings: CurveSettings = {},
	) {
		this.line = new BakedLine(
			Array.from(points, ({ x, y, z }) => {
				return [x, y, z];
			}),
			settings,
		);
	}

	/** Whether the last point leads back to the first. */
	get closed(): boolean {
		return this.line.closed;
	}

	/**
	 * How long it is, in world units, the way back to the start included when
	 * it is closed.
	 * @returns the length
	 */
	getLength(): number {
		return this.line.length;
	}

	/**
	 * The place at an offset, on the curve or beside it.
	 * @param offset - how far from the start, in world units. Past an end a closed curve goes round, and an open one stays at that end
	 * @param aside - how far to its right, level with the ground: as seen by who goes along it, in world units; below 0, to its left. A stretch that goes straight up or down has no side: it is the middle there.
	 * @param out - the vector to write into; a new one when omitted
	 * @returns `out`
	 * @example
	 * // a car that keeps to the right-hand lane
	 * road.sample(offset, 40, place);
	 */
	sample(offset: number, aside = 0, out = new Vector3d()): Vector3d {
		const [x, y, z] = this.line.sample(offset, scratch);
		out.set(x, y, z);
		if (aside !== 0) {
			const right = this.rightAt(offset);
			out.x += right.x * aside;
			out.z += right.z * aside;
		}
		return out;
	}

	/**
	 * Which way the curve goes at an offset.
	 * @param offset - how far from the start, as for {@link Curve3d#sample}
	 * @param out - the vector to write into; a new one when omitted
	 * @returns `out`, one unit long
	 */
	sampleDirection(offset: number, out = new Vector3d()): Vector3d {
		const [x, y, z] = this.line.direction(offset, scratch);
		return out.set(x, y, z);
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
	 * @param point.z - its z
	 * @param near - the offset to look around; the whole curve when omitted
	 * @param reach - how far from `near` to look, in world units, either way; as far as the curve goes when omitted
	 * @returns how far from the start, in world units
	 * @example
	 * // in update(): how far round the track a car has come, laps included
	 * const { x, y } = this.pos;
	 * const here = { x, y, z: this.depth };
	 * this.progress = road.getClosestOffset(here, this.progress, 100);
	 * const lap = Math.floor(this.progress / road.getLength()) + 1;
	 */
	getClosestOffset(
		{ x, y, z }: { x: number; y: number; z: number },
		near?: number,
		reach?: number,
	): number {
		return this.line.closest(x, y, z, near, reach);
	}

	/**
	 * How far a point is to the side of the curve.
	 * @param point - a point of the world
	 * @param point.x - its x
	 * @param point.y - its y
	 * @param point.z - its z
	 * @param offset - where on the curve to measure from; the place nearest the point when omitted
	 * @returns in world units: above 0 to its right, level with the ground: as seen by who goes along it, below 0 to its left. The height does not count
	 * @example
	 * // off the road?
	 * const lost = Math.abs(road.getAside({ x, y, z: car.depth })) > ROAD_WIDTH / 2;
	 */
	getAside(
		point: { x: number; y: number; z: number },
		offset = this.getClosestOffset(point),
	): number {
		const right = this.rightAt(offset);
		const [x, , z] = this.line.sample(offset, scratch);
		return (point.x - x) * right.x + (point.z - z) * right.z;
	}

	// One unit to the right, level with the ground.
	private rightAt(offset: number) {
		const [x, , z] = this.line.direction(offset, scratch);
		const length = Math.hypot(x, z) || 1;
		return { x: z / length, z: -x / length };
	}
}
