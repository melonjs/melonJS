import { getDecoder } from "../../level/gltf/GLTFUtils.js";
import {
	computeJointMatrices,
	normalizeSkinWeights,
	skinVertices,
} from "../../level/gltf/gltf_skin.js";
import { level } from "../../level/level.ts";
import { writeRotationScale } from "../../math/rotation.ts";
import { transformedBounds } from "../../math/vertex.ts";
import { hasDOM } from "../../system/dom.ts";
import { fetchData } from "../../utils/fetchdata.ts";
import { meshUVTransformInto } from "../../video/gpu/meshmaterial.js";
import { gltfList } from "../cache.js";
import {
	COMPRESSION_PLUGIN,
	decodeBasisTexture,
} from "./compressed_textures/compressed_image.js";
import { specularFromMetallicRoughness } from "./pbr.ts";

/**
 * @import {CompressedImage} from "./compressed_textures/compressed_image.js";
 */

/**
 * glTF 2.0 (.gltf / .glb) scene loader — Tier 1.
 *
 * Parses a glTF asset into a flat list of mesh nodes with their world
 * transforms, geometry (positions / uvs / indices), and decoded baseColor
 * texture, ready to instantiate as melonJS {@link Mesh} renderables.
 *
 * Tier 1 scope: static node graph + mesh primitives (POSITION / TEXCOORD_0
 * / indices) + pbrMetallicRoughness.baseColorTexture (and baseColorFactor) +
 * normalTexture (drawn at full strength: its `scale` is not read) +
 * metallicFactor / roughnessFactor and metallicRoughnessTexture (the sky's
 * reflection) +
 * node TRS animation (translation / rotation / scale channels, the rigid
 * hierarchical animation used by e.g. Kenney's blocky characters) + skins
 * (JOINTS_0 / WEIGHTS_0 with inverse bind matrices, deformed on the CPU by
 * `GLTFModel`).
 * Also read: quantized vertex data (`KHR_mesh_quantization`, and the
 * normalized accessors core glTF allows), the base colour texture's
 * `KHR_texture_transform`, `KHR_materials_unlit`,
 * `KHR_materials_emissive_strength`, `KHR_lights_punctual` and
 * `EXT_mesh_gpu_instancing`.
 * Compressed models (Draco, meshopt) and KTX2 textures in Basis Universal are
 * decoded by the decoders `GLTFUtils.setDecoder` sets, which
 * `@melonjs/gltf-compression-plugin` provides.
 * Out of scope: morph targets, more than four joint influences per vertex
 * (JOINTS_1 / WEIGHTS_1), full PBR maps, a second set of texture
 * coordinates.
 * @ignore
 * @internal
 */

// glTF componentType -> TypedArray + DataView reader
const COMPONENT = {
	5120: { array: Int8Array, size: 1, get: "getInt8" },
	5121: { array: Uint8Array, size: 1, get: "getUint8" },
	5122: { array: Int16Array, size: 2, get: "getInt16" },
	5123: { array: Uint16Array, size: 2, get: "getUint16" },
	5125: { array: Uint32Array, size: 4, get: "getUint32" },
	5126: { array: Float32Array, size: 4, get: "getFloat32" },
};
// glTF accessor type -> component count
const TYPE_COUNT = {
	SCALAR: 1,
	VEC2: 2,
	VEC3: 3,
	VEC4: 4,
	MAT2: 4,
	MAT3: 9,
	MAT4: 16,
};

/**
 * Split a GLB binary container into its JSON description and binary buffer.
 * @param {ArrayBuffer} arrayBuffer
 * @returns {{ json: object, bin: Uint8Array | null }}
 * @ignore
 * @internal
 */
export function parseGLB(arrayBuffer) {
	const dv = new DataView(arrayBuffer);
	const magic = dv.getUint32(0, true);
	// 0x46546C67 === "glTF"
	if (magic !== 0x46546c67) {
		// not a binary container — assume a JSON .gltf
		const json = JSON.parse(new TextDecoder().decode(arrayBuffer));
		return { json, bin: null };
	}
	const length = dv.getUint32(8, true);
	let offset = 12;
	let json = null;
	let bin = null;
	while (offset < length) {
		const chunkLength = dv.getUint32(offset, true);
		const chunkType = dv.getUint32(offset + 4, true);
		const start = offset + 8;
		if (chunkType === 0x4e4f534a) {
			// "JSON"
			json = JSON.parse(
				new TextDecoder().decode(
					new Uint8Array(arrayBuffer, start, chunkLength),
				),
			);
		} else if (chunkType === 0x004e4942) {
			// "BIN\0"
			bin = new Uint8Array(arrayBuffer, start, chunkLength);
		}
		offset = start + chunkLength;
	}
	return { json, bin };
}

/**
 * Resolve a glTF relative resource URI (external `.bin` / image) against the
 * asset's own URL, the same way a browser resolves a relative `<img src>`.
 * Returns an absolute URL string, or `null` when the asset URL is unknown
 * (e.g. a GLB parsed straight from an ArrayBuffer in a test) — the caller then
 * fails with a clear "external resource" message instead of fetching garbage.
 * @ignore
 * @internal
 */
function resolveURI(uri, baseURI) {
	if (baseURI === undefined || baseURI === null) {
		return null;
	}
	// `new URL` handles ./, ../, %20-encoding and absolute base normalization.
	// Resolve the (possibly relative) asset URL against the document first so a
	// page-relative `data.src` like "assets/x.gltf" becomes absolute.
	const absoluteBase = new URL(
		baseURI,
		hasDOM() ? document.baseURI : undefined,
	);
	return new URL(uri, absoluteBase).href;
}

/**
 * Decode a single base64 `data:` URI payload into a Uint8Array.
 * @ignore
 * @internal
 */
function decodeDataURI(uri) {
	const base64 = uri.slice(uri.indexOf(",") + 1);
	const binary = atob(base64);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		out[i] = binary.charCodeAt(i);
	}
	return out;
}

/**
 * Resolve every glTF buffer to a Uint8Array. Handles the GLB binary chunk
 * (no uri), embedded `data:` URIs, and external `.bin` files fetched relative
 * to the asset URL (`baseURI`). Async because external buffers are fetched.
 * @ignore
 * @internal
 */
function resolveBuffers(json, bin, baseURI, settings) {
	return Promise.all(
		(json.buffers || []).map((buffer) => {
			// a meshopt fallback buffer: the uncompressed copy of the views
			// compressed into another buffer. Not fetched when they are
			// decoded, and empty when the file carries no copy.
			const fallback = meshoptExtension(buffer);
			if (
				fallback !== undefined &&
				buffer.extensions[fallback].fallback === true &&
				(buffer.uri === undefined || getDecoder(fallback) !== undefined)
			) {
				return null;
			}
			if (buffer.uri === undefined) {
				return bin;
			}
			if (buffer.uri.startsWith("data:")) {
				return decodeDataURI(buffer.uri);
			}
			// external .bin — fetch it relative to the asset URL
			const url = resolveURI(buffer.uri, baseURI);
			if (url === null) {
				throw new Error(
					`glTF: external buffer "${buffer.uri}" cannot be resolved without the asset URL`,
				);
			}
			return fetchData(url, "arrayBuffer", settings).then((ab) => {
				return new Uint8Array(ab);
			});
		}),
	);
}

// glTF numbers are little-endian, as every device a browser runs on is: they
// can be read where they lie. A big-endian one reads them one at a time.
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * Read an accessor into a flat TypedArray of its own.
 *
 * Copied as one block where its elements follow each other, which is how
 * nearly every exporter writes them, and element by element where they are
 * interleaved with something else (`byteStride`). A `DataView` read per number
 * is what a scene of any size would otherwise spend its parsing on.
 * @ignore
 * @internal
 */
export function readAccessor(json, buffers, accessorIndex) {
	const accessor = json.accessors[accessorIndex];
	const comp = COMPONENT[accessor.componentType];
	const numComp = TYPE_COUNT[accessor.type];
	if (comp === undefined || numComp === undefined) {
		throw new Error(
			`glTF: unsupported accessor (componentType ${accessor.componentType}, type "${accessor.type}")`,
		);
	}
	// An accessor with no bufferView is sparse-only or zero-initialized (out of
	// Tier 1 scope). Fail with a clear message rather than a cryptic
	// "cannot read byteStride of undefined" further down.
	if (accessor.bufferView === undefined) {
		throw new Error(
			`glTF: accessor ${accessorIndex} has no bufferView (sparse / zero-initialized accessors are not supported)`,
		);
	}
	const view = json.bufferViews[accessor.bufferView];
	const elementSize = comp.size * numComp;
	const stride = view.byteStride || elementSize;
	const bytes = buffers[view.buffer];
	const base = (view.byteOffset || 0) + (accessor.byteOffset || 0);
	const TypedArrayCtor = comp.array;
	const end = base + (accessor.count - 1) * stride + elementSize;
	if (
		LITTLE_ENDIAN &&
		accessor.count > 0 &&
		stride % comp.size === 0 &&
		end <= bytes.byteLength
	) {
		// `slice` copies the bytes to a buffer that starts with them, so they
		// are aligned wherever in the file they were
		const values = new TypedArrayCtor(bytes.slice(base, end).buffer);
		if (stride === elementSize) {
			return values;
		}
		const step = stride / comp.size;
		const picked = new TypedArrayCtor(accessor.count * numComp);
		for (let i = 0, from = 0, to = 0; i < accessor.count; i++, from += step) {
			for (let c = 0; c < numComp; c++) {
				picked[to++] = values[from + c];
			}
		}
		return picked;
	}
	// one at a time: the general case, and what reports a file cut short
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const out = new TypedArrayCtor(accessor.count * numComp);
	for (let i = 0; i < accessor.count; i++) {
		const elementOffset = base + i * stride;
		for (let c = 0; c < numComp; c++) {
			out[i * numComp + c] = dv[comp.get](elementOffset + c * comp.size, true);
		}
	}
	return out;
}

