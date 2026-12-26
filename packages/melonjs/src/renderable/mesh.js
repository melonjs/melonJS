import { game } from "../application/application.ts";
import Camera3d from "../camera/camera3d.ts";
import { Polygon } from "../geometries/polygon.ts";
import {
	createMeshHit,
	rayBox,
	rayTriangles,
	rayTrianglesHit,
} from "../geometries/ray3d.ts";
import { warnOnce } from "../lang/console.ts";
import { gltfMeshSettings } from "../level/gltf/gltf_part.js";
import { getGLTF, getImage, getMTL, getOBJ } from "./../loader/loader.js";
import { specularFromMetallicRoughness } from "./../loader/parsers/pbr.ts";
import { Color } from "../math/color.ts";
import { invertMatrixInto } from "../math/invert4.ts";
import { Matrix3d } from "../math/matrix3d.ts";
import { Vector2d } from "../math/vector2d.ts";
import { Vector3d } from "../math/vector3d.ts";
import {
	convexHull,
	generateNormals,
	normalizeVertices,
	projectVertices,
} from "../math/vertex.ts";
import { AABB3d } from "../physics/broadphase/aabb3d.ts";
import { hasDOM } from "../system/dom.ts";
import { createCanvas } from "./../video/canvas_factory.js";
import { meshHasNormalMap } from "../video/gpu/meshmaterial.js";
import Renderer from "./../video/renderer.js";
import { TextureAtlas } from "./../video/texture/atlas.js";
import Texture2d from "./../video/texture/texture2d.ts";
import GLShader from "../video/webgl/glshader.js";
import {
	aimAlong,
	modelTurn,
	readYaw,
	targetPlace,
	writeYaw,
} from "./facing.ts";
import {
	clampShadowTilt,
	footprintAxes,
	getShadowQuad,
	resolveShadowStretch,
	SHADOW_FADE_SPAN,
	SHADOW_LIFT,
	SHADOW_SPREAD,
	stretchAlong,
	tiltOntoPlane,
} from "./groundshadow.js";
import Renderable from "./renderable.js";
import { shapeMeshSettings } from "./shapegeometry.ts";

/**
 * additional import for TypeScript
 * @import CanvasRenderer from "./../video/canvas/canvas_renderer.js";
 * @import WebGLRenderer from "./../video/webgl/webgl_renderer.js";
 * @import Camera2d from "../camera/camera2d.ts";
 * @import Frustum from "../camera/frustum.ts";
 * @import {Box3d} from "../geometries/box3d.ts";
 * @import {Capsule3d} from "../geometries/capsule3d.ts";
 * @import {Sphere} from "../geometries/sphere.ts";
 * @import {Light3d} from "../lighting/light3d.ts";
 * @import {CompressedImage} from "../loader/parsers/compressed_textures/compressed_image.js";
 * @import { MeshHit, Ray3d } from "../geometries/ray3d.ts";
 */

/** scratch for the three vectors `tiltOntoPlane` turns per shadow */
const _tilted = new Float64Array(3);
/** scratch for a blob's two axes, from `footprintAxes` */
const _footprint = new Float64Array(4);
// the renderer's tint, kept aside while an outline draws in its own colour
const _savedTint = new Color(255, 255, 255, 1);

/**
 * A colour setting in any of the forms a {@link Light3d} takes: a
 * {@link Color} (kept as given), a CSS colour string, or `[r, g, b]` in 0..1.
 * @param {Color|string|number[]|undefined} value - the setting
 * @param {number} r - default red, 0..255
 * @param {number} g - default green, 0..255
 * @param {number} b - default blue, 0..255
 * @returns {Color} the colour
 * @ignore
 * @internal
 */
function toColor(value, r, g, b) {
	if (value instanceof Color) {
		return value;
	}
	if (typeof value === "string") {
		return new Color().parseCSS(value);
	}
	if (Array.isArray(value) || ArrayBuffer.isView(value)) {
		return new Color(value[0] * 255, value[1] * 255, value[2] * 255, 1);
	}
	return new Color(r, g, b, 1);
}

// picking scratch: the model → world matrix, its inverse, and the parent →
// world matrix recovered from what the last draw captured
const _pickWorld = new Float64Array(16);
const _pickInverse = new Float64Array(16);
const _parentToWorld = new Float64Array(16);
/** scratch for one blob axis lengthened along the light */
const _STRETCH = new Float64Array(2);

/**
 * Copy a UV setting into a vector the mesh owns: one number for both axes,
 * `[u, v]`, or anything with `x` and `y` (a `Vector2d`).
 * @param {number|number[]|Vector2d} value - the setting
 * @param {Vector2d} out - the mesh's own vector
 * @param {string} name - the setting's name, for the error
 * @returns {Vector2d} `out`
 * @ignore
 * @internal
 */
function readUV(value, out, name) {
	let x;
	let y;
	if (typeof value === "number") {
		x = value;
		y = value;
	} else if (Array.isArray(value) || ArrayBuffer.isView(value)) {
		x = value[0];
		y = value[1];
	} else if (value !== null && typeof value === "object") {
		x = value.x;
		y = value.y;
	}
	// a NaN here would reach the shader and blank the whole mesh, far from
	// the line that set it
	if (!Number.isFinite(x) || !Number.isFinite(y)) {
		throw new TypeError(
			`Mesh: ${name} takes a number, [u, v] or a Vector2d of finite numbers`,
		);
	}
	return out.set(x, y);
}

/**
 * Check a number setting of the UV API, as `readUV` checks a vector one: a
 * NaN or an infinity here would reach the shader the same way.
 * @param {number} value - the setting
 * @param {string} name - the setting's name, for the error
 * @param {number} [min=-Infinity] - the smallest value it takes
 * @returns {number} `value`
 * @ignore
 * @internal
 */
function readFinite(value, name, min = -Infinity) {
	if (!Number.isFinite(value) || value < min) {
		throw new TypeError(
			min === -Infinity
				? `Mesh: ${name} takes a finite number`
				: `Mesh: ${name} takes a finite number of at least ${min}`,
		);
	}
	return value;
}

/**
 * Read a `uvMapping` setting. An unknown name is the default, `"uv"`, as
 * `outlineMode` treats its own, and the console says so once: kept as it was,
 * it would switch the projection path on (normals generated, the lit
 * pipeline) while the shaders read it as `"uv"`.
 * @param {string} value - the setting
 * @returns {string} `"uv"`, `"object"` or `"world"`
 * @ignore
 * @internal
 */
function readMapping(value) {
	if (value === "uv" || value === "object" || value === "world") {
		return value;
	}
	warnOnce(
		`melonJS: a mesh's \`uvMapping\` is "uv", "object" or "world"; "${value}" draws with "uv".`,
	);
	return "uv";
}

/**
 * Copy a caller's normal into a vector this mesh owns, normalized.
 *
 * Copied rather than retained, the way {@link Light3d} treats its own
 * vectors: a game that keeps mutating the array it passed would otherwise be
 * steering this mesh's shadow by accident.
 * @param {number[]|Vector3d} value - the normal to read
 * @returns {Vector3d} a vector owned by the mesh
 * @ignore
 * @internal
 */
function readShadowNormal(value) {
	const out = Array.isArray(value)
		? new Vector3d(value[0], value[1], value[2])
		: new Vector3d(value.x, value.y, value.z);
	const length = Math.hypot(out.x, out.y, out.z);
	// a zero normal describes no plane at all; fall back to level rather than
	// dividing by it
	// `div`, not `scale(1 / length)`: `scale` leaves z alone unless told
	return length > 1e-6 ? out.div(length) : out.set(0, -1, 0);
}

/**
 * Take a floor anchor as an array or a `Vector3d` and keep a copy.
 *
 * A copy rather than the caller's object, like `readShadowNormal` above and
 * for the same reason: a game placing these from its own scratch vector
 * every frame would otherwise have every shadow in the scene share one point.
 * @param {number[]|Vector3d} value - the point on the floor
 * @returns {Vector3d} this mesh's own copy of it
 * @ignore
 * @internal
 */
function readShadowPoint(value) {
	const out = Array.isArray(value)
		? new Vector3d(value[0], value[1], value[2])
		: new Vector3d(value.x, value.y, value.z);
	// Checked, as `shadowScale`, `shadowOffset` and `readShadowNormal` all
	// are. A non-finite component lands straight in the quad's translation
	// and puts NaN geometry into a batch shared with every other blob, which
	// surfaces as the whole pass vanishing rather than as one bad shadow.
	//
	// It does NOT catch a 2D value: `Vector3d` defaults a missing `z` to 0,
	// which is finite, so a `Vector2d` or a two-element array lands the
	// point silently on the `z = 0` plane.
	if (
		!Number.isFinite(out.x) ||
		!Number.isFinite(out.y) ||
		!Number.isFinite(out.z)
	) {
		throw new Error(
			"melonJS: shadowGroundPoint needs three finite components; got " +
				`(${out.x}, ${out.y}, ${out.z})`,
		);
	}
	return out;
}

/**
 * The floor normal the blob is laid on, clamped or not.
 *
 * The 75 degree ceiling exists because a blob tilted toward the VIEWER goes
 * edge-on and disappears, and it measures that tilt from world up, which is
 * only the same thing in a world whose camera looks down the Y axis. A
 * `Camera3d` posed freely, around a sphere say, breaks that: a floor 146
 * degrees from world up can face the camera squarely, and clamping it lays
 * the blob at an angle the surface never had.
 *
 * So the ceiling holds for `shadowGroundY`, where a steep normal has no
 * well-defined plane to go with a bare height, and is lifted once the game
 * has named the floor outright with `shadowGroundPoint`: a point and a normal
 * are a plane, with nothing left to guess. A blob that does end up edge-on
 * is then simply not seen, which is what being edge-on means.
 * @param {Vector3d} normal - the floor's up normal, already unit length
 * @param {boolean} anchored - whether `shadowGroundPoint` named the floor
 * @param {Float64Array} out - receives the normal to use
 * @ignore
 * @internal
 */
function readShadowPlaneNormal(normal, anchored, out) {
	if (anchored) {
		out[0] = normal.x;
		out[1] = normal.y;
		out[2] = normal.z;
		return;
	}
	// clamped toward up rather than refused; see `clampShadowTilt`
	clampShadowTilt(normal.x, normal.y, normal.z, out);
}

// reusable matrix for combining projection × model in draw()
const _combinedMatrix = new Matrix3d();

// Resolve any acceptable texture input (TextureAtlas, image / canvas
// object, or asset name) to a cached `TextureAtlas`. Throws if nothing
// resolves — Mesh requires a texture binding for its GL pipeline.
/**
 * The same triangles, wound the other way round: a copy of an index array
 * with the last two corners of each triangle swapped.
 *
 * The copy is made by the array itself, so it is of the same kind: a mesh of
 * more than 65535 vertices keeps its 32-bit indices, which a `Uint16Array`
 * would cut short.
 * @param {Uint16Array|Uint32Array|number[]} indices - three indices a triangle
 * @returns {Uint16Array|Uint32Array|number[]} the reversed copy
 * @ignore
 */
function reversedWinding(indices) {
	const reversed = indices.slice();
	for (let i = 0; i + 2 < indices.length; i += 3) {
		reversed[i + 1] = indices[i + 2];
		reversed[i + 2] = indices[i + 1];
	}
	return reversed;
}

/**
 * Normalize a `vertexColors` setting to the packed form both batchers read.
 *
 * A length mismatch throws rather than being padded or truncated: a short
 * array leaves the tail of the mesh reading whatever the buffer held, which
 * shows up as a handful of oddly-lit faces and gets debugged as a lighting
 * problem rather than a length one.
 * @param {Uint32Array|Color[]|number[]} source - packed colours, or one Color per vertex
 * @param {number} vertexCount - how many vertices the mesh has
 * @returns {Uint32Array} one packed RGBA8 colour per vertex
 * @ignore
 * @internal
 */
function packVertexColors(source, vertexCount) {
	if (source.length !== vertexCount) {
		throw new Error(
			`Mesh: vertexColors has ${source.length} entries, expected ${vertexCount} (one per vertex)`,
		);
	}
	if (source instanceof Uint32Array) {
		return source;
	}
	const packed = new Uint32Array(vertexCount);
	for (let i = 0; i < vertexCount; i++) {
		const entry = source[i];
		packed[i] = typeof entry === "number" ? entry : entry.toUint32(entry.alpha);
	}
	return packed;
}

// `framewidth`/`frameheight` define the spritesheet cell size (defaulting
// to the whole image); a subclass like Sprite3d passes them so the atlas
// carries an animation frame grid.
function resolveTextureAtlas(src, framewidth, frameheight) {
	if (src instanceof TextureAtlas) {
		return src;
	}
	// a non-atlas Texture2d (e.g. a procedural NoiseTexture2d) is bound via its
	// baked source; an image/canvas object flows through; a {string} is a key.
	let image;
	if (src instanceof Texture2d) {
		image = src.getTexture();
	} else if (typeof src === "object") {
		image = src;
	} else {
		image = getImage(src);
	}
	if (!image) {
		throw new Error("Mesh: '" + src + "' image/texture not found!");
	}
	return game.renderer.cache.get(image, {
		framewidth: framewidth || image.width,
		frameheight: frameheight || image.height,
	});
}

/**
 * Normalize an emissive color input (`[r, g, b]` array / Float32Array, or
 * nullish) into a `Float32Array(3)`, or `undefined` when there's no emission
 * (nullish or all-zero) so the Mesh stays on the lean no-emissive path.
 * @param {number[]|Float32Array|undefined|null} src
 * @returns {Float32Array|undefined}
 * @ignore
 * @internal
 */
function toEmissive(src) {
	if (src === undefined || src === null) {
		return undefined;
	}
	const r = src[0] || 0;
	const g = src[1] || 0;
	const b = src[2] || 0;
	if (r === 0 && g === 0 && b === 0) {
		return undefined;
	}
	return new Float32Array([r, g, b]);
}

/**
 * Resolve an OBJ material group into a draw descriptor. Builds the
 * group's tint from the MTL's `Kd` (defaults to white if missing) and
 * its opacity from `d`. Returns a self-contained record carrying the
 * index slice + color state; the group's own diffuse texture is filled
 * in afterwards by {@link buildTextureGroups}, once the mesh-level
 * fallback texture is known.
 * @param {{materialName: string|null, start: number, count: number}} group
 * @param {object} materials - MTL material table keyed by material name
 * @returns {{materialName: string|null, start: number, count: number, tint: Color, opacity: number}} draw descriptor for this group
 * @ignore
 * @internal
 */
function resolveGroupMaterial(group, materials) {
	const mat = group.materialName ? materials[group.materialName] : null;
	const tint = new Color(255, 255, 255, 1);
	let opacity = 1;
	if (mat) {
		if (mat.Kd) {
			tint.setColor(
				Math.round(mat.Kd[0] * 255),
				Math.round(mat.Kd[1] * 255),
				Math.round(mat.Kd[2] * 255),
			);
		}
		if (typeof mat.d === "number" && mat.d < 1) {
			opacity = mat.d;
		}
	}
	return {
		materialName: group.materialName,
		start: group.start,
		count: group.count,
		tint,
		opacity,
		texture: undefined,
	};
}

/**
 * Resolve each material group's own diffuse texture (`map_Kd`) and reduce
 * the result to the shortest list of index ranges that have to be drawn
 * with distinct textures (#1573).
 *
 * A group whose material declares no `map_Kd` keeps the mesh-level texture,
 * so a model mixing textured and `Kd`-only materials still draws in one
 * binding wherever it can. Adjacent ranges resolving to the same
 * `TextureAtlas` are merged — the atlas cache is keyed by image, so two
 * materials pointing at one file coalesce by identity rather than by
 * comparing names — and a model that ends up with a single texture returns
 * `undefined`, which keeps the common single-material case on exactly the
 * draw-call count it had before.
 *
 * A `map_Kd` naming an image that was never preloaded warns and falls back
 * to the mesh texture rather than throwing: only the first material's
 * `map_Kd` used to be resolved at all, so a partially-preloaded model that
 * rendered before must keep rendering.
 * @param {Array<object>} groups - the material groups, mutated in place to carry their resolved `texture`
 * @param {object} materials - MTL material table keyed by material name
 * @param {TextureAtlas} shared - the mesh-level texture, used by groups with no `map_Kd` of their own
 * @param {TextureAtlas|undefined} sharedNormal - the mesh-level normal map, used by groups with no `map_bump` of their own
 * @param {number} [framewidth] - spritesheet cell width, as passed to the Mesh
 * @param {number} [frameheight] - spritesheet cell height, as passed to the Mesh
 * @returns {Array<{texture: TextureAtlas, start: number, count: number, normalMap: TextureAtlas|undefined}>|undefined} the per-texture draw ranges, or `undefined` when one binding covers the whole mesh
 * @ignore
 * @internal
 */
function buildTextureGroups(
	groups,
	materials,
	shared,
	sharedNormal,
	framewidth,
	frameheight,
) {
	let distinct = false;
	for (const group of groups) {
		const mat = group.materialName ? materials[group.materialName] : null;
		let texture = shared;
		if (mat?.map_Kd) {
			try {
				texture = resolveTextureAtlas(mat.map_Kd, framewidth, frameheight);
			} catch {
				console.warn(
					`melonJS: Mesh material "${group.materialName}" references the texture "${mat.map_Kd}", which is not loaded — that material falls back to the mesh texture`,
				);
			}
		}
		group.texture = texture;
		// The group's own normal map, resolved the same way and just as
		// tolerantly — a missing one costs the surface detail, not the model.
		// Falls back to the MESH-level map exactly as the texture above falls
		// back to `shared`: a `settings.normalMap` is a statement about the
		// whole mesh, and a material that declares no `map_bump` of its own
		// has nothing to override it with. Usually that fallback is
		// `undefined`, which is the filler.
		group.normalMap = sharedNormal;
		if (mat?.map_bump) {
			try {
				group.normalMap = resolveTextureAtlas(
					mat.map_bump,
					framewidth,
					frameheight,
				);
			} catch {
				console.warn(
					`melonJS: Mesh material "${group.materialName}" references the normal map "${mat.map_bump}", which is not loaded — that material shades from its vertex normals`,
				);
			}
		}
		// only geometry that actually draws can make a split necessary. A
		// group differing ONLY by its normal map still needs its own range:
		// merging it would shade one material with another's surface detail
		if (
			(texture !== shared || group.normalMap !== sharedNormal) &&
			group.count > 0
		) {
			distinct = true;
		}
	}
	if (distinct === false) {
		return undefined;
	}

	const slices = [];
	for (const group of groups) {
		// an empty group (two `usemtl` directives in a row) would emit a
		// zero-index draw and, worse, break the adjacency test below
		if (group.count === 0) {
			continue;
		}
		const previous = slices[slices.length - 1];
		if (
			previous !== undefined &&
			previous.texture === group.texture &&
			previous.normalMap === group.normalMap &&
			previous.start + previous.count === group.start
		) {
			previous.count += group.count;
		} else {
			slices.push({
				texture: group.texture,
				start: group.start,
				count: group.count,
				normalMap: group.normalMap,
			});
		}
	}
	// A single surviving range still needs the plan when its texture is not
	// the mesh-level one — the whole model draws with that material, and
	// returning `undefined` here would hand it back to `mesh.texture`.
	// Reachable when an empty group precedes the only drawing one.
	if (slices.length > 1) {
		return slices;
	}
	return slices.length === 1 &&
		(slices[0].texture !== shared || slices[0].normalMap !== sharedNormal)
		? slices
		: undefined;
}

