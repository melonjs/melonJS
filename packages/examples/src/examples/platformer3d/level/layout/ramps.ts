/**
 * melonJS — 3D Platformer: the arithmetic of a ramp, a tilted platform.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { PLATFORMS, type PlatformModel } from "./platformModels";
import type { PlatformDef, Spot } from "./types";

/**
 * A tilted platform, placed by the middle of its lower edge: a ramp.
 * @param model - the platform model
 * @param low - the middle of its lower edge
 * @param heading - the way it rises: 0 into the screen, a quarter turn to the right
 * @param tilt - how steeply, in radians
 * @returns the platform
 */
export const ramp = (
	model: PlatformModel,
	low: Spot,
	heading: number,
	tilt: number,
): PlatformDef => {
	const half = PLATFORMS[model].size / 2;
	const run = half * Math.cos(tilt);
	return {
		model,
		x: low.x + Math.sin(heading) * run,
		z: low.z + Math.cos(heading) * run,
		top: low.top + half * Math.sin(tilt),
		heading,
		tilt,
	};
};

/**
 * A spot on a ramp's surface.
 * @param def - the ramp
 * @param along - how far up it, from 0 at its lower edge to 1 at its upper
 * @returns the spot
 */
export const onRamp = (def: PlatformDef, along: number): Spot => {
	const heading = def.heading ?? 0;
	const tilt = def.tilt ?? 0;
	const reach = (along - 0.5) * PLATFORMS[def.model].size;
	return {
		x: def.x + Math.sin(heading) * Math.cos(tilt) * reach,
		z: def.z + Math.cos(heading) * Math.cos(tilt) * reach,
		top: def.top + Math.sin(tilt) * reach,
	};
};
