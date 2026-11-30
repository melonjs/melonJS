/**
 * melonJS — 3D Platformer: where the grass and the drifting clouds are.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Spot } from "./types";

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
