/**
 * Mesh material predicates shared by the mesh batchers of both backends —
 * pure CPU code with no imports at all (`meshchunk.ts` sets the precedent for
 * cross-backend sharing here).
 *
 * Deliberately NOT in `renderable/mesh.js`: that module reaches
 * `application.ts`, which reaches the level loaders, which reach
 * `InstancedMesh`, which extends `Mesh` — so importing it from a batcher
 * closes a cycle and the class is read before it is initialized whenever a
 * batcher happens to be the entry point of the module graph.
 *
 * Copyright (C) 2011 - 2026 Olivier Biot (AltByte Pte Ltd)
 */

/**
 * Whether any part of a mesh carries a normal map — its own, or any of its
 * material groups'.
 *
 * One flag covers a mixed multi-material model because a group with no map of
 * its own binds the flat-normal filler, and perturbing by a flat normal is the
 * identity. The alternative is a per-range uniform rewrite for a value that is
 * almost always the same across the mesh.
 * @param {object} mesh - the mesh to test
 * @returns {boolean} true when the normal-map path should run
 * @ignore
 * @internal
 */
export function meshHasNormalMap(mesh) {
	if (mesh.normalMap !== undefined) {
		return true;
	}
	const groups = mesh.textureGroups;
	if (groups === undefined) {
		return false;
	}
	for (const group of groups) {
		if (group.normalMap !== undefined) {
			return true;
		}
	}
	return false;
}

/**
 * The sign a mesh's normal-map green channel is read with: `-1` for an
 * OpenGL-style map, the default, `1` for a DirectX-style one
 * (`Mesh#normalMapInvertY`). The shaders' tangent frame sends +Y toward
 * increasing `v`, which is toward the bottom of the image, so the default
 * turns it around. A record with no such field (a ground-shadow quad) reads
 * as the default.
 * @param {object} mesh - the mesh being drawn
 * @returns {number} -1 or 1
 * @ignore
 * @internal
 */
export function meshNormalMapY(mesh) {
	return mesh.normalMapInvertY === true ? 1 : -1;
}

/**
 * A mesh's `metallic`, from 0 (the default: a dielectric, paint or plastic)
 * to 1 (a metal), clamped. A record with no such field (a ground-shadow quad)
 * reads as the default.
 * @param {object} mesh - the mesh being drawn
 * @returns {number} 0 to 1
 * @ignore
 * @internal
 */
export function meshMetallic(mesh) {
	const value = mesh.metallic;
	return typeof value === "number" && value > 0 ? Math.min(value, 1) : 0;
}

/**
 * A mesh's `roughness`, from 0 (a mirror) to 1 (the default: fully matte),
 * clamped. A record with no such field reads as the default.
 * @param {object} mesh - the mesh being drawn
 * @returns {number} 0 to 1
 * @ignore
 * @internal
 */
export function meshRoughness(mesh) {
	const value = mesh.roughness;
	if (typeof value !== "number" || !(value < 1)) {
		return 1;
	}
	return value > 0 ? value : 0;
}

/**
 * How a mesh maps its texture on this draw: `0` from its texture coordinates,
 * `1` projected along its own axes (`uvMapping: "object"`), `2` along the
 * world's (`"world"`). A projection needs a `Camera3d`: `Mesh#draw` sets
 * `_mappingActive` on the draws that have one, so a mesh drawn under a 2D
 * camera (a minimap) falls back to its texture coordinates there.
 * @param {object} mesh - the mesh being drawn
 * @returns {number} 0, 1 or 2
 * @ignore
 * @internal
 */
export function meshMappingMode(mesh) {
	if (mesh._mappingActive !== true) {
		return 0;
	}
	return mesh.uvMapping === "world" ? 2 : mesh.uvMapping === "object" ? 1 : 0;
}

/**
 * Whether a mesh draws through the lit pipeline: when it is `lit`, and when it
 * projects its texture (`uvMapping` "object" or "world"), lit or not. The
 * projection blends by the surface's normals, which only the lit pipeline
 * carries; an unlit mesh drawn there is shaded as unlit (see
 * `meshUVMappingInto`). Every place that picks a mesh batcher asks this, so
 * they cannot disagree.
 * @param {object} mesh - the mesh being drawn
 * @returns {boolean} true for the lit mesh batcher
 * @ignore
 * @internal
 */