/**
 * Everything {@link Mesh} takes.
 *
 * Split out of the constructor's own `@param` list so a subclass that
 * forwards these wholesale — {@link InstancedMesh} does — can say so in its
 * type, instead of restating 27 entries that would then drift apart.
 * @typedef {object} MeshSettings
 * @property {string} [model] - name of a preloaded model: an OBJ (type "obj"), or a glTF of one part (type "gltf" or "glb"; see `node` for a larger one). Vertex normals come with it — the file's own, or for an OBJ without any, generated from its faces — so a model can be `lit`. A glTF brings its texture and material too, is kept at the size it was modelled at times `scale` (or fitted to `width` and `height` when those are given instead), and is turned into the engine's space (`rightHanded`). Its own origin is what `x` and `y` place. Any setting given here wins over the file's.
 * @property {string|number} [node] - with a glTF `model` of several parts, the one to draw: its name, or its index in the `nodes` of {@link loader.getGLTF}. To draw them all, or to play the file's animations, use a {@link GLTFModel}.
 * @property {Box3d|Sphere|Capsule3d} [shape] - a shape to draw, at its own size and place, instead of a `model`: a floor, a wall, a crate, a ball. The one a body collides with can be given to both, and a {@link Box3d} with no height is a flat floor. It comes with its normals, so it can be `lit`, and with texture coordinates that show the whole texture on each face of a box, and once round a ball: `uvScale` repeats it, and `uvMapping: "object"` spreads it evenly over sides of different sizes.
 * @property {Float32Array|number[]} [vertices] - vertex positions as x,y,z triplets (alternative to `model`)
 * @property {Float32Array|number[]} [uvs] - texture coordinates as u,v pairs (alternative to `model`)
 * @property {Uint16Array|Uint32Array|number[]} [indices] - triangle vertex indices (alternative to `model`). A `Uint32Array` is preserved as-is for meshes past 65535 vertices — which is what the glTF parser emits for them — while a plain array is materialized as `Uint16Array`
 * @property {HTMLImageElement|HTMLCanvasElement|ImageBitmap|CompressedImage|Texture2d|TextureAtlas|string} [texture] - the texture to apply (image name, any image the loader returns, or TextureAtlas). If omitted and settings.material is provided, the texture is resolved from the MTL material's map_Kd. Passing this pins ONE binding over the whole model, which on a multi-material model suppresses the per-material texture split — see {@link Mesh#textureGroups}.
 * @property {string} [material] - name of a preloaded MTL material (via loader.preload with type "mtl"). When provided, the diffuse texture (map_Kd), tint color (Kd), and opacity (d) are automatically applied. On a multi-material model each material's own `map_Kd` is bound for its own slice of the geometry (#1573) and each `Kd` is baked per-vertex, so one `Mesh` renders the whole model.
 * @property {number} [width] - display width in pixels. With normalization on (the default) the model is scaled to fit this size; with `normalize: false` this is the uniform pixels-per-unit scale applied to the raw geometry. With `normalize: false` and an explicit `scale`, an omitted `width`/`height` is derived from the GEOMETRY's own extent, the way a Sprite takes its size from its frame — a mesh that reports no extent misleads frustum culling, pointer picking and the physics broadphase alike.
 * @property {number} [height] - display height in pixels (normalized models only; ignored when `normalize: false`)
 * @property {boolean} [cullBackFaces=true] - enable backface culling
 * @property {boolean} [normalize=true] - fit the source geometry into a `[-0.5, 0.5]` unit cube before scaling, so `width`/`height` behave like a Sprite. Set `false` to keep the geometry's real-world coordinates — required when several meshes share one coordinate space (e.g. nodes of an imported glTF scene) so their relative scale and layout are preserved.
 * @property {number} [scale] - world-space scale (pixels per source unit) for the Camera3d path; defaults to `width`. Set this when `width`/`height` describe the renderable's world bounds (frustum culling) rather than the geometry scale — see {@link Mesh#meshScale}.
 * @property {boolean} [rightHanded=false] - treat the source as right-handed (Y-up, e.g. glTF) under the `Camera3d` world path. The default Y-up→Y-down bridge negates Y only (a reflection, which mirrors the scene left/right); `true` negates Y **and** Z (a rotation) so chirality is preserved and the result matches the authoring tool. See {@link Mesh#rightHanded}.
 * @property {"+z"|"-z"} [front="+z"] - the side of its file the model faces, for `yaw`, `lookAt` and a camera's `followRotation`. See {@link Mesh#front}.
 * @property {string} [textureRepeat] - texture wrap mode (`"repeat"` / `"repeat-x"` / `"repeat-y"` / `"no-repeat"`) this mesh samples its texture with (per-mesh — it does not modify the shared texture, so other meshes/sprites using the same image are unaffected). Use `"repeat"` when the geometry's UVs fall outside the `[0, 1]` range and rely on the texture tiling (e.g. glTF assets, whose default sampler wrap is REPEAT) — otherwise the texture clamps to its edge texels and looks flat. Omit it on a mesh with a UV transform (`uvScale`, `uvOffset` or `uvRotation` away from their defaults) and the mesh samples with `"repeat"`, so the texture tiles. Ignored for the white-pixel fallback. Note: REPEAT on a non-power-of-two texture requires WebGL 2.
 * @property {number|number[]|Vector2d} [uvScale=[1, 1]] - how many times the texture repeats across the mesh's texture coordinates: `[4, 1]` tiles it four times along U, a single number tiles both axes alike, and `[1 / 4, 1 / 4]` shows a quarter of it (one frame of a 4 × 4 sheet). Applied to the coordinates when the mesh is drawn, never to the geometry. See {@link Mesh#uvScale} for the whole transform.
 * @property {number|number[]|Vector2d} [uvOffset=[0, 0]] - shifts the texture, in texture units: 1 is the texture's whole width (or height). Change it every frame to scroll a river, a conveyor belt or clouds. See {@link Mesh#uvOffset}.
 * @property {number} [uvRotation=0] - turns the texture coordinates by this many radians about `uvPivot`. See {@link Mesh#uvRotation}.
 * @property {string} [uvMapping="uv"] - where the texture coordinates come from: `"uv"`, the mesh's own; `"object"`, the texture projected along the mesh's own axes, so it moves and turns with the mesh; `"world"`, projected along the world's axes, so it stays put as the mesh moves and every surface shows the same texel density whatever its size. `uvScale` then counts repeats per unit. Needs a `Camera3d`. See {@link Mesh#uvMapping}.
 * @property {number} [uvBlendSharpness=1] - with `uvMapping` "object" or "world", how sharply the three projections blend where the surface turns: higher is a harder seam. See {@link Mesh#uvBlendSharpness}.
 * @property {number|number[]|Vector2d} [uvPivot=[0, 0]] - the point, in texture coordinates, that `uvRotation` turns about and `uvScale` scales from. `[0.5, 0.5]` is the middle of a texture mapped once across the surface. See {@link Mesh#uvPivot}.
 * @property {string} [textureFilter] - texture magnification filter (`"nearest"` for crisp pixel-art upscaling, `"linear"` for smooth) applied to every texture the mesh draws with: its texture, and its normal, opacity and metallic-roughness maps. Omit to keep the renderer's global `antiAlias` default. On the mesh path, linear filtering also samples a generated mip chain with trilinear minification and 4× anisotropy (distant geometry stops shimmering, and a distant normal-mapped surface stops sparkling) — `"nearest"` opts out, keeping crisp pixel-art models on hard level-0 sampling. GPU backends only (ignored by the Canvas renderer).
 * @property {number} [alphaCutoff=0] - alpha cutout threshold. Fragments whose final alpha is below this value are discarded (hard-edged cutout — foliage, fences, decals — with no blending or sorting). `0` disables the cutout. Set automatically by the glTF loader from a material's `alphaMode: "MASK"`. GPU mesh path only (WebGL and WebGPU; the Canvas renderer ignores it).
 * @property {number[]|Float32Array} [emissive] - emissive (self-illumination) color `[r, g, b]` (0..1, may exceed 1 for HDR glow) added on top of the lit/unlit color so the surface glows regardless of scene lights (neon, lava, screens). Omit / all-zero for no emission. Set automatically by the glTF loader (`emissiveFactor`) and OBJ loader (MTL `Ke`). GPU mesh path only (WebGL and WebGPU; the Canvas renderer ignores it).
 * @property {boolean} [lit=false] - shade this mesh with the scene's {@link Light3d} lights (the lit mesh pipeline) instead of rendering fullbright. Set automatically by the glTF importer when the scene carries a directional, point or spot light. With `lit` on and no lights present the batcher uploads a white ambient, so the result is indistinguishable from unlit.
 * @property {Uint32Array|Color[]|number[]} [vertexColors] - per-vertex colour, one entry per vertex, multiplied into {@link Mesh#tint}. Either packed RGBA8 (`Uint32Array`, the form the batchers read — no conversion) or one {@link Color} per vertex. Omit for plain white. Lets a single mesh carry a gradient — fading a terrain toward the sky with distance, darkening a crease — which a per-object `tint` cannot express. An explicit value wins over the colours a multi-material OBJ bakes from its MTL.
 * @property {number[]|Float32Array} [normals] - per-vertex normals for the lit path. An explicit value wins over the ones an OBJ or glTF source supplies; omit it and they are taken from the model, or generated from the geometry when the mesh is `lit`. Generated normals average per vertex where faces share vertices (smooth shading) and equal the face normal where they do not (flat shading) — the geometry decides, not a flag.
 * @property {number[]|Float32Array|undefined} [baseColorFactor] - the material's base colour factor `[r, g, b]` in 0..1, LINEAR, applied as the mesh tint. That is the form a glTF material states it in (spec 3.9.2) and the form the loader hands back, so a mesh built from a node passes the node's own field straight through. It is ENCODED rather than scaled: a linear factor pushed through `tint.setColor` by multiplying by 255 renders every untextured material 60 to 70 counts too dark in the midtones, which reads as a lighting fault and gets debugged as one. For an ordinary sRGB colour use {@link Renderable#setTint}. The type admits `undefined` deliberately: the loader declares the field optional, so `baseColorFactor: node.baseColorFactor` is the headline use and it has to compile for a consumer building under `exactOptionalPropertyTypes`.
 * @property {number[]|Float32Array} [specular] - specular color `[r, g, b]` (0..1) for the lit path. Set by the OBJ loader from MTL `Ks`, and derived from glTF metallic/roughness.
 * @property {number} [shininess=0] - specular exponent for the lit path (MTL `Ns`). `0` for a fully diffuse surface.
 * @property {number} [metallic=0] - how much the surface is a metal, `0` (paint, plastic, stone) to `1` (a metal): a metal reflects the camera's sky tinted by its own colour and keeps none of its diffuse colour. Read from glTF `metallicFactor` and MTL `Pm`. Needs `lit` and a {@link Camera3d#setSky} sky. See {@link Mesh#metallic}.
 * @property {number} [roughness=1] - how rough the surface is, `0` (a mirror) to `1` (fully matte): the rougher, the blurrier its reflection of the camera's sky. Read from glTF `roughnessFactor` and MTL `Pr`. Needs `lit` and a {@link Camera3d#setSky} sky. See {@link Mesh#roughness}.
 * @property {HTMLImageElement|HTMLCanvasElement|ImageBitmap|Texture2d|TextureAtlas|string} [metallicRoughnessMap] - metallic (blue) and roughness (green) per texel, scaling `metallic` and `roughness`, laid out as glTF's `metallicRoughnessTexture` (which the glTF loader reads into it). See {@link Mesh#metallicRoughnessMap}.
 * @property {boolean} [pickable] - set `false` to have {@link Camera3d#pick} pass over this mesh, `true` to have it picked. Omit for the default: picked, unless it is an `overlay` (see {@link Mesh#pickable})
 * @property {number} [toonBands=0] - cel (toon) shading for the lit path: the light on the surface is cut into this many flat bands, from unlit to fully lit, and a specular highlight becomes a hard-edged spot. `0` (or anything under 2) is the usual smooth shading. Needs `lit` and a `Camera3d`.
 * @property {number} [outlineWidth=0] - draw an outline this many world units (pixels) wide around the mesh's silhouette, the inked edge of a cartoon look — an "inverted hull" drawn behind it. `0` for none. `Camera3d` only; not drawn by an `InstancedMesh` or a `Sprite3d`.
 * @property {Color|string|number[]} [outlineColor="#000000"] - the outline's colour: a {@link Color}, a CSS colour string, or `[r, g, b]` in 0..1.
 * @property {string} [outlineMode="world"] - what `outlineWidth` is measured in: `"world"` units, so the line thins with distance like the mesh, or `"screen"` pixels, so it stays the same thickness on screen (see {@link Mesh#outlineMode}).
 * @property {number} [rimLight=0] - a rim light for the lit path: a glow along the silhouette, where the surface turns away from the camera, this strong (`0` for none, `1` the full {@link Mesh#rimColor}). Needs `lit` and a `Camera3d`.
 * @property {Color|string|number[]} [rimColor="#ffffff"] - the rim light's colour: a {@link Color}, a CSS colour string, or `[r, g, b]` in 0..1.
 * @property {HTMLImageElement|HTMLCanvasElement|ImageBitmap|Texture2d|TextureAtlas|string} [normalMap] - tangent-space normal map (MTL `map_bump`/`bump`/`norm`, glTF `normalTexture`), perturbing the lit path's shading normal per fragment, read OpenGL-style (green toward the top of the image). Needs `lit` to have any effect, and a `Camera3d`. See the [Material Textures example](https://melonjs.github.io/melonJS/examples/material-textures/).
 * @property {boolean} [normalMapInvertY=false] - read the `normalMap` DirectX-style, its green channel toward the bottom of the image (the reading every normal map got before melonJS 20.22). See {@link Mesh#normalMapInvertY}.
 * @property {HTMLImageElement|HTMLCanvasElement|ImageBitmap|Texture2d|TextureAtlas|string} [alphaMap] - per-texel opacity map, sampled in addition to the diffuse texture (MTL `map_d`).
 * @property {boolean} [castGroundShadow] - give this mesh a blob ground shadow, overriding the application's `castGroundShadow` setting in both directions. Omit to inherit. Needs a GPU backend and a `Camera3d`.
 * @property {boolean} [autoInstancing] - whether this mesh may share one instanced draw with the meshes of the same geometry and material, overriding the application's `autoInstancing` setting in both directions. Omit to inherit (on). See {@link Mesh#autoInstancing}.
 * @property {boolean} [transparent] - draw in the transparent pass (blended, back-to-front, no depth write). Omit and a mesh goes transparent whenever its draw alpha is fractional; `true` for soft-alpha textures; `false` to stay opaque however faded
 * @property {boolean} [depthTest=true] - whether geometry in front of this mesh hides it. `false` draws it over whatever is already there, for a glow or a label that has no surface to be occluded ON. Separate from the depth WRITE the transparent pass turns off on its own. Transparent pass only, GPU backends only
 * @property {boolean} [overlay=false] - draw this mesh on the surface it lies on, such as a highlight on a floor tile or a road marking: after every opaque mesh, nudged toward the camera so it neither disappears nor flickers. It is not picked and casts no ground shadow unless `pickable` or `castGroundShadow` says so. See {@link Mesh#overlay}.
 * @property {boolean} [fog] - set `false` to exempt this mesh from the camera's distance fog ({@link Camera3d#setFog}); omit to fog whenever the camera does
 * @property {number} [shadowGroundY] - world Y of the floor the shadow lands on. Omit and the blob sits at the object's own base at full strength; set it and the blob shrinks and fades as the object rises, and is not drawn once the whole object is under that floor. Render space is Y-down, so the floor is a **greater** Y than the object above it.
 * @property {number} [shadowOpacity=0.45] - opacity of the shadow directly beneath the object, before any height fade.
 * @property {number} [shadowScale=1] - multiplier for the ground shadow's footprint. Non-positive or non-finite values hide the shadow without hiding the mesh.
 * @property {number} [shadowOffset=0] - how far to slide the shadow along `shadowDirectionX`/`shadowDirectionZ`, in multiples of the blob's own radius, for the look of a light that is not directly overhead. A ratio rather than a world distance so one value serves casters of any size. Honoured only when the floor has been named, by `shadowGroundY` or by `shadowGroundPoint`, since the blob is a flat quad and sliding it off a plane the game has NOT named puts it somewhere there is no floor. On an `InstancedMesh` it is one throw for the whole set.
 * @property {number} [shadowStretch=1] - how much longer the blob is along `shadowDirectionX`/`shadowDirectionZ`, for the look of a low light. Clamped to 3, and the shadow fades as it stretches. On an `InstancedMesh` it is one stretch for the whole set.
 * @property {number} [shadowDirectionX=0] - x of the ground direction the shadow is cast along. Together with `shadowDirectionZ`, zero length means no offset and no stretch.
 * @property {number} [shadowDirectionZ=0] - z of the ground direction the shadow is cast along.
 * @property {number[]|Vector3d} [shadowGroundPoint] - the point on the floor the blob lands on, for ground that is not flat. Supersedes `shadowGroundY`, which can only put the blob on the caster's own vertical column; anywhere "down" is not world down, such as on a sphere, that lands the blob beside its caster rather than under it. Names a floor the same way `shadowGroundY` does, so `shadowOffset` and the height fade work with it.
 * @property {number[]|Vector3d} [shadowGroundNormal] - the UP normal of the floor the shadow lands on, for a surface that is not level. Needs the floor to be named, by `shadowGroundY` or by `shadowGroundPoint`; this says which way it faces. Defaults to world up. The tilt is clamped at 75 degrees alongside `shadowGroundY`, and NOT clamped alongside `shadowGroundPoint`, which states the plane outright. On an `InstancedMesh` one plane serves the whole set, through the set's origin at `shadowGroundY`, so a scatter over curved ground is one set per facet.
 * @property {Light3d} [shadowLight] - a {@link Light3d} to take the direction from instead of setting it by hand. Read every draw, so a moving sun carries the shadow with it. Nothing is inferred from the scene: no light here means no direction.
 */

/**
 * The settings with their geometry found: the `model` they name, as they are
 * for an OBJ and filled in from the file for a glTF, or the `shape` they hold.
 * @param {MeshSettings} settings - the mesh settings
 * @returns {MeshSettings} the settings to build the mesh from
 * @throws {Error} if no model is loaded under that name, or if it is given a
 * shape as well
 * @ignore
 * @internal
 */
function resolveModel(settings) {
	if (settings.shape !== undefined) {
		const { shape, ...own } = settings;
		if (own.model !== undefined) {
			throw new Error("Mesh: give it a `shape` or a `model`, not both");
		}
		return { ...shapeMeshSettings(shape), ...own };
	}
	if (typeof settings.model !== "string" || getOBJ(settings.model)) {
		return settings;
	}
	const data = getGLTF(settings.model);
	if (!data) {
		throw new Error(
			`Mesh: '${settings.model}' model not found: load it first, as an "obj", "gltf" or "glb" asset`,
		);
	}
	return gltfMeshSettings(data, settings);
}

/**
 * The width and height a mesh should report, filling in from the GEOMETRY what
 * the caller did not declare — the way a Sprite takes its size from its frame.
 *
 * Undeclared dimensions fall through as `0`, which leaves the mesh reporting a
 * ZERO-SIZE box at its position while drawing at full size. Everything that
 * reads `getBounds()` is then wrong about it: frustum culling, pointer picking,
 * and the physics broadphase, which files every item by its bounds and cannot
 * place one that claims no extent.
 *
 * Scoped to `normalize: false` with an explicit `scale`, which is the case that
 * both bites and is answerable: the geometry keeps real-world coordinates, so
 * the size is known exactly and simply was not being asked for. A normalized
 * mesh is fitted to the `width` it is given, and `width` is documented as
 * required there, so there is nothing to infer. Requiring an explicit `scale`
 * also keeps `meshScale` — which falls back to `this.width` — reading exactly
 * what it read before.
 *
 * Computed here rather than assigned in the constructor because `Mesh` shadows
 * `Polygon#normals` with its own vertex-normal `Float32Array`: the `width`
 * setter calls `Polygon#recalc`, which walks that array expecting `Vector2d`s.
 * @param {object} settings - the mesh settings
 * @returns {number[]} the `[width, height]` to hand to the Rect constructor
 * @ignore
 * @internal
 */
function declaredSize(settings) {
	const width = settings.width;
	const height = settings.height;
	if (
		settings.normalize !== false ||
		typeof settings.scale !== "number" ||
		(width > 0 && height > 0)
	) {
		return [width, height];
	}
	const vertices =
		typeof settings.model === "string"
			? getOBJ(settings.model)?.vertices
			: settings.vertices;
	if (!vertices || vertices.length < 3) {
		return [width, height];
	}
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	for (let i = 0; i < vertices.length; i += 3) {
		if (vertices[i] < minX) {
			minX = vertices[i];
		}
		if (vertices[i] > maxX) {
			maxX = vertices[i];
		}
		if (vertices[i + 1] < minY) {
			minY = vertices[i + 1];
		}
		if (vertices[i + 1] > maxY) {
			maxY = vertices[i + 1];
		}
	}
	return [
		width > 0 ? width : (maxX - minX) * settings.scale,
		height > 0 ? height : (maxY - minY) * settings.scale,
	];
}

/**
 * A renderable object for displaying textured triangle meshes.
 * Supports loading from Wavefront OBJ models (via `loader.preload` with type "obj"),
 * from glTF models of one part (type "gltf" or "glb"; a {@link GLTFModel} draws
 * the others), or from raw geometry data (vertices, uvs, indices).
 * Includes a built-in perspective projection and supports 3D transforms
 * through the standard Renderable API (`rotate`, `scale`, `translate`).
 * Built for the GPU backends, WebGL 2 and WebGPU, with hardware depth
 * testing, lighting and the full material set: target one of them. The
 * Canvas renderer still draws a mesh under a 2D camera, as a last-resort
 * fallback rather than a target: CPU-projected, sorted a triangle at a time
 * (painter's algorithm, no depth buffer), unlit, one texture per mesh, and
 * slower as the triangle count grows. It does not draw under a
 * {@link Camera3d}, which needs a depth buffer.
 *
 * **Retained rendering** — under a {@link Camera3d} on a GPU backend
 * (`renderer.supportsRetainedMesh`), the mesh's model-space geometry is
 * uploaded to GPU buffers **once** and every frame just draws it by
 * reference: placement, camera, tint, alpha and emissive all ride
 * per-draw uniforms, so moving, rotating, scaling or re-tinting a mesh
 * never re-uploads geometry (near-zero per-frame allocation). Editing
 * the geometry itself in place is still possible — signal it with
 * {@link Mesh#needsUpdate} and the GPU copy refreshes on the next draw.
 * Under a 2D camera (or on Canvas) the mesh instead re-projects its
 * vertices on the CPU each frame — same API, the camera and backend
 * decide the path.
 *
 * **Pivot — transforms are applied about the mesh's local origin `(0, 0, 0)`,
 * NOT a normalized anchor point.** Unlike a {@link Sprite} (whose
 * {@link Renderable#anchorPoint} recenters a `width`×`height` box), a mesh has
 * real vertex coordinates, so rotation and scale pivot around the model origin
 * the geometry is authored against — the standard convention for 3D meshes.
 * Place the origin where you want the pivot at authoring time (or nest the
 * mesh under a transformed parent to pivot elsewhere). Consequently, on the
 * `Camera3d` world-space path the mesh opts out of the anchor offset entirely
 * (see {@link Renderable#applyAnchorTransform}); the legacy 2D path still
 * honors `anchorPoint` for backward compatibility. Subclasses that bake the
 * anchor into their vertex data instead (e.g. {@link Sprite3d}, via the
 * internal `_anchorBaked` flag) opt out on **both** paths — for those, the
 * vertex bake is the single anchoring mechanism.
 * @example
 * // meshes are built for the GPU backends: AUTO picks WebGPU or WebGL 2,
 * // and only falls back to Canvas on a device with neither
 * const app = new Application(1024, 768, {
 *     parent: "screen",
 *     renderer: video.AUTO,
 *     cameraClass: Camera3d,
 * });
 * await app.init();
 * if (!app.renderer.supportsDepthBuffer) {
 *     // the Canvas fallback: a Camera3d scene cannot draw there, so say so
 *     // (a game whose meshes sit under a 2D camera could carry on instead)
 *     throw new Error("this game needs WebGL 2 or WebGPU");
 * }
 * @category Game Objects
 */