/**
 * What a normalized integer component is divided by to bring it back to
 * `[-1, 1]` (signed) or `[0, 1]` (unsigned), per glTF componentType. A signed
 * result is clamped at -1 as well: two's complement has one more negative
 * value than positive, and the spec maps it to -1 too. `UNSIGNED_INT` and
 * `FLOAT` cannot be normalized.
 * @ignore
 */
const NORMALIZED_DIVISOR = {
	5120: 127,
	5121: 255,
	5122: 32767,
	5123: 65535,
};

/**
 * Bring normalized integer components back to the floats they stand for.
 * @param {ArrayLike<number>} raw - the raw component values
 * @param {number} componentType - the accessor's glTF componentType
 * @returns {Float32Array} the values in `[-1, 1]` or `[0, 1]`
 * @ignore
 * @internal
 */
export function denormalize(raw, componentType) {
	const divisor = NORMALIZED_DIVISOR[componentType];
	if (divisor === undefined) {
		throw new Error(
			`glTF: componentType ${componentType} cannot be normalized (only byte and short, signed or not)`,
		);
	}
	const signed = componentType === 5120 || componentType === 5122;
	const out = new Float32Array(raw.length);
	for (let i = 0; i < raw.length; i++) {
		const value = raw[i] / divisor;
		out[i] = signed && value < -1 ? -1 : value;
	}
	return out;
}

/**
 * Read an accessor as 32-bit floats, whatever it is stored as: the form every
 * attribute the engine draws with (positions, normals, texture coordinates)
 * and every animation track arrives in.
 *
 * A `normalized` integer accessor is scaled back as the glTF spec defines
 * (`c / 127`, `c / 255`, `c / 32767` or `c / 65535`); a plain integer one is
 * converted as it is, since what scales it back is the node's own transform.
 * That covers `KHR_mesh_quantization`, which stores positions, normals and
 * texture coordinates as 8- or 16-bit integers to shrink a model's download
 * (gltfpack does it by default), and the normalized texture coordinates and
 * rotation tracks core glTF already allows. Read raw, a normalized texture
 * coordinate arrives as 0 to 65535 and the texture as one smeared texel.
 * @param {object} json - the glTF document
 * @param {Uint8Array[]} buffers - the resolved binary buffers
 * @param {number} accessorIndex - the accessor to read
 * @returns {Float32Array} its components, as floats
 * @ignore
 * @internal
 */
export function readFloatAccessor(json, buffers, accessorIndex) {
	const accessor = json.accessors[accessorIndex];
	const raw = readAccessor(json, buffers, accessorIndex);
	if (raw instanceof Float32Array) {
		return raw;
	}
	if (accessor.normalized === true) {
		return denormalize(raw, accessor.componentType);
	}
	return new Float32Array(raw);
}

/**
 * Read an `EXT_mesh_gpu_instancing` node's per-instance TRS accessors.
 *
 * The extension stores up to three parallel accessors — `TRANSLATION`
 * (VEC3), `ROTATION` (VEC4 quaternion) and `SCALE` (VEC3) — each with one
 * element per instance. Any of them may be absent, in which case that
 * component takes its glTF default (no translation, identity rotation, unit
 * scale).
 *
 * `ROTATION` may be stored as normalized `BYTE` or `SHORT` as well as float
 * (the spec allows it, and exporters use it to shrink large scatters).
 * `readAccessor` returns raw component values, so those encodings are scaled
 * back to [-1, 1] here — read raw, a byte-encoded quaternion would arrive as
 * values up to 127 and every instance would be flung out of the scene.
 * @param {object} json - the glTF document
 * @param {ArrayBuffer[]} buffers - the resolved binary buffers
 * @param {object} attributes - the extension's `attributes` map
 * @returns {object|undefined} `{count, translation, rotation, scale}`, or undefined when empty
 * @ignore
 * @internal
 */
/**
 * Scale a normalized-integer quaternion accessor back to [-1, 1].
 * @param {ArrayLike<number>} raw - the raw component values
 * @param {number} componentType - the accessor's glTF componentType
 * @returns {ArrayLike<number>} the de-normalized quaternion components
 * @ignore
 * @internal
 */
function normalizeQuaternions(raw, componentType) {
	// float components are already in range
	if (componentType === 5126) {
		return raw;
	}
	// signed normalized: c / MAX, clamped at -1 (the spec's rule for the
	// extra negative value two's complement allows)
	if (componentType !== 5120 && componentType !== 5122) {
		// An unsigned encoding cannot represent a quaternion's negative
		// components. Passing it through raw is not "looking wrong" — a
		// component of 255 makes the basis blow up by ~1e5 and destroys the
		// scene — so fail loudly, as readAccessor does for a bad componentType.
		throw new Error(
			`glTF: EXT_mesh_gpu_instancing ROTATION must be float or normalized signed byte/short (componentType ${componentType})`,
		);
	}
	return denormalize(raw, componentType);
}

/**
 * @param {object} json - the glTF document
 * @param {ArrayBuffer[]} buffers - the resolved binary buffers
 * @param {object} attributes - the extension's `attributes` map
 * @returns {object|undefined} `{count, translation, rotation, scale}`, or undefined when empty
 * @ignore
 * @internal
 */
function readInstanceAttributes(json, buffers, attributes) {
	if (!attributes) {
		return undefined;
	}
	// The extension pins the accessor types; a mismatch would divide by the
	// wrong component count and yield a fractional instance count, which
	// truncates one way when allocating and another when filling.
	const expect = (name, type) => {
		const index = attributes[name];
		if (index === undefined) {
			return;
		}
		const accessor = json.accessors[index];
		if (accessor.type !== type) {
			throw new Error(
				`glTF: EXT_mesh_gpu_instancing ${name} must be ${type} (accessor ${index} is ${accessor.type})`,
			);
		}
		if (accessor.sparse !== undefined) {
			// readAccessor ignores sparse overrides, so the instances would
			// silently land at their base-buffer positions
			throw new Error(
				`glTF: EXT_mesh_gpu_instancing ${name} uses a sparse accessor, which is not supported`,
			);
		}
	};
	expect("TRANSLATION", "VEC3");
	expect("ROTATION", "VEC4");
	expect("SCALE", "VEC3");

	// TRANSLATION and SCALE may be integers under KHR_mesh_quantization,
	// normalized or not
	const translation =
		attributes.TRANSLATION !== undefined
			? readFloatAccessor(json, buffers, attributes.TRANSLATION)
			: undefined;
	const rotation =
		attributes.ROTATION !== undefined
			? normalizeQuaternions(
					readAccessor(json, buffers, attributes.ROTATION),
					json.accessors[attributes.ROTATION].componentType,
				)
			: undefined;
	const scale =
		attributes.SCALE !== undefined
			? readFloatAccessor(json, buffers, attributes.SCALE)
			: undefined;

	// The spec requires every supplied accessor to have the same count. Take
	// the MINIMUM rather than the first present one: a truncated export would
	// otherwise read past the end of the short accessor, and `undefined`
	// arithmetic writes NaN records — instances that silently vanish on the
	// GPU while the rest render.
	const counts = [];
	if (translation !== undefined) {
		counts.push(translation.length / 3);
	}
	if (rotation !== undefined) {
		counts.push(rotation.length / 4);
	}
	if (scale !== undefined) {
		counts.push(scale.length / 3);
	}
	const count = counts.length > 0 ? Math.floor(Math.min(...counts)) : 0;
	if (counts.length > 1 && Math.min(...counts) !== Math.max(...counts)) {
		console.warn(
			`glTF: EXT_mesh_gpu_instancing attributes disagree on count (${counts.join(", ")}) — using ${count}`,
		);
	}
	if (counts.length === 0) {
		// the extension is declared with no attributes at all — nothing to
		// instance, so the node stays an ordinary single mesh
		return undefined;
	}
	return { count, translation, rotation, scale };
}

/**
 * Read a `COLOR_0` accessor into a packed ARGB Uint32 per vertex (the format
 * {@link Mesh}'s `vertexColors` consumes). Handles `VEC3` (alpha defaults to 1)
 * and `VEC4`, and the three glTF color encodings: float `0..1`, and normalized
 * `UNSIGNED_BYTE` / `UNSIGNED_SHORT`.
 * @ignore
 * @internal
 */
function readVertexColors(json, buffers, accessorIndex) {
	const accessor = json.accessors[accessorIndex];
	const raw = readAccessor(json, buffers, accessorIndex);
	const numComp = TYPE_COUNT[accessor.type]; // 3 (rgb) or 4 (rgba)
	// normalize integer encodings to 0..1; float is already 0..1
	const div =
		accessor.componentType === 5126
			? 1
			: (NORMALIZED_DIVISOR[accessor.componentType] ?? 1);
	const out = new Uint32Array(accessor.count);
	for (let i = 0; i < accessor.count; i++) {
		const o = i * numComp;
		const r = Math.round((raw[o] / div) * 255);
		const g = Math.round((raw[o + 1] / div) * 255);
		const b = Math.round((raw[o + 2] / div) * 255);
		const a = numComp === 4 ? Math.round((raw[o + 3] / div) * 255) : 255;
		// ARGB packed (A<<24 | R<<16 | G<<8 | B), matching Color.toUint32
		out[i] = ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;
	}
	return out;
}

