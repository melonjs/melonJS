/**
 * melonJS — 3D Platformer: what the hero needs from the run it plays in.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { PhysicsAdapter, Vector3d } from "melonjs";
import type { Ground } from "../../level/GroundProbe";

export interface HeroHost {
	adapter: PhysicsAdapter;
	// the camera's forward and right along the ground: the stick is read
	// against them, so "up" walks away from the camera wherever it looks
	cameraForward: Vector3d;
	cameraRight: Vector3d;
	/** a puff of dust at the hero's feet */
	dust(at: Vector3d, count: number): void;
	/** the floor under a point, for the hero's shadow */
	groundUnder(at: Vector3d): Ground | null;
}