export default class Mesh extends Renderable {
	/**
	 * @param {number} x - the x screen position of the mesh object
	 * @param {number} y - the y screen position of the mesh object
	 * @param {MeshSettings} settings - Configuration parameters for the Mesh object
	 * @example
	 * // create from OBJ + MTL (texture auto-resolved from material)
	 * let mesh = new me.Mesh(0, 0, {
	 *     model: "fox",
	 *     material: "fox",
	 *     width: 200,
	 *     height: 200,
	 * });
	 *
	 * // create from a glTF, with its own material, 40 pixels per unit
	 * let tree = new me.Mesh(0, 0, { model: "tree", scale: 40, lit: true });
	 *
	 * // one part of a glTF kit
	 * let rock = new me.Mesh(0, 0, { model: "rocks", node: "rock_02", scale: 40 });
	 *
	 * // a tiled floor, 2000 by 2000, its surface at y = 0
	 * let floor = new me.Mesh(0, 0, {
	 *     shape: new me.Box3d(0, 0, 0, 2000, 0, 2000),
	 *     texture: "tiles",
	 *     uvScale: 20,
	 *     lit: true,
	 * });
	 *
	 * // create from OBJ with explicit texture (no MTL needed)
	 * let mesh = new me.Mesh(0, 0, {
	 *     model: "cube",
	 *     texture: "cube_texture",
	 *     width: 200,
	 *     height: 200,
	 * });
	 *
	 * // create from raw geometry that already carries its own world scale
	 * // (e.g. a glTF scene node) — keep real coordinates, no mirror
	 * let node = new me.Mesh(0, 0, {
	 *     vertices: positions, // Float32Array of x,y,z triplets
	 *     uvs: texcoords,      // Float32Array of u,v pairs
	 *     indices: tris,       // Uint16Array of triangle indices
	 *     texture: baseColorImage,
	 *     width: 32,           // pixels per unit
	 *     normalize: false,
	 *     rightHanded: true,
	 * });
	 *
	 * // material settings (WebGL) — usually set for you by the glTF/OBJ loader,
	 * // but available directly on a hand-built mesh too
	 * let sign = new me.Mesh(0, 0, {
	 *     vertices, uvs, indices, texture: "neon-sign",
	 *     width: 64, normalize: false,
	 *     textureFilter: "nearest",   // crisp pixel-art upscaling
	 *     alphaCutoff: 0.5,           // discard texels below 0.5 alpha (cutout)
	 *     emissive: [0.9, 0.2, 0.6],  // glow, independent of scene lights
	 * });
	 *
	 * // 3D rotation using the standard rotate() API
	 * mesh.rotate(Math.PI / 4, new me.Vector3d(0, 1, 0)); // rotate around Y axis
	 *
	 * // 2D rotation (Z axis, same as Sprite)
	 * mesh.rotate(Math.PI / 4);
	 */
	constructor(x, y, settings) {
		settings = resolveModel(settings);
		super(x, y, ...declaredSize(settings));

		// load geometry from OBJ model or raw data
		let objGroups = null;
		// whether `originalVertices` is an array this mesh made: otherwise it
		// is the loader's cached model or the caller's own array, which
		// normalizing must not rewrite
		let ownsVertices = false;
		// the normal source that wins: an explicit `settings.normals`, else
		// whatever the OBJ supplied
		let sourceNormals = settings.normals;
		if (typeof settings.model === "string") {
			const objData = getOBJ(settings.model);
			/**
			 * the original (untransformed) vertex positions as x,y,z triplets
			 * @type {Float32Array}
			 */
			this.originalVertices = objData.vertices;

			/**
			 * texture coordinates as u,v pairs
			 * @type {Float32Array}
			 */
			this.uvs = objData.uvs;

			// Authored (or generated) vertex normals from the OBJ, so `lit`
			// models shade against the surface the artist modelled rather
			// than a fallback — the same data a glTF import supplies through
			// its NORMAL accessor. An explicit `settings.normals` still wins.
			//
			// Held locally rather than written back onto `settings`: the
			// caller's object is not ours to mutate. A frozen settings
			// literal would throw, and one reused for two different `model`
			// names would hand the second mesh the first model's normals.
			if (sourceNormals === undefined && objData.normals !== undefined) {
				sourceNormals = objData.normals;
			}

			/**
			 * triangle indices
			 * @type {Uint16Array}
			 */
			this.indices = objData.indices;

			/**
			 * number of vertices
			 * @type {number}
			 */
			this.vertexCount = objData.vertexCount;

			// pick up the material-group list emitted by the OBJ parser
			// (always non-null for non-empty models thanks to the
			// parser's "anonymous group" fallback)
			objGroups = objData.groups;
		} else {
			ownsVertices = !(settings.vertices instanceof Float32Array);
			this.originalVertices = ownsVertices
				? new Float32Array(settings.vertices)
				: settings.vertices;
			this.uvs =
				settings.uvs instanceof Float32Array
					? settings.uvs
					: new Float32Array(settings.uvs);
			// Preserve a typed index buffer as-is — coercing a Uint32Array to
			// Uint16Array would truncate index values > 65535, silently
			// corrupting meshes with more than 65535 vertices (the glTF parser
			// emits Uint32 indices for exactly that case). Only a plain JS
			// array is materialized, as Uint16 (the small-mesh default). The
			// batcher chunks large meshes into ≤maxVertices flushes, so its own
			// index buffer never needs more than 16 bits regardless.
			this.indices =
				settings.indices instanceof Uint16Array ||
				settings.indices instanceof Uint32Array
					? settings.indices
					: new Uint16Array(settings.indices);
			this.vertexCount = this.originalVertices.length / 3;
		}

		// Capture the original winding once at construction so the
		// Camera3d world-space path can swap to a reversed copy without
		// losing the ability to restore the original (see
		// `_setupWorldSpace` for the rationale). Same reference — we
		// never mutate it in place.
		/**
		 * @ignore
		 * @internal
		 */
		this._indicesOriginal = this.indices;

		// working array for projected vertices (see the note below on when it
		// is, and is not, refreshed)
		/**
		 * the projected vertex positions.
		 *
		 * **Not refreshed on the retained `Camera3d` path.** There, geometry is
		 * uploaded once in model space and placed by the GPU, so nothing
		 * projects vertices per frame and this array holds whatever it last
		 * did. It is still maintained by the Canvas renderer and by the 2D
		 * camera path. Engine consumers that need current world positions —
		 * {@link Mesh#getBounds3d}, {@link Mesh#toPolygon} — derive them on
		 * demand instead of reading this; user code should do the same.
		 *
		 * To edit geometry, write to {@link Mesh#originalVertices} and set
		 * {@link Mesh#needsUpdate}.
		 * @type {Float32Array}
		 */
		this.vertices = new Float32Array(this.vertexCount * 3);

		/**
		 * the source per-vertex normals (x,y,z triplets), or `undefined` if the
		 * mesh was built without them. Supplied by the glTF loader; used for
		 * lit shading under a `Camera3d` (see {@link Light3d}).
		 * @type {Float32Array|undefined}
		 */
		this.originalNormals =
			sourceNormals !== undefined
				? sourceNormals instanceof Float32Array
					? sourceNormals
					: new Float32Array(sourceNormals)
				: settings.lit === true ||
						settings.uvMapping === "object" ||
						settings.uvMapping === "world"
					? // A lit mesh with no normals has nothing for the shader to
						// light with, so it renders fullbright — asking for `lit`
						// and getting flat colour, with nothing said. Hand-built
						// geometry almost never carries normals, so generate them
						// rather than make every caller write the same loop.
						generateNormals(this.originalVertices, this.indices)
					: undefined;

		/**
		 * world-space normals for the current draw, recomputed from
		 * {@link Mesh#originalNormals} along the Camera3d path. Empty (zero) when
		 * the mesh has no source normals — the shader then ignores lighting.
		 *
		 * Carries the same caveat as {@link Mesh#vertices}: the WebGL
		 * `Camera3d` path rotates normals on the GPU and leaves this array
		 * untouched.
		 * @type {Float32Array}
		 */
		this.normals = new Float32Array(this.vertexCount * 3);

		/**
		 * Whether this mesh is lit by the active stage's {@link Light3d} lights.
		 * When `true` it renders through the lit mesh batcher (diffuse shading
		 * from the scene's lights, using {@link Mesh#originalNormals}); when
		 * `false` (the default) it uses the lean unlit path and pays no lighting
		 * cost. The glTF loader sets this on scene meshes when the scene has
		 * lights. Only meaningful under a `Camera3d` on a GPU backend.
		 * @type {boolean}
		 * @default false
		 */
		this.lit = settings.lit === true;

		/**
		 * Alpha cutout threshold. A fragment whose final alpha is below this
		 * value is discarded — a hard-edged cutout (foliage, fences, chain-link,
		 * decals) that needs no blending or back-to-front sorting. `0` (the
		 * default) disables the cutout and the mesh renders fully opaque. Set by
		 * the glTF loader from a material's `alphaMode: "MASK"` / `alphaCutoff`.
		 * GPU mesh path only (the Canvas renderer ignores it).
		 * @type {number}
		 * @default 0
		 */
		this.alphaCutoff =
			typeof settings.alphaCutoff === "number" ? settings.alphaCutoff : 0;

		/**
		 * Emissive (self-illumination) color as an `[r, g, b]` `Float32Array`
		 * (0..1, may exceed 1 for HDR glow), added on top of the lit/unlit color
		 * so the surface glows independently of the scene lights (neon, lava,
		 * screens, glowing eyes). It is weighted by the alpha, as the colour is:
		 * a see-through texel, or a faded mesh, glows only as much as it shows.
		 * `undefined` (the default) means no emission and
		 * keeps the mesh on the lean path. Set by the glTF loader from a material's
		 * `emissiveFactor` (× `KHR_materials_emissive_strength`) and by the OBJ
		 * loader from an MTL's `Ke`. GPU mesh path only (WebGL and WebGPU; the Canvas renderer ignores it).
		 * @type {Float32Array|undefined}
		 */
		this.emissive = toEmissive(settings.emissive);

		/**
		 * Specular (highlight) color as an `[r, g, b]` `Float32Array`, or
		 * `undefined` for a purely diffuse surface — which is the default, and
		 * what every mesh rendered as before this existed.
		 *
		 * Drives a Blinn-Phong highlight on the **lit** mesh path, so it needs
		 * `lit: true`, a `Light3d`, and normals. Set by the OBJ loader from an
		 * MTL's `Ks`; paired with {@link Mesh#shininess}, which decides how
		 * tight the highlight is. A `Ks` with no `Ns` produces nothing — the
		 * exponent is what turns the term on. Weighted by the alpha, as the
		 * colour is: a see-through texel shines only as much as it shows.
		 * @type {Float32Array|undefined}
		 * @see Mesh#shininess
		 */
		this.specular = toEmissive(settings.specular);

		/**
		 * Specular exponent — how tight the highlight is. The MTL `Ns` range
		 * is 0..1000; higher is a smaller, harder highlight (polished metal),
		 * lower is a broad sheen (satin). `0` (the default) disables the
		 * specular term outright however bright {@link Mesh#specular} is, which
		 * is what keeps a material declaring neither on the diffuse-only path.
		 * @type {number}
		 * @default 0
		 */
		this.shininess =
			typeof settings.shininess === "number" ? settings.shininess : 0;

		/**
		 * How much the surface is a metal, from `0` (the default: paint,
		 * plastic, stone, wood) to `1` (a metal). It decides how the surface
		 * reflects the camera's sky ({@link Camera3d#setSky}): a metal
		 * reflects it fully, tinted by its own colour, and keeps none of its
		 * diffuse colour; anything else reflects it only at grazing angles,
		 * as paint or a pond does. Values between are rare in the real world
		 * and useful for worn or dusty metal.
		 *
		 * Read from a glTF material's `metallicFactor` and from MTL `Pm`. A
		 * glTF material that does not say, or a primitive with no material,
		 * is a metal (1), as the glTF specification has it: such a model
		 * turns to dull metal once a sky is set, so set its meshes to 0 for
		 * paint.
		 * Has no effect without a sky, on an unlit mesh, or under a 2D camera.
		 * Read every draw, so it can be changed at any time. GPU mesh path
		 * only.
		 * @type {number}
		 * @default 0
		 * @see Mesh#roughness
		 * @example
		 * // polished gold
		 * mesh.tint.parseCSS("#ffc94d");
		 * mesh.metallic = 1;
		 * mesh.roughness = 0.15;
		 */
		this.metallic =
			typeof settings.metallic === "number" ? settings.metallic : 0;

		/**
		 * How rough the surface is, from `0` (a mirror) to `1` (the default:
		 * fully matte). The rougher it is, the blurrier its reflection of the
		 * camera's sky ({@link Camera3d#setSky}), and the less it brightens
		 * at grazing angles. With the default, a surface that is not a metal
		 * shows only a faint hint of the sky's colour.
		 *
		 * Read from a glTF material's `roughnessFactor` (1 when the material
		 * does not say) and from MTL `Pr`. Has no effect without a sky, on an
		 * unlit mesh, or under a 2D camera. Read every draw, so it can be
		 * changed at any time. GPU mesh path only.
		 * @type {number}
		 * @default 1
		 * @see Mesh#metallic
		 */
		this.roughness =
			typeof settings.roughness === "number" ? settings.roughness : 1;

		/**
		 * Metallic and roughness per texel, or `undefined`: an image laid out
		 * as glTF's `metallicRoughnessTexture` is, roughness in its GREEN
		 * channel and metallic in its BLUE, each scaling the mesh's own
		 * {@link Mesh#metallic} and {@link Mesh#roughness}. One model can then
		 * be polished metal in one place and painted wood in the next. Read
		 * with the mesh's own texture coordinates, like the base texture, and
		 * filled in by the glTF loader from the material's
		 * `metallicRoughnessTexture`. (Its red channel, where glTF files often
		 * keep ambient occlusion, is not read.)
		 *
		 * It shapes the camera's sky reflection ({@link Camera3d#setSky}), and
		 * has no effect without a sky, on an unlit mesh, under a 2D camera or
		 * under a texture projection ({@link Mesh#uvMapping}). The lights'
		 * highlight keeps to the mesh's own values. GPU mesh path only.
		 * @type {TextureAtlas|undefined}
		 * @example
		 * // a separate map for a hand-built mesh: metal where it is blue,
		 * // the shine where it is dark green
		 * const shield = new Mesh(0, 0, {
		 *     model: "shield",
		 *     texture: "shield_color",
		 *     metallicRoughnessMap: "shield_metal_rough",
		 *     metallic: 1,
		 *     roughness: 1,
		 *     lit: true,
		 * });
		 */
		this.metallicRoughnessMap = undefined;

		// what `pickable` was set to, `undefined` for the default (see the
		// accessor): only a boolean counts, so `pickable: null` is the default
		this._pickable =
			typeof settings.pickable === "boolean" ? settings.pickable : undefined;

		/**
		 * Cel (toon) shading on the lit path: the light on the surface is cut
		 * into this many flat bands, from unlit (the ambient alone) to fully
		 * lit, and a specular highlight becomes a hard-edged spot instead of a
		 * falloff. `0` (the default), or anything under 2, is the usual smooth
		 * shading. Needs `lit: true`, a {@link Light3d} and a `Camera3d`;
		 * pairs with {@link Mesh#outlineWidth} for the inked cartoon look.
		 * @type {number}
		 * @default 0
		 * @example
		 * hero.toonBands = 3;      // shadow, mid-tone, lit
		 * hero.outlineWidth = 3;   // and an ink line round it
		 */
		this.toonBands =
			typeof settings.toonBands === "number" ? settings.toonBands : 0;

		/**
		 * The width, in world units (pixels), of an outline drawn around this
		 * mesh's silhouette — `0` (the default) for none.
		 *
		 * Drawn as an "inverted hull": a copy of the mesh pushed out along its
		 * normals and turned inside out, so only its rim shows round the
		 * edges. Creases inside the silhouette are not outlined, which is the
		 * usual cartoon look. The hull follows the mesh's geometry, so it
		 * bends with a skinned character. Its normals are averaged where
		 * vertices share a position, so a hard-edged model keeps a closed
		 * line rather than cracking at its edges.
		 *
		 * `Camera3d` only. Not drawn by an {@link InstancedMesh} or a
		 * {@link Sprite3d}.
		 * @type {number}
		 * @default 0
		 */
		this.outlineWidth =
			typeof settings.outlineWidth === "number" ? settings.outlineWidth : 0;

		/**
		 * The colour of the outline (see {@link Mesh#outlineWidth}).
		 * @type {Color}
		 */
		this.outlineColor = toColor(settings.outlineColor, 0, 0, 0);

		/**
		 * What {@link Mesh#outlineWidth} is measured in. `"world"` (the
		 * default): world units, so under a perspective camera the line
		 * thins with distance, as the mesh does. `"screen"`: pixels, so the
		 * line keeps the same thickness on screen however far away the mesh
		 * is, or however the orthographic camera is zoomed — the inked look
		 * of a cartoon. Measured at the middle of the mesh, so one that spans
		 * a great depth (a long wall seen end-on) is inked thicker at its far
		 * end than at its near one. Any other value is `"world"`.
		 * @type {string}
		 * @default "world"
		 * @example
		 * hero.outlineWidth = 2;
		 * hero.outlineMode = "screen"; // two pixels, near or far
		 */
		this.outlineMode = settings.outlineMode === "screen" ? "screen" : "world";

		/**
		 * A rim light on the lit path: a glow along the silhouette, where the
		 * surface turns away from the camera, of this strength — `0` (the
		 * default) for none, `1` for the full {@link Mesh#rimColor}, more to
		 * overdrive it. Added on top of the lighting, like
		 * {@link Mesh#emissive}, so it shows on a model's shadowed side too,
		 * picking it out from a dark background. With
		 * {@link Mesh#toonBands} it is a hard-edged band rather than a
		 * gradient. Needs `lit: true` and a `Camera3d`.
		 * @type {number}
		 * @default 0
		 * @example
		 * hero.rimLight = 0.6;
		 * hero.rimColor.parseCSS("#9fd8ff"); // a cold back light
		 */
		this.rimLight =
			typeof settings.rimLight === "number" ? settings.rimLight : 0;

		/**
		 * The colour of the rim light (see {@link Mesh#rimLight}).
		 * @type {Color}
		 */
		this.rimColor = toColor(settings.rimColor, 255, 255, 255);

		// The UV transform, read by the GPU backends at every draw: see the
		// `uvScale` accessor for the whole of it. The vectors belong to the
		// mesh, and the settings are copied into them, so one settings object
		// shared by many meshes never ties their textures together.
		this._uvScale = new Vector2d(1, 1);
		this._uvOffset = new Vector2d(0, 0);
		this._uvPivot = new Vector2d(0, 0);
		if (settings.uvScale !== undefined) {
			this.uvScale = settings.uvScale;
		}
		if (settings.uvOffset !== undefined) {
			this.uvOffset = settings.uvOffset;
		}
		if (settings.uvPivot !== undefined) {
			this.uvPivot = settings.uvPivot;
		}

		// through their setters, which check them (see each accessor)
		this.uvRotation = settings.uvRotation ?? 0;
		this.uvMapping = settings.uvMapping ?? "uv";
		this.uvBlendSharpness = settings.uvBlendSharpness ?? 1;

		// set by `draw()` on the draws that have a `Camera3d`, which a
		// projection needs: read through `meshMappingMode`
		this._mappingActive = false;

		// The material's base colour, applied as the tint. LINEAR per the
		// glTF spec, so it is encoded rather than scaled: see the setting's
		// own note. Applied here so that the three places that used to spell
		// it out — the glTF scene loader, the rigged glTF model, and any game
		// building a mesh from a node by hand — all get it for free.
		if (settings.baseColorFactor) {
			this.setBaseColorFactor(settings.baseColorFactor);
		}

		/**
		 * Per-texel opacity map (MTL `map_d`), or `undefined`. Its red channel
		 * multiplies the fragment's alpha before {@link Mesh#alphaCutoff} is
		 * applied, so a single material can cut out per pixel — the shape of
		 * a leaf, the holes in a chain-link fence — where `alphaCutoff` alone
		 * can only threshold uniformly across the whole material.
		 *
		 * Only meaningful alongside a non-zero `alphaCutoff`: without one there
		 * is nothing to discard against. GPU mesh path only.
		 * @type {TextureAtlas|undefined}
		 */
		this.alphaMap = undefined;

		/**
		 * Tangent-space normal map (MTL `map_bump` / `bump` / `norm`, glTF
		 * `normalTexture`), or `undefined`. Perturbs the interpolated vertex
		 * normal per fragment, so a flat face can carry surface detail —
		 * rivets, grain, panel seams — that the geometry does not have.
		 *
		 * Read OpenGL-style, the convention glTF fixes and most tools bake:
		 * red leans the surface toward the right of the image, green toward
		 * its top. For a DirectX-style map, set
		 * {@link Mesh#normalMapInvertY}.
		 *
		 * The tangent frame is derived per fragment from the screen-space
		 * derivatives of position and UV rather than from an authored tangent
		 * attribute, so a normal map costs no change to the vertex format and
		 * works on any mesh that already has UVs. The trade is accuracy under
		 * extreme UV distortion, which low-poly props do not have.
		 *
		 * Only meaningful on a `lit` mesh: with no lights there is no shading
		 * term for a perturbed normal to change. GPU mesh path only.
		 * @type {TextureAtlas|undefined}
		 */
		this.normalMap = undefined;

		/**
		 * Read the {@link Mesh#normalMap} DirectX-style: its green channel
		 * leans the surface toward the BOTTOM of the image rather than the
		 * top. The default, `false`, reads it OpenGL-style, the convention
		 * glTF fixes and Blender bakes; DirectX-style maps come from some
		 * texture sites (often named `_dx` beside an `_gl` one) and from
		 * DirectX-based tools. A map read the wrong way shows its bumps lit
		 * from the wrong side, as dents. Before melonJS 20.22 every normal
		 * map was read DirectX-style, so `true` restores that reading.
		 *
		 * Read every draw, so it can be changed at any time. GPU mesh path
		 * only.
		 * @type {boolean}
		 * @default false
		 * @example
		 * // a crate textured from a site's DirectX-style normal map
		 * const crate = new Mesh(0, 0, {
		 *     model: "crate",
		 *     texture: "crate_color",
		 *     normalMap: "crate_normal_dx",
		 *     normalMapInvertY: true,
		 *     lit: true,
		 * });
		 */
		this.normalMapInvertY = settings.normalMapInvertY === true;

		/**
		 * Cast a soft dark ellipse — a "blob" shadow — on the ground beneath
		 * this mesh (#1515).
		 *
		 * Not a simulated shadow, deliberately: what a 2.5D scene needs from
		 * one is *contact* — where the object is standing, and how far off the
		 * ground it is mid-jump. It costs one extra draw per shadowed object,
		 * shares one geometry and one texture with every other shadow in the
		 * scene, and is inert while `false`.
		 *
		 * Requires a GPU backend and a {@link Camera3d}: the shadow rides the
		 * retained world-space path, so the Canvas renderer and the 2D-camera
		 * path draw none.
		 *
		 * Left **unset** (`undefined`, the default) this follows the
		 * application's `castGroundShadow` setting — with one safeguard: a
		 * scene-wide opt-in skips meshes with no vertical extent, because a
		 * flat plane lying on the floor is the floor, and shadowing it with
		 * itself smears the whole ground. An {@link Mesh#overlay} casts none.
		 * Setting the property here is an explicit instruction and always
		 * obeyed, safeguard included.
		 * @type {boolean|undefined}
		 * @default undefined
		 * @see Mesh#shadowGroundY
		 */
		this.castGroundShadow =
			typeof settings.castGroundShadow === "boolean"
				? settings.castGroundShadow
				: undefined;

		/**
		 * Whether this mesh may be drawn in one instanced draw with the
		 * meshes that share its geometry and its material (see the
		 * application's `autoInstancing` setting).
		 *
		 * Left **unset** (`undefined`, the default) this follows the
		 * application's setting, which is on. `false` always draws this mesh
		 * on its own; `true` groups it even where the application setting is
		 * off. Grouping changes only the number of draw calls, with one
		 * exception: grouped meshes may draw in a different order, so of two
		 * opaque surfaces at exactly the same depth (a highlight on the
		 * identical quad below it), the other may show. Make the one that
		 * must show an {@link Mesh#overlay}, or set `false` on it to keep its
		 * place in the draw order.
		 * @type {boolean|undefined}
		 * @default undefined
		 */
		this.autoInstancing =
			typeof settings.autoInstancing === "boolean"
				? settings.autoInstancing
				: undefined;

		/**
		 * Whether this mesh is affected by the camera's distance fog
		 * ({@link Camera3d#setFog}).
		 *
		 * Left **unset** (`undefined`, the default) the mesh fogs whenever the
		 * camera drawing it has fog — which for a scene that never enables fog
		 * means never. Set it to `false` and this mesh is never fogged, however
		 * far away it is: the escape hatch for something that has to stay
		 * readable at any distance, such as an objective marker or a waypoint.
		 * `true` is accepted for symmetry and behaves as the default.
		 *
		 * It exempts the **mesh**, not the ground shadow it casts. A blob is a
		 * mark on the floor and fogs with the floor it lies on — one staying
		 * crisp under an object whose surroundings had dissolved would read as
		 * a fault rather than as emphasis. The blob quad is also shared by
		 * every caster in the scene, so it carries no per-object state to read.
		 *
		 * Emissive surfaces fog too — light travelling through fog is
		 * attenuated like anything else — so a neon sign that should punch
		 * through wants `fog: false` rather than a brighter emissive.
		 * @type {boolean|undefined}
		 * @default undefined
		 * @see Camera3d#setFog
		 * @example
		 * // the world fogs; this waypoint stays readable at any distance
		 * camera.setFog({ near: 1200, far: 7000 });
		 *
		 * const marker = new Mesh(0, 0, {
		 *   ...beaconGeometry,
		 *   emissive: [1, 0.6, 0],
		 *   fog: false,
		 * });
		 * // or afterwards, on anything already built
		 * marker.fog = false;
		 */
		this.fog = typeof settings.fog === "boolean" ? settings.fog : undefined;

		/**
		 * Whether this mesh draws in the **transparent pass** — blended,
		 * back-to-front, writing no depth — instead of the opaque one.
		 *
		 * Left **unset** (`undefined`, the default) the mesh goes transparent
		 * whenever the draw resolves to fractional alpha, so `setOpacity(0.5)`
		 * simply fades it. That is the useful default because the opaque path
		 * writes premultiplied colour with blending off: a faded mesh comes out
		 * *darkened toward black* rather than see-through, which is a defect
		 * rather than a contract — the fully transparent end of the same range
		 * used to paint an opaque black silhouette until it was fixed.
		 *
		 * Set it **`true`** when the transparency lives in the TEXTURE rather
		 * than in the opacity — a soft-edged glow, smoke, a glTF material with
		 * `alphaMode: "BLEND"`. The automatic check reads the draw's alpha and
		 * cannot see into the texture. The glTF loader does not set this for
		 * you: one loaded mesh can merge several materials, and this flag
		 * routes the whole mesh, so a `"BLEND"` material sharing geometry with
		 * an opaque one would drag the opaque half into the transparent pass.
		 * Note that `alphaCutoff` discards texels before blending sees them, so
		 * a soft edge needs a low cutoff (see {@link Sprite3d}, which lowers
		 * its default for exactly this). The cutoff thresholds the MATERIAL's
		 * alpha, not the drawn alpha, so a fading cutout mesh keeps its shape
		 * rather than disappearing at its own threshold.
		 *
		 * The pass composites premultiplied, which is what the mesh vertex
		 * stage always emits. A texture uploaded with straight alpha and drawn
		 * with `transparent: true` therefore reads slightly bright at its soft
		 * texels; upload it premultiplied (the default) and it is exact.
		 *
		 * {@link Renderable#blendMode} is honoured per entry, with one limit:
		 * the advanced modes (`"overlay"`, `"difference"`, and the rest that
		 * need a compositing pass) fall back to `"normal"` here on both
		 * backends, since the pass rasterizes directly into the target.
		 *
		 * Set it **`false`** to keep a mesh in the opaque pass however it is
		 * faded — it will darken rather than fade, and it will keep writing
		 * depth.
		 *
		 * Ignored on an {@link Mesh#overlay}, which is always drawn in the
		 * transparent pass.
		 *
		 * Sorting is **per object**, by distance from the camera, so two
		 * intersecting or mutually enclosing transparent meshes may pop as the
		 * camera moves; split them, or accept it. Needs a GPU backend; the
		 * Canvas renderer always blends.
		 *
		 * **Under a 2D camera** there is no transparent pass to sort: only
		 * `true` blends, in the drawing order (`depth`) of the scene, and a
		 * mesh left unset stays opaque.
		 * @type {boolean|undefined}
		 * @default undefined
		 * @see Renderable#blendMode
		 * @example
		 * // a ghost that fades in — nothing else needed
		 * ghost.setOpacity(0.4);
		 *
		 * // a glow that blends at full opacity, and additively
		 * const glow = new Mesh(0, 0, {
		 *   ...quad,
		 *   texture: glowTexture,
		 *   transparent: true,
		 *   blendMode: "additive",
		 *   alphaCutoff: 0,
		 * });
		 */
		this.transparent =
			typeof settings.transparent === "boolean"
				? settings.transparent
				: undefined;

		/**
		 * Whether geometry in front of this mesh hides it.
		 *
		 * Depth TEST, not depth WRITE. The two are different questions and the
		 * engine answers them in different places: writing is policy, and the
		 * transparent pass already turns it off for everything blended so
		 * overlapping draws blend instead of fighting. Testing is an authoring
		 * choice, and this is it.
		 *
		 * `false` is for something with no surface to be occluded ON. An
		 * additive glow is the case that forced it: it is a screen-space
		 * effect wearing a mesh's clothes, carrying a world position only so
		 * it can sort and move with the thing it belongs to. Left depth
		 * tested, a flat billboard is sliced along a straight line the moment
		 * any geometry is nearer at some pixel — most visibly where a glowing
		 * object passes near the limb of something round.
		 *
		 * Leave it `true` for anything that is genuinely in the scene. A
		 * muzzle flash behind a wall should still be behind the wall; this is
		 * not a synonym for "additive".
		 *
		 * Honoured in the transparent pass, so a mesh wanting it also wants
		 * {@link Mesh#transparent}. The Canvas renderer has no depth buffer
		 * and ignores it.
		 * @type {boolean}
		 * @default true
		 * @example
		 * // a glow that belongs to the rock, but is never cut by the planet
		 * const halo = new Sprite3d(0, 0, {
		 *     image: glowTexture,
		 *     width: 64, height: 64,
		 *     billboard: "spherical",
		 *     blendMode: "additive",
		 *     transparent: true,
		 *     alphaCutoff: 0,
		 *     depthTest: false,
		 * });
		 */
		this.depthTest = settings.depthTest !== false;

		/**
		 * Draw this mesh on the surface it lies on: a highlight on the
		 * selected floor tile, a road marking, a scorch mark, a painted sign.
		 *
		 * A flat mesh laid exactly on another is at the same depth as the
		 * surface under it, so without this it shows only when it happens to
		 * be drawn after that surface, and flickers as the camera moves
		 * whenever the two do not share their vertices. An overlay:
		 * - is drawn **after every opaque mesh**, in the transparent pass, so
		 *   its place in the draw order no longer matters. It blends by its
		 *   alpha, so a texture that fades at its edges works.
		 *   {@link Mesh#transparent} is ignored: an overlay is always drawn
		 *   there.
		 * - is **depth tested as if slightly nearer the camera**: it shows on
		 *   the surface it lies on at any distance, and is still hidden by
		 *   anything really in front of it. Its geometry does not move.
		 * - **writes no depth**, so overlapping overlays blend, drawn from
		 *   the farthest to the nearest.
		 * - is **not picked** and casts **no ground shadow**, unless
		 *   {@link Mesh#pickable} or {@link Mesh#castGroundShadow} is set to
		 *   say otherwise. It is lit and fogged like any mesh.
		 *
		 * Lay it on the surface, not above it: a lift to keep it visible is
		 * what this replaces. Needs a GPU backend and a {@link Camera3d}; the
		 * Canvas renderer has no depth buffer, and draws it like any mesh.
		 * @type {boolean}
		 * @default false
		 * @example
		 * // the selected tile, highlighted by a square lying exactly on it
		 * const highlight = new Mesh(x, 0, {
		 *     ...tileGeometry,
		 *     texture: "highlight",
		 *     overlay: true,
		 * });
		 *
		 * // or on a mesh that already exists
		 * mark.overlay = true;
		 */
		this.overlay = settings.overlay === true;

		/**
		 * World Y of the floor the shadow lands on, or `undefined` (the
		 * default) to mean "this object is standing on the ground" — the
		 * shadow sits at the object's own base, at full strength, and does not
		 * shrink or fade.
		 *
		 * Set it, and the shadow shrinks and fades as the object rises above
		 * it: the readable part of a jump. The game already knows this value
		 * from collision, which is why it is not derived — deriving it from the
		 * object's live bounds would make the "ground" jump with the jumper,
		 * so the height could never be anything but zero.
		 *
		 * Render space is Y-DOWN, so the floor is a **greater** Y than the
		 * object above it.
		 * @type {number|undefined}
		 * @default undefined
		 * @example
		 * // a collectible bobbing above the floor: naming the floor is what
		 * // lets the blob shrink and fade as it rises. Left unset the blob
		 * // rides the object's own base and never leaves it.
		 * const coin = new Mesh(x, floorY, { ...geometry, castGroundShadow: true });
		 * coin.shadowGroundY = floorY;
		 * coin.pos.y = floorY - 40 - 30 * Math.sin(t);
		 * @see Mesh#shadowGroundPoint
		 */
		this.shadowGroundY = settings.shadowGroundY;

		/**
		 * Opacity of the shadow directly beneath the object, before any
		 * height fade.
		 * @type {number}
		 * @default 0.45
		 */
		this.shadowOpacity =
			typeof settings.shadowOpacity === "number"
				? settings.shadowOpacity
				: 0.45;

		/**
		 * Multiplier for the ground shadow's footprint, independent of the
		 * object's size, ground height and opacity. Values above `1` can reveal
		 * the blob beneath a wide prop; values below `1` tighten it.
		 * Non-positive or non-finite values hide the shadow. Can be changed live
		 * on an {@link InstancedMesh} too: it reaches the set's shadow shader
		 * as a value, with no geometry touched, so animating it allocates
		 * nothing.
		 * @type {number}
		 * @default 1
		 * @example
		 * // a crate's own blob hides underneath it, so widen it until the edge
		 * // shows; `0` and below hide the shadow and leave the mesh drawn
		 * crate.shadowScale = 1.6;
		 */
		this.shadowScale =
			typeof settings.shadowScale === "number" ? settings.shadowScale : 1;

		/**
		 * How far to slide the ground shadow along
		 * {@link Mesh#shadowDirectionX}/{@link Mesh#shadowDirectionZ}, in
		 * multiples of the blob's OWN radius, which is what gives the look of
		 * a light that is not directly overhead.
		 *
		 * A ratio rather than a world distance. The distance that reads right
		 * is the one that shifts a stretched ellipse far enough for its
		 * trailing edge to stay at the caster's feet, which is about
		 * `stretch - 1` of its radius, so a world distance has to be retuned
		 * for every size of thing and cannot serve the parts of one glTF model
		 * at all. {@link Mesh#shadowScale} rides in that radius, so widening
		 * the blob carries the offset with it.
		 *
		 * Honoured ONLY when the floor has been NAMED, by
		 * {@link Mesh#shadowGroundY} or by {@link Mesh#shadowGroundPoint}. The
		 * blob is a flat quad on one named plane with no contact with terrain,
		 * so sliding it across a plane the game has not named puts it somewhere
		 * there may be no floor at all. Naming the floor is the game saying
		 * where it is, and that is the only case where an offset is honest.
		 *
		 * An {@link InstancedMesh} honours it too, as one throw shared by the
		 * whole set, measured in the SET's own blob radius.
		 * @type {number}
		 * @default 0
		 */
		this.shadowOffset =
			typeof settings.shadowOffset === "number" ? settings.shadowOffset : 0;

		/**
		 * How much longer the ground shadow is along its direction, for the
		 * look of a low light. `1` leaves it round.
		 *
		 * Clamped to 3, and the blob fades as it stretches: this is art
		 * direction, not a projection, and the further it is pulled the less
		 * there is to believe. Values below `1` are treated as `1`; shortening
		 * the blob is what {@link Mesh#shadowScale} is for.
		 *
		 * An {@link InstancedMesh} honours it too: one stretch along one
		 * direction for the whole set, applied to each blob after its own
		 * instance's turn rather than through the matrix that also places
		 * them.
		 * @type {number}
		 * @default 1
		 */
		this.shadowStretch =
			typeof settings.shadowStretch === "number" ? settings.shadowStretch : 1;

		/**
		 * X of the ground direction the shadow is cast along.
		 * @type {number}
		 * @default 0
		 * @see Mesh#shadowOffset
		 */
		this.shadowDirectionX =
			typeof settings.shadowDirectionX === "number"
				? settings.shadowDirectionX
				: 0;

		/**
		 * Z of the ground direction the shadow is cast along. Together with
		 * {@link Mesh#shadowDirectionX}, a zero-length pair means no offset and
		 * no stretch.
		 * @type {number}
		 * @default 0
		 * @see Mesh#shadowOffset
		 */
		this.shadowDirectionZ =
			typeof settings.shadowDirectionZ === "number"
				? settings.shadowDirectionZ
				: 0;

		/**
		 * A {@link Light3d} to take the shadow direction from, instead of
		 * setting it by hand.
		 *
		 * Read every draw, so a sun that moves carries the shadow with it.
		 * NOTHING is inferred: the engine never picks a dominant light for you,
		 * because a scene with several has no non-arbitrary answer and one with
		 * none has no answer at all. Name the light or get no direction.
		 * @type {Light3d|undefined}
		 * @example
		 * // one sun, every shadow in the scene following it. Read every draw,
		 * // so a day/night cycle needs nothing else.
		 * const sun = new Light3d({ direction: [0.4, 1, 0.2] });
		 * app.world.addChild(sun);
		 * for (const prop of props) {
		 *     prop.castGroundShadow = true;
		 *     prop.shadowGroundY = floorY;
		 *     prop.shadowLight = sun;   // instead of shadowDirectionX / Z
		 *     prop.shadowOffset = 0.8;  // slid out from its feet, in blob radii
		 *     prop.shadowStretch = 2;   // and pulled long, for a low sun
		 * }
		 * // later: turning the sun turns every blob with it
		 * sun.direction.set(Math.sin(t), 1, Math.cos(t)).normalize();
		 */
		this.shadowLight = settings.shadowLight;

		this._shadowGroundPoint = undefined;
		if (settings.shadowGroundPoint !== undefined) {
			this.shadowGroundPoint = settings.shadowGroundPoint;
		}
		this._shadowGroundNormal = undefined;
		if (settings.shadowGroundNormal !== undefined) {
			this.shadowGroundNormal = settings.shadowGroundNormal;
		}

		/**
		 * The model-space box the shadow is built from: its half-sizes and its
		 * middle, resolved on the first shadowed draw. Cached because the
		 * alternative is a `getBounds3d()` per frame per shadow, which
		 * re-bounds every source vertex through the model matrix.
		 * @ignore
		 * @internal
		 */
		this._shadowHalfX = -1;
		/**
		 * @ignore
		 * @internal
		 */
		this._shadowHalfY = -1;
		/**
		 * @ignore
		 * @internal
		 */
		this._shadowHalfZ = -1;
		/**
		 * @ignore
		 * @internal
		 */
		this._shadowCentreX = 0;
		/**
		 * @ignore
		 * @internal
		 */
		this._shadowCentreY = 0;
		/**
		 * @ignore
		 * @internal
		 */
		this._shadowCentreZ = 0;
		// the geometry version the box above (and `_shadowHasHeight`) was
		// measured at; -1 means "never". Recomputed when the mesh signals a
		// geometry change, so a deforming mesh — or a `Sprite3d` whose frame
		// bake rewrites `originalVertices` every animation step — does not keep
		// a blob frozen at whatever its first shadowed draw happened to see.
		/**
		 * @ignore
		 * @internal
		 */
		this._shadowGeomVersion = -1;
		/**
		 * @ignore
		 * @internal
		 */
		this._shadowHasHeight = false;

		/**
		 * whether to cull back-facing triangles
		 * @type {boolean}
		 * @default true
		 */
		this.cullBackFaces =
			settings.cullBackFaces !== undefined ? settings.cullBackFaces : true;

		/**
		 * Treat the source geometry as right-handed (Y-up, e.g. glTF) under
		 * the Camera3d world path. The default (`false`) Y-up→Y-down bridge
		 * negates Y only — a reflection, which mirrors the scene left/right.
		 * When `true`, the bridge negates Y **and** Z (a 180° rotation about
		 * X, determinant +1) so chirality is preserved and the result matches
		 * the authoring tool (no mirror); triangle winding is left untouched
		 * since a rotation doesn't invert it.
		 * @type {boolean}
		 * @default false
		 */
		this.rightHanded = settings.rightHanded === true;

		/**
		 * The side of its file the model faces: `"+z"`, as glTF has it, or
		 * `"-z"` for one made the other way round, such as the cars of Kenney's
		 * packs. {@link Mesh#yaw} and {@link Mesh#lookAt} turn that side, and
		 * a camera with {@link Camera2d#followRotation} stays behind it. It
		 * draws the same either way.
		 * @type {"+z"|"-z"}
		 * @default "+z"
		 * @since 20.24.0
		 */
		this.front = settings.front ?? "+z";

		/**
		 * Uniform world-space scale (pixels per source unit) applied along the
		 * Camera3d world path. Defaults to `width`. Scene loaders (e.g. glTF)
		 * set this independently of `width` / `height` so those can describe
		 * the renderable's world-space bounds (used for frustum culling) while
		 * the geometry is still scaled by this factor — `width` alone can't
		 * serve both roles for a non-normalized scene mesh.
		 * @type {number}
		 * @default settings.width
		 */
		this.meshScale =
			typeof settings.scale === "number" ? settings.scale : this.width;

		// resolve material (MTL) — applies texture, tint, and opacity.
		// Two paths:
		// - Single-material: pick the first MTL entry, apply to the whole
		//   mesh (legacy behavior, unchanged).
		// - Multi-material: build a per-group descriptor with each
		//   group's texture, tint, and opacity resolved from its own MTL
		//   entry. `draw()` later iterates the groups and swaps state
		//   per draw.
		let textureSource = settings.texture;
		// per-texel opacity map, resolved after the diffuse texture below
		let alphaMapSource = settings.alphaMap;
		let normalMapSource = settings.normalMap;
		const materials =
			typeof settings.material === "string" ? getMTL(settings.material) : null;
		const isMultiMaterial =
			materials !== null &&
			objGroups !== null &&
			objGroups.length > 1 &&
			objGroups.some((g) => {
				return g.materialName !== null;
			});

		if (isMultiMaterial) {
			/**
			 * Per-material submesh groups, populated when the OBJ
			 * contains multiple `usemtl` directives AND a matching MTL
			 * is bound via the `material` setting. Each entry slices
			 * the shared `indices` buffer; field shape (`start`,
			 * `count`, `materialName`) matches the glTF "groups"
			 * convention.
			 *
			 * Under the per-vertex color baking path (tier 2), the
			 * `tint` / `opacity` fields here are informational — the
			 * actual rendered color is baked into `vertexColors` at
			 * construction time. Mutating `groups[i].tint` after
			 * construction has no visible effect; use `mesh.tint` for
			 * runtime color multiplication, or rebuild the Mesh with
			 * new material settings.
			 * @type {Array<{materialName: string|null, start: number,
			 *   count: number, tint: Color, opacity: number,
			 *   texture: TextureAtlas|undefined}>}
			 */
			this.groups = objGroups.map((g) => {
				return resolveGroupMaterial(g, materials);
			});
			// `this.tint` stays at its default (white) — every
			// material's Kd is already baked into `vertexColors` below,
			// so applying the first group's tint globally would double-
			// multiply it onto every vertex at render time. The
			// renderer-level `setTint` path on top of the baked colors
			// is still available for runtime flash / fade / team color.
			// The first `map_Kd` in the model becomes the mesh-level
			// texture — what groups whose material declares none draw
			// with, and the single binding a consumer that ignores
			// `textureGroups` (the Canvas renderer) sees. Groups with
			// their own `map_Kd` get it bound per draw range further
			// down (#1573). With no `map_Kd` anywhere this falls
			// through to the white-pixel fallback.
			if (!textureSource) {
				for (const g of objGroups) {
					// a zero-index group (two `usemtl` in a row) draws nothing,
					// so letting its material name the mesh-level texture would
					// pick a map no geometry uses — and leave `mesh.texture`
					// outside the split plan entirely
					if (g.count === 0) {
						continue;
					}
					const mat = g.materialName ? materials[g.materialName] : null;
					if (mat && mat.map_Kd) {
						textureSource = mat.map_Kd;
						break;
					}
				}
			}

			/**
			 * Per-vertex color buffer (one packed Uint32 per vertex)
			 * populated for multi-material meshes. The mesh batcher
			 * reads from this when present, pushing the per-vertex
			 * color as the `aColor` attribute — so multi-material
			 * rendering needs no extra draw calls per material vs
			 * single-material rendering (the batcher still chunks
			 * very large meshes across multiple draws to fit its
			 * vertex/index buffer limits, same as the single-material
			 * path). Multiplied at render time by the global
			 * `mesh.tint`, so runtime tint mutation still works as
			 * expected (flash, fade, team color, etc.).
			 *
			 * Vertices were split per-material at parse time (each
			 * material has its own dedup scope in the OBJ parser), so
			 * every vertex belongs to exactly one material group and
			 * carries that group's color unambiguously.
			 *
			 * This is also what `settings.vertexColors` and
			 * {@link Mesh#setVertexColor} populate, so procedural geometry
			 * can carry a gradient a per-object `tint` cannot express.
			 * `undefined` when every vertex is plain white.
			 * @type {Uint32Array|undefined}
			 * @see Mesh#setVertexColor
			 */
			this.vertexColors = new Uint32Array(this.vertexCount);
			for (const g of this.groups) {
				const c = g.tint.toUint32(g.opacity);
				const end = g.start + g.count;
				for (let i = g.start; i < end; i++) {
					this.vertexColors[this.indices[i]] = c;
				}
			}
		} else if (materials) {
			// Single-material path. Prefer the MTL entry whose name
			// matches the OBJ's `usemtl` directive — an OBJ with one
			// `usemtl jet_body` referencing a `.mtl` that defines
			// `jet_body` alongside other materials should pick
			// `jet_body`, not whichever entry happens to be first in
			// the MTL parser's output. Fall back to the first entry
			// when there's no `usemtl` at all (the parser emits a
			// `materialName: null` anonymous group in that case).
			const namedMaterial =
				objGroups !== null && objGroups[0] && objGroups[0].materialName
					? materials[objGroups[0].materialName]
					: null;
			const mat = namedMaterial ?? materials[Object.keys(materials)[0]];
			if (mat) {
				if (!textureSource && mat.map_Kd) {
					textureSource = mat.map_Kd;
				}
				if (mat.Kd) {
					this.tint.setColor(
						Math.round(mat.Kd[0] * 255),
						Math.round(mat.Kd[1] * 255),
						Math.round(mat.Kd[2] * 255),
					);
				}
				if (mat.d < 1.0) {
					this.setOpacity(mat.d);
				}
				// MTL emissive (Ke) — self-illumination, kept separate from the
				// diffuse tint so it glows regardless of scene lighting
				const ke = toEmissive(mat.Ke);
				if (ke !== undefined) {
					this.emissive = ke;
				}
				// MTL specular (Ks + Ns). Both are needed: `Ns` of 0 is "no
				// highlight" however bright `Ks` is, and exporters write a
				// black `Ks` for matte materials, so either one alone leaves
				// the mesh on the diffuse-only path.
				const ks = toEmissive(mat.Ks);
				if (ks !== undefined && mat.Ns > 0) {
					this.specular = ks;
					this.shininess = mat.Ns;
				}
				// The PBR extension (`Pr` / `Pm`) states how the surface
				// reflects the sky as well: a mesh's own setting wins
				if (
					typeof settings.metallic !== "number" &&
					typeof mat.Pm === "number"
				) {
					this.metallic = mat.Pm;
				}
				if (
					typeof settings.roughness !== "number" &&
					typeof mat.Pr === "number"
				) {
					this.roughness = mat.Pr;
				}
				if (
					(ks === undefined || !(mat.Ns > 0)) &&
					mat.Pr !== null &&
					mat.Pr !== undefined
				) {
					// The PBR extension (`Pr` / `Pm`), approximated onto the
					// same terms — the shared mapping the glTF loader uses, so
					// one material described in two formats shades the same.
					//
					// Only when `Ks`/`Ns` said nothing: an explicit specular
					// states exactly what the artist wanted, where
					// roughness/metalness merely implies it. Blender writes
					// both blocks, so this precedence decides most real files.
					const derived = specularFromMetallicRoughness(
						mat.Pr,
						mat.Pm ?? 0,
						mat.Kd,
					);
					if (derived.specular !== undefined) {
						this.specular = new Float32Array(derived.specular);
						this.shininess = derived.shininess;
					}
				}
				// MTL normal map (map_bump / bump / norm)
				if (mat.map_bump) {
					normalMapSource = mat.map_bump;
				}

				// MTL alpha map (map_d) — per-texel opacity
				if (mat.map_d) {
					alphaMapSource = mat.map_d;
				}
			}
		}

		// resolve texture. Fall back to the shared 1×1 white pixel when
		// no texture source was resolved — covers Kd-only multi-material
		// models (Kenney style) AND single-material meshes constructed
		// without a `texture:` or a `map_Kd`-bearing `material:` (the
		// GPU pipeline still needs something to sample; tint / per-
		// vertex color does the actual coloring).
		const hasRealTexture = !!textureSource;
		if (!textureSource) {
			textureSource = Renderer.getWhitePixel();
		}
		this.texture = resolveTextureAtlas(
			textureSource,
			settings.framewidth,
			settings.frameheight,
		);

		// Per-texel opacity map (MTL `map_d`). A map that failed to preload
		// warns and leaves the mesh on the uniform cutout rather than throwing
		// — the model still renders, just without its cut-outs, which is far
		// easier to diagnose than a mesh that never appeared.
		if (alphaMapSource) {
			try {
				this.alphaMap = resolveTextureAtlas(
					alphaMapSource,
					settings.framewidth,
					settings.frameheight,
				);
			} catch {
				console.warn(
					`melonJS: Mesh alpha map "${alphaMapSource}" is not loaded — the mesh keeps its uniform alpha cutout`,
				);
			}
		}

		// Normal map (MTL `map_bump`). Same tolerance as the alpha map above:
		// a map that failed to preload warns and leaves the mesh shading from
		// its vertex normals, which is the model without surface detail rather
		// than no model at all.
		if (normalMapSource) {
			try {
				this.normalMap = resolveTextureAtlas(
					normalMapSource,
					settings.framewidth,
					settings.frameheight,
				);
			} catch {
				console.warn(
					`melonJS: Mesh normal map "${normalMapSource}" is not loaded — the mesh shades from its vertex normals`,
				);
			}
		}

		// Metallic-roughness map (glTF `metallicRoughnessTexture`). Same
		// tolerance: a map that failed to preload warns, and the mesh keeps
		// its own metallic and roughness all over.
		const metalRoughSource = settings.metallicRoughnessMap;
		if (metalRoughSource) {
			try {
				this.metallicRoughnessMap = resolveTextureAtlas(
					metalRoughSource,
					settings.framewidth,
					settings.frameheight,
				);
			} catch {
				console.warn(
					`melonJS: Mesh metallic-roughness map "${metalRoughSource}" is not loaded — the mesh keeps its own metallic and roughness all over`,
				);
			}
		}

		/**
		 * Index ranges that each need their own diffuse texture bound, for a
		 * multi-material model whose materials carry different `map_Kd` maps
		 * (#1573) — `undefined` whenever one binding covers the whole mesh,
		 * which is every single-material model and every `Kd`-only one.
		 *
		 * The GPU backends draw one indexed range per entry instead of one
		 * range for the whole mesh; adjacent materials sharing a texture are
		 * already merged here, so the list is the minimum number of draws the
		 * model needs. An explicit `settings.texture` suppresses the split
		 * entirely — asking for one texture is asking for one texture.
		 *
		 * The Canvas renderer ignores this: it draws the mesh's one texture
		 * (the first `map_Kd` its material groups name) over the whole
		 * model, multiplied by each triangle's material color, and has no
		 * per-material textures.
		 * @type {Array<{texture: TextureAtlas, start: number, count: number, normalMap: TextureAtlas|undefined}>|undefined}
		 */
		this.textureGroups =
			isMultiMaterial === true && !settings.texture
				? buildTextureGroups(
						this.groups,
						materials,
						this.texture,
						this.normalMap,
						settings.framewidth,
						settings.frameheight,
					)
				: undefined;

		// An explicit `settings.vertexColors` wins over the colours the
		// multi-material branch above bakes from an MTL — the same precedence
		// `settings.normals` has over an OBJ's own normals.
		if (settings.vertexColors !== undefined) {
			this.vertexColors = packVertexColors(
				settings.vertexColors,
				this.vertexCount,
			);
		}

		/**
		 * Per-mesh texture wrap mode (`"repeat"` / `"repeat-x"` / `"repeat-y"`
		 * / `"no-repeat"`), or `undefined` to sample with the texture's own
		 * wrap. Some assets author UVs outside the `[0, 1]` range and rely on
		 * the sampler repeating the texture (this is the glTF default sampler
		 * behavior); the mesh would otherwise clamp to the edge texels and
		 * look flat / untextured.
		 *
		 * Left `undefined`, a mesh with a UV transform ({@link Mesh#uvScale},
		 * {@link Mesh#uvOffset} or {@link Mesh#uvRotation} away from their
		 * defaults) samples with `"repeat"`, decided at each draw, so that a
		 * scaled or scrolled texture tiles. A value set here always wins.
		 *
		 * Kept on the mesh and threaded to the batcher at draw time — sampler
		 * state per use, like a GL sampler object — so it never mutates the
		 * per-image `TextureAtlas` shared with every other consumer of the
		 * same image (#1503). Two meshes (or a mesh and a sprite) can point
		 * at one image with different wrap modes; the texture cache keys GL
		 * units by `(source, repeat)` so each wrap gets its own GL texture.
		 * Applied only to a real texture — never the shared white-pixel
		 * fallback, which is global and must stay `"no-repeat"`.
		 * @type {string|undefined}
		 */
		this.textureRepeat =
			hasRealTexture && typeof settings.textureRepeat === "string"
				? settings.textureRepeat
				: undefined;

		// whether the mesh samples a texture of its own rather than the shared
		// white pixel: a UV transform makes such a mesh repeat its texture when
		// `textureRepeat` is not set (see `meshSamplerRepeat`), and the white
		// pixel is never switched to a repeating wrap
		this._samplesTexture =
			hasRealTexture === true || this.textureGroups !== undefined;

		// Optional texture magnification filter (`"nearest"` for crisp pixel-art
		// upscaling, `"linear"` for smooth). When omitted the texture keeps the
		// renderer's global `antiAlias` default. GPU backends only — the Canvas
		// renderer ignores it. WebGL stores its GL enum; other backends (the
		// WebGPU texture store) consume the string form directly.
		//
		// NOTE: unlike `textureRepeat` above, this still mutates the shared
		// per-image atlas — the texture-unit cache doesn't discriminate by
		// filter, so a true per-mesh filter needs the unit-key change planned
		// with the #1410 TextureCache refactor. Two consumers of one image
		// wanting different filters is last-writer-wins until then.
		if (hasRealTexture && typeof settings.textureFilter === "string") {
			const gl = game.renderer?.gl;
			const filter = gl
				? settings.textureFilter === "nearest"
					? gl.NEAREST
					: gl.LINEAR
				: settings.textureFilter;
			this.texture.filter = filter;
			// every texture the model draws with, not just the mesh-level one:
			// a per-material split would otherwise leave the other materials on
			// the renderer default, rendering one material crisp and the rest
			// smooth (#1573). The maps too: a smooth colour over a blocky
			// normal map lights the surface in steps, and only a linear map
			// is sampled through its mips
			const maps = [this.normalMap, this.alphaMap, this.metallicRoughnessMap];
			if (this.textureGroups !== undefined) {
				for (const group of this.textureGroups) {
					group.texture.filter = filter;
					maps.push(group.normalMap);
				}
			}
			for (const map of maps) {
				if (map !== undefined) {
					map.filter = filter;
				}
			}
		}

		/**
		 * Projection matrix applied automatically before the model transform in draw().
		 * Defaults to a perspective projection (45° FOV, camera at z=-2.5) suitable for
		 * viewing unit-cube-sized geometry. Set to identity for orthographic (flat) projection.
		 * Most users don't need to modify this — the default works for standard OBJ models.
		 * @type {Matrix3d}
		 */
		this.projectionMatrix = new Matrix3d();
		this.projectionMatrix.perspective(Math.PI / 4, 1, 0.1, 10);
		this.projectionMatrix.translate(0, 0, -2.5);

		// normalize original vertices to fit within [-0.5, 0.5] range
		// so that width/height scaling works like Sprite. Scene meshes
		// (e.g. a glTF node that already carries its own world transform
		// and shares a coordinate space with sibling meshes) opt out via
		// `normalize: false` to preserve real-world scale across the scene.
		if (settings.normalize !== false) {
			// on a copy of an array the mesh does not own: rewriting the
			// loader's cached model in place shrank every later mesh and
			// scene built from it with `normalize: false`
			if (!ownsVertices) {
				this.originalVertices = new Float32Array(this.originalVertices);
			}
			normalizeVertices(this.originalVertices);
		}

		this.anchorPoint.set(0.5, 0.5);

		// Subclasses that bake the anchor offset directly into their vertex
		// data (e.g. Sprite3d) set this true, so preDraw suppresses the base
		// anchor translate on BOTH camera paths — the vertex bake is then the
		// single anchoring mechanism (the Camera2d fallback loses its exact
		// pixel-shift anchor for such subclasses; that path is documented as
		// degraded for them anyway). Plain meshes keep the legacy 2D anchor.
		/**
		 * @ignore
		 * @internal
		 */
		this._anchorBaked = false;

		// skip applying the 3D transform to the 2D renderer context in preDraw
		// the full 3D transform is applied to vertices in draw() instead
		this.autoTransform = false;

		// the points and polygon toPolygon() fills: built on its first call
		// (one Vector2d per vertex, which most meshes never need), then reused
		/**
		 * @ignore
		 * @internal
		 */
		this._hullPoints = null;
		/**
		 * @ignore
		 * @internal
		 */
		this._hullPolygon = null;

		// Bumped whenever the geometry itself changes, so a renderer holding
		// GPU-resident copies knows when to refresh them. Placement changes
		// (transform, position, tint) deliberately do NOT bump it.
		/**
		 * @ignore
		 * @internal
		 */
		this._geometryVersion = 0;
	}