// ---- 4x4 column-major matrix helpers (glTF convention) ----

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/**
 * Compose a column-major 4x4 local matrix from translation / rotation
 * (quaternion) / scale arrays — the glTF TRS convention — writing into `out`.
 * In-place so the per-frame animation pose path allocates nothing.
 * @param {number[]} out - 16-element destination (returned)
 * @param {number[]} translation - [tx, ty, tz]
 * @param {number[]} rotation - quaternion [qx, qy, qz, qw]
 * @param {number[]} scale - [sx, sy, sz]
 * @returns {number[]} `out`
 * @ignore
 * @internal
 */
export function composeTRSInto(out, translation, rotation, scale) {
	// the rotation-and-scale part `Matrix3d#compose` and
	// `Quaternion#toMatrix3d` write too, in this array's own precision
	writeRotationScale(
		out,
		rotation[0],
		rotation[1],
		rotation[2],
		rotation[3],
		scale[0],
		scale[1],
		scale[2],
	);
	out[12] = translation[0];
	out[13] = translation[1];
	out[14] = translation[2];
	out[15] = 1;
	return out;
}

/**
 * Allocating form of {@link composeTRSInto} — returns a fresh 16-element array.
 * @param {number[]} translation - [tx, ty, tz]
 * @param {number[]} rotation - quaternion [qx, qy, qz, qw]
 * @param {number[]} scale - [sx, sy, sz]
 * @returns {number[]} 16-element column-major matrix
 * @ignore
 * @internal
 */
export function composeTRS(translation, rotation, scale) {
	return composeTRSInto(new Array(16), translation, rotation, scale);
}

/**
 * Compose a node's local matrix from its `matrix` or TRS fields.
 * @ignore
 * @internal
 */
export function nodeLocalMatrix(node) {
	if (node.matrix) {
		return node.matrix.slice();
	}
	return composeTRS(
		node.translation || [0, 0, 0],
		node.rotation || [0, 0, 0, 1],
		node.scale || [1, 1, 1],
	);
}

/**
 * Synthesize per-vertex normals for a primitive that lacks a `NORMAL`
 * accessor: accumulate each triangle's face normal onto its three vertices,
 * then normalize. Shared vertices end up area-weighted (smooth); isolated
 * faces stay flat. A degenerate (zero-length) result falls back to +Y.
 * @param {Float32Array} positions - x,y,z triplets
 * @param {Uint16Array|Uint32Array} indices - triangle indices
 * @param {number} vertexCount
 * @returns {Float32Array} x,y,z normals, one per vertex
 * @ignore
 * @internal
 */
function computeFlatNormals(positions, indices, vertexCount) {
	const normals = new Float32Array(vertexCount * 3);
	for (let i = 0; i < indices.length; i += 3) {
		const a = indices[i] * 3;
		const b = indices[i + 1] * 3;
		const c = indices[i + 2] * 3;
		const e1x = positions[b] - positions[a];
		const e1y = positions[b + 1] - positions[a + 1];
		const e1z = positions[b + 2] - positions[a + 2];
		const e2x = positions[c] - positions[a];
		const e2y = positions[c + 1] - positions[a + 1];
		const e2z = positions[c + 2] - positions[a + 2];
		// face normal = e1 × e2 (unnormalized → area-weighted accumulation)
		const nx = e1y * e2z - e1z * e2y;
		const ny = e1z * e2x - e1x * e2z;
		const nz = e1x * e2y - e1y * e2x;
		// accumulate the (area-weighted) face normal onto each of the 3
		// vertices — unrolled to avoid a per-triangle array allocation
		normals[a] += nx;
		normals[a + 1] += ny;
		normals[a + 2] += nz;
		normals[b] += nx;
		normals[b + 1] += ny;
		normals[b + 2] += nz;
		normals[c] += nx;
		normals[c + 1] += ny;
		normals[c + 2] += nz;
	}
	for (let i = 0; i < normals.length; i += 3) {
		const x = normals[i];
		const y = normals[i + 1];
		const z = normals[i + 2];
		const len = Math.hypot(x, y, z);
		if (len > 1e-8) {
			normals[i] = x / len;
			normals[i + 1] = y / len;
			normals[i + 2] = z / len;
		} else {
			normals[i] = 0;
			normals[i + 1] = 1;
			normals[i + 2] = 0;
		}
	}
	return normals;
}

/**
 * Normalize a 3-component vector (returns +Y on a zero-length input).
 * @ignore
 * @internal
 */
function normalize3(v) {
	const len = Math.hypot(v[0], v[1], v[2]);
	return len > 1e-8 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 1, 0];
}

/**
 * Column-major 4x4 multiply `a * b`, writing into `out`. `out` must NOT alias
 * `a` or `b` (results are written as they're computed). In-place so the
 * per-frame pose path allocates nothing.
 * @ignore
 * @internal
 */
export function multiplyMatrixInto(out, a, b) {
	for (let col = 0; col < 4; col++) {
		for (let row = 0; row < 4; row++) {
			out[col * 4 + row] =
				a[0 * 4 + row] * b[col * 4 + 0] +
				a[1 * 4 + row] * b[col * 4 + 1] +
				a[2 * 4 + row] * b[col * 4 + 2] +
				a[3 * 4 + row] * b[col * 4 + 3];
		}
	}
	return out;
}

/**
 * Allocating form of {@link multiplyMatrixInto}: `a * b` → fresh array.
 * @ignore
 * @internal
 */
export function multiplyMatrix(a, b) {
	return multiplyMatrixInto(new Array(16), a, b);
}

/**
 * Decode a glTF image. Handles the three sources: an embedded `bufferView`,
 * an inline `data:` URI, and an external image file referenced by relative
 * `uri` (resolved against the asset URL `baseURI`).
 *
 * Resolves an `ImageBitmap` wherever the platform provides one — matching
 * what the ordinary image loader (`parsers/image.js`) produces, so every
 * texture in the engine reaches the GPU as the same, fully-decoded kind of
 * source. That consistency is load-bearing rather than cosmetic: an
 * `HTMLImageElement` decoded from an INDEXED (PNG `colorType` 3) file is
 * uploaded by WebKit's `copyExternalImageToTexture` as raw palette indices,
 * so the texture arrives greyscale. An `ImageBitmap` is RGBA by definition
 * and has no such ambiguity. Nothing in the WebGPU API can correct this at
 * upload time — `flipY` / `premultipliedAlpha` / `colorSpace` are the only
 * knobs, and palette expansion belongs to the decoder.
 * @returns {Promise<ImageBitmap|HTMLImageElement>}
 * @ignore
 * @internal
 */
function decodeImage(json, buffers, imageIndex, baseURI, settings) {
	const image = json.images[imageIndex];
	let source;
	try {
		source = imageSource(json, buffers, image, baseURI);
	} catch (error) {
		return Promise.reject(error);
	}
	if (source.bytes !== undefined) {
		return decodeBlob(
			new Blob([source.bytes], { type: image.mimeType || "image/png" }),
		);
	}
	// a file the browser fetches directly (no object-URL to revoke). Forward
	// the loader's crossOrigin so a cross-origin texture isn't tainted (which
	// would throw on the WebGL `texImage2D` upload); same-origin and `data:`
	// URIs are unaffected.
	const { url, embedded } = source;
	const crossOrigin = embedded ? undefined : settings?.crossOrigin;
	if (
		typeof globalThis.createImageBitmap === "function" &&
		typeof crossOrigin !== "string"
	) {
		return fetch(url)
			.then((r) => {
				if (!r.ok) {
					throw new Error(`glTF: failed to fetch image (${r.status})`);
				}
				return r.blob();
			})
			.then(decodeBlob)
			.catch(() => {
				return loadImageFromUrl(url, false, crossOrigin);
			});
	}
	return loadImageFromUrl(url, false, crossOrigin);
}

/**
 * Where an image's bytes are: a slice of a buffer view, or a URI, either a
 * `data:` one or a file's, resolved against the asset URL. Shared by the
 * PNG/JPEG and the KTX2 paths, which read them differently.
 * @param {object} json - the glTF JSON
 * @param {Uint8Array[]} buffers - the model's buffers
 * @param {object} image - the glTF image
 * @param {string} [baseURI] - the asset URL, for a file beside the model
 * @returns {{bytes: Uint8Array}|{url: string, embedded: boolean}} the bytes,
 * or the URL to read them from (`embedded` for a `data:` URI)
 * @throws {Error} for an image with neither, or a relative file and no asset
 * URL to resolve it against
 * @ignore
 * @internal
 */
function imageSource(json, buffers, image, baseURI) {
	if (image.bufferView !== undefined) {
		const view = json.bufferViews[image.bufferView];
		const offset = view.byteOffset || 0;
		return {
			bytes: buffers[view.buffer].subarray(offset, offset + view.byteLength),
		};
	}
	if (!image.uri) {
		throw new Error("glTF: unsupported image source");
	}
	if (image.uri.startsWith("data:")) {
		return { url: image.uri, embedded: true };
	}
	const url = resolveURI(image.uri, baseURI);
	if (url === null) {
		throw new Error(
			`glTF: external image "${image.uri}" cannot be resolved without the asset URL`,
		);
	}
	return { url, embedded: false };
}

/**
 * Decode a Blob to an ImageBitmap, falling back to the element path on a
 * platform without `createImageBitmap`.
 * @ignore
 * @internal
 */
function decodeBlob(blob) {
	const viaElement = () => {
		// `revoke: true` — the blob URL is a transient handle, only needed
		// until the image has decoded
		return loadImageFromUrl(URL.createObjectURL(blob), true);
	};
	if (typeof globalThis.createImageBitmap !== "function") {
		return viaElement();
	}
	// Fall back rather than fail: `createImageBitmap` is STRICTER than the
	// element path (it rejects sources the element decodes leniently), and a
	// stricter loader would be a regression. This can only ever upgrade a
	// decode, never break one.
	return globalThis.createImageBitmap(blob).catch(viaElement);
}

