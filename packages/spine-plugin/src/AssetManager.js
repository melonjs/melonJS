import * as spineCanvas from "@esotericsoftware/spine-canvas";
import * as spineWebGL from "@esotericsoftware/spine-webgl";
import { loader, utils } from "melonjs";
import { getManagedContext } from "./glContext.js";

/**
 * A copy of an image whose colors are multiplied by their alpha, with the
 * colors divided back.
 * @param {HTMLImageElement|ImageBitmap} image - a premultiplied image
 * @returns {HTMLCanvasElement} the same image, not premultiplied
 * @ignore
 */
function unpremultiplied(image) {
	const canvas = document.createElement("canvas");
	canvas.width = image.width;
	canvas.height = image.height;
	const context = canvas.getContext("2d");
	context.drawImage(image, 0, 0);
	const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
	const data = pixels.data;
	for (let i = 0; i < data.length; i += 4) {
		const alpha = data[i + 3];
		if (alpha > 0 && alpha < 255) {
			const scale = 255 / alpha;
			// (a clamped array: rounded, and no more than 255)
			data[i] *= scale;
			data[i + 1] *= scale;
			data[i + 2] *= scale;
		}
	}
	context.putImageData(pixels, 0, 0);
	return canvas;
}

/**
 * An Asset Manager class that integrates Spine's asset loading with
 * melonJS's preloader via a custom "spine" parser.
 * Handles loading of atlas, JSON skeleton, and binary skeleton (.skel) files,
 * each from a file or from a data URI.
 */
export default class AssetManager {
	/**
	 * @param {CanvasRenderer|WebGLRenderer} renderer - a melonJS renderer instance
	 * @param {string} [pathPrefix=""] - a default path prefix for assets location
	 */
	constructor(renderer, pathPrefix = "") {
		/**
		 * the path prefix of the assets loaded by name, see setPrefix()
		 * @ignore
		 */
		this.pathPrefix = pathPrefix;

		/**
		 * Where each asset was loaded from, by file name. An asset is asked
		 * for by its file name alone (see require()), whatever folder it
		 * came from, and the prefix has usually changed since it was loaded.
		 * @ignore
		 */
		this.locations = new Map();

		/**
		 * The underlying Spine asset manager. It is given the whole location
		 * of an asset and keeps no path prefix of its own: it fetches the
		 * page images of an atlas once the atlas has arrived, with whatever
		 * prefix it has by then.
		 * @ignore
		 */
		// same renderer-identity dispatch as the Spine renderable: the WebGL
		// backend → GL-texture-backed assets; anything else (WebGPU, Canvas)
		// → the image-backed canvas asset classes
		/**
		 * Whether the pages of an atlas are drawn by the 2D context, which
		 * takes the colors of an image as they are and multiplies them by
		 * its alpha: a page the atlas declares premultiplied would be
		 * multiplied twice, and whatever is translucent come out darker. It
		 * is given colors that are not, once, when it is loaded.
		 * @ignore
		 */
		this.straightAlpha = renderer.type === "CANVAS";

		this.spineAssetManager =
			renderer.type === "WebGL2"
				? new spineWebGL.AssetManager(
						// the shared canvas-backed managed context, so loaded
						// GLTextures survive a WebGL context loss
						getManagedContext(renderer.getCanvas()),
					)
				: new spineCanvas.AssetManager();

		// register the spine custom parser with the melonJS loader
		loader.setParser("spine", (data, onload, onerror) => {
			// the Spine asset manager reports a failure as (path, message),
			// and the loader keeps what it is given first: the reason
			const failed =
				typeof onerror === "function"
					? (_path, message) => {
							this.quiet();
							onerror(message);
						}
					: undefined;

			if (data.src.startsWith("data:")) {
				return this.loadDataURI(data, onload, failed, onerror);
			}

			const ext = utils.file.getExtension(data.src);
			const basename = utils.file.getBasename(data.src);
			const path = data.src.substring(0, data.src.lastIndexOf("/") + 1);
			const filename = `${basename}.${ext}`;

			this.setPrefix(path);

			switch (ext) {
				case "atlas":
					this.loadTextureAtlas(filename, onload, failed);
					break;
				case "json":
					this.loadText(filename, onload, failed);
					break;
				case "skel":
					this.loadBinary(filename, onload, failed);
					break;
				default:
					if (onerror) {
						onerror(
							`Spine plugin: unknown extension "${ext}" when preloading spine assets`,
						);
					}
					return 0;
			}

			return 1;
		});
	}

	/**
	 * Load an asset given to the preloader as a data URI. A data URI has no
	 * file name, so the asset goes by its `name`, which has to be the file
	 * name it would have: "hero.atlas", "hero.json", "hero.skel", and for a
	 * page image of an atlas (a `data:image/` URI), the name the atlas gives
	 * it.
	 * @param {object} data - the preload entry
	 * @param {Function} [onload] - callback on successful load
	 * @param {Function} [failed] - the Spine asset manager's callback on error: (path, message)
	 * @param {Function} [onerror] - the loader's callback on error: (reason)
	 * @returns {number} 1 if a callback will follow, 0 if there is nothing to wait for
	 * @ignore
	 */
	loadDataURI(data, onload, failed, onerror) {
		const name = data.name;
		const manager = this.spineAssetManager;

		// a page image is not loaded by itself, but by the atlas that names
		// it: it is only kept for that
		if (data.src.startsWith("data:image/")) {
			manager.setRawDataURI(name, data.src);
			return 0;
		}

		const ext = utils.file.getExtension(name);
		if (ext !== "atlas" && ext !== "json" && ext !== "skel") {
			if (onerror) {
				onerror(
					`Spine plugin: a spine asset given as a data URI is named after its file ("hero.atlas", "hero.json", "hero.skel"), and a page image is a data:image/ URI, got "${name}"`,
				);
			}
			return 0;
		}

		manager.setRawDataURI(name, data.src);
		this.locations.set(name, name);

		switch (ext) {
			case "atlas":
				// Once the entries after this one have been read: the atlas
				// is parsed as soon as it is asked for, and asks for its page
				// images then, which may be listed after it.
				queueMicrotask(() => {
					manager.loadTextureAtlas(name, this.loaded(onload), failed);
				});
				break;
			case "json":
				manager.loadText(name, onload, failed);
				break;
			default:
				manager.loadBinary(name, onload, failed);
		}
		return 1;
	}

