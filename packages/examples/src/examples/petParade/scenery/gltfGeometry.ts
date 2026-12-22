/**
 * melonJS — Pet Parade: a glTF model's geometry, for a `Mesh`.
 *
 * Kenney's scenery models are each one mesh at the origin of their file. The
 * loader keeps its vertices, normals, texture coordinates and texture, which
 * a `Mesh` (or an `InstancedMesh`) takes as they are. A `Mesh`, unlike a
 * `GLTFModel`, can be given to `TriangleMesh3d.fromMesh()` to collide with.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { loader } from "melonjs";

/**
 * The settings that make a `Mesh` of a preloaded glTF model.
 * @param name - the name the model was loaded under
 * @param scale - how many world units one of the model's units is
 * @returns the geometry, its texture, and how to read them
 */
export const gltfGeometry = (name: string, scale: number) => {
	const node = loader.getGLTF(name)?.nodes[0];
	if (node === undefined) {
		throw new Error(`Pet Parade: "${name}" did not preload.`);
	}
	return {
		vertices: node.vertices,
		uvs: node.uvs,
		normals: node.normals,
		indices: node.indices,
		...(node.image !== null ? { texture: node.image } : {}),
		// the model's own units, not fitted into a box
		normalize: false,
		scale,
		// glTF is right-handed: turned into the engine's space, not mirrored
		rightHanded: true,
		lit: true,
	};
};