/**
 * @ignore
 * @internal
 */
function loadImageFromUrl(url, revoke = false, crossOrigin) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		// must be set before `src` to take effect; only for real (non-blob,
		// non-data) URLs that may be cross-origin
		if (typeof crossOrigin === "string") {
			img.crossOrigin = crossOrigin;
		}
		img.onload = () => {
			if (revoke) {
				URL.revokeObjectURL(url);
			}
			resolve(img);
		};
		img.onerror = () => {
			if (revoke) {
				URL.revokeObjectURL(url);
			}
			reject(new Error("glTF: failed to decode image"));
		};
		img.src = url;
	});
}

/**
 * The glTF mesh compression extensions, decoded by the decoders
 * `GLTFUtils.setDecoder` sets, and what to call each in a message.
 * @ignore
 */
const MESH_COMPRESSION = {
	KHR_draco_mesh_compression: "Draco mesh compression",
	EXT_meshopt_compression: "meshopt compression",
	KHR_meshopt_compression: "meshopt compression",
};

/**
 * The glTF extensions the loader reads. A file that requires one of them
 * loads as it was authored.
 * @ignore
 */
const SUPPORTED_EXTENSIONS = new Set([
	"EXT_mesh_gpu_instancing",
	"KHR_lights_punctual",
	"KHR_materials_emissive_strength",
	"KHR_materials_unlit",
	"KHR_mesh_quantization",
	"KHR_texture_transform",
]);

/** scratch for one material's texture transform, as six floats */
const _TEXTURE_TRANSFORM = new Float64Array(6);

/**
 * Apply a material's `KHR_texture_transform` to a primitive's texture
 * coordinates, once, as the model loads.
 *
 * Applied to the data rather than handed to the mesh as its `uvScale` /
 * `uvOffset` / `uvRotation`, so those stay the game's own: scrolling a loaded
 * model's texture does not erase what its material authored, and a quantized
 * model (gltfpack maps its integer texture coordinates back through this very
 * extension) stays correct whatever the game does with them. The math is the
 * mesh's own (`meshUVTransformInto`), so the two cannot disagree on order or
 * on the sign of the rotation.
 * @param {Float32Array} uvs - the texture coordinates, changed in place
 * @param {object} transform - the extension's `{offset, rotation, scale}`
 * @ignore
 * @internal
 */
export function applyTextureTransform(uvs, transform) {
	const offset = transform.offset ?? [0, 0];
	const scale = transform.scale ?? [1, 1];
	const m = meshUVTransformInto(
		{
			uvScale: { x: scale[0], y: scale[1] },
			uvOffset: { x: offset[0], y: offset[1] },
			uvRotation: transform.rotation ?? 0,
		},
		_TEXTURE_TRANSFORM,
	);
	if (
		m[0] === 0 &&
		m[1] === 0 &&
		m[2] === 0 &&
		m[3] === 0 &&
		m[4] === 0 &&
		m[5] === 0
	) {
		return;
	}
	for (let i = 0; i < uvs.length; i += 2) {
		const u = uvs[i];
		const v = uvs[i + 1];
		uvs[i] = u + m[0] * u + m[1] * v + m[4];
		uvs[i + 1] = v + m[2] * u + m[3] * v + m[5];
	}
}

/**
 * Where a model came from, for a message: ` (its URL)`, or nothing for one
 * parsed from bytes alone.
 * @param {string} [baseURI] - the asset URL
 * @returns {string}
 * @ignore
 * @internal
 */
function whereLabel(baseURI) {
	return baseURI ? ` (${baseURI})` : "";
}

/**
 * The message for a model that needs a decoder no plugin has set.
 * @ignore
 */
function missingDecoder(what, ext, where) {
	return `melonJS: this glTF model${where} uses ${what} (${ext}): register ${COMPRESSION_PLUGIN} to decode it`;
}

/**
 * Which meshopt extension a buffer or a buffer view carries, if any.
 * @ignore
 */
function meshoptExtension(object) {
	const extensions = object.extensions;
	if (extensions?.EXT_meshopt_compression !== undefined) {
		return "EXT_meshopt_compression";
	}
	if (extensions?.KHR_meshopt_compression !== undefined) {
		return "KHR_meshopt_compression";
	}
	return undefined;
}

/**
 * Check the extensions a model uses and requires against what the loader
 * reads and the decoders set (`GLTFUtils.setDecoder`), and say so in the
 * console, naming each, rather than failing later on an accessor with no data
 * or an image that does not decode.
 *
 * - **Mesh compression** (Draco, meshopt), with no decoder set: a file that
 *   only uses it (`extensionsUsed`) also carries its meshes uncompressed, and
 *   loads from those, with a warning. One that requires it
 *   (`extensionsRequired`) has nothing else to read: it warns, and the load
 *   fails with the same message, naming the plugin that decodes it.
 * - **KTX2 textures** (`KHR_texture_basisu`), with no decoder set: a texture
 *   with a PNG or JPEG copy shows that, with a warning; one without fails the
 *   load, naming the plugin.
 * - **Any other required extension the loader does not read** (a material
 *   model, variants…): a warning naming it, and the model loads without it,
 *   as it always has. Failing would refuse files that load usefully today.
 * @ignore
 * @internal
 * @param {object} json - the glTF JSON
 * @param {string} [baseURI] - where the file came from, for the message
 */
export function checkExtensions(json, baseURI) {
	const where = whereLabel(baseURI);
	const required = json.extensionsRequired || [];
	for (const ext of required) {
		if (SUPPORTED_EXTENSIONS.has(ext) || getDecoder(ext) !== undefined) {
			continue;
		}
		const mesh = MESH_COMPRESSION[ext];
		if (mesh !== undefined) {
			const message = missingDecoder(mesh, ext, where);
			console.warn(message);
			throw new Error(message);
		}
		// texture by texture, below: most carry a PNG or JPEG copy
		if (ext === "KHR_texture_basisu") {
			continue;
		}
		console.warn(
			`melonJS: this glTF model${where} requires ${ext}, which the loader does not read: it is loaded without it, and may not look as it was authored`,
		);
	}
	for (const ext of json.extensionsUsed || []) {
		const name = MESH_COMPRESSION[ext];
		if (
			name === undefined ||
			required.includes(ext) ||
			getDecoder(ext) !== undefined
		) {
			continue;
		}
		console.warn(
			`melonJS: this glTF model${where} uses ${name} (${ext}): its uncompressed copy is loaded instead; register ${COMPRESSION_PLUGIN} to decode it`,
		);
	}
	if (getDecoder("KHR_texture_basisu") === undefined) {
		const ktx2 = (json.textures || []).filter((texture) => {
			return texture.extensions?.KHR_texture_basisu !== undefined;
		});
		if (
			ktx2.some((texture) => {
				return texture.source === undefined;
			})
		) {
			const message = `melonJS: this glTF model${where} has KTX2 textures in Basis Universal (KHR_texture_basisu) with no PNG or JPEG copy: register ${COMPRESSION_PLUGIN} to decode them`;
			console.warn(message);
			throw new Error(message);
		}
		if (ktx2.length > 0) {
			console.warn(
				`melonJS: this glTF model${where} has KTX2 textures in Basis Universal (KHR_texture_basisu): their PNG or JPEG copies are shown instead; register ${COMPRESSION_PLUGIN} to decode them`,
			);
		}
	}
}

/**
 * Name what a decoder returned, for a message.
 * @ignore
 */
function describeValue(value) {
	if (ArrayBuffer.isView(value)) {
		return `a ${value.constructor.name} of ${value.length ?? value.byteLength}`;
	}
	return value === null ? "null" : typeof value;
}

/**
 * Decode a model's compressed geometry with the decoders set
 * (`GLTFUtils.setDecoder`): meshopt buffer views, then Draco primitives.
 *
 * Each block decoded becomes a buffer and a view of its own, and what pointed
 * at the compressed data points at those, so the rest of the loader reads
 * them as it reads any other data. The JSON returned is a copy, with its own
 * `bufferViews` and `accessors` arrays: the one passed in is not changed.
 *
 * With no decoder set, compressed data that has an uncompressed copy is read
 * from that, and data that has none fails the load, naming the plugin.
 * @param {object} json - the glTF JSON
 * @param {Array<Uint8Array|null>} buffers - its resolved buffers (null: a meshopt fallback with no data)
 * @param {string} where - where the file came from, for a message
 * @returns {Promise<{json: object, buffers: Array<Uint8Array|null>}>} what the rest of the loader reads
 * @ignore
 * @internal
 */
