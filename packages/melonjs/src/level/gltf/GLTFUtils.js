/**
 * @import {CompressedImage} from "../../loader/parsers/compressed_textures/compressed_image.js";
 * @import Renderer from "../../video/renderer.js";
 */

/**
 * Decoders for compressed glTF models, set by a plugin.
 * @namespace GLTFUtils
 */

/**
 * One meshopt-compressed buffer view, as the loader hands it to a decoder.
 * @typedef {object} GLTFCompressedBufferView
 * @property {Uint8Array} source - the compressed bytes
 * @property {number} count - how many elements the view holds once decoded
 * @property {number} byteStride - the size of one element, in bytes
 * @property {string} mode - how the data was encoded: `"ATTRIBUTES"`, `"TRIANGLES"` or `"INDICES"`
 * @property {string} filter - the filter applied on top: `"NONE"`, `"OCTAHEDRAL"`, `"QUATERNION"`, `"EXPONENTIAL"` or `"COLOR"`
 */

/**
 * Decodes meshopt-compressed buffer views (`EXT_meshopt_compression`,
 * `KHR_meshopt_compression`).
 * @typedef {object} GLTFBufferViewDecoder
 * @property {(view: GLTFCompressedBufferView) => Uint8Array|Promise<Uint8Array>} decodeBufferView - the view's bytes, `count × byteStride` of them
 */

/**
 * The layout an attribute's accessor declares, for a decoder to produce.
 * @typedef {object} GLTFCompressedAttribute
 * @property {number} id - the attribute's id in the compressed data
 * @property {number} componentType - the glTF component type to return its values as (5126 for floats, 5123 for unsigned shorts…)
 * @property {number} itemSize - values per vertex: 2 for texture coordinates, 3 for positions…
 * @property {boolean} normalized - whether the values are normalized integers
 */

/**
 * One Draco-compressed mesh primitive, as the loader hands it to a decoder.
 * @typedef {object} GLTFCompressedPrimitive
 * @property {Uint8Array} source - the compressed bytes
 * @property {Object<string, GLTFCompressedAttribute>} attributes - the attributes to decode, by glTF name (`POSITION`, `NORMAL`, `TEXCOORD_0`…)
 * @property {{componentType: number}} [indices] - present when the primitive is indexed: the type to return the indices as
 */

/**
 * A decoded mesh primitive.
 * @typedef {object} GLTFDecodedPrimitive
 * @property {Object<string, ArrayBufferView>} attributes - each attribute's values, by glTF name, in the typed array of its `componentType`
 * @property {ArrayBufferView} [indices] - the triangle indices, in the typed array of their `componentType`
 */

/**
 * Decodes Draco-compressed mesh primitives (`KHR_draco_mesh_compression`).
 * @typedef {object} GLTFPrimitiveDecoder
 * @property {(primitive: GLTFCompressedPrimitive) => GLTFDecodedPrimitive|Promise<GLTFDecodedPrimitive>} decodePrimitive - the primitive's attributes and indices
 */

/**
 * Decodes KTX2 textures in Basis Universal (`KHR_texture_basisu`), in a glTF
 * model or loaded on their own as a `.ktx2` image.
 * @typedef {object} GLTFImageDecoder
 * @property {(bytes: Uint8Array, renderer: Renderer) => CompressedImage|HTMLCanvasElement|ImageBitmap|Promise<CompressedImage|HTMLCanvasElement|ImageBitmap>} decodeImage - the texture, in a format `renderer` can draw
 */

/**
 * The compression extensions a decoder can be set for, and the method each
 * one's decoder has.
 * @ignore
 */
const DECODER_METHOD = {
	EXT_meshopt_compression: "decodeBufferView",
	KHR_meshopt_compression: "decodeBufferView",
	KHR_draco_mesh_compression: "decodePrimitive",
	KHR_texture_basisu: "decodeImage",
};

/**
 * the decoders set, by extension name
 * @ignore
 */
const decoders = new Map();

/**
 * Set the decoder the glTF loader uses for a compression extension.
 *
 * melonJS reads uncompressed glTF models itself. Models compressed with Draco
 * or meshopt, or with KTX2 textures, need a decoder for each, and
 * `@melonjs/gltf-compression-plugin` sets all of them: most games register
 * the plugin rather than call this.
 *
 * | extension | the decoder's method |
 * | --- | --- |
 * | `EXT_meshopt_compression`, `KHR_meshopt_compression` | `decodeBufferView(view)` |
 * | `KHR_draco_mesh_compression` | `decodePrimitive(primitive)` |
 * | `KHR_texture_basisu` | `decodeImage(bytes, renderer)`, also used for `.ktx2` images in Basis Universal |
 *
 * Each method may return its result or a promise of it. Set a decoder before
 * the models that need it are loaded.
 * @param {string} extension - the glTF extension name
 * @param {GLTFBufferViewDecoder|GLTFPrimitiveDecoder|GLTFImageDecoder|undefined} decoder - the decoder, or `undefined` to remove it
 * @throws {TypeError} for an extension this takes no decoder for, or a decoder without the method it needs
 * @example
 * import { GLTFUtils } from "melonjs";
 * GLTFUtils.setDecoder("KHR_draco_mesh_compression", {
 *     decodePrimitive: (primitive) => myDraco.decode(primitive),
 * });
 */
export function setDecoder(extension, decoder) {
	const method = DECODER_METHOD[extension];
	if (method === undefined) {
		throw new TypeError(
			`GLTFUtils.setDecoder: no decoder is set for "${extension}" (one of ${Object.keys(DECODER_METHOD).join(", ")})`,
		);
	}
	if (decoder === undefined) {
		decoders.delete(extension);
		return;
	}
	if (typeof decoder?.[method] !== "function") {
		throw new TypeError(
			`GLTFUtils.setDecoder: a decoder for ${extension} needs a ${method}() method`,
		);
	}
	decoders.set(extension, decoder);
}

/**
 * The decoder set for a compression extension.
 * @param {string} extension - the glTF extension name
 * @returns {GLTFBufferViewDecoder|GLTFPrimitiveDecoder|GLTFImageDecoder|undefined} the decoder, or `undefined` when none is set
 */
export function getDecoder(extension) {
	return decoders.get(extension);
}
