/**
 * melonJS — 3D Platformer: everything the game preloads, and the pieces read
 * back out of it.
 *
 * Each model of Kenney's kit is a small GLB of its own, sharing one colour
 * map (`Textures/colormap.png`, which the loader fetches beside them). The
 * hero is loaded as an animated `GLTFModel`; the rest are one mesh each,
 * whose geometry `piece()` hands to a `Mesh`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { loader } from "melonjs";
import { KENNEY_LOGO } from "../kenneyCredit";
import { BASE, UNIT } from "./constants";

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
export const SOUNDS = ["jump", "land", "coin", "walking", "fall", "break"];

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

/**
 * The geometry and the texture of one model of the kit, as `Mesh` settings:
 * drawn at the level's scale, with the model's own origin (the middle of its
 * underside) where the mesh is placed.
 * @param name - the preloaded model
 * @param size - how many times its own size it is drawn at
 * @returns settings to spread into a `Mesh`
 */
export const piece = (name: string, size = 1) => {
	// each model is one mesh, at the origin of its file
	const node = loader.getGLTF(name)?.nodes[0];
	if (node === undefined) {
		throw new Error(`3D Platformer: "${name}" did not preload.`);
	}
	return {
		vertices: node.vertices,
		uvs: node.uvs,
		normals: node.normals,
		indices: node.indices,
		...(node.image !== null ? { texture: node.image } : {}),
		...(node.textureFilter !== undefined
			? { textureFilter: node.textureFilter }
			: {}),
		// the model's own units, not fitted into a box
		normalize: false,
		scale: UNIT * size,
		// glTF is right-handed: turned into the engine's space, not mirrored
		rightHanded: true,
		lit: true,
	};
};
