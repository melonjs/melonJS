/**
 * melonJS — 3D Platformer: what is under a point.
 *
 * A `Ray3d` cast straight down onto the platforms' own triangles
 * (`Mesh#intersectRay`) names the floor under the hero: where its shadow
 * lies, level ground or ramp.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type Mesh, type MeshHit, Ray3d, Vector3d } from "melonjs";
import { HERO_HEIGHT } from "../constants/hero";

/** a floor: where it is, and which way it faces */
export interface Ground {
	point: Vector3d;
	normal: Vector3d;
}

export class GroundProbe {
	private readonly floors: Mesh[];
	// straight down: +Y
	private readonly ray = new Ray3d(0, 0, 0, 0, 1, 0);
	// the record a hit is written into, and the floor found
	private hit: MeshHit | undefined;
	private readonly ground: Ground = {
		point: new Vector3d(),
		normal: new Vector3d(),
	};

	/**
	 * @param floors - the meshes that can be stood on
	 */
	constructor(floors: Mesh[]) {
		this.floors = floors;
	}

	/**
	 * The floor under a point: the nearest surface below it.
	 * @param at - the point, the hero's feet
	 * @returns the floor, good until the next call, or `null` over the void
	 */
	under(at: Vector3d): Ground | null {
		// from the hero's middle, so the floor it stands on is below the start
		this.ray.set(at.x, at.y - HERO_HEIGHT / 2, at.z, 0, 1, 0);
		let nearest = Infinity;
		// a miss costs little: each mesh tries the box round it first
		for (const floor of this.floors) {
			const hit = floor.intersectRay(this.ray, this.hit);
			if (hit === null) {
				continue;
			}
			this.hit = hit;
			if (hit.distance < nearest) {
				nearest = hit.distance;
				this.ground.point.copy(hit.point);
				this.ground.normal.copy(hit.normal);
			}
		}
		return nearest === Infinity ? null : this.ground;
	}
}