async function decodeCompressedGeometry(json, buffers, where) {
	const views = json.bufferViews ? json.bufferViews.slice() : [];
	const accessors = json.accessors ? json.accessors.slice() : [];
	const out = buffers.slice();

	// meshopt: a compressed view decodes to the whole of its uncompressed self
	await Promise.all(
		views.map(async (view, index) => {
			const ext = meshoptExtension(view);
			if (ext === undefined) {
				return;
			}
			const decoder = getDecoder(ext);
			if (decoder === undefined) {
				// the uncompressed copy, read as it is
				if (out[view.buffer] !== null) {
					return;
				}
				throw new Error(missingDecoder("meshopt compression", ext, where));
			}
			const info = view.extensions[ext];
			const offset = info.byteOffset || 0;
			const size = info.count * info.byteStride;
			const result = await decoder.decodeBufferView({
				source: out[info.buffer].subarray(offset, offset + info.byteLength),
				count: info.count,
				byteStride: info.byteStride,
				mode: info.mode,
				filter: info.filter ?? "NONE",
			});
			if (!(result instanceof Uint8Array) || result.byteLength !== size) {
				throw new Error(
					`glTF: the meshopt decoder returned ${describeValue(result)} for buffer view ${index}, expected ${size} bytes`,
				);
			}
			views[index] = {
				...view,
				buffer: out.push(result) - 1,
				byteOffset: 0,
				byteLength: size,
			};
		}),
	);

	// Draco: a compressed primitive decodes to its attributes and indices,
	// each one replacing the accessor that had no data of its own
	const draco = getDecoder("KHR_draco_mesh_compression");
	const install = (accessorIndex, data, label) => {
		const accessor = accessors[accessorIndex];
		const comp = COMPONENT[accessor.componentType];
		const length = accessor.count * (TYPE_COUNT[accessor.type] ?? 0);
		if (
			!ArrayBuffer.isView(data) ||
			comp === undefined ||
			data.BYTES_PER_ELEMENT !== comp.size ||
			data.length !== length
		) {
			throw new Error(
				`glTF: the Draco decoder returned ${describeValue(data)} for ${label}, expected ${length} values of ${comp?.array.name}`,
			);
		}
		const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
		const view = views.push({
			buffer: out.push(bytes) - 1,
			byteOffset: 0,
			byteLength: bytes.byteLength,
		});
		accessors[accessorIndex] = {
			...accessor,
			bufferView: view - 1,
			byteOffset: 0,
		};
	};
	for (const mesh of json.meshes || []) {
		for (const prim of mesh.primitives || []) {
			const info = prim.extensions?.KHR_draco_mesh_compression;
			if (info === undefined) {
				continue;
			}
			const names = Object.keys(info.attributes || {}).filter((name) => {
				return prim.attributes?.[name] !== undefined;
			});
			if (draco === undefined) {
				const lacking =
					names.some((name) => {
						return accessors[prim.attributes[name]]?.bufferView === undefined;
					}) ||
					(prim.indices !== undefined &&
						accessors[prim.indices]?.bufferView === undefined);
				if (lacking) {
					throw new Error(
						missingDecoder(
							"Draco mesh compression",
							"KHR_draco_mesh_compression",
							where,
						),
					);
				}
				continue;
			}
			const view = views[info.bufferView];
			const offset = view.byteOffset || 0;
			const attributes = {};
			for (const name of names) {
				const accessor = accessors[prim.attributes[name]];
				attributes[name] = {
					id: info.attributes[name],
					componentType: accessor.componentType,
					itemSize: TYPE_COUNT[accessor.type],
					normalized: accessor.normalized === true,
				};
			}
			const result = await draco.decodePrimitive({
				source: out[view.buffer].subarray(offset, offset + view.byteLength),
				attributes,
				indices:
					prim.indices !== undefined
						? { componentType: accessors[prim.indices].componentType }
						: undefined,
			});
			for (const name of names) {
				install(prim.attributes[name], result?.attributes?.[name], name);
			}
			if (prim.indices !== undefined) {
				install(prim.indices, result?.indices, "indices");
			}
		}
	}
	return { json: { ...json, bufferViews: views, accessors }, buffers: out };
}

/**
 * Read a KTX2 image's bytes, from a buffer view, a `data:` URI or a file
 * beside the model, and transcode it with the decoder set for
 * `KHR_texture_basisu`.
 * @ignore
 * @internal
 */
function decodeKTX2Image(json, buffers, imageIndex, baseURI, settings, where) {
	const image = json.images[imageIndex];
	const what = `the texture ${image.name ?? image.uri ?? imageIndex} of this glTF model${where}`;
	let source;
	try {
		source = imageSource(json, buffers, image, baseURI);
	} catch (error) {
		return Promise.reject(error);
	}
	if (source.bytes !== undefined) {
		return decodeBasisTexture(source.bytes, what);
	}
	if (source.embedded) {
		return decodeBasisTexture(decodeDataURI(source.url), what);
	}
	return fetchData(source.url, "arrayBuffer", settings).then((bytes) => {
		return decodeBasisTexture(new Uint8Array(bytes), what);
	});
}

/**
 * Parse a glTF/GLB ArrayBuffer into a flat, instantiable scene descriptor.
 * @param {ArrayBuffer} arrayBuffer - the .glb / .gltf bytes
 * @param {string} [baseURI] - the asset's own URL, used to resolve external
 * `.bin` buffers and image files referenced by relative `uri`. Omit for a fully
 * self-contained GLB (embedded buffers + data-URI / bufferView images).
 * @param {object} [settings] - loader settings forwarded to `fetchData` for
 * external resources (crossOrigin / withCredentials / nocache).
 * @returns {Promise<object>} `{ nodes, cameras, lights, bounds, graph, animations }`
 * @ignore
 * @internal
 */
/**
 * Read a skinned primitive's `JOINTS_0` / `WEIGHTS_0` attributes.
 *
 * Joints arrive as unsigned bytes or shorts, weights as floats or normalized
 * integers; both come out as 4 per vertex, with the weights summing to 1. A
 * joint index past the end of the skin's joint list (a malformed file) has
 * its weight dropped rather than reading a matrix that does not exist.
 * Influences beyond the first four (`JOINTS_1` / `WEIGHTS_1`) are ignored.
 * @param {object} json - the glTF document
 * @param {Uint8Array[]} buffers - the resolved binary buffers
 * @param {object} prim - the mesh primitive
 * @param {number} vertexCount - the primitive's vertex count
 * @param {{joints: number[]}} skin - the parsed skin the node is bound to
 * @returns {{joints: Uint16Array, weights: Float32Array}|undefined} the influences, or undefined when the primitive has none
 * @ignore
 * @internal
 */
function readSkinInfluences(json, buffers, prim, vertexCount, skin) {
	const jointsIndex = prim.attributes.JOINTS_0;
	const weightsIndex = prim.attributes.WEIGHTS_0;
	if (jointsIndex === undefined || weightsIndex === undefined) {
		return undefined;
	}
	const joints = new Uint16Array(readAccessor(json, buffers, jointsIndex));
	const rawWeights = readAccessor(json, buffers, weightsIndex);
	if (joints.length < vertexCount * 4 || rawWeights.length < vertexCount * 4) {
		return undefined;
	}
	const jointCount = skin.joints.length;
	let malformed = false;
	for (let i = 0; i < vertexCount * 4; i++) {
		if (joints[i] >= jointCount) {
			joints[i] = 0;
			rawWeights[i] = 0;
			malformed = true;
		}
	}
	if (malformed) {
		console.warn(
			"glTF: a skinned primitive names joints its skin does not have; their weights were dropped",
		);
	}
	const weights = normalizeSkinWeights(
		rawWeights,
		json.accessors[weightsIndex].componentType,
	);
	return { joints, weights };
}