	/**
	 * Project all vertices through projectionMatrix × currentTransform
	 * and store the results in `this.vertices`.
	 * @param {number} [offsetX=0] - x offset added to each projected vertex
	 * @param {number} [offsetY=0] - y offset added to each projected vertex
	 * @param {number} [zScale=0] - scale factor for Z output (0 = skip Z, 1000 = depth buffer range)
	 * @ignore
	 * @internal
	 */
	_projectVertices(offsetX = 0, offsetY = 0, zScale = 0) {
		_combinedMatrix.copy(this.projectionMatrix);
		_combinedMatrix.multiply(this.currentTransform);
		projectVertices(
			this.originalVertices,
			this.vertices,
			this.vertexCount,
			_combinedMatrix.val,
			this.width,
			this.height,
			offsetX,
			offsetY,
			zScale,
		);
	}

	/**
	 * Signal that this mesh's geometry itself has changed — its vertices, UVs,
	 * indices, normals or per-vertex colours were edited in place.
	 *
	 * Placement is *not* geometry: moving, rotating, scaling or re-tinting a
	 * mesh needs no signal, because those are applied when drawing rather than
	 * stored in the geometry. Only reach for this after writing into
	 * {@link Mesh#originalVertices} and friends directly.
	 * @type {boolean}
	 * @example
	 * // deform the mesh, then tell it the shape moved
	 * mesh.originalVertices[1] += 10;
	 * mesh.needsUpdate = true;
	 */
	// Deliberately write-only: this is a signal, not a state. Whether the GPU
	// copy is actually behind is known to the renderer that uploaded it, not
	// to the mesh, so any getter here would have to guess.
	// eslint-disable-next-line accessor-pairs
	set needsUpdate(value) {
		if (value !== false) {
			this._geometryVersion++;
		}
	}

