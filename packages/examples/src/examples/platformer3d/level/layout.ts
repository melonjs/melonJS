/**
 * melonJS — 3D Platformer: the level, as data.
 *
 * Everything is in the models' unit: `x` to the right, `z` into the screen,
 * and `top` the height UP from the start island of a piece's top surface
 * (see `constants.ts`). The route runs away from the camera, up a ramp,
 * across a gap and two falling platforms to the right, past the blocks, and
 * up a steeper ramp to the flag.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */

/**
 * The platform models: how wide each is, and how high the surface the hero
 * walks on is over the model's origin (the pebbles on it rise a little more).
 */
export const PLATFORMS = {
	"platform-grass-large-round": { size: 5, top: 0.5 },
	"platform-large": { size: 5, top: 0.5 },
	"platform-medium": { size: 3, top: 0.5 },
	platform: { size: 2, top: 0.5 },
	"platform-falling": { size: 2.2, top: 0.5 },
} as const;

export type PlatformModel = keyof typeof PLATFORMS;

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

/** a spot on the level, at a height */
export interface Spot {
	x: number;
	z: number;
	top: number;
}

/**
 * A tilted platform, placed by the middle of its lower edge: a ramp.
 * @param model - the platform model
 * @param low - the middle of its lower edge
 * @param heading - the way it rises: 0 into the screen, a quarter turn to the right
 * @param tilt - how steeply, in radians
 * @returns the platform
 */
const ramp = (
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

// the two ramps: a gentle one off the start island, a steeper one to the flag
export const FIRST_RAMP = ramp(
	"platform-large",
	{ x: 0, z: 2.35, top: -0.03 },
	0,
	(20 * Math.PI) / 180,
);
export const LAST_RAMP = ramp(
	"platform-large",
	{ x: 14.15, z: 12.3, top: 1.57 },
	Math.PI / 2,
	(30 * Math.PI) / 180,
);

/** where the hero starts */
export const START: Spot = { x: 0, z: -0.6, top: 0 };

export const PLATFORM_DEFS: PlatformDef[] = [
	// the start island
	{ model: "platform-grass-large-round", x: 0, z: 0, top: 0 },
	FIRST_RAMP,
	// the landing at the top of the first ramp, then a gap to jump
	{ model: "platform-medium", x: 0, z: 8.45, top: 1.6 },
	{ model: "platform", x: 0, z: 12.3, top: 1.6 },
	// the route turns right, over two platforms that fall away
	{ model: "platform-falling", x: 3.45, z: 12.3, top: 1.6, falling: true },
	{ model: "platform-falling", x: 6.95, z: 12.3, top: 1.6, falling: true },
	// the wide platform under the blocks
	{ model: "platform-large", x: 11.8, z: 12.3, top: 1.6 },
	// a ledge high over the bouncy cloud, with a few coins on it
	{ model: "platform-medium", x: 11.8, z: 18.2, top: 4.3 },
	LAST_RAMP,
	// the summit, where the flag stands
	{ model: "platform-grass-large-round", x: 20.75, z: 12.3, top: 4 },
];

/** coins: `top` is the ground they hover over */
export const COIN_SPOTS: Spot[] = [
	{ x: -1.3, z: 0.7, top: 0 },
	{ x: 1.3, z: 0.7, top: 0 },
	onRamp(FIRST_RAMP, 0.25),
	onRamp(FIRST_RAMP, 0.5),
	onRamp(FIRST_RAMP, 0.75),
	{ x: 0, z: 8.6, top: 1.6 },
	// over the gap, at the top of the jump
	{ x: 0, z: 10.65, top: 2.5 },
	{ x: 0, z: 12.3, top: 1.6 },
	{ x: 3.45, z: 12.3, top: 1.6 },
	{ x: 6.95, z: 12.3, top: 1.6 },
	{ x: 11.8, z: 13.7, top: 1.6 },
	// on the high ledge
	{ x: 11, z: 18.2, top: 4.3 },
	{ x: 11.8, z: 18.2, top: 4.3 },
	{ x: 12.6, z: 18.2, top: 4.3 },
	onRamp(LAST_RAMP, 0.25),
	onRamp(LAST_RAMP, 0.5),
	onRamp(LAST_RAMP, 0.75),
	{ x: 20, z: 12.3, top: 4 },
];

/** blocks to bump from below: `top` is the height of their underside */
export const BLOCK_SPOTS: (Spot & { kind: "coin" | "brick" })[] = [
	{ kind: "coin", x: 10.8, z: 11.3, top: 3.4 },
	{ kind: "brick", x: 11.8, z: 11.3, top: 3.4 },
	{ kind: "coin", x: 12.8, z: 11.3, top: 3.4 },
];

/** how many coins there are to find: the loose ones, and one in each coin block */
export const COIN_COUNT =
	COIN_SPOTS.length +
	BLOCK_SPOTS.filter((block) => {
		return block.kind === "coin";
	}).length;

/** the cloud that bounces the hero up to the high ledge */
export const BOUNCY_CLOUD: Spot = { x: 11.8, z: 15.75, top: 1.25 };

/** the flag that ends the run */
export const FLAG: Spot = { x: 21.7, z: 12.3, top: 4 };

/** tufts of grass on the two islands */
export const GRASS_SPOTS: Spot[] = [
	{ x: -1.6, z: -0.9, top: 0 },
	{ x: 1.7, z: -0.4, top: 0 },
	{ x: 0.7, z: 1.6, top: 0 },
	{ x: -0.9, z: -1.7, top: 0 },
	{ x: 19.8, z: 13.6, top: 4 },
	{ x: 21.4, z: 11, top: 4 },
	{ x: 22.3, z: 13.3, top: 4 },
];

/**
 * Clouds drifting round the level, clear of the route: where each starts
 * (`top` is the height of its top), how big it is, and how fast it drifts
 * along x.
 */
export const CLOUDS: (Spot & { size: number; drift: number })[] = [
	{ x: -8, z: 4, top: -2, size: 3, drift: 0.12 },
	{ x: 8, z: 2, top: -3.5, size: 4, drift: -0.08 },
	{ x: -7, z: 14, top: 0.5, size: 2.4, drift: 0.1 },
	{ x: 4, z: 24, top: 2, size: 3.6, drift: -0.14 },
	{ x: 17, z: 4, top: -1, size: 3.2, drift: 0.09 },
	{ x: 19, z: 22, top: 4, size: 2.6, drift: -0.11 },
	{ x: 29, z: 17, top: 1, size: 4, drift: 0.07 },
	{ x: 28, z: 6, top: 5, size: 2.8, drift: -0.1 },
	{ x: 9, z: 32, top: 6, size: 5, drift: 0.06 },
	{ x: -13, z: 27, top: 4, size: 4.4, drift: 0.09 },
];
