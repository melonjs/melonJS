/**
 * melonJS — 3D Platformer: what the level's data is made of.
 *
 * Everything is in the models' unit: `x` to the right, `z` into the screen,
 * and `top` the height UP from the start island of a piece's top surface
 * (see `constants/world.ts`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { PlatformModel } from "./platformModels";

/** a spot on the level, at a height */
export interface Spot {
	x: number;
	z: number;
	top: number;
}

/** a platform: where the middle of its top surface is, and how it is tilted */
export interface PlatformDef {
	model: PlatformModel;
	x: number;
	z: number;
	top: number;
	/** the way a tilted platform rises: 0 into the screen, a quarter turn to the right */
	heading?: number;
	/** how steeply it rises that way, in radians: a ramp */
	tilt?: number;
	/** it drops a moment after it is stood on */
	falling?: boolean;
}
