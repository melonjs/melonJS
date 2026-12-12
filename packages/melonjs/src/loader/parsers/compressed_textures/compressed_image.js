import { getDecoder } from "../../../level/gltf/GLTFUtils.js";
import { on, VIDEO_INIT } from "../../../system/event.ts";
import { parseDDS } from "./parseDDS.js";
import { parseKTX } from "./parseKTX.js";
import { parseKTX2 } from "./parseKTX2.js";
import { parsePKM } from "./parsePKM.js";
import { parsePVR } from "./parsePVR.js";

/**
 * @typedef {object} CompressedTextureLevel
 * @property {Uint8Array} data - the compressed pixel data for this mip level
 * @property {number} width - width of this mip level in pixels
 * @property {number} height - height of this mip level in pixels
 */

/**
 * A parsed compressed texture object, returned by the compressed texture parsers (DDS, KTX, KTX2, PVR, PKM).
 * @typedef {object} CompressedImage
 * @property {CompressedTextureLevel[]} mipmaps - array of mip levels, largest first
 * @property {number} width - width of the base (largest) mip level in pixels
 * @property {number} height - height of the base (largest) mip level in pixels
 * @property {number} format - WebGL compressed texture format constant (e.g. 0x83F0 for COMPRESSED_RGB_S3TC_DXT1_EXT)
 * @property {boolean} compressed - always true
 * @property {boolean} generateMipmap - always false (mipmaps are pre-computed)
 */

let _renderer;

// gracefully capture a reference to the active renderer without adding more
// cyclic redundancy: the latest one, as a page can make a new Application
// after the first (a Basis texture is transcoded for the renderer that draws it)
on(VIDEO_INIT, (renderer) => {
	/**
	 * @ignore
	 * @internal
	 */
	_renderer = renderer;
});

/**
 * The renderer a compressed texture is made for. There is none before
 * `app.init()`, and so no knowing which GPU formats it reads: rather than a
 * TypeError, or a Basis texture quietly transcoded to plain pixels (four to
 * eight times the memory, never redone), say what to change.
 * @param {string} what - the texture, for the message
 * @returns {object} the active renderer
 * @ignore
 */
function activeRenderer(what) {
	if (_renderer === undefined) {
		throw new Error(
			`melonJS: ${what} is a compressed texture, made for the renderer: load it after app.init()`,
		);
	}
	return _renderer;
}

/**
 * The package that decodes KTX2 textures in Basis Universal, Draco and
 * meshopt, named in the messages of a load that needs it.
 * @ignore
 */
export const COMPRESSION_PLUGIN = "@melonjs/gltf-compression-plugin";

/**
 * Whether a KTX2 file holds Basis Universal data (`vkFormat` 0), which needs
 * transcoding to a format the GPU reads, rather than a GPU format as is.
 * @param {ArrayBuffer|Uint8Array} data - the file
 * @returns {boolean}
 * @ignore
 * @internal
 */
export function isBasisKTX2(data) {
	const bytes =
		data instanceof Uint8Array
			? data
			: new Uint8Array(data, 0, data.byteLength);
	if (bytes.byteLength < 16) {
		return false;
	}
	// the 12-byte identifier starts «KTX 2, and vkFormat follows it
	if (bytes[1] !== 0x4b || bytes[2] !== 0x54 || bytes[5] !== 0x32) {
		return false;
	}
	return (
		(bytes[12] | (bytes[13] << 8) | (bytes[14] << 16) | (bytes[15] << 24)) === 0
	);
}

/**
 * Transcode a KTX2 texture in Basis Universal, with the decoder set for
 * `KHR_texture_basisu` (`GLTFUtils.setDecoder`), for the active renderer.
 * @param {Uint8Array} bytes - the KTX2 file
 * @param {string} what - the texture, for the message when no decoder is set
 * @returns {Promise<CompressedImage|HTMLCanvasElement|ImageBitmap>} the texture
 * @ignore
 * @internal
 */
export function decodeBasisTexture(bytes, what) {
	const decoder = getDecoder("KHR_texture_basisu");
	if (decoder === undefined) {
		return Promise.reject(
			new Error(
				`melonJS: ${what} is a KTX2 texture in Basis Universal: register ${COMPRESSION_PLUGIN} to decode it`,
			),
		);
	}
	return Promise.resolve().then(() => {
		return decoder.decodeImage(bytes, activeRenderer(what));
	});
}

// Map file extensions to the WebGL extensions they may require.
// If none of the listed extensions are available, parsing is skipped entirely.
// KTX and KTX2 can contain any format, so they are not listed here and
// always go through parsing + post-parse format check.
const EXT_REQUIREMENTS = {
	dds: ["s3tc", "bptc"],
	pvr: ["pvrtc", "s3tc", "etc1"],
	pkm: ["etc1", "etc2"],
};

/**
 * Check whether the renderer supports at least one of the required extensions
 * for the given file extension. Returns true if parsing should proceed.
 * @param {string} imgExt - file extension
 * @returns {boolean}
 * @ignore
 * @internal
 */
function hasRequiredExtension(imgExt) {
	const requirements = EXT_REQUIREMENTS[imgExt];
	if (typeof requirements === "undefined") {
		// no pre-filter for this extension (ktx, ktx2)
		return true;
	}
	const formats = _renderer.getSupportedCompressedTextureFormats();
	for (let i = 0; i < requirements.length; i++) {
		if (
			formats[requirements[i]] !== null &&
			typeof formats[requirements[i]] !== "undefined"
		) {
			return true;
		}
	}
	return false;
}

export function parseCompressedImage(arrayBuffer, imgExt) {
	const renderer = activeRenderer(`a .${imgExt} image`);
	// compressed textures need a GPU backend (WebGL or WebGPU)
	if (!renderer.type.includes("WebGL") && !renderer.type.includes("WebGPU")) {
		throw new Error(
			"unsupported texture format: " + imgExt + " (a GPU renderer required)",
		);
	}

	// early rejection: check if the renderer supports any extension
	// that this container format could contain
	if (!hasRequiredExtension(imgExt)) {
		throw new Error(
			"unsupported texture format: " + imgExt + " (no matching GPU extension)",
		);
	}

	let texture;

	switch (imgExt) {
		case "dds":
			texture = parseDDS(arrayBuffer);
			break;
		case "pvr":
			texture = parsePVR(arrayBuffer);
			break;
		case "pkm":
			texture = parsePKM(arrayBuffer);
			break;
		case "ktx":
			texture = parseKTX(arrayBuffer);
			break;
		case "ktx2":
			texture = parseKTX2(arrayBuffer);
			break;
	}

	if (typeof texture !== "undefined") {
		// post-parse check: verify the specific format constant is supported
		if (_renderer.hasSupportedCompressedFormats(texture.format)) {
			return texture;
		}
	}

	throw new Error(
		"unsupported texture format: " +
			imgExt +
			(texture ? " (" + texture.format + ")" : ""),
	);
}
