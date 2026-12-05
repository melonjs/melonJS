/**
 * melonJS — Platformer (built-in SAT physics) example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { TextureAtlas } from "melonjs";

// the texture atlas, once `createGame` has built it
let atlas: TextureAtlas | undefined;

export const gameState = {
	/**
	 * object where to store game global scole
	 */
	data: {
		// score
		score: 0,
	},

	/**
	 * a reference to the texture atlas. Reading it before `createGame` has
	 * built it is a mistake in the order things are set up, and says so.
	 */
	get texture(): TextureAtlas {
		if (atlas === undefined) {
			throw new Error("the texture atlas is read before it is loaded");
		}
		return atlas;
	},
	set texture(value: TextureAtlas) {
		atlas = value;
	},
};
