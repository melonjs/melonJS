/**
 * Pet Parade: everything the game preloads. The models are Kenney's, CC0: see
 * `packages/examples/LICENSE.md`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { KENNEY_LOGO } from "../kenneyCredit";
import { FONT, PETS } from "./constants";

const HERO = `${import.meta.env.BASE_URL}assets/gltf/`;
const SCENERY = `${import.meta.env.BASE_URL}assets/platformer3d/`;
const FONT_FILE = `${import.meta.env.BASE_URL}assets/petParade/font/Fredoka.woff2`;
const PET_MODELS = `${import.meta.env.BASE_URL}assets/mesh3d/kenney/`;

export const petParadeAssets = () => {
	return [
		// the hero, with its animations
		{ name: "hero", type: "glb", src: `${HERO}character.glb` },
		{
			name: "island",
			type: "glb",
			src: `${SCENERY}platform-grass-large-round.glb`,
		},
		{ name: "grass", type: "glb", src: `${SCENERY}grass.glb` },
		{ name: "cloud", type: "glb", src: `${SCENERY}cloud.glb` },
		{ name: "particle", type: "image", src: `${SCENERY}particle.png` },
		// the pets, which share one texture
		{
			name: "colormap",
			type: "image",
			src: `${PET_MODELS}Textures/colormap.png`,
		},
		...PETS.flatMap((name) => {
			return [
				{ name, type: "obj", src: `${PET_MODELS}${name}.obj` },
				{ name, type: "mtl", src: `${PET_MODELS}${name}.mtl` },
			];
		}),
		{ name: FONT, type: "fontface", src: FONT_FILE },
		KENNEY_LOGO,
	];
};