export function meshUsesLitPipeline(mesh) {
	return mesh.lit === true || meshMappingMode(mesh) !== 0;
}

/**
 * Write a mesh's texture projection into `out` as the four floats the lit
 * shaders read: `[mode, blend sharpness, unlit, z sign]`.
 *
 * - `mode`: see `meshMappingMode`; 0 leaves the rest unread.
 * - `blend sharpness`: `uvBlendSharpness`, how sharply the three projections
 *   blend where the surface turns: the weights are `|normal|^sharpness`,
 *   summed to 1.
 * - `unlit`: 1 for a mesh that is not `lit`, drawn through the lit pipeline
 *   only for the projection: it skips the lighting, as an unlit mesh does.
 * - `z sign`: the sign the mesh's axis bridge gives z (`rightHanded` turns it
 *   over), so that "object" projects in the same Y-down, +Z-forward axes as
 *   the world: the bridge itself lives in the model matrix, which "object"
 *   does not apply.
 * @param {object} mesh - the mesh being drawn
 * @param {Float32Array|number[]} out - receives the four floats
 * @returns {Float32Array|number[]} `out`
 * @ignore
 * @internal
 */
export function meshUVMappingInto(mesh, out) {
	const mode = meshMappingMode(mesh);
	out[0] = mode;
	if (mode === 0) {
		out[1] = 0;
		out[2] = 0;
		out[3] = 0;
		return out;
	}
	const sharpness = mesh.uvBlendSharpness;
	out[1] = typeof sharpness === "number" && sharpness > 0 ? sharpness : 0;
	out[2] = mesh.lit === true ? 0 : 1;
	out[3] = mesh.rightHanded === true ? -1 : 1;
	return out;
}

/**
 * Whether a mesh's UV transform is anything but the identity: a `uvScale`
 * other than 1, a `uvOffset` other than 0, or a `uvRotation`. The pivot alone
 * changes nothing, since turning and scaling by nothing about any point is the
 * identity. An object without the fields (a ground-shadow quad, an outline
 * hull) has none.
 * @param {object} mesh - the mesh to test
 * @returns {boolean} true when the mesh moves its texture coordinates
 * @ignore
 * @internal
 */
export function meshHasUVTransform(mesh) {
	const scale = mesh.uvScale;
	const offset = mesh.uvOffset;
	if (scale === undefined || offset === undefined) {
		return false;
	}
	return (
		scale.x !== 1 ||
		scale.y !== 1 ||
		offset.x !== 0 ||
		offset.y !== 0 ||
		(mesh.uvRotation || 0) !== 0
	);
}

/**
 * Write a mesh's UV transform into `out` as the six floats the mesh shaders
 * read: `[a - 1, b, c, d - 1, tx, ty]`, for
 * `uv' = uv + (a - 1, b; c, d - 1)·uv + t`, which is `A·uv + t`.
 *
 * `A` and `t` fold the four settings into one affine map,
 * `uv' = R·S·(uv - pivot) + pivot + offset`, so the shader does one 2×2
 * product and an add, whatever is set. With the pivot at 0 that is
 * `KHR_texture_transform`'s `T·R·S`, so a glTF material's values mean the
 * same here. `R` follows that extension's worked example (rotation π/2,
 * scale 0.5 and offset (0, 1) select the lower-left quarter of the image):
 * `u' = cos·u + sin·v`, `v' = -sin·u + cos·v`. A positive rotation turns
 * the UVs counter-clockwise in image space (V pointing down), which turns the
 * image itself clockwise.
 *
 * Stored as the difference from the identity so that all zeros IS the
 * identity: a GL uniform nobody wrote reads as zero, and a mesh that never
 * set a transform must draw exactly as it did before there was one.
 *
 * A mesh that projects its texture (`uvMapping` "object" or "world") gets
 * another layout in the same six floats: see `meshProjectionTransformInto`.
 * @param {object} mesh - the mesh (uvScale / uvOffset / uvRotation / uvPivot)
 * @param {Float32Array|number[]} out - receives the six floats
 * @returns {Float32Array|number[]} `out`
 * @ignore
 * @internal
 */
