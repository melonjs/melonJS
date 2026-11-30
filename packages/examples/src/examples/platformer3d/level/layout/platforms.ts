/**
 * melonJS — 3D Platformer: where the platforms are.
 *
 * The route runs away from the camera, up a ramp, across a gap and two
 * falling platforms to the right, past the blocks, and up a steeper ramp to
 * the flag.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { ramp } from "./ramps";
import type { PlatformDef } from "./types";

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
