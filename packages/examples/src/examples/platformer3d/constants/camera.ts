/**
 * melonJS — 3D Platformer: how the camera follows.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */

/** looking down on the hero from behind, from this far */
export const CAMERA_PITCH = -0.42;
export const CAMERA_DISTANCE = 880;
/** the point it looks at is this far above the hero's feet */
export const CAMERA_LIFT = 90;

/** how fast it turns when asked to (Q / E, the right stick), in rad/s */
export const CAMERA_TURN = 1.9;
/** how fast it swings behind a hero walking across the view, in rad/s */
export const CAMERA_STEER = 0.75;

/** how fast it catches up: its turn, the hero along the ground, and in height */
export const CAMERA_TURN_GRIP = 7;
export const CAMERA_FOLLOW_GRIP = 9;
export const CAMERA_HEIGHT_GRIP = 4;