	/**
	 * Set one vertex's colour, multiplied into {@link Mesh#tint}.
	 *
	 * The mesh starts carrying per-vertex colour on the first call — every
	 * other vertex is white until coloured, so a mesh built without
	 * `settings.vertexColors` looks unchanged until you touch it.
	 *
	 * Out-of-range indices are ignored rather than throwing, matching
	 * {@link InstancedMesh#setInstanceColor}.
	 *
	 * Bumps {@link Mesh#needsUpdate} for you: the retained `Camera3d` path
	 * uploads geometry once and compares the version, so a colour written
	 * without it would apply on the immediate path and silently not on the
	 * retained one.
	 * @param {number} index - the vertex to colour
	 * @param {Color} color - the vertex colour
	 * @example
	 * // fade a procedural terrain toward the sky with distance
	 * for (let i = 0; i < mesh.vertexCount; i++) {
	 *     const t = Math.min(1, mesh.originalVertices[i * 3 + 2] / 6000);
	 *     mesh.setVertexColor(i, haze.copy(ground).lerp(sky, t));
	 * }
	 */
	setVertexColor(index, color) {
		if (index < 0 || index >= this.vertexCount) {
			return;
		}
		if (this.vertexColors === undefined) {
			this.vertexColors = new Uint32Array(this.vertexCount).fill(0xffffffff);
		}
		this.vertexColors[index] = color.toUint32(color.alpha);
		this.needsUpdate = true;
	}

	/**
	 * A custom shader hosted on this mesh's draw, replacing the built-in
	 * mesh shading: a {@link GLShader} carrying a `{vertex, fragment}`
	 * GLSL program (hosted by the WebGL renderer) and/or a complete
	 * `wgsl` module (hosted by the WebGPU renderer — see the GLShader
	 * class docs for the module contract). One object serves both
	 * backends; a shader without a realization for the active backend
	 * (or `null`) degrades to the built-in shading. The tint, texture,
	 * placement and (for `lit` meshes) light data keep flowing through
	 * their usual uniforms — the custom shader decides what to do with
	 * them.
	 * @type {GLShader|undefined}
	 * @example
	 * me.loader.preload([{ name: "toon", type: "shader", src: {
	 *     vertex: "shaders/toon.vert",     // GLSL pair for WebGL
	 *     fragment: "shaders/toon.frag",
	 *     wgsl: "shaders/toon.wgsl",       // complete module for WebGPU
	 * }}], () => {
	 *     myMesh.addPostEffect(me.loader.getShader("toon"));
	 * });
	 */
	get shader() {
		return super.shader;
	}

	set shader(value) {
		super.shader = value;
	}

	/**
	 * Whether {@link Camera3d#pick} can return this mesh. `false` has it
	 * passed over, as though it were not there, so a floor, a skybox or a
	 * decoration does not stand in front of what is behind it. A
	 * {@link GLTFModel} passes over such a part too. {@link Camera3d#pickAll}
	 * passes over it the same way, unless asked to include what is not
	 * pickable (`includeUnpickable`).
	 *
	 * `true` by default, except on an {@link Mesh#overlay}: a click on a
	 * highlighted floor tile picks the tile under the highlight. Setting it
	 * either way overrides that default; setting it `undefined` puts it back.
	 *
	 * It is **not** {@link Renderable#isKinematic}, and the two do not
	 * stand in for each other:
	 * - `isKinematic` (default `true`, so left out) is an opt-IN to
	 *   physics collisions and pointer events: set it `false` for a mesh
	 *   to collide, or to receive the events registered on it.
	 * - `pickable` (default `true`, so included) is an opt-OUT of
	 *   `pick()` and `pickAll()` alone, queries of what is drawn under a
	 *   pixel, which need nothing registered and ignore `isKinematic`.
	 *
	 * So a floor that collides (`isKinematic = false`) but should not be
	 * picked sets `pickable = false`, and a mesh with no body and no
	 * events is picked without touching `isKinematic`. Like
	 * {@link Mesh#fog}, `pickable` opts out of one feature only: pointer
	 * events and {@link Mesh#intersectRay} called directly still see the
	 * mesh.
	 * @type {boolean}
	 * @default true, or false on an overlay
	 * @see Renderable#isKinematic
	 * @see Camera3d#pick
	 * @see Camera3d#pickAll
	 * @example
	 * // the floor collides, so it is not kinematic, but a click should
	 * // pick what stands on it
	 * floor.isKinematic = false;
	 * floor.pickable = false;
	 * const hit = camera.pick(x, y, app.world); // the crate on the floor
	 *
	 * // the crate needs neither flag to be picked: it has no body and no
	 * // events, and stays kinematic
	 * crate.isKinematic; // true, and pick() still finds it
	 *
	 * // a lever that answers its own pointer events opts in to those with
	 * // isKinematic; pickable has no say over its events
	 * lever.isKinematic = false;
	 * input.registerPointerEvent("pointerdown", lever, pull);
	 */
	get pickable() {
		return this._pickable ?? this.overlay !== true;
	}

	/**
	 * `true` or `false` overrides the default; anything else, `undefined`
	 * included, puts the default back: picked, unless it is an overlay.
	 * @param {boolean|undefined} value - whether `pick()` can return it
	 */
	set pickable(value) {
		this._pickable = typeof value === "boolean" ? value : undefined;
	}

	/**
	 * Compose this mesh's placement into a single matrix: where its model-space
	 * geometry sits in the world.
	 *
	 * This is the matrix form of {@link Mesh#_projectVerticesWorld} — the same
	 * transform, scale and axis bridge, expressed once instead of applied to
	 * every vertex:
	 *
	 *   `translate(pos, depth) · scale(s, -s, ±s) · currentTransform`
	 *
	 * The Y negation bridges Y-up geometry to the engine's Y-down world; Z is
	 * negated too for right-handed (glTF) sources, which makes the bridge a
	 * rotation rather than a reflection and so preserves triangle winding.
	 * @returns {Matrix3d} the mesh's model matrix (reused instance)
	 * @ignore
	 * @internal
	 */
	_composeModelMatrix() {
		if (this._modelMatrix === undefined) {
			/**
			 * @ignore
			 * @internal
			 */
			this._modelMatrix = new Matrix3d();
		}
		const out = this._modelMatrix.val;
		const c = this.currentTransform.val;
		const s = this.meshScale;
		const sy = -s;
		const sz = this.rightHanded ? -s : s;

		for (let col = 0; col < 4; col++) {
			const o = col * 4;
			out[o] = c[o] * s;
			out[o + 1] = c[o + 1] * sy;
			out[o + 2] = c[o + 2] * sz;
			out[o + 3] = c[o + 3];
		}
		// the node origin rides in pos/depth, applied after the scale + bridge
		out[12] += this.pos.x;
		out[13] += this.pos.y;
		out[14] += this.depth;

		return this._modelMatrix;
	}

	/**
	 * Project vertices into **world space** for the Camera3d render path.
	 * Bypasses {@link Mesh#projectionMatrix} (the self-contained
	 * perspective that's meaningful only under Camera2d) and emits
	 * vertices that the active 3D camera then projects via its own
	 * view + projection matrices, the same way it does for Sprites.
	 *
	 * Per-vertex math: `currentTransform × originalVertex`, then a uniform
	 * scale by `this.width`, the Y-up→Y-down bridge (negate Y, and also Z when
	 * {@link Mesh#rightHanded} is set so the bridge is a rotation rather than a
	 * mirror), and a translate to `(offsetX, offsetY, offsetZ)`.
	 *
	 * @param {number} offsetX - world X to place the mesh center at
	 * @param {number} offsetY - world Y to place the mesh center at
	 * @param {number} offsetZ - world Z to place the mesh center at
	 * @ignore
	 * @internal
	 */
	_projectVerticesWorld(offsetX, offsetY, offsetZ) {
		const out = this.vertices;
		const src = this.originalVertices;
		const scale = this.meshScale;
		const m = this.currentTransform.val;
		// Include the translation column (m[12..14]) — a proper
		// matrix-vector multiplication treats the vertex as
		// `(vx, vy, vz, 1)` so the translation column gets added
		// once. Previously the loop only used the rotation/scale
		// columns, which silently dropped `mesh.translate(x, y, z)`
		// under Camera3d while the Camera2d path (via
		// `projectVertices` in vertex.ts) honored it.
		const tx = m[12];
		const ty = m[13];
		const tz = m[14];
		// right-handed source (glTF): negate Z as well as Y so the Y-up→
		// Y-down bridge is a rotation (det +1, no mirror) rather than a
		// reflection. Left-handed default keeps Z as-is (legacy reflection).
		const zSign = this.rightHanded ? -1 : 1;

		for (let i = 0; i < this.vertexCount; i++) {
			const i3 = i * 3;
			const vx = src[i3];
			const vy = src[i3 + 1];
			const vz = src[i3 + 2];

			const rx = m[0] * vx + m[4] * vy + m[8] * vz + tx;
			const ry = m[1] * vx + m[5] * vy + m[9] * vz + ty;
			const rz = m[2] * vx + m[6] * vy + m[10] * vz + tz;

			out[i3] = rx * scale + offsetX;
			out[i3 + 1] = -ry * scale + offsetY;
			out[i3 + 2] = zSign * rz * scale + offsetZ;
		}
	}

	/**
	 * Project {@link Mesh#originalNormals} into world space for lit shading,
	 * storing the result in {@link Mesh#normals}. Applies the rotation/scale of
	 * {@link Renderable#currentTransform} (no translation), the same Y-down /
	 * `rightHanded` Y/Z bridge as {@link Mesh#_projectVerticesWorld}, then
	 * renormalizes. No-op when the mesh has no source normals.
	 *
	 * Note: uses the transform's rotation/scale columns directly rather than
	 * the inverse-transpose, so normals are exact under rotation + uniform
	 * scale (the common case); a strongly non-uniform scale would skew them
	 * slightly — acceptable for the diffuse lighting path.
	 * @ignore
	 * @internal
	 */
	_projectNormalsWorld() {
		const src = this.originalNormals;
		if (src === undefined) {
			return;
		}
		const out = this.normals;
		const m = this.currentTransform.val;
		const zSign = this.rightHanded ? -1 : 1;
		for (let i = 0; i < this.vertexCount; i++) {
			const i3 = i * 3;
			const nx = src[i3];
			const ny = src[i3 + 1];
			const nz = src[i3 + 2];
			const rx = m[0] * nx + m[4] * ny + m[8] * nz;
			const ry = -(m[1] * nx + m[5] * ny + m[9] * nz); // Y-down flip
			const rz = zSign * (m[2] * nx + m[6] * ny + m[10] * nz);
			const len = Math.hypot(rx, ry, rz);
			if (len > 1e-8) {
				out[i3] = rx / len;
				out[i3 + 1] = ry / len;
				out[i3 + 2] = rz / len;
			} else {
				// degenerate normal → fall back to +Y (a unit vector) rather
				// than zero: the shader does `normalize(vNormal)`, and
				// normalize((0,0,0)) is NaN (black/garbage fragment).
				out[i3] = 0;
				out[i3 + 1] = 1;
				out[i3 + 2] = 0;
			}
		}
	}

	/**
	 * Build the winding-reversed indices buffer used by the Camera3d
	 * world-space path. Called once, lazily, the first time the mesh
	 * draws under Camera3d. Why: the world-space path Y-flips vertices
	 * on output (a reflection, det = -1), which inverts triangle
	 * winding in screen space. Without the swap, `cullBackFaces: true`
	 * would end up culling the front faces and the model would look
	 * hollow.
	 *
	 * Both buffers are kept alive — `_indicesOriginal` is the original
	 * OBJ-shared (or user-supplied) winding, `_indicesReversed` is the
	 * Camera3d-flipped copy. `draw()` swaps `this.indices` between them
	 * each frame based on the active camera, so a Mesh that was first
	 * drawn under Camera3d and later re-parented to a Camera2d stage
	 * (e.g. a level transition into a 2D minigame) gets its original
	 * winding back and stays correctly oriented under
	 * `cullBackFaces: true`.
	 * @param {boolean} [needsReversedIndices=true] - build the winding-reversed index copy. `false` on the retained path, which corrects winding with `frontFace` and would otherwise duplicate the index array for nothing.
	 * @ignore
	 * @internal
	 */
	_setupWorldSpace(needsReversedIndices = true) {
		// Only the reflection bridge (left-handed, Y-only negate) inverts
		// winding and needs the reversed copy. `rightHanded` meshes (all glTF
		// scenes) use a rotation bridge that preserves winding, so they keep
		// `_indicesOriginal` and never read the reversed buffer — skip the
		// allocation entirely for them.
		//
		// The retained path also never reads it: it uploads the authored order
		// and flips `frontFace` instead, so building the copy there would
		// duplicate the whole index array for nothing (megabytes on a dense
		// mesh).
		if (needsReversedIndices === true && this.rightHanded !== true) {
			/**
			 * @ignore
			 * @internal
			 */
			this._indicesReversed = reversedWinding(this._indicesOriginal);
		}
		/**
		 * @ignore
		 * @internal
		 */
		this._worldSpace = true;
	}

	/**
	 * Resolve the projection mode once when the mesh enters the world.
	 * The active stage's camera class determines which path `draw()` takes
	 * for the rest of the mesh's lifetime — no per-frame branch is needed,
	 * and we don't depend on the `me.game` singleton during the draw loop.
	 *
	 * Detection walks the ancestor chain to the root container, which is
	 * the active stage's world (Stage.world). The world's `_currentCamera`
	 * is set by the stage at draw time, but we can instead read off the
	 * mesh's already-set ancestors against the active viewport — at this
	 * point in the engine lifecycle, `game.viewport` is the right camera
	 * to use as the source of truth, captured here ONCE rather than per
	 * frame.
	 * @ignore
	 * @internal
	 */
	onActivateEvent(...args) {
		super.onActivateEvent(...args);
		/**
		 * @ignore
		 * @internal
		 */
		this._useWorldSpace = game.viewport instanceof Camera3d;
		// The anchor rule `preDraw` applies each frame, applied now as well.
		// A world-space mesh pivots about its own origin, and its collision
		// shapes are measured from there (the narrowphase reads this flag).
		// Left to the first draw, a body was tested half its mesh's bounds
		// away from the mesh for every step before that draw, and for as
		// long as the mesh stayed out of view.
		this.applyAnchorTransform =
			this._useWorldSpace !== true && this._anchorBaked !== true;
	}

	/**
	 * Release any GPU geometry when this mesh leaves the world.
	 *
	 * `destroy()` is not enough on its own: a child removed with
	 * `keepalive: true`, or one recycled through {@link pool}, never gets
	 * destroyed, so its persistent vertex/index buffers would outlive every
	 * reference to it and only be reclaimed on a renderer reset. Releasing
	 * here also means a recycled instance starts from a clean slate — it
	 * rebuilds on its next draw rather than inheriting the previous
	 * occupant's geometry.
	 * @ignore
	 * @internal
	 */
	onDeactivateEvent(...args) {
		this._releaseGeometry();
		super.onDeactivateEvent(...args);
	}

	/**
	 * Release the GPU geometry the renderer keeps for this mesh, and for its
	 * outline hull: the hull is drawn as a mesh of its own, so the batchers
	 * keep its buffers too, and nothing else would ever release them.
	 * @ignore
	 * @internal
	 */
	_releaseGeometry() {
		// the fallback is load-bearing: a mesh that was never parented has no
		// `parentApp`, and skipping the release would leak its GPU geometry
		const renderer = this.parentApp?.renderer ?? game.renderer;
		renderer?.deleteMeshGeometry?.(this);
		if (this._outline !== undefined) {
			renderer?.deleteMeshGeometry?.(this._outline);
		}
	}

	/**
	 * The centre of this mesh's own geometry, in MODEL space, written into
	 * `_lcx` / `_lcy` / `_lcz`.
	 *
	 * The transparent pass needs a point that represents where a mesh
	 * actually is. Its origin does not: a mesh whose vertices run away from
	 * the origin — a ground plane authored from one corner, a river that
	 * trails behind the boat it is parented to — sits nowhere near it. Keyed
	 * on that origin, such a mesh sorts by an authoring choice rather than by
	 * its position.
	 *
	 * Cached against `_geometryVersion`, so the vertex walk happens once per
	 * geometry edit rather than once per queued draw. An origin-centred mesh
	 * — which is most of them — resolves to (0, 0, 0) and keys exactly as it
	 * did before.
	 * @ignore
	 * @internal
	 */
	_updateLocalCenter() {
		if (this._lcVersion === this._geometryVersion) {
			return;
		}
		const v = this.originalVertices;
		const n = this.vertexCount;
		let minX = Infinity;
		let minY = Infinity;
		let minZ = Infinity;
		let maxX = -Infinity;
		let maxY = -Infinity;
		let maxZ = -Infinity;
		if (v !== undefined && n > 0) {
			for (let i = 0; i < n; i++) {
				const x = v[i * 3];
				const y = v[i * 3 + 1];
				const z = v[i * 3 + 2];
				if (x < minX) {
					minX = x;
				}
				if (x > maxX) {
					maxX = x;
				}
				if (y < minY) {
					minY = y;
				}
				if (y > maxY) {
					maxY = y;
				}
				if (z < minZ) {
					minZ = z;
				}
				if (z > maxZ) {
					maxZ = z;
				}
			}
		}
		// an empty or absent buffer leaves the origin, which is what the key
		// used before this existed
		this._lcx = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0;
		this._lcy = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0;
		this._lcz = Number.isFinite(minZ) ? (minZ + maxZ) * 0.5 : 0;
		// the model-space box itself, which picking tests a ray against
		// before walking any triangle
		/**
		 * @ignore
		 * @internal
		 */
		this._lmin = [minX, minY, minZ];
		/**
		 * @ignore
		 * @internal
		 */
		this._lmax = [maxX, maxY, maxZ];
		this._lcVersion = this._geometryVersion;
	}

