/**
 * melonJS — 3D Platformer: the way the hero's model faces.
 *
 * A body never turns, so the model is turned by hand to face the way it
 * walks.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type GLTFModel, math, Vector2d } from "melonjs";
import { TURN_GRIP } from "../../constants/hero";
import { AXIS_Y } from "../../constants/world";

// scratch
const asked = new Vector2d();
const before = new Vector2d();

export class Facing {
	// which way the model faces along the ground, as (x, z): toward the
	// camera as it is loaded, down -Z
	private readonly facing = new Vector2d(0, -1);

	/**
	 * Turn the model toward the way it walks, the short way round.
	 * @param model - the hero's model
	 * @param x - the way it is asked to walk, along x
	 * @param z - and along z
	 * @param seconds - the time since the last frame
	 */
	turn(model: GLTFModel, x: number, z: number, seconds: number) {
		// `slerp` swings one direction onto another along the shorter arc,
		// by a share of the way that `math.damp` makes the same at any
		// frame rate
		before.copy(this.facing);
		this.facing.slerp(
			asked.set(x, z).normalize(),
			math.damp(0, 1, TURN_GRIP, seconds),
		);
		// `rotate` is relative, and the body does not turn with the model:
		// the model turns by the angle its facing just swung through, from
		// +Z toward +X as the camera's yaw is measured
		model.rotate(
			Math.atan2(-before.cross(this.facing), before.dot(this.facing)),
			AXIS_Y,
		);
	}
}
