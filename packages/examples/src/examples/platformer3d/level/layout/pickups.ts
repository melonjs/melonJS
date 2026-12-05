/**
 * melonJS — 3D Platformer: where the coins and the blocks are.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { FIRST_RAMP, LAST_RAMP } from "./platforms";
import { onRamp } from "./ramps";
import type { Spot } from "./types";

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
