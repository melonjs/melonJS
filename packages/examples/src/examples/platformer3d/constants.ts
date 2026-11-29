/**
 * melonJS — 3D Platformer: the numbers the game is tuned with, in one place.
 *
 * Render space is Y-DOWN and +Z runs into the screen. The level is laid out
 * in the models' own unit (a small platform is 2 units across), with heights
 * counted UP from the start island; `UNIT` turns a unit into pixels, and
 * `yOf` a height into a world y. Speeds are in pixels per physics step, which
 * is what the built-in physics moves a body by: sixty steps a second.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { collision, Vector3d } from "melonjs";

// ── where the assets are ──────────────────────────────────────────────────
export const BASE = `${import.meta.env.BASE_URL}assets/platformer3d/`;

// ── the world ─────────────────────────────────────────────────────────────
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

// ── what collides with what ───────────────────────────────────────────────
const { PLAYER_OBJECT, WORLD_SHAPE, COLLECTABLE_OBJECT, ACTION_OBJECT } =
	collision.types;
/**
 * The collision type and mask of each kind of body, to spread into its
 * `bodyDef`. Two bodies meet when each one's mask allows the other's type:
 * everything here allows the hero alone, so a handler on a coin, a block or
 * the flag knows what touched it without asking.
 */
export const BODIES = {
	/** the hero: stopped by the level, and touching what it can pick up or set off */
	hero: {
		collisionType: PLAYER_OBJECT,
		collisionMask: WORLD_SHAPE | COLLECTABLE_OBJECT | ACTION_OBJECT,
	},
	/** what the hero walks on and bumps into: platforms, blocks */
	level: { collisionType: WORLD_SHAPE, collisionMask: PLAYER_OBJECT },
	/** a coin */
	pickup: { collisionType: COLLECTABLE_OBJECT, collisionMask: PLAYER_OBJECT },
	/** what a touch sets off: the flag, the bouncy cloud */
	trigger: { collisionType: ACTION_OBJECT, collisionMask: PLAYER_OBJECT },
};

// ── the look ──────────────────────────────────────────────────────────────
/** the sky, top to horizon; the fog is the colour of the horizon */
export const SKY_TOP = "#8f8cf2";
export const SKY_HORIZON = "#e6dcff";
/** the dark colour text is outlined with */
export const INK = "#3a2f6b";

// ── the hero ──────────────────────────────────────────────────────────────
/** the capsule it collides as: its radius, and its height from feet to head */
export const HERO_RADIUS = 28;
export const HERO_HEIGHT = 92;
/** walking speed, in pixels per step */
export const WALK_SPEED = 5.5;
/** how fast it reaches that speed, on the ground and in the air */
export const GROUND_GRIP = 18;
export const AIR_GRIP = 9;
/** the speed a jump leaves the ground at, and the second jump the air */
export const JUMP_SPEED = 16;
export const DOUBLE_JUMP_SPEED = 14.5;
/** letting go of jump early cuts what is left of the rise by this much */
export const JUMP_CUT = 0.45;
/** steps after walking off an edge during which a jump still counts */
export const COYOTE_STEPS = 7;
/** steps a jump pressed just before landing is remembered for */
export const JUMP_BUFFER_STEPS = 7;
/**
 * The fastest it falls. A body crossing a thin platform in one step is put
 * back on it, but not one that also leaves the platform's outline in that
 * step: under two radii a step keeps it safe.
 */
export const MAX_FALL = 34;
/** how fast the model turns to face where it walks */
export const TURN_GRIP = 14;
/** the speed a bouncy cloud sends it up at */
export const BOUNCE_SPEED = 27;

// ── the camera ────────────────────────────────────────────────────────────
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

// ── the pieces ────────────────────────────────────────────────────────────
/** a falling platform shakes this long once stood on, then drops */
export const FALL_DELAY = 700;
/** and comes back this long after */
export const FALL_RETURN = 3200;
/** how much larger than its model a coin is drawn, and how near picks it up */
export const COIN_SCALE = 1.5;
export const COIN_RADIUS = 42;

// ── the HUD ───────────────────────────────────────────────────────────────
/** in front of the scene: under a Camera3d a small depth is the nearest */
export const HUD_DEPTH = 3;
/** and the end-of-run card in front of the HUD */
export const CARD_DEPTH = 2;
