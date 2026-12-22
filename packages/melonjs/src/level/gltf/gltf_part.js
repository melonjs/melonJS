/**
 * One part of a loaded glTF file as `Mesh` settings: what the file itself says
 * of its geometry and its material. Shared by the scene, the animated model and
 * a `Mesh` given a glTF's name, so that a part looks the same in all three.
 * @import { GLTFData, GLTFNode } from "../../loader/parsers/gltf.js";
 */

/**
 * The settings of a part: its geometry and its material
 * @param {GLTFNode} part - a primitive of the file
 * @returns {object} settings to spread into those of a `Mesh`
 * @ignore
 * @internal
 */
export function partSettings(part) {
	return {
		vertices: part.vertices,
		uvs: part.uvs,
		indices: part.indices,
		normals: part.normals,
		// COLOR_0, multiplied by the tint per vertex
		vertexColors: part.colors,
		texture: part.image,
		// tangent-space normal map (glTF normalTexture), lit path only
		normalMap: part.normalMap,
		// honor the glTF sampler wrap (default REPEAT) so tiling UVs
		// (UVs outside [0,1]) sample correctly instead of clamping flat
		textureRepeat: part.textureRepeat,
		// honor the glTF sampler magnification filter (nearest for pixel-art)
		textureFilter: part.textureFilter,
		// alpha cutout threshold (glTF alphaMode MASK): discard fully
		// transparent texels so cutout props (foliage, fences) read crisp
		alphaCutoff: part.alphaCutoff,
		// emissive color (glTF emissiveFactor): self-illumination so neon /
		// lava / screens glow regardless of scene lighting
		emissive: part.emissive,
		// specular highlight approximated from the material's
		// metallic/roughness factors (#1575)
		specular: part.specular,
		shininess: part.shininess,
		// how it reflects a camera's sky (glTF metallic / roughness factors)
		metallic: part.metallic,
		roughness: part.roughness,
		metallicRoughnessMap: part.metallicRoughnessMap,
		// thin/flat props (coins, fences, foliage) are double-sided and must
		// not be back-face culled, or half their faces vanish
		cullBackFaces: part.doubleSided !== true,
		// so an untextured solid-colour material renders its colour instead of
		// the white-pixel fallback. Composes with COLOR_0 and the texture
		// (factor × vertexColor × texel), which is what glTF specifies.
		baseColorFactor: part.baseColorFactor,
	};
}

/**
 * The parts whose own turn and size are already applied to their vertices,
 * so that every mesh of a part shares one geometry
 * @type {WeakMap<GLTFNode, object>}
 */
const placedParts = new WeakMap();

/**
 * A part's geometry turned and sized as it is in its file, about its own
 * origin. Where the file puts it is left out: a mesh is placed by the game.
 * @param {GLTFNode} part - a primitive of the file
 * @returns {object} its `vertices`, `normals` and `indices`: the file's own
 * arrays for a part the file neither turns nor resizes
 */
