/**
 * melonJS — 3D Platformer: what is under a point.
 *
 * One ray cast straight down through the physics world
 * (`world.adapter.raycast3d`), kept to the bodies of the level by its
 * collision type: the hero the ray starts in, the coins and the clouds are
 * not of it. The hit is on the surface the hero would stand on, a platform's
 * triangles or the top of a block, with the way it faces: where the hero's
 * shadow lies, level ground or ramp.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type RaycastOptions, Vector3d, type World } from "melonjs";
import { BODIES } from "../constants/collision";
import { HERO_HEIGHT } from "../constants/hero";
import { FALLEN_Y } from "../constants/world";

/** a floor: where it is, and which way it faces */
export interface Ground {
	point: Vector3d;
	normal: Vector3d;
}

/** only what the hero walks on stops the ray */
const LEVEL_ONLY: RaycastOptions = {
	collisionMask: BODIES.level.collisionType,
};

export class GroundProbe {
	private readonly world: World;
	private readonly from = new Vector3d();
	private readonly to = new Vector3d();

	/**
	 * @param world - the world the level is in
	 */
	constructor(world: World) {
		this.world = world;
	}

	/**
	 * The floor under a point: the nearest surface of the level below it.
	 * @param at - the point, the hero's feet
	 * @returns the floor, or `null` over the void
	 */
	under(at: Vector3d): Ground | null {
		// from the hero's middle, so the floor it stands on is below the
		// start, down to where there is no level left
		this.from.set(at.x, at.y - HERO_HEIGHT / 2, at.z);
		this.to.set(at.x, FALLEN_Y, at.z);
		if (this.from.y >= this.to.y) {
			return null;
		}
		return (
			this.world.adapter.raycast3d?.(this.from, this.to, LEVEL_ONLY) ?? null
		);
	}
}
