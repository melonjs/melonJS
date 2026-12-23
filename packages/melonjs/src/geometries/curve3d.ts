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
 * const lap = road.getClosestOffset(car.pos) / road.getLength();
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
	 * The place at an offset.
	 * @param offset - how far from the start, in world units. Past an end a closed curve goes round, and an open one stays at that end
	 * @param out - the vector to write into; a new one when omitted
	 * @returns `out`
	 */
	sample(offset: number, out = new Vector3d()): Vector3d {
		const [x, y, z] = this.line.sample(offset, scratch);
		return out.set(x, y, z);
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
	 * @param point - a point of the world, on the curve or not
	 * @param point.x - its x
	 * @param point.y - its y
	 * @param point.z - its z
	 * @returns how far from the start, in world units
	 */
	getClosestOffset({ x, y, z }: { x: number; y: number; z: number }): number {
		return this.line.closest(x, y, z);
	}
}