export async function parseGLTF(arrayBuffer, baseURI, settings) {
	const where = whereLabel(baseURI);
	const parsed = parseGLB(arrayBuffer);
	checkExtensions(parsed.json, baseURI);
	// compressed geometry (meshopt, Draco) decoded up front: everything below
	// reads it as uncompressed data
	const { json, buffers } = await decodeCompressedGeometry(
		parsed.json,
		await resolveBuffers(parsed.json, parsed.bin, baseURI, settings),
		where,
	);

	// the image each texture shows: its KTX2 image when it has one and a
	// decoder is set for it (checkExtensions made sure of one or the other),
	// its PNG or JPEG otherwise
	const basis = getDecoder("KHR_texture_basisu") !== undefined;
	const ktx2Images = new Set();
	const textureImages = (json.textures || []).map((texture) => {
		const ktx2 = texture.extensions?.KHR_texture_basisu?.source;
		if (ktx2 !== undefined && (basis || texture.source === undefined)) {
			ktx2Images.add(ktx2);
			return ktx2;
		}
		return texture.source;
	});

	// decode each image a texture shows once, keyed by image index
	const images = await Promise.all(
		(json.images || []).map((_, i) => {
			if (ktx2Images.has(i)) {
				return decodeKTX2Image(json, buffers, i, baseURI, settings, where);
			}
			if (!textureImages.includes(i)) {
				return null;
			}
			return decodeImage(json, buffers, i, baseURI, settings);
		}),
	);

	// resolve a material's texture info (`{ index }`) -> the decoded image
	// it shows, or undefined
	const imageOf = (info) => {
		const imageIndex =
			info !== undefined ? textureImages[info.index] : undefined;
		return imageIndex !== undefined
			? images[imageIndex] || undefined
			: undefined;
	};

	// resolve material index -> decoded baseColor image, or null
	const materialImage = (materialIndex) => {
		return (
			imageOf(
				materialIndex !== undefined
					? json.materials?.[materialIndex]?.pbrMetallicRoughness
							?.baseColorTexture
					: undefined,
			) ?? null
		);
	};

	// resolve material index -> the KHR_texture_transform its texture
	// coordinates are read with (applied as they are read), or undefined: its
	// base colour texture's, or its normal map's when it has no base colour
	// texture, since both draw with the one set of coordinates. A second set
	// of texture coordinates is not read: a texture that asks for one
	// (`texCoord`, core or in the extension) is said so once, and drawn with
	// the first. A normal map moved differently from its base colour texture
	// is said so once too, and drawn where the base colour is.
	let warnedTexCoord = false;
	let warnedNormalTransform = false;
	const warnTexCoord = (info) => {
		const texCoord =
			info.extensions?.KHR_texture_transform?.texCoord ?? info.texCoord ?? 0;
		if (texCoord !== 0 && !warnedTexCoord) {
			warnedTexCoord = true;
			console.warn(
				`melonJS: this glTF model${where} draws a texture with a second set of texture coordinates (texCoord ${texCoord}), which the loader does not read: it uses the first`,
			);
		}
	};
	const sameTransform = (a, b) => {
		const offsetA = a?.offset ?? [0, 0];
		const offsetB = b?.offset ?? [0, 0];
		const scaleA = a?.scale ?? [1, 1];
		const scaleB = b?.scale ?? [1, 1];
		return (
			offsetA[0] === offsetB[0] &&
			offsetA[1] === offsetB[1] &&
			scaleA[0] === scaleB[0] &&
			scaleA[1] === scaleB[1] &&
			(a?.rotation ?? 0) === (b?.rotation ?? 0)
		);
	};
	const materialTextureTransform = (materialIndex) => {
		const mat =
			materialIndex !== undefined ? json.materials?.[materialIndex] : undefined;
		const base = mat?.pbrMetallicRoughness?.baseColorTexture;
		const normal = mat?.normalTexture;
		const metalRough = mat?.pbrMetallicRoughness?.metallicRoughnessTexture;
		if (base !== undefined) {
			warnTexCoord(base);
		}
		if (normal !== undefined) {
			warnTexCoord(normal);
		}
		if (metalRough !== undefined) {
			warnTexCoord(metalRough);
		}
		const info = base ?? normal ?? metalRough;
		if (info === undefined) {
			return undefined;
		}
		const transform = info.extensions?.KHR_texture_transform;
		if (
			base !== undefined &&
			normal !== undefined &&
			!warnedNormalTransform &&
			!sameTransform(transform, normal.extensions?.KHR_texture_transform)
		) {
			warnedNormalTransform = true;
			console.warn(
				`melonJS: this glTF model${where} moves a normal map differently from its base colour texture (KHR_texture_transform), which the loader does not read: the normal map is drawn where the base colour is`,
			);
		}
		return transform;
	};

	// resolve material index -> decoded normal map image (`normalTexture`),
	// or undefined. Its `scale`, the strength of the relief, has no
	// counterpart on a mesh: one other than 1 is said so once, and the map is
	// drawn at full strength.
	let warnedNormalScale = false;
	const materialNormalMap = (materialIndex) => {
		const info =
			materialIndex !== undefined
				? json.materials?.[materialIndex]?.normalTexture
				: undefined;
		if (info === undefined) {
			return undefined;
		}
		const scale = info.scale ?? 1;
		if (scale !== 1 && !warnedNormalScale) {
			warnedNormalScale = true;
			console.warn(
				`melonJS: this glTF model${where} draws a normal map at a strength of ${scale} (normalTexture.scale), which the loader does not read: it draws it at full strength`,
			);
		}
		return imageOf(info);
	};

	// resolve material index -> baseColorFactor [r,g,b,a] in 0..1 (defaults to
	// opaque white). A material with no baseColorTexture but a non-white factor
	// is a solid-colored mesh — without this it would render as the white-pixel
	// fallback.
	const materialBaseColor = (materialIndex) => {
		if (materialIndex === undefined) {
			return [1, 1, 1, 1];
		}
		return (
			json.materials?.[materialIndex]?.pbrMetallicRoughness
				?.baseColorFactor ?? [1, 1, 1, 1]
		);
	};

	// resolve material index -> melonJS texture wrap mode, honoring the glTF
	// sampler's `wrapS` / `wrapT`. The glTF default sampler wrap is REPEAT
	// (10497) on both axes — many exporters author UVs outside `[0, 1]` that
	// rely on it, so a missing sampler / texture must default to "repeat", not
	// clamp. CLAMP_TO_EDGE is 33071; MIRRORED_REPEAT (33648) has no melonJS
	// equivalent and maps to plain repeat.
	const CLAMP = 33071;
	const materialTextureRepeat = (materialIndex) => {
		let wrapS = 10497;
		let wrapT = 10497;
		const tex =
			materialIndex !== undefined
				? json.materials?.[materialIndex]?.pbrMetallicRoughness
						?.baseColorTexture
				: undefined;
		if (tex) {
			const samplerIndex = json.textures?.[tex.index]?.sampler;
			const sampler =
				samplerIndex !== undefined ? json.samplers?.[samplerIndex] : undefined;
			wrapS = sampler?.wrapS ?? 10497;
			wrapT = sampler?.wrapT ?? 10497;
		}
		const repeatS = wrapS !== CLAMP;
		const repeatT = wrapT !== CLAMP;
		if (repeatS && repeatT) {
			return "repeat";
		}
		if (repeatS) {
			return "repeat-x";
		}
		if (repeatT) {
			return "repeat-y";
		}
		return "no-repeat";
	};

	// resolve material index -> whether it opts out of lighting via
	// `KHR_materials_unlit` (a common stylized workflow: lighting is baked into
	// the texture, so the engine must NOT shade it again or it double-lights).
	const materialUnlit = (materialIndex) => {
		return (
			materialIndex !== undefined &&
			json.materials?.[materialIndex]?.extensions?.KHR_materials_unlit !==
				undefined
		);
	};

	// resolve material index -> texture magnification filter from the glTF
	// sampler: `"nearest"` (9728, crisp pixel-art upscaling) or `"linear"`
	// (9729, smooth). `undefined` when the sampler doesn't specify one, so the
	// engine keeps its global antiAlias default — only an explicit NEAREST/LINEAR
	// overrides it.
	const NEAREST = 9728;
	const LINEAR = 9729;
	const materialTextureFilter = (materialIndex) => {
		const tex =
			materialIndex !== undefined
				? json.materials?.[materialIndex]?.pbrMetallicRoughness
						?.baseColorTexture
				: undefined;
		if (!tex) {
			return undefined;
		}
		const samplerIndex = json.textures?.[tex.index]?.sampler;
		const magFilter =
			samplerIndex !== undefined
				? json.samplers?.[samplerIndex]?.magFilter
				: undefined;
		if (magFilter === NEAREST) {
			return "nearest";
		}
		if (magFilter === LINEAR) {
			return "linear";
		}
		return undefined;
	};

	// Resolve material index -> `{ specular, shininess }` from the material's
	// metallic/roughness factors (#1575). The mapping itself lives in
	// `pbr.ts` because MTL's `Pr`/`Pm` extension describes the same concept
	// and must not approximate it differently.
	const materialSpecular = (materialIndex) => {
		const pbr =
			materialIndex !== undefined
				? json.materials?.[materialIndex]?.pbrMetallicRoughness
				: undefined;
		// both factors default to 1 per the glTF spec — fully rough, which
		// yields no highlight, so an asset declaring neither is untouched
		return specularFromMetallicRoughness(
			pbr?.roughnessFactor,
			pbr?.metallicFactor,
			pbr?.baseColorFactor ?? [1, 1, 1, 1],
		);
	};

	// resolve material index -> decoded metallic-roughness map
	// (`metallicRoughnessTexture`: roughness in green, metallic in blue), or
	// undefined. It is read with the base colour's texture coordinates, as the
	// normal map is.
	const materialMetalRoughMap = (materialIndex) => {
		return imageOf(
			materialIndex !== undefined
				? json.materials?.[materialIndex]?.pbrMetallicRoughness
						?.metallicRoughnessTexture
				: undefined,
		);
	};

	// resolve material index -> how the surface reflects a camera's sky
	// (Camera3d#setSky): the metallic and roughness factors as authored, each
	// 1 when the material does not state it, as the glTF specification has it
	const materialMetalRough = (materialIndex) => {
		const pbr =
			materialIndex !== undefined
				? json.materials?.[materialIndex]?.pbrMetallicRoughness
				: undefined;
		return {
			metallic: pbr?.metallicFactor ?? 1,
			roughness: pbr?.roughnessFactor ?? 1,
		};
	};

	// resolve material index -> alpha cutout threshold. glTF `alphaMode:
	// "MASK"` is a hard cutout: a fragment is fully opaque where its alpha is
	// >= `alphaCutoff` and fully discarded below it (foliage, fences,
	// chain-link, decals — crisp edges, no blending or back-to-front sorting).
	// The spec default `alphaCutoff` is 0.5. Any other mode (OPAQUE / BLEND) →
	// 0, i.e. no discard (the mesh path renders opaque; BLEND is out of scope).
	const materialAlphaCutoff = (materialIndex) => {
		const mat =
			materialIndex !== undefined ? json.materials?.[materialIndex] : undefined;
		if (mat?.alphaMode === "MASK") {
			return mat.alphaCutoff ?? 0.5;
		}
		return 0;
	};

	// resolve material index -> emissive color [r,g,b] (0..1, possibly HDR), or
	// undefined when the material has no (non-zero) emission. glTF `emissiveFactor`
	// self-illuminates a surface (neon, lava, screens, glowing eyes) independently
	// of scene lights; `KHR_materials_emissive_strength` scales it past 1 for a
	// brighter glow (default strength 1). A zero factor → undefined so the Mesh
	// stays on the lean no-emissive path.
	const materialEmissive = (materialIndex) => {
		const mat =
			materialIndex !== undefined ? json.materials?.[materialIndex] : undefined;
		const f = mat?.emissiveFactor;
		if (!f) {
			return undefined;
		}
		const strength =
			mat.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
		// `|| 0` guards a malformed (short) emissiveFactor: a missing component
		// would otherwise be `undefined * strength = NaN`, and NaN reaches the
		// `uEmissive` uniform (NaN !== 0, so the all-zero collapse below misses
		// it) → NaN fragments. Valid glTF always has 3 components.
		const r = (f[0] || 0) * strength;
		const g = (f[1] || 0) * strength;
		const b = (f[2] || 0) * strength;
		if (r === 0 && g === 0 && b === 0) {
			return undefined;
		}
		return [r, g, b];
	};

	// skins: each binds a mesh to a list of joint nodes, with one inverse bind
	// matrix per joint (identity when the accessor is absent, per the spec)
	const skins = (json.skins || []).map((skin, si) => {
		const joints = (skin.joints || []).slice();
		let inverseBindMatrices;
		if (skin.inverseBindMatrices !== undefined) {
			inverseBindMatrices = Float32Array.from(
				readAccessor(json, buffers, skin.inverseBindMatrices),
			);
			if (inverseBindMatrices.length < joints.length * 16) {
				throw new Error(
					`glTF: skin ${si} has ${joints.length} joints but only ${inverseBindMatrices.length / 16} inverse bind matrices`,
				);
			}
		} else {
			inverseBindMatrices = new Float32Array(joints.length * 16);
			for (let j = 0; j < joints.length; j++) {
				inverseBindMatrices[j * 16] = 1;
				inverseBindMatrices[j * 16 + 5] = 1;
				inverseBindMatrices[j * 16 + 10] = 1;
				inverseBindMatrices[j * 16 + 15] = 1;
			}
		}
		return {
			name: skin.name || `skin_${si}`,
			joints,
			inverseBindMatrices,
		};
	});

	// walk the active scene's node graph, accumulating world matrices.
	// A malformed asset is not allowed to crash the loader: a missing scene
	// or scene-node list degrades to an empty (but valid) descriptor rather
	// than throwing on a null dereference.
	const meshNodes = [];
	const cameras = [];
	const lights = [];
	// the top-level KHR_lights_punctual light definitions (nodes reference these
	// by index); empty when the extension isn't used.
	const lightDefs = json.extensions?.KHR_lights_punctual?.lights ?? [];
	const sceneIndex = json.scene ?? 0;
	const roots = json.scenes?.[sceneIndex]?.nodes ?? [];

	// Read one mesh primitive's geometry (positions / uvs / indices / normals /
	// colors) + resolved material color. Shared by the flat static `meshNodes`
	// list and the hierarchical `graph` (animated path) so geometry is read
	// exactly once per primitive and both views share the same typed arrays.
	const readPrimitiveGeometry = (prim, skin) => {
		// as floats whatever they are stored as: a quantized model
		// (KHR_mesh_quantization) keeps them as 8- or 16-bit integers
		const vertices = readFloatAccessor(json, buffers, prim.attributes.POSITION);
		const uvs =
			prim.attributes.TEXCOORD_0 !== undefined
				? readFloatAccessor(json, buffers, prim.attributes.TEXCOORD_0)
				: new Float32Array((vertices.length / 3) * 2);
		// the material's KHR_texture_transform, applied to the data: the
		// mesh's own uvScale / uvOffset stay free for the game. The arrays
		// are this read's own, never shared with another primitive.
		const textureTransform = materialTextureTransform(prim.material);
		if (
			textureTransform !== undefined &&
			prim.attributes.TEXCOORD_0 !== undefined
		) {
			applyTextureTransform(uvs, textureTransform);
		}
		const vertexCount = vertices.length / 3;
		let indices;
		if (prim.indices !== undefined) {
			const raw = readAccessor(json, buffers, prim.indices);
			indices = raw instanceof Uint32Array ? raw : new Uint16Array(raw);
		} else {
			// non-indexed primitive (drawArrays-style): synthesize a
			// sequential index buffer so the geometry is still drawable.
			const Indexed = vertexCount > 65535 ? Uint32Array : Uint16Array;
			indices = new Indexed(vertexCount);
			for (let i = 0; i < vertexCount; i++) {
				indices[i] = i;
			}
		}
		// per-vertex normals for lit shading — read NORMAL when present,
		// otherwise synthesize them from the geometry so a mesh without
		// authored normals can still be lit.
		const normals =
			prim.attributes.NORMAL !== undefined
				? readFloatAccessor(json, buffers, prim.attributes.NORMAL)
				: computeFlatNormals(vertices, indices, vertexCount);
		// optional per-vertex colors (COLOR_0) → packed ARGB Uint32, for
		// untextured vertex-colored meshes (MagicaVoxel, vertex paint).
		const colors =
			prim.attributes.COLOR_0 !== undefined
				? readVertexColors(json, buffers, prim.attributes.COLOR_0)
				: undefined;
		// skin influences (JOINTS_0 / WEIGHTS_0), read only when the node is
		// bound to a skin: the attributes mean nothing without one
		const influences =
			skin !== undefined
				? readSkinInfluences(json, buffers, prim, vertexCount, skin)
				: undefined;
		return {
			vertices,
			normals,
			uvs,
			indices,
			vertexCount,
			// per-vertex joint indices (into the skin's joint list) and weights,
			// 4 per vertex, or undefined for a rigid primitive
			joints: influences?.joints,
			weights: influences?.weights,
			image: materialImage(prim.material),
			// tangent-space normal map (glTF normalTexture), or undefined
			normalMap: materialNormalMap(prim.material),
			// metallic (blue) and roughness (green) per texel, or undefined
			metallicRoughnessMap: materialMetalRoughMap(prim.material),
			// texture wrap mode from the glTF sampler (default REPEAT) — see
			// materialTextureRepeat; carried so the Mesh samples tiling UVs
			// correctly instead of clamping to flat edge texels
			textureRepeat: materialTextureRepeat(prim.material),
			// texture magnification filter from the glTF sampler ("nearest" for
			// crisp pixel-art, "linear" for smooth) — undefined keeps the engine
			// default
			textureFilter: materialTextureFilter(prim.material),
			// baseColorFactor [r,g,b,a] — applied as the mesh tint so a
			// solid-colored (untextured) material renders its color
			baseColorFactor: materialBaseColor(prim.material),
			// per-vertex colors (COLOR_0), packed ARGB, or undefined
			colors,
			// honor the glTF material's double-sided flag — many props
			// (coins, fences, foliage) are thin/flat double-sided
			// geometry that a single-sided back-face cull would gut
			doubleSided:
				prim.material !== undefined &&
				json.materials?.[prim.material]?.doubleSided === true,
			// KHR_materials_unlit — the material bakes its own lighting and must
			// not be shaded again (skips the lit path even in a lit scene)
			unlit: materialUnlit(prim.material),
			// alpha cutout threshold (glTF alphaMode MASK); 0 = no discard
			alphaCutoff: materialAlphaCutoff(prim.material),
			// emissive color [r,g,b] (glTF emissiveFactor × emissive_strength), or
			// undefined when the material doesn't self-illuminate
			emissive: materialEmissive(prim.material),
			// specular highlight approximated from metallic/roughness (#1575);
			// a fully-rough material yields shininess 0 and no highlight
			...materialSpecular(prim.material),
			// and the factors themselves, for the sky's reflection
			...materialMetalRough(prim.material),
		};
	};

	// Guard against cyclic node graphs. Per the glTF spec the node hierarchy
	// is a strict tree (each node has at most one parent), so a node visited
	// twice means the file is malformed — skip it rather than recursing
	// forever into a stack overflow.
	const visited = new Set();

	// the full node hierarchy (animated path): glTF node index → graph node
	// carrying rest TRS, children, and any mesh primitives. Built alongside the
	// flat `meshNodes` from the same single geometry read.
	const graphNodes = {};
	// glTF node index → its rest-pose world matrix, for bounding skinned meshes
	const restWorld = {};

	const visit = (nodeIndex, parentWorld) => {
		if (visited.has(nodeIndex)) {
			return;
		}
		visited.add(nodeIndex);
		const node = json.nodes[nodeIndex];
		const world = multiplyMatrix(parentWorld, nodeLocalMatrix(node));
		restWorld[nodeIndex] = world;
		const nodeName = node.name || `node_${nodeIndex}`;
		const primitives = [];
		if (node.mesh !== undefined) {
			// EXT_mesh_gpu_instancing: the node carries per-instance TRS
			// accessors, i.e. one geometry stamped out many times. This is what
			// an exporter writes for linked duplicates (a scattered forest, a
			// crowd), and it maps straight onto an InstancedMesh — so read it
			// here rather than making every consumer discover it.
			const instancing = node.extensions?.EXT_mesh_gpu_instancing;
			const instances = instancing
				? readInstanceAttributes(json, buffers, instancing.attributes)
				: undefined;
			// a skinned node: its primitives deform with the skin's joints, and
			// (per the spec) its own transform does not place them
			const skinIndex =
				node.skin !== undefined && skins[node.skin] !== undefined
					? node.skin
					: undefined;
			for (const prim of json.meshes[node.mesh].primitives) {
				const geo = readPrimitiveGeometry(
					prim,
					skinIndex !== undefined ? skins[skinIndex] : undefined,
				);
				// the skin rides along only on a primitive that actually has
				// influences to deform with
				geo.skin = geo.joints !== undefined ? skinIndex : undefined;
				primitives.push(geo);
				// flat static entry — same shape (+ world + name) as before so the
				// static path and bounds computation are unchanged
				meshNodes.push({ name: nodeName, world, ...geo, instances });
				// the animated path builds from `graphNodes[].primitives`, so
				// the records have to ride along there as well — otherwise a
				// single animation clip anywhere in the asset silently drops
				// instancing for the whole scene
				primitives[primitives.length - 1].instances = instances;
			}
		}
		// graph node: rest TRS (glTF defaults when a field is absent), an explicit
		// `matrix` if the node used one, children, and its mesh primitives. The
		// animated path samples into a mutable copy of this TRS each frame.
		graphNodes[nodeIndex] = {
			index: nodeIndex,
			name: nodeName,
			translation: node.translation ? node.translation.slice() : [0, 0, 0],
			rotation: node.rotation ? node.rotation.slice() : [0, 0, 0, 1],
			scale: node.scale ? node.scale.slice() : [1, 1, 1],
			matrix: node.matrix ? node.matrix.slice() : null,
			children: (node.children || []).slice(),
			primitives,
			// index into `skins` when the node's mesh is skinned, else null
			skin:
				node.skin !== undefined && skins[node.skin] !== undefined
					? node.skin
					: null,
		};
		if (node.camera !== undefined) {
			cameras.push({ ...json.cameras[node.camera], world });
		}
		// KHR_lights_punctual: a node references a light defined in the
		// top-level extension. Resolve its world-space direction (directional /
		// spot lights point down the node's local -Z) and position (point /
		// spot) from the node world matrix, so consumers get ready-to-use data.
		const lightIndex = node.extensions?.KHR_lights_punctual?.light;
		if (lightIndex !== undefined && lightDefs[lightIndex] !== undefined) {
			const def = lightDefs[lightIndex];
			lights.push({
				type: def.type, // "directional" | "point" | "spot"
				color: def.color ?? [1, 1, 1],
				intensity: def.intensity ?? 1,
				range: def.range,
				// spot cone angles (radians) — the spec defaults
				innerConeAngle: def.spot?.innerConeAngle ?? 0,
				outerConeAngle: def.spot?.outerConeAngle ?? Math.PI / 4,
				// world -Z axis of the node (third basis column negated), normalized
				direction: normalize3([-world[8], -world[9], -world[10]]),
				// world translation
				position: [world[12], world[13], world[14]],
				name: def.name,
			});
		}
		for (const child of node.children || []) {
			visit(child, world);
		}
	};
	for (const root of roots) {
		visit(root, IDENTITY);
	}

	// scene bounds (world space) for camera framing — accumulate each node's
	// transformed vertices into one AABB
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (const n of meshNodes) {
		if (n.skin !== undefined) {
			// a skinned mesh is placed by its joints, not its node: bound it
			// where the rest pose puts its deformed vertices
			const skin = skins[n.skin];
			const jointMatrices = computeJointMatrices(
				new Float32Array(skin.joints.length * 16),
				skin,
				(j) => {
					return restWorld[j];
				},
				IDENTITY,
			);
			const posed = new Float32Array(n.vertices.length);
			skinVertices(
				n.vertices,
				undefined,
				n.joints,
				n.weights,
				jointMatrices,
				n.vertexCount,
				posed,
			);
			transformedBounds(posed, n.vertexCount, IDENTITY, min, max);
		} else {
			transformedBounds(n.vertices, n.vertexCount, n.world, min, max);
		}
	}
	// a scene with no drawable geometry leaves the bounds at their sentinel
	// ±Infinity — collapse to a degenerate box at the origin so consumers
	// (camera framing, etc.) get finite numbers instead of NaN.
	if (meshNodes.length === 0) {
		min[0] = min[1] = min[2] = 0;
		max[0] = max[1] = max[2] = 0;
	}

	// node-TRS animation clips. Each channel binds a sampler (keyframe times +
	// values) to a node's translation / rotation / scale. Other paths (weights /
	// morph targets) are skipped — out of Tier-1 scope. Channels targeting a node
	// outside the active scene are dropped. `duration` is the latest keyframe
	// time across the clip's samplers (seconds).
	const animations = (json.animations || []).map((anim, ai) => {
		let duration = 0;
		const channels = [];
		for (const ch of anim.channels) {
			const path = ch.target?.path;
			const nodeIndex = ch.target?.node;
			if (
				nodeIndex === undefined ||
				graphNodes[nodeIndex] === undefined ||
				(path !== "translation" && path !== "rotation" && path !== "scale")
			) {
				continue;
			}
			const sampler = anim.samplers[ch.sampler];
			const times = readFloatAccessor(json, buffers, sampler.input);
			// a rotation track may be stored as normalized bytes or shorts,
			// which core glTF allows and gltfpack writes
			const values = readFloatAccessor(json, buffers, sampler.output);
			if (times.length > 0) {
				duration = Math.max(duration, times[times.length - 1]);
			}
			channels.push({
				node: nodeIndex,
				path,
				times,
				values,
				// component count per keyframe value (rotation = quaternion VEC4)
				stride: path === "rotation" ? 4 : 3,
				interpolation: sampler.interpolation || "LINEAR",
			});
		}
		return { name: anim.name || `anim_${ai}`, duration, channels };
	});

	return {
		nodes: meshNodes,
		cameras,
		lights,
		bounds: { min, max },
		// hierarchical node graph + animation clips for the animated path; the
		// static path ignores both. `graph.nodes` is keyed by glTF node index.
		graph: { roots, nodes: graphNodes },
		animations,
		// skins (joint node indices + inverse bind matrices), referenced by a
		// graph node's `skin` and a primitive's `skin`
		skins,
	};
}

