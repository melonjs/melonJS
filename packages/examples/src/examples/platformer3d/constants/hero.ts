/**
 * melonJS — 3D Platformer: how the hero moves.
 *
 * Speeds are in pixels per physics step, which is what the built-in physics
 * moves a body by: sixty steps a second.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */

/** the capsule it collides as: its radius, and its height from feet to head */
export const HERO_RADIUS = 28;
export const HERO_HEIGHT = 92;

/** walking speed, in pixels per step */
export const WALK_SPEED = 5.5;
/** how fast it reaches that speed, on the ground and in the air */
export const GROUND_GRIP = 18;
export const AIR_GRIP = 9;
/** how fast the model turns to face where it walks */
export const TURN_GRIP = 14;

/** the speed a jump leaves the ground at, and the second jump the air */
export const JUMP_SPEED = 16;
export const DOUBLE_JUMP_SPEED = 14.5;
/** letting go of jump early cuts what is left of the rise by this much */
export const JUMP_CUT = 0.45;
/** steps after walking off an edge during which a jump still counts */
export const COYOTE_STEPS = 7;
/** steps a jump pressed just before landing is remembered for */
export const JUMP_BUFFER_STEPS = 7;
/** the speed a bouncy cloud sends it up at */
export const BOUNCE_SPEED = 27;

/**
 * The fastest it falls. A body crossing a thin platform in one step is put
 * back on it, but not one that also leaves the platform's outline in that
 * step: under two radii a step keeps it safe.
 */
export const MAX_FALL = 34;
