/**
 * melonJS — 3D Platformer: everything the game preloads.
 *
 * Each model of Kenney's kit is a small GLB of its own, sharing one colour
 * map (`Textures/colormap.png`, which the loader fetches beside them).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { KENNEY_LOGO } from "../../kenneyCredit";

/** where the assets are */
const BASE = `${import.meta.env.BASE_URL}assets/platformer3d/`;

/** the models, by the names they are preloaded under */
const MODELS = [
	"character",
	"platform",
	"platform-medium",
	"platform-large",
	"platform-grass-large-round",
	"platform-falling",
	"brick",
	"block-coin",
	"coin",
	"flag",
	"cloud",
	"grass",
];

/** the sounds: `src` is their folder, the loader adds the name and the format */
const SOUNDS = ["jump", "land", "coin", "walking", "fall", "break"];

/**
 * The list handed to `loader.preload`.
 * @returns every asset the game uses
 */
export const platformerAssets = () => {
	return [
		...MODELS.map((name) => {
			return { name, type: "glb", src: `${BASE}${name}.glb` };
		}),
		...SOUNDS.map((name) => {
			return { name, type: "audio", src: `${BASE}sfx/` };
		}),
		// the soft dot the dust and the sparkles are made of, and the HUD's coin
		{ name: "particle", type: "image", src: `${BASE}particle.png` },
		{ name: "coinIcon", type: "image", src: `${BASE}coin.png` },
		KENNEY_LOGO,
	];
};