/**
 * One mesh primitive out of a parsed glTF/GLB scene.
 *
 * Spelled out rather than left as `object` so the geometry can be read from
 * TypeScript — feeding `vertices`/`uvs`/`normals`/`indices` straight into a
 * {@link Mesh} or {@link InstancedMesh} is the whole point of exposing it.
 * @typedef {object} GLTFNode
 * @property {number[]} world - accumulated world transform, 16 floats, column-major
 * @property {Float32Array} vertices - positions, x,y,z triplets
 * @property {Float32Array} normals - per-vertex normals
 * @property {Float32Array} uvs - texture coordinates, u,v pairs
 * @property {Uint16Array|Uint32Array} indices - triangle vertex indices
 * @property {number} vertexCount - number of vertices
 * @property {HTMLImageElement|ImageBitmap|CompressedImage|HTMLCanvasElement|null} image - decoded baseColor texture, or `null` (a KTX2 texture is a `CompressedImage`, or a canvas on a renderer without compressed textures)
 * @property {number[]} [baseColorFactor] - material baseColor factor, `[r, g, b, a]`
 * @property {Uint32Array} [colors] - per-vertex colour, packed RGBA8
 * @property {string} [textureRepeat] - wrap mode derived from the glTF sampler
 * @property {string} [textureFilter] - magnification filter derived from the glTF sampler
 * @property {number} [alphaCutoff] - cutout threshold from `alphaMode: "MASK"`
 * @property {number[]} [emissive] - emissive factor, `[r, g, b]`
 * @property {boolean} [unlit] - the material carried `KHR_materials_unlit`
 * @property {boolean} [doubleSided] - the material is double-sided
 * @property {string} [name] - the source node's name
 * @property {Uint16Array} [joints] - skinned primitives only: 4 joint indices per vertex, into the skin's `joints` list
 * @property {Float32Array} [weights] - skinned primitives only: 4 weights per vertex, summing to 1
 * @property {number} [skin] - skinned primitives only: the index of its skin in {@link GLTFData}'s `skins`
 */

