/**
 * Pet Parade: what more than one file needs.
 * melonJS is Y-down, in 3D too: up is a negative y, and the grass is at y = 0.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { collision } from "melonjs";

export const GROUND_Y = 0;
export const MEADOW_RADIUS = 1100;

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

/** the name the font is loaded under */
export const FONT = "Fredoka";

/** the outlines, of the models and of the text */
export const INK = "#3b2b3f";

/** the cartoon look shared by the hero and the pets */
export const TOON_STYLE = {
	lit: true,
	toonBands: 3,
	outlineWidth: 2.5,
	outlineColor: INK,
	rimLight: 0.25,
	rimColor: "#fff3d6",
	castGroundShadow: true,
	shadowGroundY: GROUND_Y,
};

const { WORLD_SHAPE, PLAYER_OBJECT, NPC_OBJECT } = collision.types;

/**
 * Who meets whom. The pets bump into each other, but never into the hero, who
 * only enters their reach.
 */
export const COLLISION = {
	meadow: {
		collisionType: WORLD_SHAPE,
		collisionMask: PLAYER_OBJECT | NPC_OBJECT,
	},
	hero: {
		collisionType: PLAYER_OBJECT,
		collisionMask: WORLD_SHAPE | NPC_OBJECT,
	},
	pet: {
		collisionType: NPC_OBJECT,
		collisionMask: WORLD_SHAPE | NPC_OBJECT | PLAYER_OBJECT,
	},
	petBody: WORLD_SHAPE | NPC_OBJECT,
	petReach: PLAYER_OBJECT,
};