export function meshUVTransformInto(mesh, out) {
	if (meshMappingMode(mesh) !== 0) {
		return meshProjectionTransformInto(mesh, out);
	}
	if (!meshHasUVTransform(mesh)) {
		out[0] = 0;
		out[1] = 0;
		out[2] = 0;
		out[3] = 0;
		out[4] = 0;
		out[5] = 0;
		return out;
	}
	const sx = mesh.uvScale.x;
	const sy = mesh.uvScale.y;
	const rotation = mesh.uvRotation || 0;
	const cos = rotation === 0 ? 1 : Math.cos(rotation);
	const sin = rotation === 0 ? 0 : Math.sin(rotation);
	// A = R·S: scale first, then rotate, as the extension orders them
	const a = cos * sx;
	const b = sin * sy;
	const c = -sin * sx;
	const d = cos * sy;
	const pivot = mesh.uvPivot;
	const px = pivot !== undefined ? pivot.x : 0;
	const py = pivot !== undefined ? pivot.y : 0;
	out[0] = a - 1;
	out[1] = b;
	out[2] = c;
	out[3] = d - 1;
	// t = pivot - A·pivot + offset
	out[4] = px - (a * px + b * py) + mesh.uvOffset.x;
	out[5] = py - (c * px + d * py) + mesh.uvOffset.y;
	return out;
}

/**
 * A projected mesh's transform, in the same six floats but another layout:
 * `[sx, sy, cos, sin, tx, ty]`. The lit shader scales the projected position
 * itself (`sx` along both horizontal axes, x and z, `sy` along the vertical),
 * since a floor needs `sx` twice where a wall needs `sx` and `sy`, so the
 * scale cannot be folded into one 2×2. It then turns by `uvRotation` about
 * `uvPivot` and shifts by `uvOffset`: `t = pivot - R·pivot + offset`, the
 * pivot measured in texture units.
 * @param {object} mesh - a mesh with a projection (`meshMappingMode` > 0)
 * @param {Float32Array|number[]} out - receives the six floats
 * @returns {Float32Array|number[]} `out`
 * @ignore
 * @internal
 */
function meshProjectionTransformInto(mesh, out) {
	const rotation = mesh.uvRotation || 0;
	const cos = rotation === 0 ? 1 : Math.cos(rotation);
	const sin = rotation === 0 ? 0 : Math.sin(rotation);
	const pivot = mesh.uvPivot;
	const px = pivot !== undefined ? pivot.x : 0;
	const py = pivot !== undefined ? pivot.y : 0;
	out[0] = mesh.uvScale.x;
	out[1] = mesh.uvScale.y;
	out[2] = cos;
	out[3] = sin;
	out[4] = px - (cos * px + sin * py) + mesh.uvOffset.x;
	out[5] = py - (-sin * px + cos * py) + mesh.uvOffset.y;
	return out;
}

/**
 * The wrap mode a mesh's textures are sampled with: its own `textureRepeat`
 * when it set one, otherwise `"repeat"` while it carries a UV transform or
 * projects its texture (a scaled, scrolled or projected texture needs the
 * coordinates past 1 to tile, not to clamp to the edge texels), otherwise
 * `undefined` for the texture's own.
 *
 * Read at every draw, so a transform set after construction tiles as well.
 * Never applied to the shared white pixel a mesh without a texture samples:
 * that one is global and stays as it is.
 * @param {object} mesh - the mesh being drawn
 * @returns {string|undefined} the wrap mode to sample with
 * @ignore
 * @internal
 */
export function meshSamplerRepeat(mesh) {
	if (mesh.textureRepeat !== undefined) {
		return mesh.textureRepeat;
	}
	// a projection tiles by nature: its coordinates run with the position
	return mesh._samplesTexture === true &&
		(meshHasUVTransform(mesh) || meshMappingMode(mesh) !== 0)
		? "repeat"
		: undefined;
}

