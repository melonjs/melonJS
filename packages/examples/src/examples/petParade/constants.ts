/**
 * melonJS — Pet Parade: the numbers the game is tuned with, in one place.
 *
 * Distances are in world units. melonJS is Y-down, also in 3D: "up" is a
 * negative y, and the ground is at y = 0. Velocities are what the built-in
 * physics uses: world units per step, at 60 steps a second.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { collision } from "melonjs";

/** the y of the grass */
export const GROUND_Y = 0;
/** the radius of the round meadow */
export const MEADOW_RADIUS = 1100;

/** seconds before the sun sets */
export const TIME_LIMIT = 60;

/** the hero's height on screen */
export const HERO_HEIGHT = 190;
/** the hero's speeds, in units per step */
export const WALK_SPEED = 5.5;
export const RUN_SPEED = 9.3;
/** the hero's capsule: its radius (its height is the hero's) */
export const HERO_RADIUS = 40;

/** below this y, whatever fell off the meadow is put back on it */
export const FALL_Y = 1400;

/** the pets, by the names their models are loaded under */
export const PETS = [
	"animal-chick",
	"animal-bunny",
	"animal-pig",
	"animal-panda",
	"animal-penguin",
	"animal-cat",
	"animal-fox",
	"animal-dog",
];
/** the size of a pet */
export const PET_SIZE = 105;
/** how close the hero has to walk to find a pet */
export const FIND_DISTANCE = 120;
/** the room between two pets in the parade */
export const PARADE_GAP = 95;
/** how hard a pet hops, in units per step upward: waiting, trotting, for joy */
export const HOP_WAITING = 4;
export const HOP_TROTTING = 6;
export const HOP_JOY = 13;

/** the ink of the outlines and of the HUD's lettering */
export const INK = "#3b2b3f";

/** the cartoon look shared by the hero and the pets */
export const TOON_STYLE = {
	lit: true,
	// the lit shading cut into three flat bands
	toonBands: 3,
	// an ink line round the silhouette
	outlineWidth: 2.5,
	outlineColor: INK,
	// a warm glow along the edges
	rimLight: 0.25,
	rimColor: "#fff3d6",
	// a soft round shadow on the grass
	castGroundShadow: true,
};

/**
 * Who collides with whom: the meadow stops everyone; the pets also bump into
 * each other; the hero walks through them (finding a pet is a distance, not
 * a contact).
 */
export const BODIES = {
	meadow: {
		collisionType: collision.types.WORLD_SHAPE,
		collisionMask: collision.types.PLAYER_OBJECT | collision.types.NPC_OBJECT,
	},
	hero: {
		collisionType: collision.types.PLAYER_OBJECT,
		collisionMask: collision.types.WORLD_SHAPE,
	},
	pet: {
		collisionType: collision.types.NPC_OBJECT,
		collisionMask: collision.types.WORLD_SHAPE | collision.types.NPC_OBJECT,
	},
};
