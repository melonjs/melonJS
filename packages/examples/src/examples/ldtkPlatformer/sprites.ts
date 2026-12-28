/**
 * melonJS — LDtk platformer example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { loader, TextureAtlas } from "melonjs";
import { SPRITES } from "./config";

/** one atlas for every sprite, made once the file is loaded */
let atlas: TextureAtlas | undefined;

/**
 * What a sprite of the player or of an item is made with: the frames of the
 * Aseprite file, and an animation for each tag set in it, played at the pace
 * it has there.
 * @returns settings for the `Sprite` constructor
 */
export function spriteSettings() {
	atlas ??= new TextureAtlas(loader.getJSON(SPRITES), SPRITES);
	return {
		...atlas.getAnimationSettings(),
		anchorPoint: { x: 0, y: 0 },
	};
}
