/**
 * melonJS — 3D Platformer: the start, the bouncy cloud and the flag.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Spot } from "./types";

/** where the hero starts */
export const START: Spot = { x: 0, z: -0.6, top: 0 };

/** the cloud that bounces the hero up to the high ledge */
export const BOUNCY_CLOUD: Spot = { x: 11.8, z: 15.75, top: 1.25 };

/** the flag that ends the run */
export const FLAG: Spot = { x: 21.7, z: 12.3, top: 4 };
