/**
 * melonJS — 3D Platformer: the world's units and axes.
 *
 * Render space is Y-DOWN and +Z runs into the screen. The level is laid out
 * in the models' own unit (a small platform is 2 units across), with heights
 * counted UP from the start island: `UNIT` turns a unit into pixels, and
 * `yOf` a height into a world y.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Vector3d } from "melonjs";

/** pixels per model unit */
export const UNIT = 100;

/**
 * The world y of a height.
 * @param up - a height above the start island, in units
 * @returns the world y (up is negative)
 */
export const yOf = (up: number) => {
	return -up * UNIT;
};

/** turning about the vertical axis */
export const AXIS_Y = new Vector3d(0, 1, 0);
/** tilting about the horizontal axis across a ramp */
export const AXIS_X = new Vector3d(1, 0, 0);

/** below this the hero has fallen off the level */
export const FALLEN_Y = yOf(-7);