	/**
	 * Whether any of the mesh may be in a frustum: a sphere round its own
	 * geometry, wherever that lies from the mesh's origin. A piece of road
	 * modelled from one of its ends has all of it on one side.
	 * @param {Frustum} frustum - the frustum
	 * @returns {boolean} false when none of it is
	 * @ignore
	 * @internal
	 */
	_isInFrustum(frustum) {
		this._updateLocalCenter();
		const lo = this._lmin;
		const hi = this._lmax;
		if (!(lo[0] <= hi[0])) {
			return false;
		}
		const m = this._composeModelMatrix().val;
		const { _lcx: x, _lcy: y, _lcz: z } = this;
		// the matrix places the mesh in its parent: the rest of the way comes
		// from the parents
		const at = this.getAbsolutePosition();
		const size = Math.max(
			Math.hypot(m[0], m[1], m[2]),
			Math.hypot(m[4], m[5], m[6]),
			Math.hypot(m[8], m[9], m[10]),
		);
		return frustum.intersectsSphere(
			m[0] * x + m[4] * y + m[8] * z + m[12] - this.pos.x + at.x,
			m[1] * x + m[5] * y + m[9] * z + m[13] - this.pos.y + at.y,
			m[2] * x + m[6] * y + m[10] * z + m[14] - this.depth + at.z,
			(size * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])) / 2,
		);
	}

	/**
	 * The mesh's world-space 3D axis-aligned bounding box. This is the 3D analog
	 * of {@link Renderable#getBounds} (which returns a flat 2D box from
	 * `width`/`height` and so cannot describe a mesh's real extent).
	 *
	 * Bounds the model-space geometry through the mesh's current placement,
	 * so it reflects the live transform and is valid before the mesh has ever
	 * been drawn. Meaningful for the `Camera3d` path; for the 2D path use
	 * {@link Renderable#getBounds}.
	 *
	 * The box is kept between calls, and measured again only once the mesh is
	 * moved, turned or scaled, or its geometry changes (see
	 * {@link Mesh#needsUpdate}): asking every frame costs nothing for a mesh
	 * that stands still.
	 *
	 * The same {@link AABB3d} instance is returned each call, so copy it
	 * (`.clone()`) if you need to keep it.
	 * @returns {AABB3d} the world-space bounding box (reused instance)
	 */
	getBounds3d() {
		if (this._bounds3d === undefined) {
			/**
			 * @ignore
			 * @internal
			 */
			this._bounds3d = new AABB3d();
		}
		const model = this._composeModelMatrix().val;
		if (this._bounds3dHolds(model, -1, 0)) {
			return this._bounds3dKept();
		}
		// Bound the model-space geometry through this mesh's placement, rather
		// than reading whatever the last draw happened to leave in `vertices`.
		// The result is therefore correct before the first draw, and stays
		// correct when the mesh is drawn from retained GPU geometry.
		this._bounds3d.fromVertices(this.originalVertices, this.vertexCount, model);
		return this._keepBounds3d(model, -1, 0);
	}

	/**
	 * Whether the box {@link Mesh#getBounds3d} measured last still holds: the
	 * same geometry, placed by the same matrix, with the same instances.
	 * @param {Float32Array} model - the placement now
	 * @param {number} revision - the instances' revision now, `-1` for a mesh
	 * that has none
	 * @param {number} count - how many instances there are now
	 * @returns {boolean} true when the kept box can be handed back
	 * @ignore
	 * @internal
	 */
	_bounds3dHolds(model, revision, count) {
		const kept = this._bounds3dKey;
		if (
			kept === undefined ||
			kept.vertices !== this.originalVertices ||
			kept.vertexCount !== this.vertexCount ||
			kept.geometry !== this._geometryVersion ||
			kept.revision !== revision ||
			kept.count !== count
		) {
			return false;
		}
		const m = kept.model;
		for (let i = 0; i < 16; i++) {
			if (m[i] !== model[i]) {
				return false;
			}
		}
		return true;
	}

	/**
	 * Keep the box just measured into `_bounds3d`, with what it was measured
	 * from (the arguments of {@link Mesh#_bounds3dHolds}).
	 * @param {Float32Array} model - the placement
	 * @param {number} revision - the instances' revision, `-1` for none
	 * @param {number} count - how many instances there are
	 * @returns {AABB3d} the box
	 * @ignore
	 * @internal
	 */
	_keepBounds3d(model, revision, count) {
		if (this._bounds3dKey === undefined) {
			/**
			 * @ignore
			 * @internal
			 */
			this._bounds3dKey = {
				model: new Float32Array(16),
				box: new Float64Array(6),
				vertices: null,
				vertexCount: 0,
				geometry: 0,
				revision: 0,
				count: 0,
			};
		}
		const kept = this._bounds3dKey;
		for (let i = 0; i < 16; i++) {
			kept.model[i] = model[i];
		}
		kept.vertices = this.originalVertices;
		kept.vertexCount = this.vertexCount;
		kept.geometry = this._geometryVersion;
		kept.revision = revision;
		kept.count = count;
		const box = this._bounds3d;
		kept.box[0] = box.min.x;
		kept.box[1] = box.min.y;
		kept.box[2] = box.min.z;
		kept.box[3] = box.max.x;
		kept.box[4] = box.max.y;
		kept.box[5] = box.max.z;
		return box;
	}

	/**
	 * The box kept by {@link Mesh#_keepBounds3d}, written back into the
	 * instance handed out, in case whoever held it last changed it.
	 * @returns {AABB3d} the box
	 * @ignore
	 * @internal
	 */
	_bounds3dKept() {
		const b = this._bounds3dKey.box;
		this._bounds3d.setMinMax(b[0], b[1], b[2], b[3], b[4], b[5]);
		return this._bounds3d;
	}

	/**
	 * Prepare the renderer for drawing the mesh. On the `Camera3d` world-space
	 * path the mesh emits final world coordinates, so it opts out of the base
	 * anchor-point offset ({@link Renderable#applyAnchorTransform} = `false`) —
	 * otherwise the offset would leak into the shared mesh view matrix. The 2D
	 * path keeps the anchor — except for subclasses with a vertex-baked anchor
	 * (`_anchorBaked`, e.g. {@link Sprite3d}), which suppress it on both paths.
	 * See the class description for the pivot rationale.
	 * @param {Renderer} renderer - a renderer instance
	 */
	preDraw(renderer) {
		// world-space meshes pivot about their own origin, not a bounds-box
		// anchor (see Mesh class doc + Renderable#applyAnchorTransform); a
		// subclass with a vertex-baked anchor (`_anchorBaked`) opts out on
		// both paths — recomputed here every frame, so a one-shot constructor
		// assignment could never stick
		this.applyAnchorTransform =
			this._useWorldSpace !== true && this._anchorBaked !== true;
		super.preDraw(renderer);
	}

	/**
	 * whether this mesh may be drawn in one instanced draw with others: its
	 * own `autoInstancing`, or else the application's setting (on unless set
	 * `false`)
	 * @param {WebGLRenderer|WebGPURenderer} renderer - the active renderer
	 * @returns {boolean} true if it may be grouped
	 * @ignore
	 * @internal
	 */
	_autoInstances(renderer) {
		if (typeof this.autoInstancing === "boolean") {
			return this.autoInstancing;
		}
		return renderer.settings?.autoInstancing !== false;
	}

	/**
	 * Whether this mesh casts a ground shadow on this draw (#1515).
	 *
	 * Precedence, most specific first: the mesh's own `castGroundShadow`, then
	 * none for an overlay, then the application's `castGroundShadow` setting.
	 * A per-mesh value is an explicit instruction and is obeyed as given; the
	 * application default is a blanket one, so it skips meshes with no
	 * vertical extent — which is what a ground plane is, and a flat plane
	 * lying on the floor has nothing to cast.
	 * Read off the renderer rather than the global application instance, the
	 * same way the `textureFilter` default is.
	 * @param {WebGLRenderer|WebGPURenderer} renderer - the active renderer
	 * @returns {boolean} true if a shadow should be drawn
	 * @ignore
	 * @internal
	 */
	_castsGroundShadow(renderer) {
		if (typeof this.castGroundShadow === "boolean") {
			return this.castGroundShadow;
		}
		// a mark on a surface, which has nothing to cast
		if (this.overlay === true) {
			return false;
		}
		if (renderer.settings?.castGroundShadow !== true) {
			return false;
		}
		// Measured with the footprint and cached against the geometry version.
		// This runs per mesh per FRAME on the application-default path — which
		// is now the default — and measuring walks every vertex, so an
		// uncached call makes a 100k-vertex ground plane pay 100k iterations a
		// frame purely to answer "no".
		this._measureShadowFootprint();
		return this._shadowHasHeight;
	}

	/**
	 * Measure the model-space footprint the blob is built from, and whether the
	 * geometry has any height at all — once per geometry version.
	 * @ignore
	 * @internal
	 */
	_measureShadowFootprint() {
		const version = this._geometryVersion ?? 0;
		if (this._shadowGeomVersion === version) {
			return;
		}
		// the model-space box the mesh keeps anyway (picking tests rays
		// against it), not a walk of its own: the blob is built from the box
		// itself, under its middle, wherever the model's origin sits
		this._updateLocalCenter();
		const min = this._lmin;
		const max = this._lmax;
		if (Number.isFinite(min[0])) {
			this._shadowHalfX = (max[0] - min[0]) * 0.5;
			this._shadowHalfY = (max[1] - min[1]) * 0.5;
			this._shadowHalfZ = (max[2] - min[2]) * 0.5;
			this._shadowCentreX = this._lcx;
			this._shadowCentreY = this._lcy;
			this._shadowCentreZ = this._lcz;
			// whether it stands up at all, what `hasVerticalExtent` answers:
			// its height against its widest reach from the origin, so the
			// answer does not depend on the units the model is authored in
			const reach = Math.max(-min[0], max[0], -min[2], max[2]);
			this._shadowHasHeight = max[1] - min[1] > reach * 1e-3;
		} else {
			this._shadowHalfX = 0;
			this._shadowHalfY = 0;
			this._shadowHalfZ = 0;
			this._shadowCentreX = 0;
			this._shadowCentreY = 0;
			this._shadowCentreZ = 0;
			this._shadowHasHeight = false;
		}
		this._shadowGeomVersion = version;
	}

	/**
	 * Whether the whole model is under the floor its shadow lands on, given
	 * its origin is: the highest point of its box, along the floor's normal.
	 * @param {number} height - how high its origin is above the floor
	 * @param {number} extent - the size of its footprint, for the tolerance
	 * @returns {boolean} true with no part of it above the floor
	 * @ignore
	 * @internal
	 */
	_isUnderFloor(height, extent) {
		const m = this._modelMatrix.val;
		// the floor's UP normal: straight up (Y is down) unless a tilted one
		// was read into `_tilted` for a `shadowGroundPoint`
		const tilted =
			this.shadowGroundPoint !== undefined &&
			this.shadowGroundNormal !== undefined;
		const nX = tilted ? _tilted[0] : 0;
		const nY = tilted ? _tilted[1] : -1;
		const nZ = tilted ? _tilted[2] : 0;
		const x = m[0] * nX + m[1] * nY + m[2] * nZ;
		const y = m[4] * nX + m[5] * nY + m[6] * nZ;
		const z = m[8] * nX + m[9] * nY + m[10] * nZ;
		const top =
			height +
			x * this._shadowCentreX +
			y * this._shadowCentreY +
			z * this._shadowCentreZ +
			Math.abs(x) * this._shadowHalfX +
			Math.abs(y) * this._shadowHalfY +
			Math.abs(z) * this._shadowHalfZ;
		// a flat model lying on its floor is on it, whatever the rounding
		return top < -extent * 1e-3;
	}

	/**
	 * Draw this mesh's ground shadow: the shared blob quad, flattened onto the
	 * ground plane beneath the object (#1515).
	 *
	 * The quad is shared by every shadow in the scene and its geometry is
	 * uploaded once, so this is one draw and no allocation.
	 * @param {WebGLRenderer} renderer - the active renderer
	 * @ignore
	 * @internal
	 */
	_drawGroundShadow(renderer) {
		const shadowScale = this.shadowScale;
		if (!Number.isFinite(shadowScale) || shadowScale <= 0) {
			return;
		}
		const quad = getShadowQuad(renderer, this.lit === true, Mesh);
		const model = this._modelMatrix.val;
		const originX = model[12];
		const originY = model[13];
		const originZ = model[14];

		this._measureShadowFootprint();

		// The footprint: the caster's box, its three half-axes carried through
		// the object's own turn and scale and flattened onto the ground, and
		// the shadow of the ellipsoid that fills it (see `footprintAxes`). An
		// upright caster gives the ellipse of its two ground axes, turning as
		// it turns: a thin upright panel gets a thin ellipse lying along the
		// panel. One tipped over lays its height along the ground.
		//
		// Taken from `currentTransform` + `meshScale` rather than from the model
		// matrix, and that distinction matters: a billboarded `Sprite3d` builds
		// its model matrix from a CAMERA-FACING basis, so reading that would
		// make its blob spin as the camera orbits. `currentTransform` carries
		// only what the object itself was turned by.
		//
		// `_composeModelMatrix` applies the axis bridge as a ROW scale,
		// `diag(s, -s, ±s) · transform`, so it is the world **Z component of
		// every column** that carries `zSign`, not one whole column. Folding it
		// into one half-size instead mirrors the basis about world X, and a
		// right-handed (glTF) caster's blob then turns the WRONG WAY: an
		// elongated prop rotated θ gets an ellipse at −θ.
		const c = this.currentTransform.val;
		const s = this.meshScale;
		const zSign = this.rightHanded ? -1 : 1;
		const hx = this._shadowHalfX * s;
		const hy = this._shadowHalfY * s;
		const hz = this._shadowHalfZ * s;
		footprintAxes(
			c[0] * hx,
			c[2] * hx * zSign,
			c[4] * hy,
			c[6] * hy * zSign,
			c[8] * hz,
			c[10] * hz * zSign,
			_footprint,
		);
		let axX = _footprint[0];
		let axZ = _footprint[1];
		let azX = _footprint[2];
		let azZ = _footprint[3];

		// one scalar for the height fade and the lift — the blob's own size
		const extent = (Math.hypot(axX, axZ) + Math.hypot(azX, azZ)) * 0.5;

		// Where on the floor the blob lands, and how high above it the caster
		// is.
		//
		// Render space is Y-DOWN, so the floor sits at a GREATER Y than the
		// object standing on it, and `bottom` is `max.y` for the same reason.
		//
		// Three cases, in order of how much the game has told us:
		//
		//  - `shadowGroundPoint`: the point itself, which is the only way to put
		//    a blob off the caster's own vertical column. Ground that is not
		//    flat needs it: on a sphere "down" is radial, so a blob pinned to
		//    the column lands beside its caster rather than under it.
		//  - `shadowGroundY`: a height, and the column supplies x and z.
		//  - neither: the caster's own base, at full strength.
		const at = this.shadowGroundPoint;
		// under the middle of the model's box rather than under its origin,
		// which a model may have anywhere: at a corner, or far off for a part
		// placed by its vertices. Carried like the axes above, through the
		// caster's own transform and not a billboard's turn to the camera, so
		// a sprite's blob stays at its feet however the camera looks at it.
		const cx = this._shadowCentreX * s;
		const cy = this._shadowCentreY * s;
		const cz = this._shadowCentreZ * s;
		let anchorX = originX + c[0] * cx + c[4] * cy + c[8] * cz;
		let groundY = this.shadowGroundY;
		let anchorZ = originZ + (c[2] * cx + c[6] * cy + c[10] * cz) * zSign;
		let strength = 1;
		if (at !== undefined) {
			anchorX = at.x;
			groundY = at.y;
			anchorZ = at.z;
		}
		if (groundY === undefined) {
			groundY = this.getBounds3d().bottom;
		} else {
			// How far the object floats above that floor, as a fraction of its
			// own size: a blob that shrinks and fades is what reads as height.
			// Measured along the FLOOR'S OWN normal once a point names a
			// tilted plane, since the vertical drop to a slope is not the
			// height above it; a plain `shadowGroundY` keeps the Y difference
			// it always used, which is the same number on level ground.
			let height = groundY - originY;
			if (at !== undefined) {
				const dx = originX - anchorX;
				const dy = originY - groundY;
				const dz = originZ - anchorZ;
				const n = this.shadowGroundNormal;
				if (n !== undefined) {
					readShadowPlaneNormal(n, true, _tilted);
					// `origin - anchor` projected on the UP normal, so a caster
					// above its floor reads POSITIVE, exactly as the plain
					// `groundY - originY` does on level ground. Written the
					// other way round it came out negated, which pinned every
					// tilted blob at full strength.
					height = dx * _tilted[0] + dy * _tilted[1] + dz * _tilted[2];
				} else {
					// No normal, so no direction to project on: the DISTANCE
					// to the point is the height, which the point alone fully
					// determines. The straight-down drop is wrong here and
					// silently so, because on the flank of a sphere the floor
					// point is BESIDE the caster rather than below it, which
					// reads as no height at all and a blob that never fades.
					height = Math.hypot(dx, dy, dz);
				}
			}
			// Wholly under its floor, a caster has nothing to darken there:
			// its blob would hang in the air above it.
			if (height < 0 && this._isUnderFloor(height, extent)) {
				return;
			}
			const fade = 1 - height / (extent * SHADOW_FADE_SPAN);
			strength = fade > 0 ? (fade < 1 ? fade : 1) : 0;
			if (strength === 0) {
				return;
			}
		}

		// A light that is not overhead: slide the blob along the ground and
		// pull it out along the same line.
		//
		// The basis below is already an ORIENTED, anisotropic pair — `axX/axZ`
		// and `azX/azZ` come from the caster's own model columns and carry
		// independent lengths — so stretching it needs no new primitive, only
		// an anisotropic scale applied in world XZ:
		//
		//     S = I + (stretch - 1) · d ⊗ d        (d unit, in the ground plane)
		//     S·v = v + (stretch - 1) · (v · d) · d
		//
		// which leaves anything perpendicular to `d` exactly as it was.
		let offsetX = 0;
		let offsetZ = 0;
		let stretchFade = 1;
		const light = this.shadowLight;
		let dirX = this.shadowDirectionX;
		let dirZ = this.shadowDirectionZ;
		if (light !== undefined && light.direction !== undefined) {
			// the direction a light TRAVELS along is the way its shadows go
			dirX = light.direction.x;
			dirZ = light.direction.z;
		}
		const dirLen = Math.hypot(dirX, dirZ);
		if (dirLen > 1e-6) {
			dirX /= dirLen;
			dirZ /= dirLen;

			// Shared with the instanced tier, so the same asset cannot draw a
			// differently-stretched blob depending on which one carries it.
			const stretch = resolveShadowStretch(this.shadowStretch);
			if (stretch !== 1) {
				const gain = stretch - 1;
				stretchAlong(axX, axZ, dirX, dirZ, gain, _STRETCH);
				axX = _STRETCH[0];
				axZ = _STRETCH[1];
				stretchAlong(azX, azZ, dirX, dirZ, gain, _STRETCH);
				azX = _STRETCH[0];
				azZ = _STRETCH[1];
				// the same darkness spread over more ground is less of it
				// anywhere, and fading as it pulls is what lets an extreme
				// value degrade into nothing rather than into a smear
				stretchFade = 1 / Math.sqrt(stretch);
			}

			// Only on a plane the game NAMED: see `shadowOffset`.
			//
			// Measured in the blob's OWN radii, not in world units. The
			// distance that reads right is the one that shifts a stretched
			// ellipse far enough for its trailing edge to stay at the
			// caster's feet, and that is a property of the caster: a value in
			// world units has to be retuned for every size of thing. Taken
			// against `extent * SHADOW_SPREAD`, the blob's radius at full
			// strength, so a rising object's shadow does not slide as the
			// height fade shrinks it.
			const ratio = this.shadowOffset;
			// EITHER way of naming the floor enables it. Gated on
			// `shadowGroundY` alone, an anchored blob stretched along the
			// light but was never slid, and a game had to keep a
			// `shadowGroundY` it no longer used purely to switch this on.
			if (
				(at !== undefined || this.shadowGroundY !== undefined) &&
				Number.isFinite(ratio)
			) {
				// `shadowScale` is in the product because the unit is the
				// blob's OWN radius, and scaling the blob changes that
				// radius. Left out, a game that widened its blob would find
				// the trailing edge creeping back under the caster, which is
				// the one relationship the ratio exists to hold.
				const distance = ratio * extent * SHADOW_SPREAD * shadowScale;
				offsetX = dirX * distance;
				offsetZ = dirZ * distance;
			}
		}

		// The tilt of the floor it lands on. Only alongside a named plane:
		// `shadowGroundY` says where that floor is and this says which way it
		// faces, and tilting the bounds fallback has nothing to tilt about.
		let nX = 0;
		let nY = -1;
		let nZ = 0;
		const normal = this.shadowGroundNormal;
		if (
			normal !== undefined &&
			(at !== undefined || this.shadowGroundY !== undefined)
		) {
			readShadowPlaneNormal(normal, at !== undefined, _tilted);
			nX = _tilted[0];
			nY = _tilted[1];
			nZ = _tilted[2];
		}

		// the quad is a unit square, so a half-extent of `k · axis` needs the
		// basis column to be twice that
		const k = (0.5 + strength * 0.5) * 2 * SHADOW_SPREAD * shadowScale;
		// written into the quad's OWN model matrix rather than a module scratch:
		// it is the quad's placement, the renderer copies it when queueing the
		// deferred draw, and it keeps the placement inspectable from the outside
		if (quad._modelMatrix === undefined) {
			quad._modelMatrix = new Matrix3d();
		}
		const out = quad._modelMatrix.val;
		// Both ground axes turned onto the plane, and the quad's own axis
		// becomes the normal itself — negated, because the quad's vertices
		// carry `(0, -1, 0)` normals and the lit batcher pushes those through
		// this matrix. At the default normal this is `(0, 1, 0)` and every
		// term below is the level case unchanged.
		tiltOntoPlane(nX, nY, nZ, axX, axZ, _tilted);
		out[0] = _tilted[0] * k;
		out[1] = _tilted[1] * k;
		out[2] = _tilted[2] * k;
		out[3] = 0;
		out[4] = -nX;
		out[5] = -nY;
		out[6] = -nZ;
		out[7] = 0;
		tiltOntoPlane(nX, nY, nZ, azX, azZ, _tilted);
		out[8] = _tilted[0] * k;
		out[9] = _tilted[1] * k;
		out[10] = _tilted[2] * k;
		out[11] = 0;
		// The offset rides IN the plane, turned onto it like the axes: slid
		// horizontally instead, it would climb off a tilted floor by
		// `distance * tan(tilt)` and hang in the air or sink into the hill.
		tiltOntoPlane(nX, nY, nZ, offsetX, offsetZ, _tilted);
		// And the lift steps along the normal. At the default that is a
		// SMALLER y, which is off the floor in a Y-down space, exactly as
		// before. `extent` is measured BEFORE any stretch, so pulling the
		// blob out does not also lift it off the floor it is lying on.
		const lift = extent * SHADOW_LIFT;
		// The blob sits directly UNDER the caster unless a point says
		// otherwise: the normal turns it, it does not move it. Projecting the
		// origin along the normal instead would slide a jumping character's
		// shadow down the slope as it rose, which is why `shadowGroundPoint` is
		// something the game states rather than something inferred here.
		out[12] = anchorX + _tilted[0] + nX * lift;
		out[13] = groundY + _tilted[1] + nY * lift;
		out[14] = anchorZ + _tilted[2] + nZ * lift;
		out[15] = 1;

		// Stash and restore by hand rather than save()/restore(): restore()
		// runs setBlendMode, which would re-enable GL_BLEND for the rest of an
		// otherwise opaque mesh pass — MeshBatcher.bind() turned it off behind
		// that cache's back. Opacity must go through the global alpha too:
		// drawMesh builds its tint as currentTint.toUint32(getGlobalAlpha()),
		// and toUint32 ignores the colour's own alpha.
		const tint = renderer.currentTint;
		const savedR = tint.r;
		const savedG = tint.g;
		const savedB = tint.b;
		// the colour's OWN alpha, which `setColor(r, g, b)` resets to 1
		const savedTintAlpha = tint.alpha;
		const savedAlpha = renderer.getGlobalAlpha();
		tint.setColor(0, 0, 0);
		renderer.setGlobalAlpha(
			this.shadowOpacity * strength * stretchFade * savedAlpha,
		);
		// the object's shader or effect draws the object, not the mark it
		// leaves on the floor
		const savedShader = renderer.customShader;
		renderer.customShader = undefined;
		try {
			renderer.drawMesh(quad, quad._modelMatrix);
		} finally {
			renderer.customShader = savedShader;
			tint.setColor(savedR, savedG, savedB, savedTintAlpha);
			renderer.setGlobalAlpha(savedAlpha);
		}
	}

	/**
	 * The UP normal of the floor this object's shadow lands on, for a
	 * surface that is not level.
	 *
	 * {@link Mesh#shadowGroundY} says where the floor is and this says
	 * which way it faces, so it is honoured only alongside it: tilting the
	 * fallback plane, which is the caster's own bounds, has no anchor to
	 * tilt about. Defaults to world up, which is `(0, -1, 0)` because
	 * render space is Y-down, and that default reproduces a level blob
	 * exactly.
	 *
	 * The blob is ROTATED onto the plane, not projected, so it keeps its
	 * shape; it sits directly under the caster rather than sliding along the
	 * slope, unless {@link Mesh#shadowGroundPoint} says otherwise, and it is
	 * still a flat quad with no contact with what it lies on.
	 *
	 * The tilt is clamped at 75 degrees ALONGSIDE `shadowGroundY`, past
	 * which an edge-on blob has nothing left to show. That ceiling measures
	 * the tilt from world up, which stands in for "tilted away from the
	 * viewer" only while the camera looks down the Y axis; it is lifted
	 * alongside `shadowGroundPoint`, where a point and a normal state the
	 * plane outright and there is nothing left to guess.
	 *
	 * On an {@link InstancedMesh} the plane serves the WHOLE set: it passes
	 * through the set's origin at `shadowGroundY` and faces this way, and
	 * every blob is projected onto it whatever height its own instance sits
	 * at, exactly as the level case puts every blob at one height. A scatter
	 * spread over curved ground is therefore one set per flat facet, each
	 * with the facet's own plane, not one set with an averaged normal.
	 * @type {Vector3d|undefined}
	 * @default undefined
	 * @example
	 * // a prop resting on a 20 degree slope that falls away along +x
	 * prop.shadowGroundY = floorY;
	 * prop.shadowGroundNormal = [Math.sin(0.35), -Math.cos(0.35), 0];
	 */
	get shadowGroundNormal() {
		return this._shadowGroundNormal;
	}

	/**
	 * Takes an array or a `Vector3d` and keeps a normalized copy of its own,
	 * so a game that goes on mutating what it passed does not steer this
	 * mesh's shadow by accident. `undefined` puts the blob back level.
	 * @param {number[]|Vector3d|undefined} value - the floor's up normal
	 * @example
	 * // a prop standing on a 20 degree hillside: `shadowGroundY` says where
	 * // the floor is, this says which way it faces. World up is (0, -1, 0),
	 * // because render space is Y-down.
	 * prop.shadowGroundY = groundAt(prop.pos.x);
	 * prop.shadowGroundNormal = [Math.sin(0.35), -Math.cos(0.35), 0];
	 */
	set shadowGroundNormal(value) {
		this._shadowGroundNormal =
			value === undefined ? undefined : readShadowNormal(value);
	}

	/**
	 * The point on the floor the blob lands on, for ground that is not flat.
	 *
	 * {@link Mesh#shadowGroundY} names a HEIGHT and lets the caster's own
	 * vertical column supply the rest, which is a flat-world assumption: the
	 * blob can only ever be directly below the thing casting it. That is the
	 * right answer for a platformer, and the wrong one anywhere "down" is not
	 * world down. On a sphere it is radial, so a blob pinned to the column
	 * lands BESIDE its caster by the drop times the tangent of the tilt.
	 *
	 * Set this and the blob goes where you put it. It supersedes
	 * `shadowGroundY`, which it already contains, and it names a floor the
	 * same way, so {@link Mesh#shadowOffset} and the height fade work with it;
	 * pair it with {@link Mesh#shadowGroundNormal} to say which way that floor
	 * faces, and the fade is then measured along that normal rather than
	 * straight down.
	 * Per object only. An {@link InstancedMesh} shares one plane across a
	 * set, built through the set's own origin, and refuses this with a
	 * warning rather than accepting it silently. `level.load()` and
	 * `GLTFScene` do not forward it either, since one point shared by every
	 * part of a scene would stack that scene's blobs on a single spot; set
	 * it on the part you want after the load.
	 * @type {Vector3d|undefined}
	 * @default undefined
	 * @see Mesh#shadowGroundY
	 * @see Mesh#shadowGroundNormal
	 */
	get shadowGroundPoint() {
		return this._shadowGroundPoint;
	}

	/**
	 * Takes an array or a `Vector3d` and keeps a copy of its own, so a game
	 * placing these from one scratch vector per frame does not end up with
	 * every shadow in the scene sharing a point. `undefined` goes back to
	 * `shadowGroundY` and the caster's own column.
	 * @param {number[]|Vector3d|undefined} value - the point on the floor
	 * @example
	 * // a rock resting on a globe: the contact point is radially below it,
	 * // and the floor it lands on faces the same way
	 * rock.shadowGroundPoint = surfacePoint;
	 * rock.shadowGroundNormal = outwardNormal;
	 */
	set shadowGroundPoint(value) {
		this._shadowGroundPoint =
			value === undefined ? undefined : readShadowPoint(value);
	}

	/**
	 * Which way this mesh faces on the ground, in radians, as
	 * {@link Camera3d#yaw}: 0 is along +z, away from a camera that has not
	 * turned, and a quarter turn (`Math.PI / 2`) is along +x. So the angle of a
	 * direction is `Math.atan2(x, z)`.
	 *
	 * Its front is its file's +Z side, which is where a model's face is meant to
	 * be, unless {@link Mesh#front} says otherwise. So a glTF starts at `Math.PI`, facing the camera, and an OBJ at 0,
	 * facing away.
	 *
	 * Read from {@link Renderable#currentTransform} each time, so it stays right
	 * whatever else turns it; setting it turns it about the vertical, keeping
	 * its tilt and its scale. A `Tween` can drive it.
	 * @type {number}
	 * @see {@link Mesh#lookAt} to face something
	 * @see {@link math.lerpAngle} to turn smoothly, the shorter way round
	 * @example
	 * // turn toward the way it walks, at the same pace at any frame rate
	 * const share = math.damp(0, 1, 14, dt / 1000);
	 * hero.yaw = math.lerpAngle(hero.yaw, Math.atan2(moveX, moveZ), share);
	 */
	get yaw() {
		return readYaw(this._turn());
	}

	set yaw(value) {
		if (writeYaw(this._turn(), value)) {
			this.updateBounds();
			this.isDirty = true;
		}
	}

	/**
	 * Turn it to face something, whichever way it was turned before: its
	 * front points at the target, up or down as well as around, and its scale is
	 * kept. It faces the target once: call it again when either moves. Set
	 * {@link Mesh#yaw} instead to turn it on the ground alone.
	 *
	 * Takes what {@link Camera3d#lookAt} takes: a renderable or a position, or
	 * the position's three numbers. In a `Camera3d` scene; a target without a
	 * depth is at depth 0.
	 * @overload
	 * @param {Renderable|{x: number, y: number, z?: number, pos?: import("../math/observableVector3d.ts").ObservableVector3d}} target - what to look at: a renderable, or a position in the world
	 * @param {Vector3d} [up] - the way its head points: up, `(0, -1, 0)`, by default
	 * @returns {this} Reference to this object for method chaining
	 * @example
	 * enemy.lookAt(hero);
	 * enemy.lookAt(hero, floorNormal);     // standing on a slope
	 */
	/**
	 * @overload
	 * @param {number} x - the target's x in the world
	 * @param {number} [y=0] - the target's y in the world
	 * @param {number} [z=0] - the target's depth in the world
	 * @param {Vector3d} [up] - the way its head points
	 * @returns {this} Reference to this object for method chaining
	 */
	/**
	 * @param {number|import("./facing.ts").LookTarget} target
	 * @param {number|Vector3d} [y]
	 * @param {number} [z]
	 * @param {Vector3d} [up]
	 * @returns {this}
	 * @ignore
	 */
	lookAt(target, y, z, up) {
		const numbers = typeof target === "number";
		const place = targetPlace(
			this,
			numbers ? { x: target, y: y ?? 0, z } : target,
		);
		if (aimAlong(this._turn(), place.sub(this.pos), numbers ? up : y)) {
			this.updateBounds();
			this.isDirty = true;
		}
		return this;
	}

	/**
	 * Where its turn is kept, for the functions of `facing.ts`
	 * @ignore
	 * @internal
	 */
	_turn() {
		return modelTurn(this.currentTransform, this.rightHanded, true, this.front);
	}

	/**
	 * How many times the texture repeats across the mesh's texture
	 * coordinates, per axis: `(4, 1)` tiles it four times along U, `(1/4,
	 * 1/4)` shows a quarter of it.
	 *
	 * One of four settings that move the texture over the surface without
	 * touching the geometry, together with {@link Mesh#uvOffset},
	 * {@link Mesh#uvRotation} and {@link Mesh#uvPivot}. Each texture
	 * coordinate `uv` of the mesh is drawn as
	 *
	 * `uv' = R·S·(uv − pivot) + pivot + offset`
	 *
	 * scaled by `uvScale` first, turned by `uvRotation` next, both about
	 * `uvPivot`, then shifted by `uvOffset`. With the pivot left at `(0, 0)`
	 * this is exactly glTF's `KHR_texture_transform`.
	 *
	 * - **Free to change every frame.** The four are read at every draw, like
	 *   `tint`, and applied by the shader: scrolling a texture never
	 *   re-uploads the mesh.
	 * - **Tiling needs a repeating texture.** Coordinates past 1 tile only
	 *   when the texture repeats. While the transform is anything but the
	 *   identity and {@link Mesh#textureRepeat} is not set, the mesh samples
	 *   its texture with `"repeat"`, so a texture scaled or scrolled after
	 *   construction tiles as well. Set `textureRepeat` to keep another wrap:
	 *   `"no-repeat"` suits a flipbook, whose frames along the edges of the
	 *   sheet would otherwise blend in texels from the opposite edge.
	 * - **Every texture of the mesh moves together**: the base texture, the
	 *   {@link Mesh#alphaMap}, the {@link Mesh#normalMap} (its lighting
	 *   follows, since the tangent frame comes from these same coordinates)
	 *   and the coordinates a hosted `ShaderEffect` receives.
	 * - **One transform per mesh.** A multi-material model moves all its
	 *   materials together. An {@link InstancedMesh} moves every instance
	 *   together; a value per instance, such as a different atlas frame for
	 *   each, needs a custom shader reading `instanceData`.
	 * - **WebGL 2 and WebGPU only.** The Canvas renderer draws the
	 *   coordinates as they are.
	 * - A {@link Sprite3d} is a mesh too, but its coordinates already point
	 *   at its frame inside an atlas, so the transform moves the whole atlas
	 *   under it: it is not meant for one.
	 *
	 * Takes a number for both axes, `[u, v]` or a `Vector2d`, and keeps a
	 * copy of its own; read it back as a `Vector2d` and change it in place.
	 * @type {Vector2d}
	 * @default <1,1>
	 * @example
	 * // a 2048 × 2048 floor with a 64 px stone texture: one tile every
	 * // 64 units, with no subdivided plane to build
	 * const floor = new Mesh(0, 0, {
	 *     model: "plane", texture: "stone", width: 2048, height: 2048,
	 *     uvScale: 2048 / 64,
	 * });
	 * @example
	 * // play a 4 × 4 sheet of 16 frames on one quad, a frame every 80 ms
	 * screen.uvScale.set(1 / 4, 1 / 4);
	 * const frame = Math.floor(time / 80) % 16;
	 * screen.uvOffset.set((frame % 4) / 4, Math.floor(frame / 4) / 4);
	 */
	get uvScale() {
		return this._uvScale;
	}

	/**
	 * @param {number|number[]|Vector2d} value - one number for both axes,
	 * `[u, v]`, or a `Vector2d`, copied
	 */
	set uvScale(value) {
		readUV(value, this._uvScale, "uvScale");
	}

	/**
	 * Shifts the texture over the surface, in texture units: `1` is the
	 * texture's whole width (or height), so `(0.5, 0)` moves it by half its
	 * width. Applied last, after {@link Mesh#uvScale} and
	 * {@link Mesh#uvRotation}, so it is measured in the coordinates those
	 * produce. Change it every frame to scroll water, lava, a conveyor belt
	 * or clouds: it costs nothing (see {@link Mesh#uvScale}).
	 *
	 * Takes a number for both axes, `[u, v]` or a `Vector2d`, and keeps a
	 * copy of its own; read it back as a `Vector2d` and change it in place.
	 * Wrapping it with `% 1` keeps a texture that scrolls for hours precise.
	 * @type {Vector2d}
	 * @default <0,0>
	 * @example
	 * update(dt) {
	 *     // the belt runs along U, the river flows along V
	 *     this.belt.uvOffset.x = (this.belt.uvOffset.x + dt * 0.0005) % 1;
	 *     this.river.uvOffset.y = (this.river.uvOffset.y - dt * 0.0002) % 1;
	 *     return true;
	 * }
	 */
	get uvOffset() {
		return this._uvOffset;
	}

	/**
	 * @param {number|number[]|Vector2d} value - one number for both axes,
	 * `[u, v]`, or a `Vector2d`, copied
	 */
	set uvOffset(value) {
		readUV(value, this._uvOffset, "uvOffset");
	}

	/**
	 * The point, in the mesh's own texture coordinates, that
	 * {@link Mesh#uvRotation} turns about and {@link Mesh#uvScale} scales
	 * from: it stays where it is while the texture turns or grows around
	 * it. `(0.5, 0.5)` is the middle of a texture mapped once across the
	 * surface, which suits a dial or a radar sweep. The default, `(0, 0)`,
	 * is the texture's top-left corner and glTF's convention.
	 *
	 * Takes a number for both axes, `[u, v]` or a `Vector2d`, and keeps a
	 * copy of its own; read it back as a `Vector2d` and change it in place.
	 * @type {Vector2d}
	 * @default <0,0>
	 * @example
	 * // zoom into the middle of a texture rather than its corner
	 * portal.uvPivot.set(0.5, 0.5);
	 * portal.uvScale.set(0.5, 0.5);
	 */
	get uvPivot() {
		return this._uvPivot;
	}

	/**
	 * @param {number|number[]|Vector2d} value - one number for both axes,
	 * `[u, v]`, or a `Vector2d`, copied
	 */
	set uvPivot(value) {
		readUV(value, this._uvPivot, "uvPivot");
	}

	/**
	 * Turns the texture coordinates by this many radians about
	 * {@link Mesh#uvPivot}, after {@link Mesh#uvScale} and before
	 * {@link Mesh#uvOffset}. A positive angle turns the coordinates
	 * counter-clockwise as the texture image is laid out (U to the right,
	 * V down), which turns the image itself clockwise; this is the
	 * `rotation` of glTF's `KHR_texture_transform`, so a material's value
	 * means the same here. Read at every draw, like `tint`: changing it
	 * costs nothing. See {@link Mesh#uvScale} for the whole transform.
	 * @type {number}
	 * @default 0
	 * @example
	 * // a radar sweep, or a vortex, turning in place about its middle
	 * dial.uvPivot.set(0.5, 0.5);
	 * dial.uvRotation += dt * 0.001;
	 */
	get uvRotation() {
		return this._uvRotation;
	}

	/**
	 * @param {number} value - radians, a finite number
	 */
	set uvRotation(value) {
		this._uvRotation = readFinite(value, "uvRotation");
	}

	/**
	 * Where the texture coordinates come from:
	 *
	 * - `"uv"` (the default): the mesh's own, as authored.
	 * - `"world"`: the texture is projected along the world's three axes
	 *   and blended by the surface's normal (triplanar mapping), so it
	 *   stays put as the mesh moves, and every surface shows the same
	 *   texel density whatever its size: the boxes and planks of a
	 *   blockout level, terrain whose vertex coordinates stretch on steep
	 *   slopes, generated geometry that has none.
	 * - `"object"`: the same projection along the mesh's own axes, so the
	 *   texture moves and turns with it: a moving platform that carries
	 *   its texture along.
	 *
	 * With a projection, {@link Mesh#uvScale} counts repeats per unit of
	 * the space projected in: `x` along both horizontal axes (x and z),
	 * `y` along the vertical, so `uvScale: 1 / 64` is one repeat every 64
	 * units. {@link Mesh#uvOffset} and {@link Mesh#uvRotation} still
	 * apply, after it, and {@link Mesh#uvPivot} is then measured in
	 * repeats. The texture repeats unless {@link Mesh#textureRepeat} says
	 * otherwise.
	 *
	 * - **Needs a `Camera3d`.** Under a 2D camera the mesh's vertices are
	 *   already on the screen, and it uses its own coordinates there.
	 * - **"world" is the space the mesh is placed in**: its container's.
	 *   For a mesh in `app.world` that is the world; inside a moved
	 *   container, the texture follows the container.
	 * - **"object" measures in the geometry's own units**: on a mesh fitted
	 *   to its `width` (the default for `vertices` and `model`), the whole
	 *   mesh spans one unit, so `uvScale` counts repeats across it.
	 * - **The base texture and the {@link Mesh#alphaMap} are projected; a
	 *   {@link Mesh#normalMap} is not applied** while a projection is on
	 *   (its detail follows the mesh's own coordinates, which the
	 *   projection does not), and the console says so once.
	 * - **It reads the surface's normals**, so the mesh draws through the
	 *   lit pipeline, lit or not; an unlit mesh stays unlit, and its
	 *   normals are generated when it has none.
	 * - **Three texture reads per pixel** instead of one (six with an
	 *   alpha map), on the meshes that use it only.
	 * - WebGL 2 and WebGPU only; the Canvas renderer draws the mesh's own
	 *   coordinates. A custom mesh shader does its own texturing.
	 * @type {string}
	 * @default "uv"
	 * @example
	 * // a blockout: one plank every 64 units on every box, whatever its
	 * // size, with no texture coordinates to compute
	 * const crate = new Mesh(x, y, {
	 *     model: "cube", texture: "planks", width: w, height: h,
	 *     uvMapping: "world", uvScale: 1 / 64,
	 * });
	 */
	get uvMapping() {
		return this._uvMapping;
	}

	/**
	 * @param {string} value - `"uv"`, `"object"` or `"world"`; anything else
	 * is `"uv"`
	 */
	set uvMapping(value) {
		this._uvMapping = readMapping(value);
	}

	/**
	 * With {@link Mesh#uvMapping} `"object"` or `"world"`, how sharply the
	 * three projections blend where the surface turns: each weighs
	 * `|normal|` raised to this power, the three summed to 1. `1` blends
	 * softly across a rounded surface; higher values keep each projection
	 * to the faces that look along its axis, with a harder seam where they
	 * meet (a box's faces are flat, so it changes nothing there). `0`
	 * blends the three evenly everywhere.
	 * @type {number}
	 * @default 1
	 * @example
	 * // rocky terrain: a sharper split between the cliffs and the ground
	 * terrain.uvBlendSharpness = 4;
	 */
	get uvBlendSharpness() {
		return this._uvBlendSharpness;
	}

	/**
	 * @param {number} value - a finite number, 0 or more
	 */
	set uvBlendSharpness(value) {
		this._uvBlendSharpness = readFinite(value, "uvBlendSharpness", 0);
	}

	/**
	 * Tint this mesh from a LINEAR material factor.
	 *
	 * The counterpart of {@link Renderable#setTint}, which takes an ordinary
	 * sRGB colour: this one takes the form a renderer's own colour space
	 * states it in, which in practice means a glTF `baseColorFactor`, and
	 * encodes it. Scaling such a value by 255 into `setColor` instead renders
	 * the material 60 to 70 counts too dark in the midtones.
	 *
	 * The same thing the `baseColorFactor` SETTING does at construction, so a
	 * material that changes during play is reached the same way as one that
	 * is set up front. `emissive`, `specular` and `shininess` are all
	 * settable after construction; this was the one material value that was
	 * not.
	 *
	 * A METHOD rather than a property, deliberately: the factor is encoded
	 * into {@link Renderable#tint} and nothing holds the original, so a
	 * readable `baseColorFactor` would either have to invert the encoding or
	 * keep a copy that goes stale the moment anything writes `tint`.
	 * @param {number[]|Float32Array} factor - `[r, g, b]` in 0..1, linear
	 * @returns {this} this mesh, for chaining
	 * @example
	 * // what the glTF loader hands back, applied by hand
	 * mesh.setBaseColorFactor(node.baseColorFactor);
	 * // and the sRGB counterpart, for a colour a game picked
	 * mesh.setTint("#ff8800");
	 */
	setBaseColorFactor(factor) {
		this.tint.setLinear(factor[0], factor[1], factor[2]);
		this.isDirty = true;
		return this;
	}

	/**
	 * Draw the mesh (automatically called by melonJS). Picks between two
	 * projection paths based on the camera that was active when this mesh
	 * was added to the world (captured in {@link Mesh#onActivateEvent}):
	 *
	 * - **Camera3d** → world-space output via {@link Mesh#_projectVerticesWorld}.
	 *   Vertices land in world coordinates at `(pos.x, pos.y, depth)`; the
	 *   camera's perspective handles the final projection per-frame on the
	 *   GPU. Triangle winding is reversed once at first draw so back-face
	 *   culling stays correct under the Y-flip.
	 * - **Camera2d** (or no camera) → legacy self-projection via
	 *   {@link Mesh#projectionMatrix} × {@link Renderable#currentTransform},
	 *   emitting vertices in pixel-ish space directly. Backwards-compatible
	 *   with single-mesh-in-a-2D-scene usage.
	 *
	 * Multi-material meshes need no extra `drawMesh` calls per material vs
	 * single-material — each material's diffuse color is baked into
	 * `vertexColors` at construction time and pushed through the renderer's
	 * per-vertex `aColor` (GPU backends), or multiplied into the texture one
	 * triangle at a time on the Canvas fallback (a solid fill when there is
	 * no texture). The GPU batchers may still chunk very large meshes across multiple
	 * `drawElements` calls to fit its vertex/index buffer limits, and split the
	 * draw once per entry in {@link Mesh#textureGroups} when the materials
	 * carry different diffuse textures (#1573).
	 *
	 * The active path is picked from the `viewport` passed in by
	 * `Container.draw`, NOT from the activation-time `_useWorldSpace`
	 * flag. The flag is kept as a fallback only for callers that
	 * invoke `draw(renderer)` without a viewport (tests, batched
	 * builds). Without the per-draw read, a stage with multiple
	 * cameras (Camera3d main + Camera2d minimap, say) would run the
	 * wrong projection on whichever camera didn't match activation.
	 * @param {Renderer} renderer - a renderer instance
	 * @param {Camera2d} [viewport] - the camera rendering this frame
	 */
	draw(renderer, viewport) {
		// Prefer the live viewport (per-draw) over the flag captured
		// at activation. Falling back to the flag when no viewport is
		// passed preserves test callers that call `draw(renderer)`
		// directly.
		const useWorldSpace =
			viewport !== undefined
				? viewport instanceof Camera3d
				: this._useWorldSpace === true;
		// a texture projection (`uvMapping`) needs this pass to be 3D: the
		// 2D path's vertices are already on the screen, so it uses the mesh's
		// own coordinates there. Read by the batchers through
		// `meshMappingMode`, for this draw only.
		this._mappingActive = useWorldSpace && this.uvMapping !== "uv";
		if (this._mappingActive) {
			this._prepareMapping();
		} else if (
			this.uvMapping !== "uv" &&
			!useWorldSpace &&
			this._useWorldSpace !== true
		) {
			// as for `lit`: only when the app's own camera is 2D, since a
			// Camera2d minimap beside a Camera3d view is supported
			warnOnce(
				`melonJS: \`uvMapping: "${this.uvMapping}"\` has no effect under a Camera2d — the texture projection needs world-space positions, which only the 3D path has. Set \`cameraClass: Camera3d\` in the application settings to use it.`,
			);
		}
		if (useWorldSpace) {
			if (this._worldSpace !== true) {
				this._setupWorldSpace(renderer.supportsRetainedMesh !== true);
			}
			if (renderer.supportsRetainedMesh === true) {
				// Retained path: the geometry already lives on the GPU in model
				// space, so nothing is transformed here. Where the mesh sits is
				// described by a matrix and applied by the shader, which is what
				// makes moving/rotating/scaling it free.
				//
				// The reflection bridge still inverts winding, but the fix is
				// `frontFace` at draw time rather than a reversed index copy, so
				// the authored order is what reaches the GPU — keep `indices`
				// agreeing with that, including when this instance was
				// previously drawn through the reversing path below.
				this.indices = this._indicesOriginal;
				this._captureParentSpace(renderer);
				renderer.drawMesh(this, this._composeModelMatrix());
				if (this.outlineWidth > 0) {
					this._drawOutline(renderer, viewport);
				}
				if (
					this._castsGroundShadow(renderer) === true &&
					this.instanceLayout === undefined
				) {
					// after the object, so the shadow blends over whatever the
					// object did not cover. An InstancedMesh takes its own path
					// — one shadow draw for the whole set, not one per instance.
					this._drawGroundShadow(renderer);
				}
				return;
			}
			// Camera3d path. The reflection bridge (Y-only negate) inverts
			// winding, so it needs the reversed indices to keep
			// `cullBackFaces: true` correct. The rotation bridge
			// (`rightHanded`: Y+Z negate) preserves winding, so the
			// original indices are already correct.
			this.indices = this.rightHanded
				? this._indicesOriginal
				: this._indicesReversed;
			// Emit FINAL world coordinates: the node origin is baked into
			// pos/depth and the geometry carries its own extent. The anchor
			// offset is suppressed for this path via `applyAnchorTransform`
			// (set in `preDraw`), so it does not leak into the view matrix.
			this._projectVerticesWorld(this.pos.x, this.pos.y, this.depth);
			this._captureParentSpace(renderer);
			// world-space normals — only when this mesh is lit (the unlit batcher
			// never reads `normals`, so projecting them otherwise is wasted
			// per-frame work; glTF meshes carry normals even when the scene has
			// no lights). No-op without source normals.
			if (this.lit === true) {
				this._projectNormalsWorld();
			}
		} else {
			// Camera2d / no-camera path: restore the original winding.
			// Important when the same Mesh instance was previously drawn
			// under Camera3d (`_setupWorldSpace` ran) and is now being
			// re-rendered under a 2D camera — without this restore the
			// reversed indices stay in place and front-facing triangles
			// get culled, leaving the model looking inside-out.
			this.indices = this._indicesOriginal;
			this._projectVertices(this.pos.x, this.pos.y, 1000);
			// `lit` is a no-op here, and silently so — the lit shaders need
			// world-space normals and a world-space fragment position, and this
			// path has neither: its vertices ARE the projected output, so there
			// is no world space left to light in. The mesh degrades to unlit,
			// which is the model without shading rather than a hole, but a flag
			// that quietly does nothing is worth one line in the console.
			// A `Camera3d` is the supported way to light a mesh (#1576).
			// `_useWorldSpace` is what the app's OWN camera resolved to, while
			// the branch we are in reflects the camera of THIS pass. A scene
			// with a Camera3d main view and a Camera2d minimap is supported and
			// documented, and its mesh really is lit — on the pass that counts.
			// Nagging it would be wrong, and its remedy is already in place.
			if (this.lit === true && this._useWorldSpace !== true) {
				warnOnce(
					"melonJS: `lit: true` has no effect under a Camera2d — a lit mesh needs world-space normals, which only the 3D path writes. Set `cameraClass: Camera3d` in the application settings to light it, or `lit: false` to silence this.",
				);
			}
		}
		renderer.drawMesh(this);
		if (useWorldSpace && this.outlineWidth > 0) {
			this._drawOutline(renderer, viewport);
		}
	}

	/**
	 * Get a mesh ready for a texture projection on this draw: the projection
	 * blends by the surface's normals, so a mesh that has none gets them
	 * generated, once, as a lit one does (the geometry is then uploaded again
	 * with them). A normal map is not applied under a projection, and the
	 * console says so once.
	 * @ignore
	 * @internal
	 */
	_prepareMapping() {
		if (this.originalNormals === undefined) {
			this.originalNormals = generateNormals(
				this.originalVertices,
				this._indicesOriginal ?? this.indices,
			);
			this.needsUpdate = true;
		}
		if (meshHasNormalMap(this)) {
			warnOnce(
				`melonJS: a mesh's \`normalMap\` is not applied while \`uvMapping\` is "${this.uvMapping}": its detail follows the mesh's own texture coordinates, which the projection does not.`,
			);
		}
	}

	/**
	 * Draw the outline: the inverted hull built by `_outlineHull`, placed
	 * exactly where this mesh is and drawn flat in {@link Mesh#outlineColor},
	 * at this mesh's opacity.
	 * @param {Renderer} renderer - the renderer drawing this mesh
	 * @param {Camera2d} [viewport] - the camera rendering this frame
	 * @ignore
	 * @internal
	 */
	_drawOutline(renderer, viewport) {
		const hull = this._outlineHull(this._outlineWorldWidth(renderer, viewport));
		const tint = renderer.currentTint;
		_savedTint.copy(tint);
		renderer.setTint(this.outlineColor, _savedTint.alpha);
		// a shader of the mesh's own draws the mesh, and knows nothing of the
		// outline's color. An effect still applies: it changes the color drawn
		const savedShader = renderer.customShader;
		if (savedShader instanceof GLShader) {
			renderer.customShader = undefined;
		}
		try {
			hull.draw(renderer, viewport);
		} finally {
			renderer.customShader = savedShader;
			tint.copy(_savedTint);
		}
	}

	/**
	 * The outline's width in world units for this draw: {@link Mesh#outlineWidth}
	 * as it is, or, with {@link Mesh#outlineMode} `"screen"`, that many pixels
	 * at the depth of the mesh's middle through the camera drawing it. Kept to
	 * steps of about 2%, so a mesh drifting in depth does not rebuild its hull
	 * on every frame for a change no one can see.
	 * @param {Renderer} renderer - the renderer drawing, its transform the view
	 * @param {Camera2d} [viewport] - the camera drawing this pass
	 * @returns {number} the width, in world units
	 * @ignore
	 * @internal
	 */
	_outlineWorldWidth(renderer, viewport) {
		const width = this.outlineWidth;
		const frustum = viewport?.frustum;
		if (
			this.outlineMode !== "screen" ||
			frustum === undefined ||
			!(viewport.height > 0)
		) {
			return width;
		}
		let perPixel;
		if (frustum.projection === "orthographic") {
			// already divided by the zoom
			perPixel = frustum.orthoHeight / viewport.height;
		} else {
			// the view-space depth of the geometry's middle, measured as the
			// transparent pass measures it (see Renderer#queueTransparent)
			this._updateLocalCenter();
			const m = this._composeModelMatrix().val;
			const v = renderer.currentTransform.val;
			const cx = this._lcx;
			const cy = this._lcy;
			const cz = this._lcz;
			const mx = m[0] * cx + m[4] * cy + m[8] * cz + m[12];
			const my = m[1] * cx + m[5] * cy + m[9] * cz + m[13];
			const mz = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
			const depth = v[2] * mx + v[6] * my + v[10] * mz + v[14];
			// at or behind the eye a pixel has no size: keep the width as given
			if (!(depth > 0)) {
				return width;
			}
			perPixel = (2 * depth * Math.tan(frustum.fov / 2)) / viewport.height;
		}
		const world = width * perPixel;
		if (!(world > 0) || !Number.isFinite(world)) {
			return width;
		}
		return 2 ** (Math.round(Math.log2(world) * 32) / 32);
	}

	/**
	 * The rim light the lit shaders add, {@link Mesh#rimColor} premultiplied
	 * by {@link Mesh#rimLight}, in 0..1 per channel (more when overdriven):
	 * all zero for none. A strength that is not a positive number is none.
	 * @param {Float32Array|number[]} out - where to write `[r, g, b]`
	 * @returns {Float32Array|number[]} `out`
	 * @ignore
	 * @internal
	 */
	_rimInto(out) {
		const k = this.rimLight;
		const c = this.rimColor;
		if (!(k > 0) || !Number.isFinite(k) || !(c instanceof Color)) {
			out[0] = 0;
			out[1] = 0;
			out[2] = 0;
			return out;
		}
		out[0] = (c.r / 255) * k;
		out[1] = (c.g / 255) * k;
		out[2] = (c.b / 255) * k;
		return out;
	}

	/**
	 * The inverted hull drawn as this mesh's outline, built on first use and
	 * refreshed whenever the geometry, the width or the mesh's scale changes:
	 * every vertex pushed out along its (position-welded) normal by
	 * {@link Mesh#outlineWidth}, converted to model units, with every
	 * triangle's winding reversed so back-face culling keeps only the rim.
	 * @param {number} [width] - the outline's width in world units; {@link Mesh#outlineWidth} when omitted
	 * @returns {Mesh} the hull, placed where this mesh is
	 * @ignore
	 * @internal
	 */
	_outlineHull(width = this.outlineWidth) {
		let hull = this._outline;
		const count = this.vertexCount;
		if (hull === undefined || hull.vertexCount !== count) {
			// a hull of the old vertex count is replaced: free its buffers
			if (hull !== undefined) {
				const renderer = this.parentApp?.renderer ?? game.renderer;
				renderer?.deleteMeshGeometry?.(hull);
			}
			// weld vertices that share a position, so a hard-edged model's
			// split vertices are pushed out together and the hull stays closed
			const groups = new Int32Array(count);
			const seen = new Map();
			const v = this.originalVertices;
			for (let i = 0; i < count; i++) {
				const key = `${v[i * 3]},${v[i * 3 + 1]},${v[i * 3 + 2]}`;
				let g = seen.get(key);
				if (g === undefined) {
					g = seen.size;
					seen.set(key, g);
				}
				groups[i] = g;
			}
			const reversed = reversedWinding(this._indicesOriginal);
			hull = new Mesh(0, 0, {
				vertices: new Float32Array(count * 3),
				uvs: new Float32Array(count * 2),
				indices: reversed,
				normalize: false,
				scale: this.meshScale,
				width: this.width,
				height: this.height,
				rightHanded: this.rightHanded,
				cullBackFaces: true,
				castGroundShadow: false,
				lit: false,
			});
			/**
			 * @ignore
			 * @internal
			 */
			this._outline = hull;
			/**
			 * @ignore
			 * @internal
			 */
			this._outlineGroups = groups;
			/**
			 * @ignore
			 * @internal
			 */
			this._outlineNormals = new Float32Array(seen.size * 3);
			this._outlineVersion = -1;
		}

		// the width is in world units: divide out the mesh's own scale and
		// the largest scale its transform applies
		const t = this.currentTransform.val;
		const transformScale = Math.max(
			Math.hypot(t[0], t[1], t[2]),
			Math.hypot(t[4], t[5], t[6]),
			Math.hypot(t[8], t[9], t[10]),
		);
		const offset = width / (this.meshScale * transformScale || 1);
		if (
			this._outlineVersion !== this._geometryVersion ||
			this._outlineOffset !== offset
		) {
			this._rebuildOutlineHull(hull, offset);
			/**
			 * @ignore
			 * @internal
			 */
			this._outlineVersion = this._geometryVersion;
			/**
			 * @ignore
			 * @internal
			 */
			this._outlineOffset = offset;
		}

		// placed exactly where this mesh is
		hull.pos.set(this.pos.x, this.pos.y, this.pos.z);
		hull.currentTransform.copy(this.currentTransform);
		hull.meshScale = this.meshScale;
		hull.rightHanded = this.rightHanded;
		hull.fog = this.fog;
		hull._useWorldSpace = this._useWorldSpace;
		return hull;
	}

	/**
	 * Push every vertex of the hull out along its welded normal.
	 * @param {Mesh} hull - the hull to write
	 * @param {number} offset - how far, in model units
	 * @ignore
	 * @internal
	 */
	_rebuildOutlineHull(hull, offset) {
		const v = this.originalVertices;
		const count = this.vertexCount;
		const normals =
			this.originalNormals ?? generateNormals(v, this._indicesOriginal);
		const groups = this._outlineGroups;
		const acc = this._outlineNormals;
		acc.fill(0);
		for (let i = 0; i < count; i++) {
			const g = groups[i] * 3;
			acc[g] += normals[i * 3];
			acc[g + 1] += normals[i * 3 + 1];
			acc[g + 2] += normals[i * 3 + 2];
		}
		for (let g = 0; g < acc.length; g += 3) {
			const len = Math.hypot(acc[g], acc[g + 1], acc[g + 2]) || 1;
			acc[g] /= len;
			acc[g + 1] /= len;
			acc[g + 2] /= len;
		}
		const out = hull.originalVertices;
		for (let i = 0; i < count; i++) {
			const g = groups[i] * 3;
			out[i * 3] = v[i * 3] + acc[g] * offset;
			out[i * 3 + 1] = v[i * 3 + 1] + acc[g + 1] * offset;
			out[i * 3 + 2] = v[i * 3 + 2] + acc[g + 2] * offset;
		}
		hull.needsUpdate = true;
	}

	/**
	 * Remember how the space this mesh is placed in relates to the world.
	 *
	 * Under a `Camera3d` a mesh's model matrix places it in its PARENT's
	 * space: every ancestor container's transform is folded into the view
	 * matrix as the tree is drawn, not into the model matrix. Picking works in
	 * world space, so it needs that fold, and the renderer knows it only while
	 * drawing (the same `_lightSpaceInverse` that lights a nested mesh in the
	 * right frame). A mesh straight in the world has nothing to remember.
	 * @param {Renderer} renderer - the renderer drawing this mesh
	 * @ignore
	 * @internal
	 */
	_captureParentSpace(renderer) {
		const worldToParent = renderer._lightSpaceInverse?.() ?? null;
		if (worldToParent === null) {
			this._hasParentSpace = false;
			return;
		}
		if (this._worldToParent === undefined) {
			/**
			 * @ignore
			 * @internal
			 */
			this._worldToParent = new Float64Array(16);
		}
		this._worldToParent.set(worldToParent.val);
		/**
		 * @ignore
		 * @internal
		 */
		this._hasParentSpace = true;
	}

	/**
	 * This mesh's model → world matrix, as last drawn: its own placement,
	 * and the transforms of the containers above it.
	 * @param {Float64Array} out - 16-element destination
	 * @returns {Float64Array|null} `out`, or `null` when the containers above collapse it to nothing
	 * @ignore
	 * @internal
	 */
	_pickMatrix(out) {
		const model = this._composeModelMatrix().val;
		if (this._hasParentSpace !== true) {
			out.set(model);
			return out;
		}
		if (!invertMatrixInto(_parentToWorld, this._worldToParent)) {
			return null;
		}
		const p = _parentToWorld;
		for (let col = 0; col < 4; col++) {
			const b0 = model[col * 4];
			const b1 = model[col * 4 + 1];
			const b2 = model[col * 4 + 2];
			const b3 = model[col * 4 + 3];
			for (let row = 0; row < 4; row++) {
				out[col * 4 + row] =
					p[row] * b0 + p[4 + row] * b1 + p[8 + row] * b2 + p[12 + row] * b3;
			}
		}
		return out;
	}

	/**
	 * Where a world-space ray first meets this mesh, tested against its
	 * triangles (from either side). The `Camera3d` counterpart of a 2D
	 * bounds check: {@link Camera3d#pick} and a mesh's pointer events under a
	 * `Camera3d` are built on it.
	 *
	 * The mesh is tested where it is drawn: its own placement, and that of
	 * the containers above it as of the last frame. A model-space box is tried
	 * first, so a miss costs a matrix inverse and six divisions; a hit walks
	 * the triangles once.
	 * @param {Ray3d} ray - the ray, in world space (see {@link Camera3d#screenToRay})
	 * @param {MeshHit} [out] - hit record to write into; a new one is allocated when omitted
	 * @returns {MeshHit|null} the nearest hit, or `null` when the ray misses
	 * @example
	 * const ray = camera.screenToRay(pointer.gameScreenX, pointer.gameScreenY);
	 * const hit = crate.intersectRay(ray);
	 * if (hit !== null) {
	 *     spark.pos.set(hit.point.x, hit.point.y);
	 *     spark.depth = hit.point.z;
	 * }
	 */
	intersectRay(ray, out) {
		const world = this._pickMatrix(_pickWorld);
		if (world === null) {
			return null;
		}
		return this._intersectPlaced(
			ray,
			world,
			-1,
			Number.POSITIVE_INFINITY,
			out ?? createMeshHit(),
		);
	}

	/**
	 * Test a ray against this mesh's geometry placed by `world`.
	 *
	 * The ray is carried into model space rather than every vertex into the
	 * world. The direction is NOT renormalized there, so the parameter along
	 * it is the same in both spaces: a world distance comes out directly, and
	 * so does comparing it against `maxDistance`.
	 * @param {Ray3d} ray - the world-space ray
	 * @param {Float64Array} world - model → world matrix for this placement
	 * @param {number} instance - the instance index to report (-1 for none)
	 * @param {number} maxDistance - ignore hits at or beyond this distance
	 * @param {MeshHit} out - hit record to write into
	 * @returns {MeshHit|null} `out`, or `null` on a miss
	 * @ignore
	 * @internal
	 */
	_intersectPlaced(ray, world, instance, maxDistance, out) {
		const inv = _pickInverse;
		if (!invertMatrixInto(inv, world)) {
			return null;
		}
		const o = ray.origin;
		const d = ray.direction;
		const ox = inv[0] * o.x + inv[4] * o.y + inv[8] * o.z + inv[12];
		const oy = inv[1] * o.x + inv[5] * o.y + inv[9] * o.z + inv[13];
		const oz = inv[2] * o.x + inv[6] * o.y + inv[10] * o.z + inv[14];
		const dx = inv[0] * d.x + inv[4] * d.y + inv[8] * d.z;
		const dy = inv[1] * d.x + inv[5] * d.y + inv[9] * d.z;
		const dz = inv[2] * d.x + inv[6] * d.y + inv[10] * d.z;

		this._updateLocalCenter();
		const lo = this._lmin;
		const hi = this._lmax;
		if (!Number.isFinite(lo[0])) {
			return null;
		}
		const enter = rayBox(
			ox,
			oy,
			oz,
			dx,
			dy,
			dz,
			lo[0],
			lo[1],
			lo[2],
			hi[0],
			hi[1],
			hi[2],
		);
		if (enter === null || enter >= maxDistance) {
			return null;
		}

		const v = this.originalVertices;
		const idx = this._indicesOriginal;
		const tri = rayTriangles(ox, oy, oz, dx, dy, dz, v, idx, maxDistance);
		const best = rayTrianglesHit[0];
		if (tri < 0) {
			return null;
		}

		// the face normal in model space, carried to the world by the inverse
		// transpose (exact under non-uniform scale), and turned to face the ray
		const a = idx[tri * 3] * 3;
		const b = idx[tri * 3 + 1] * 3;
		const c = idx[tri * 3 + 2] * 3;
		const e1x = v[b] - v[a];
		const e1y = v[b + 1] - v[a + 1];
		const e1z = v[b + 2] - v[a + 2];
		const e2x = v[c] - v[a];
		const e2y = v[c + 1] - v[a + 1];
		const e2z = v[c + 2] - v[a + 2];
		const lnx = e1y * e2z - e1z * e2y;
		const lny = e1z * e2x - e1x * e2z;
		const lnz = e1x * e2y - e1y * e2x;
		let nx = inv[0] * lnx + inv[1] * lny + inv[2] * lnz;
		let ny = inv[4] * lnx + inv[5] * lny + inv[6] * lnz;
		let nz = inv[8] * lnx + inv[9] * lny + inv[10] * lnz;
		const len = Math.hypot(nx, ny, nz) || 1;
		nx /= len;
		ny /= len;
		nz /= len;
		if (nx * d.x + ny * d.y + nz * d.z > 0) {
			nx = -nx;
			ny = -ny;
			nz = -nz;
		}

		out.renderable = this;
		ray.at(best, out.point);
		out.normal.set(nx, ny, nz);
		out.distance = best;
		out.triangle = tri;
		out.instance = instance;
		return out;
	}

	/**
	 * Compute a 2D convex hull polygon from the current projected vertices.
	 * Useful for creating collision shapes.
	 * @returns {Polygon} a convex hull polygon in local coordinates
	 */
	toPolygon() {
		// Draws no longer refresh `vertices` on the retained path, so project on
		// demand — this is a query, not a per-frame cost. Keyed off
		// `_worldSpace` (set once `_setupWorldSpace` has run) rather than the
		// activation-time `_useWorldSpace`: with several cameras on a stage the
		// two disagree, and reading a never-written `vertices` returns a hull
		// collapsed onto the origin.
		if (this._worldSpace === true) {
			this._projectVerticesWorld(this.pos.x, this.pos.y, this.depth);
		}
		if (this._hullPoints === null) {
			this._hullPoints = Array.from({ length: this.vertexCount }, () => {
				return new Vector2d();
			});
		}
		// update cached points from projected vertices
		for (let i = 0; i < this.vertexCount; i++) {
			this._hullPoints[i].set(this.vertices[i * 3], this.vertices[i * 3 + 1]);
		}

		// Graham scan convex hull (sorts in place, returns a subset)
		const hull = convexHull(this._hullPoints);

		if (this._hullPolygon === null) {
			this._hullPolygon = new Polygon(0, 0, hull);
		} else {
			this._hullPolygon.setVertices(hull);
		}

		return this._hullPolygon;
	}

	/**
	 * Render the mesh at its current state (transforms, projection, tint) to an offscreen canvas.
	 * The returned canvas can be used with `renderer.drawImage()`, as a `Sprite` image source,
	 * or converted to an ImageBitmap via `createImageBitmap()`.
	 * @returns {HTMLCanvasElement} an offscreen canvas containing the rendered mesh
	 * @example
	 * // snapshot the mesh and create a Sprite from it
	 * const canvas = mesh.toCanvas();
	 * const sprite = new me.Sprite(100, 100, { image: canvas });
	 *
	 * // or draw directly
	 * renderer.drawImage(mesh.toCanvas(), 100, 100);
	 */
	toCanvas() {
		const w = this.width;
		const h = this.height;

		// project vertices into local space (no pos offset, no Z)
		this._projectVertices(0, 0, false);

		// render to offscreen canvas using affine texture mapping
		// a <canvas> where there is a page, as before (it also takes a
		// 0-sized mesh); the factory's OffscreenCanvas where there is none
		const canvas = hasDOM()
			? Object.assign(document.createElement("canvas"), {
					width: w,
					height: h,
				})
			: createCanvas(w, h);
		const ctx = canvas.getContext("2d");

		const image = this.texture.getTexture();
		const imgW = image.width;
		const imgH = image.height;
		const uvs = this.uvs;
		const indices = this.indices;
		const vertices = this.vertices;
		const cullBack = this.cullBackFaces === true;

		// build visible triangles sorted back-to-front
		const tris = [];
		for (let j = 0; j < indices.length; j += 3) {
			const i0 = indices[j];
			const i1 = indices[j + 1];
			const i2 = indices[j + 2];
			const x0 = vertices[i0 * 3];
			const y0 = vertices[i0 * 3 + 1];
			const x1 = vertices[i1 * 3];
			const y1 = vertices[i1 * 3 + 1];
			const x2 = vertices[i2 * 3];
			const y2 = vertices[i2 * 3 + 1];

			if (cullBack) {
				const cross = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
				if (cross > 0) {
					continue;
				}
			}

			tris.push(i0, i1, i2);
		}

		// draw each triangle
		for (let t = 0; t < tris.length; t += 3) {
			const i0 = tris[t];
			const i1 = tris[t + 1];
			const i2 = tris[t + 2];
			const x0 = vertices[i0 * 3];
			const y0 = vertices[i0 * 3 + 1];
			const x1 = vertices[i1 * 3];
			const y1 = vertices[i1 * 3 + 1];
			const x2 = vertices[i2 * 3];
			const y2 = vertices[i2 * 3 + 1];

			const u0 = uvs[i0 * 2] * imgW;
			const v0 = uvs[i0 * 2 + 1] * imgH;
			const u1 = uvs[i1 * 2] * imgW;
			const v1 = uvs[i1 * 2 + 1] * imgH;
			const u2 = uvs[i2 * 2] * imgW;
			const v2 = uvs[i2 * 2 + 1] * imgH;

			const du1 = u1 - u0;
			const dv1 = v1 - v0;
			const du2 = u2 - u0;
			const dv2 = v2 - v0;
			const rawDet = du1 * dv2 - du2 * dv1;

			ctx.save();
			ctx.beginPath();
			ctx.moveTo(x0, y0);
			ctx.lineTo(x1, y1);
			ctx.lineTo(x2, y2);

			if (rawDet === 0) {
				// degenerate UV — fill with sampled solid color
				ctx.closePath();
				const tmpCanvas = createCanvas(1, 1);
				const tmpCtx = tmpCanvas.getContext("2d");
				const sx = Math.min(Math.max(Math.round(u0), 0), imgW - 1);
				const sy = Math.min(Math.max(Math.round(v0), 0), imgH - 1);
				tmpCtx.drawImage(image, sx, sy, 1, 1, 0, 0, 1, 1);
				const pixel = tmpCtx.getImageData(0, 0, 1, 1).data;
				ctx.fillStyle = `rgb(${pixel[0]},${pixel[1]},${pixel[2]})`;
				ctx.fill();
			} else {
				const dx1 = x1 - x0;
				const dy1 = y1 - y0;
				const dx2 = x2 - x0;
				const dy2 = y2 - y0;
				const det = 1 / rawDet;
				const a = (dv2 * dx1 - dv1 * dx2) * det;
				const b = (dv2 * dy1 - dv1 * dy2) * det;
				const c = (du1 * dx2 - du2 * dx1) * det;
				const d = (du1 * dy2 - du2 * dy1) * det;

				ctx.clip();
				ctx.transform(a, b, c, d, x0 - a * u0 - c * v0, y0 - b * u0 - d * v0);
				ctx.drawImage(image, 0, 0);
			}
			ctx.restore();
		}

		return canvas;
	}

	/**
	 * Render the mesh at its current state to an ImageBitmap.
	 * Useful for creating textures or sprites from the rendered mesh.
	 * @returns {Promise<ImageBitmap>} a promise that resolves to an ImageBitmap of the rendered mesh
	 * @example
	 * const bitmap = await mesh.toImageBitmap();
	 * const sprite = new me.Sprite(100, 100, { image: bitmap });
	 */
	toImageBitmap() {
		return createImageBitmap(this.toCanvas());
	}

	/**
	 * Release this mesh's GPU-resident geometry, if a renderer is holding any,
	 * then destroy the renderable.
	 * @ignore
	 * @internal
	 */
	destroy() {
		this._releaseGeometry();
		this._outline = undefined;
		super.destroy();
	}
}
