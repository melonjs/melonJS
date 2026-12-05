/**
 * melonJS — 3D Platformer: what collides with what.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { collision } from "melonjs";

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
