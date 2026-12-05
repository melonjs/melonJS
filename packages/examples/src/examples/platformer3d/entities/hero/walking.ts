/**
 * melonJS — 3D Platformer: where the controls ask the hero to walk.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Vector2d, Vector3d } from "melonjs";
import { WALK_SPEED } from "../../constants/hero";
import { axis } from "../../input/axis";

/**
 * The stick, read against the camera: "up" walks away from it, wherever it
 * looks.
 * @param forward - the camera's forward, along the ground
 * @param right - the camera's right, along the ground
 * @param out - receives the velocity asked for along the ground: x, and z
 * as its `y`. Left as it is when nothing is asked
 * @returns whether the hero is asked to walk
 */
export const walkAsked = (
	forward: Vector3d,
	right: Vector3d,
	out: Vector2d,
) => {
	const across = axis("left", "right");
	const away = axis("down", "up");
	if (across === 0 && away === 0) {
		return false;
	}
	// a diagonal is no faster than a straight line
	const speed = WALK_SPEED / Math.hypot(across, away);
	out.set(
		(right.x * across + forward.x * away) * speed,
		(right.z * across + forward.z * away) * speed,
	);
	return true;
};