/**
 * A glTF skin: the joint nodes a skinned mesh deforms with.
 * @typedef {object} GLTFSkin
 * @property {string} name - the skin's name (`skin_<index>` when unnamed)
 * @property {number[]} joints - glTF node index of each joint
 * @property {Float32Array} inverseBindMatrices - one column-major 4x4 matrix per joint, back to back
 */

/**
 * a parsed glTF/GLB scene descriptor, as returned by {@link loader.getGLTF}
 * @typedef {object} GLTFData
 * @property {GLTFNode[]} nodes - one entry per mesh primitive
 * @property {Array<{world: number[], type?: string, perspective?: {yfov?: number, aspectRatio?: number, znear?: number, zfar?: number}, orthographic?: object}>} cameras - glTF cameras, each with its `world` transform + the glTF camera parameters (`perspective` for perspective cameras, `orthographic` otherwise)
 * @property {object[]} lights - parsed `KHR_lights_punctual` lights (`type`, `color`, `intensity`, `range`, `innerConeAngle`/`outerConeAngle` for spots, world-space `direction`/`position`, `name`)
 * @property {{min: number[], max: number[]}} bounds - world-space scene bounds in glTF units
 * @property {object[]} graph - the full node graph (every node's TRS/matrix + children), for custom traversal
 * @property {object[]} animations - parsed node animations (consumed by `GLTFModel` playback)
 * @property {GLTFSkin[]} [skins] - the asset's skins (consumed by `GLTFModel`, which deforms skinned meshes with them)
 */

/**
 * parse/preload a glTF/GLB file
 * @param {loader.Asset} data - asset data
 * @param {Function} [onload] - function to be called when the resource is loaded
 * @param {Function} [onerror] - function to be called in case of error
 * @param {Object} [settings] - Additional settings to be passed when loading the asset
 * @returns {number} the amount of corresponding resource parsed/preloaded
 * @ignore
 * @internal
 */
export function preloadGLTF(data, onload, onerror, settings) {
	if (typeof gltfList[data.name] !== "undefined") {
		return 0;
	}
	fetchData(data.src, "arrayBuffer", settings)
		.then((buffer) => {
			// pass the asset URL so external `.bin` / image `uri`s resolve
			// relative to it (a GLB with an external texture, like Kenney's
			// blocky characters, loads as-shipped without repackaging)
			return parseGLTF(buffer, data.src, settings);
		})
		.then((scene) => {
			gltfList[data.name] = scene;
			// register with the level director so the scene can be loaded
			// into the world via `me.level.load(name)`, like a Tiled map
			level.add(data.type, data.name);
			if (typeof onload === "function") {
				onload();
			}
		})
		.catch((error) => {
			if (typeof onerror === "function") {
				onerror(error);
			}
		});
	return 1;
}
