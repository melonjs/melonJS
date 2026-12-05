/**
 * melonJS — 3D Platformer: two opposite actions, read as one axis.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { input } from "melonjs";

/**
 * How far a pair of opposite actions is pushed.
 * @param negative - the action that pushes it back: "left", "down"
 * @param positive - the action that pushes it on: "right", "up"
 * @returns -1, 0 (neither, or both), or 1
 */
export const axis = (negative: string, positive: string) => {
	return (
		(input.isKeyPressed(positive) ? 1 : 0) -
		(input.isKeyPressed(negative) ? 1 : 0)
	);
};
