import { fetchData } from "../../utils/fetchdata.ts";
import { getExtension } from "../../utils/file.ts";
import { imgList } from "../cache.js";
import {
	decodeBasisTexture,
	isBasisKTX2,
	parseCompressedImage,
} from "./compressed_textures/compressed_image.js";

/**
 * load an image through an `Image` element, for a runtime without
 * `createImageBitmap`
 * @param {string} imgPath - the image path
 * @param {string} imgName - the image name (cache key)
 * @param {Object} [settings] - fetch settings
 * @returns {Promise} resolves once the image is decoded and cached
 * @ignore
 * @internal
 */
function loadImageElement(imgPath, imgName, settings = {}) {
	return new Promise((resolve, reject) => {
		const image = new Image();
		// a CORS request, as `fetchData` always makes one
		image.crossOrigin =
			settings.withCredentials === true ||
			settings.crossOrigin === "use-credentials"
				? "use-credentials"
				: "anonymous";
		image.onload = () => {
			imgList[imgName] = image;
			resolve();
		};
		image.onerror = () => {
			reject(new Error(`Failed to load image "${imgPath}"`));
		};
		image.src = imgPath;
	});
}

/**
 * decode an SVG through an `Image` element: `createImageBitmap` does not take
 * an SVG file
 * @param {string} svgText - the SVG source
 * @param {string} imgName - the image name (cache key)
 * @returns {Promise} resolves once the image is decoded and cached
 * @ignore
 * @internal
 */
function loadSVG(svgText, imgName) {
	return new Promise((resolve, reject) => {
		const svgImage = new Image();
		svgImage.onload = function () {
			imgList[imgName] = svgImage;
			resolve();
		};
		svgImage.onerror = function (error) {
			reject(error);
		};
		svgImage.src =
			"data:image/svg+xml;charset=utf8," + encodeURIComponent(svgText);
	});
}

/**
 * try to load a single image source
 * @param {string} imgPath - the image path
 * @param {string} imgName - the image name (cache key)
 * @param {Object} settings - fetch settings
 * @returns {Promise} resolves on success, rejects on failure (so the next source can be tried)
 * @ignore
 * @internal
 */
function tryLoadSource(imgPath, imgName, settings) {
	const imgExt = getExtension(imgPath);

	switch (imgExt) {
		// Compressed textures
		case "dds":
		case "pvr":
		case "pkm":
		case "ktx":
		case "ktx2":
			return fetchData(imgPath, "arrayBuffer", settings).then((arrayBuffer) => {
				// Basis Universal: transcoded by the decoder a plugin sets, for
				// the renderer in use (Canvas included: it gets plain pixels)
				if (imgExt === "ktx2" && isBasisKTX2(arrayBuffer)) {
					return decodeBasisTexture(new Uint8Array(arrayBuffer), imgPath).then(
						(image) => {
							imgList[imgName] = image;
						},
					);
				}
				// parseCompressedImage will throw if the format is not supported
				imgList[imgName] = parseCompressedImage(arrayBuffer, imgExt);
			});

		// SVG file
		case "svg":
			return fetchData(imgPath, "text", settings).then((svgText) => {
				return loadSVG(svgText, imgName);
			});

		// default is regular images (jpg, png and friends)
		default:
			// a runtime without `createImageBitmap` (WeChat Mini Games) decodes
			// images through its `Image`, which also reads the file itself
			if (typeof globalThis.createImageBitmap !== "function") {
				return loadImageElement(imgPath, imgName, settings);
			}
			return fetchData(imgPath, "blob", settings).then((blob) => {
				// an SVG whose url does not say so: a data URI, a blob url, an
				// address without extension. createImageBitmap refuses them
				if (blob.type.startsWith("image/svg+xml")) {
					return blob.text().then((svgText) => {
						return loadSVG(svgText, imgName);
					});
				}
				return globalThis.createImageBitmap(blob).then((bitmap) => {
					imgList[imgName] = bitmap;
				});
			});
	}
}

/**
 * parse/preload an image
 * @param {loader.Asset} img
 * @param {Function} [onload] - function to be called when the resource is loaded
 * @param {Function} [onerror] - function to be called in case of error
 * @param {Object} [settings] - Additional settings to be passed when loading the asset
 * @returns {number} the amount of corresponding resource parsed/preloaded
 * @ignore
 * @internal
 * @example
 * preloadImages([
 *     { name : 'image1', src : 'images/image1.png'},
 *     { name : 'image2', src : 'images/image2.png'},
 *     { name : 'image3', src : 'images/image3.png'},
 *     // compressed texture with fallback chain
 *     { name : 'image4', src : [
 *         'images/image4.astc.ktx',  // try ASTC first
 *         'images/image4.dds',       // then S3TC via DDS
 *         'images/image4.png'        // fallback to PNG
 *     ]}
 * ]);
 */
export function preloadImage(img, onload, onerror, settings) {
	if (typeof imgList[img.name] !== "undefined") {
		// already loaded
		return 0;
	}

	const sources = Array.isArray(img.src) ? img.src : [img.src];

	// try each source in order; stop at the first one that succeeds
	let chain = Promise.reject();
	for (const imgPath of sources) {
		chain = chain.catch(() => {
			return tryLoadSource(imgPath, img.name, settings);
		});
	}

	chain
		.then(() => {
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
