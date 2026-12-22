/**
 * melonJS — Pet Parade: everything the game preloads.
 *
 * The models come from three of Kenney's CC0 packs, already used by other
 * examples: Blocky Characters (the hero), the Starter Kit 3D Platformer (the
 * island, the grass, the clouds and the particle dot) and Cube Pets.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { KENNEY_LOGO } from "../kenneyCredit";
import { PETS } from "./constants";

const GLTF_BASE = `${import.meta.env.BASE_URL}assets/gltf/`;
const SCENERY_BASE = `${import.meta.env.BASE_URL}assets/platformer3d/`;
const PETS_BASE = `${import.meta.env.BASE_URL}assets/mesh3d/kenney/`;

/**
 * The list handed to `loader.preload`.
 * @returns every asset the game uses
 */
export const petParadeAssets = () => {
	return [
		// one glTF file with the hero's mesh, skeleton and clips (idle, walk,
		// sprint, emotes...)
		{ name: "hero", type: "glb", src: `${GLTF_BASE}character.glb` },
		// the scenery
		{
			name: "island",
			type: "glb",
			src: `${SCENERY_BASE}platform-grass-large-round.glb`,
		},
		{ name: "grass", type: "glb", src: `${SCENERY_BASE}grass.glb` },
		{ name: "cloud", type: "glb", src: `${SCENERY_BASE}cloud.glb` },
		// a soft round dot, for every particle
		{ name: "particle", type: "image", src: `${SCENERY_BASE}particle.png` },
		// the pets: OBJ models with their materials, sharing one colour map
		{
			name: "colormap",
			type: "image",
			src: `${PETS_BASE}Textures/colormap.png`,
		},
		...PETS.flatMap((name) => {
			return [
				{ name, type: "obj", src: `${PETS_BASE}${name}.obj` },
				{ name, type: "mtl", src: `${PETS_BASE}${name}.mtl` },
			];
		}),
		KENNEY_LOGO,
	];
};