/** two optional colour triples (`emissive`, `specular`) hold the same values */
function sameTriple(a, b) {
	if (a === b) {
		return true;
	}
	if (a === undefined || a === null || b === undefined || b === null) {
		return false;
	}
	return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/**
 * Whether a retained mesh is ALWAYS drawn in the transparent pass, whatever
 * its alpha: an internal decal quad (`_blendedDraw`), an overlay
 * ({@link Mesh#overlay}), or a mesh set `transparent: true`. Any other mesh
 * goes there only when it is faded, unless it is set `transparent: false`.
 * Read by both renderers' `drawMesh` and by the WebGPU pipeline warm-up, so
 * the three agree.
 * @param {object} mesh - the mesh
 * @returns {boolean} true if every draw of it is blended
 * @ignore
 * @internal
 */
export function meshAlwaysBlended(mesh) {
	return (
		mesh._blendedDraw === true ||
		mesh.overlay === true ||
		mesh.transparent === true
	);
}

/**
 * How much nearer the camera an overlay ({@link Mesh#overlay}) is depth
 * tested, in the smallest depth steps the depth buffer can tell apart:
 * WebGL's `polygonOffset` units and WebGPU's `depthBias`, which mean the
 * same thing. It covers the rounding between two surfaces in the same
 * plane that do not share their vertices. Negative is toward the camera.
 * @ignore
 * @internal
 */
export const OVERLAY_DEPTH_BIAS = -2;

/**
 * The part of an overlay's bias that grows with how steeply its depth
 * changes across the screen: WebGL's `polygonOffset` factor and WebGPU's
 * `depthBiasSlopeScale`. A floor seen at a grazing angle changes depth
 * quickly from one pixel to the next, so a fixed bias alone falls short
 * there.
 * @ignore
 * @internal
 */
export const OVERLAY_SLOPE_BIAS = -1;

/**
 * Whether two meshes draw with the same material and pipeline state, so
 * that one instanced draw can stand for both: every mesh property the mesh
 * batchers read when they draw, other than the placement and the tint,
 * which travel per instance (and `blendMode`, which only the transparent
 * pass reads: an opaque draw ignores it). The caller compares the geometry
 * (shared geometry is one object) and the view.
 *
 * A property read by a mesh batcher's draw that is missing here would make
 * grouped meshes draw with another's value: keep the two in step.
 * @param {object} a - a mesh
 * @param {object} b - another mesh
 * @returns {boolean} whether they can share a draw
 * @ignore
 * @internal
 */
export function sameMeshMaterial(a, b) {
	if (a === b) {
		return true;
	}
	return (
		a.texture === b.texture &&
		a.textureRepeat === b.textureRepeat &&
		a.normalMap === b.normalMap &&
		a.normalMapInvertY === b.normalMapInvertY &&
		a.metallic === b.metallic &&
		a.metallicRoughnessMap === b.metallicRoughnessMap &&
		a.roughness === b.roughness &&
		a.alphaMap === b.alphaMap &&
		(a.alphaCutoff || 0) === (b.alphaCutoff || 0) &&
		a.lit === b.lit &&
		a.fog === b.fog &&
		a.cullBackFaces === b.cullBackFaces &&
		a.rightHanded === b.rightHanded &&
		a.depthTest === b.depthTest &&
		a.shininess === b.shininess &&
		a.toonBands === b.toonBands &&
		a.rimLight === b.rimLight &&
		// a `rimColor` that is not a Color draws no rim (`Mesh#_rimInto`)
		(a.rimColor === b.rimColor ||
			(typeof a.rimColor?.equals === "function" &&
				typeof b.rimColor?.equals === "function" &&
				a.rimColor.equals(b.rimColor))) &&
		sameTriple(a.emissive, b.emissive) &&
		sameTriple(a.specular, b.specular) &&
		a.uvMapping === b.uvMapping &&
		a.uvBlendSharpness === b.uvBlendSharpness &&
		a.uvRotation === b.uvRotation &&
		a.uvScale.equals(b.uvScale) &&
		a.uvOffset.equals(b.uvOffset) &&
		a.uvPivot.equals(b.uvPivot)
	);
}
