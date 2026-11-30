/**
 * melonJS — 3D Platformer: one model of the kit, as `Mesh` settings.
 *
 * The hero is loaded as an animated `GLTFModel`; every other model is one
 * mesh, whose geometry `piece()` reads back out of the loader.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { loader } from "melonjs";
import { UNIT } from "../constants/world";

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