	/**
	 * Take the failures the Spine asset manager is about to raise on its own.
	 * It keeps a promise for each asset, which nothing waits on, and rejects
	 * it right after calling the error callback: the failure the loader has
	 * just been given would be reported a second time, as an unhandled
	 * rejection.
	 * @ignore
	 */
	quiet() {
		// not part of the runtime's typed API: without it, the second report
		// is back, and nothing else changes
		const loading = this.spineAssetManager.cache?.assetsLoaded;
		if (loading) {
			for (const path in loading) {
				loading[path]?.catch?.(() => {});
			}
		}
	}

	/**
	 * Note where an asset is loaded from, for require().
	 * @param {string} name - the asset's file name
	 * @returns {string} its whole location: the current path prefix and its name
	 * @ignore
	 */
	locate(name) {
		const location = this.pathPrefix + name;
		this.locations.set(name, location);
		return location;
	}

	/**
	 * Set the path prefix of the assets loaded from here on, by loadAsset()
	 * and the other load methods. It is also where require() looks first,
	 * which is how to choose between two assets with the same file name.
	 * @param {string} pathPrefix
	 */
	setPrefix(pathPrefix) {
		this.pathPrefix = pathPrefix;
	}

	/**
	 * Load a spine atlas and skeleton file pair.
	 * @param {string} atlas - atlas filename (e.g. "alien.atlas")
	 * @param {string} skel - skeleton filename (.json or .skel)
	 * @example
	 * // manually load spine assets
	 * plugin.assetManager.setPrefix("data/spine/");
	 * plugin.assetManager.loadAsset("alien.atlas", "alien-ess.json");
	 * await plugin.assetManager.loadAll();
	 */
	loadAsset(atlas, skel) {
		if (atlas) {
			this.loadTextureAtlas(atlas);
		}
		if (skel.endsWith(".skel")) {
			this.loadBinary(skel);
		} else {
			this.loadText(skel);
		}
	}

	/**
	 * Load a texture atlas file.
	 * @param {string} atlas - atlas filename
	 * @param {Function} [onload] - callback on successful load
	 * @param {Function} [onerror] - callback on error
	 */
	loadTextureAtlas(atlas, onload, onerror) {
		return this.spineAssetManager.loadTextureAtlas(
			this.locate(atlas),
			this.loaded(onload),
			onerror,
		);
	}

	/**
	 * What to do with an atlas once it is loaded, before whoever asked for
	 * it hears of it: on Canvas, its premultiplied pages are replaced by
	 * copies that are not (see straightAlpha).
	 * @param {Function} [onload] - the callback of whoever asked for the atlas
	 * @returns {Function} the callback to give the Spine asset manager
	 * @ignore
	 */
	loaded(onload) {
		return (path, atlas) => {
			if (this.straightAlpha) {
				for (const page of atlas.pages) {
					if (page.pma && page.texture) {
						page.setTexture(
							new spineCanvas.CanvasTexture(
								unpremultiplied(page.texture.getImage()),
							),
						);
						page.pma = false;
					}
				}
			}
			if (typeof onload === "function") {
				onload(path, atlas);
			}
		};
	}

	/**
	 * Load a binary skeleton (.skel) file.
	 * @param {string} skel - skeleton binary filename
	 * @param {Function} [onload] - callback on successful load
	 * @param {Function} [onerror] - callback on error
	 */
	loadBinary(skel, onload, onerror) {
		return this.spineAssetManager.loadBinary(
			this.locate(skel),
			onload,
			onerror,
		);
	}

	/**
	 * Load a JSON skeleton file.
	 * @param {string} skel - skeleton JSON filename
	 * @param {Function} [onload] - callback on successful load
	 * @param {Function} [onerror] - callback on error
	 */
	loadText(skel, onload, onerror) {
		return this.spineAssetManager.loadText(this.locate(skel), onload, onerror);
	}

	/**
	 * Load all queued spine assets.
	 * @returns {Promise} resolves when all assets are loaded
	 * @see loadAsset
	 */
	loadAll() {
		return this.spineAssetManager.loadAll();
	}

	/**
	 * Get a loaded asset by its file name, whichever folder it was loaded
	 * from. Of two assets with the same file name, it is the one under the
	 * current path prefix (see setPrefix()), else the one loaded last.
	 * @param {string} path - the asset's file name (e.g. "alien.atlas")
	 * @returns {*} the loaded asset (TextureAtlas, skeleton data, etc.)
	 */
	require(path) {
		const manager = this.spineAssetManager;
		const prefixed = this.pathPrefix + path;
		if (manager.get(prefixed)) {
			return manager.get(prefixed);
		}
		// throws, naming the location, when there is no such asset
		return manager.require(this.locations.get(path) ?? prefixed);
	}

	/**
	 * Dispose all loaded assets and release GPU resources.
	 */
	dispose() {
		this.spineAssetManager.dispose();
	}
}
