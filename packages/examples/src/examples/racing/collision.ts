/**
 * Who meets whom in the two racing games.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { collision } from "melonjs";

const { WORLD_SHAPE, PLAYER_OBJECT, COLLECTABLE_OBJECT, NPC_OBJECT } =
	collision.types;

export const COLLISION = {
	scenery: {
		collisionType: WORLD_SHAPE,
		collisionMask: PLAYER_OBJECT | NPC_OBJECT,
	},
	car: {
		collisionType: PLAYER_OBJECT,
		collisionMask:
			WORLD_SHAPE | PLAYER_OBJECT | NPC_OBJECT | COLLECTABLE_OBJECT,
	},
	/** cones, tyres and barrels: a car sends them flying */
	loose: {
		collisionType: NPC_OBJECT,
		collisionMask: WORLD_SHAPE | PLAYER_OBJECT | NPC_OBJECT,
	},
	/** what a car drives through: a banana, a box, a puddle of oil */
	item: {
		collisionType: COLLECTABLE_OBJECT,
		collisionMask: PLAYER_OBJECT,
	},
};
