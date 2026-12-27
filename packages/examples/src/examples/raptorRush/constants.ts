/**
 * Raptor Rush: what more than one file needs.
 * melonJS is Y-down, in 3D too: up is a negative y, and the ground is at y = 0.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { collision } from "melonjs";

export const GROUND_Y = 0;

/** the size of one unit of a model, in pixels */
export const UNIT = 100;

/** how far the raptor runs in a metre of score, in pixels */
export const METRE = 100;

/** the bitmap fonts: the same letters, one picture for each size */
export const FONTS = {
	title: "raptor-rush-title",
	body: "raptor-rush-body",
	small: "raptor-rush-small",
};

/** the outlines of the models: those of the text are in its pictures */
export const INK = "#1d1633";

const { PLAYER_OBJECT, WORLD_SHAPE, ENEMY_OBJECT, COLLECTABLE_OBJECT } =
	collision.types;

/** who meets whom: everything meets the raptor, and nothing else */
export const COLLISION = {
	raptor: {
		collisionType: PLAYER_OBJECT,
		collisionMask: WORLD_SHAPE | ENEMY_OBJECT | COLLECTABLE_OBJECT,
	},
	ground: { collisionType: WORLD_SHAPE, collisionMask: PLAYER_OBJECT },
	danger: { collisionType: ENEMY_OBJECT, collisionMask: PLAYER_OBJECT },
	coin: { collisionType: COLLECTABLE_OBJECT, collisionMask: PLAYER_OBJECT },
};