function placedGeometry(part) {
	const { vertices, normals, indices, world: m } = part;
	// a skinned part ignores its node's transform (glTF 2.0, 3.7.3.1)
	if (
		m === undefined ||
		part.joints !== undefined ||
		(m[0] === 1 &&
			m[5] === 1 &&
			m[10] === 1 &&
			m[1] === 0 &&
			m[2] === 0 &&
			m[4] === 0 &&
			m[6] === 0 &&
			m[8] === 0 &&
			m[9] === 0)
	) {
		return { vertices, normals, indices };
	}
	let placed = placedParts.get(part);
	if (placed !== undefined) {
		return placed;
	}
	// normals take the inverse transpose, which is the cofactors up to a
	// length: they are made unit again below. A mirror turns them inside out,
	// hence its sign
	const c0 = m[5] * m[10] - m[6] * m[9];
	const c1 = m[6] * m[8] - m[4] * m[10];
	const c2 = m[4] * m[9] - m[5] * m[8];
	const mirror = m[0] * c0 + m[1] * c1 + m[2] * c2 < 0 ? -1 : 1;
	// prettier-ignore
	const n = [
		c0,
		c1,
		c2,
		m[9] * m[2] - m[10] * m[1],
		m[10] * m[0] - m[8] * m[2],
		m[8] * m[1] - m[9] * m[0],
		m[1] * m[6] - m[2] * m[5],
		m[2] * m[4] - m[0] * m[6],
		m[0] * m[5] - m[1] * m[4],
	];
	const outVertices = new Float32Array(vertices.length);
	const outNormals = normals ? new Float32Array(normals.length) : normals;
	for (let i = 0; i < vertices.length; i += 3) {
		const x = vertices[i];
		const y = vertices[i + 1];
		const z = vertices[i + 2];
		outVertices[i] = m[0] * x + m[4] * y + m[8] * z;
		outVertices[i + 1] = m[1] * x + m[5] * y + m[9] * z;
		outVertices[i + 2] = m[2] * x + m[6] * y + m[10] * z;
		if (normals) {
			const u = normals[i];
			const v = normals[i + 1];
			const w = normals[i + 2];
			const nx = n[0] * u + n[3] * v + n[6] * w;
			const ny = n[1] * u + n[4] * v + n[7] * w;
			const nz = n[2] * u + n[5] * v + n[8] * w;
			const scale = mirror / (Math.hypot(nx, ny, nz) || 1);
			outNormals[i] = nx * scale;
			outNormals[i + 1] = ny * scale;
			outNormals[i + 2] = nz * scale;
		}
	}
	let outIndices = indices;
	if (mirror < 0) {
		// a mirrored triangle runs the other way round
		outIndices = indices.slice();
		for (let i = 0; i < outIndices.length; i += 3) {
			outIndices[i + 1] = indices[i + 2];
			outIndices[i + 2] = indices[i + 1];
		}
	}
	placed = {
		vertices: outVertices,
		normals: outNormals,
		indices: outIndices,
	};
	placedParts.set(part, placed);
	return placed;
}

/**
 * The part of a file a `Mesh` is made from: the one asked for, or the only one
 * @param {string} name - the file's asset name, for the errors
 * @param {GLTFData} data - the loaded file
 * @param {string|number} [node] - the part's name, or its index in `data.nodes`
 * @returns {GLTFNode} the part
 * @throws {Error} if there is no such part, or more than one it could be
 */
function findPart(name, data, node) {
	const parts = data.nodes;
	const names = () => {
		return [
			...new Set(
				parts.map((part) => {
					return part.name;
				}),
			),
		].join(", ");
	};
	if (node === undefined) {
		if (parts.length === 1) {
			return parts[0];
		}
		throw new Error(
			`Mesh: '${name}' is a glTF model of ${parts.length} parts, and a Mesh is one: name it with the "node" setting (${names()}), or draw them all with a GLTFModel`,
		);
	}
	if (typeof node === "number") {
		if (parts[node] === undefined) {
			throw new Error(
				`Mesh: the glTF model '${name}' has no part ${node}: it has ${parts.length}, counted from 0`,
			);
		}
		return parts[node];
	}
	const found = parts.filter((part) => {
		return part.name === node;
	});
	if (found.length === 0) {
		throw new Error(
			`Mesh: the glTF model '${name}' has no part named '${node}' (it has ${names()})`,
		);
	}
	if (found.length > 1) {
		throw new Error(
			`Mesh: '${node}' in the glTF model '${name}' has ${found.length} materials, and a Mesh made from a glTF has one: draw it with a GLTFModel, or give "node" the index of one of them in loader.getGLTF('${name}').nodes`,
		);
	}
	return found[0];
}

/**
 * The settings of a `Mesh` whose `model` is a loaded glTF: those the file
 * gives, under the ones the game gives.
 * @param {GLTFData} data - the loaded file
 * @param {object} settings - the game's settings, `model` and `node` among them
 * @returns {object} the settings to build the mesh from, with no `model`
 * @ignore
 * @internal
 */
export function gltfMeshSettings(data, settings) {
	const { model, node, ...own } = settings;
	const part = findPart(model, data, node);
	const merged = {
		...partSettings(part),
		...placedGeometry(part),
		// glTF is right-handed: turned into the engine's space, not mirrored
		rightHanded: true,
		// a glTF is modelled at a size: kept, and multiplied by `scale`. Given
		// a `width` instead, it is fitted to it, as an OBJ is
		...(own.scale !== undefined || own.width === undefined
			? { normalize: false, scale: 1 }
			: {}),
	};
	for (const key in own) {
		// an undefined setting is one that is not given
		if (own[key] !== undefined) {
			merged[key] = own[key];
		}
	}
	// a KHR_materials_unlit material has its lighting painted in, and must not
	// be shaded again
	if (part.unlit === true) {
		merged.lit = false;
	}
	return merged;
}
