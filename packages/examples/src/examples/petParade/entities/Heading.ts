/**
 * melonJS — Pet Parade: the way a model faces, round the vertical axis.
 *
 * A model is turned with `rotate(angle, UP)`, which adds to the turn it has.
 * A `Heading` remembers the total, so that turning to face a direction is
 * the difference between the two, taken the shortest way round and eased
 * with `math.damp`, the same at any frame rate.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { math, type Renderable, Vector3d } from "melonjs";

/** the vertical axis, which every turn is about */
export const UP = new Vector3d(0, 1, 0);

export class Heading {
	/**
	 * @param model - the model to turn
	 * @param angle - the way it faces as loaded: 0 is along +z, the way
	 * "forward" walks; PI is toward the camera
	 */
	constructor(
		private readonly model: Renderable,
		private angle = 0,
	) {}

	/**
	 * Turn by an angle.
	 * @param angle - in radians, toward +x
	 */
	turn(angle: number) {
		this.angle += angle;
		this.model.rotate(angle, UP);
	}

	/**
	 * Turn a step toward a direction on the ground.
	 * @param x - the direction's x
	 * @param z - the direction's z
	 * @param rate - how fast it turns: higher is snappier
	 * @param seconds - the time since the last frame
	 */
	face(x: number, z: number, rate: number, seconds: number) {
		// the difference, the shortest way round: between -PI and PI
		const wanted = Math.atan2(x, z) - this.angle;
		const shortest = Math.atan2(Math.sin(wanted), Math.cos(wanted));
		const eased = math.damp(0, shortest, rate, seconds);
		this.turn(eased);
	}
}
