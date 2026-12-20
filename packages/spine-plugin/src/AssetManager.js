import * as spineCanvas from "@esotericsoftware/spine-canvas";
import * as spineWebGL from "@esotericsoftware/spine-webgl";
import { loader, utils } from "melonjs";
import { getManagedContext } from "./glContext.js";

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
			if (data.src.startsWith("data:")) {
				return this.loadDataURI(data, onload, onerror);
			}

			const ext = utils.file.getExtension(data.src);
			const basename = utils.file.getBasename(data.src);
			const path = data.src.substring(0, data.src.lastIndexOf("/") + 1);
			const filename = `${basename}.${ext}`;

			this.setPrefix(path);

			switch (ext) {
				case "atlas":
					this.loadTextureAtlas(filename, onload, onerror);
					break;
				case "json":
					this.loadText(filename, onload, onerror);
					break;
				case "skel":
					this.loadBinary(filename, onload, onerror);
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
	 * page image of an atlas, the name the atlas gives it.
	 * @param {object} data - the preload entry
	 * @param {Function} [onload] - callback on successful load
	 * @param {Function} [onerror] - callback on error
	 * @returns {number} 1 if a callback will follow, 0 if there is nothing to wait for
	 * @ignore
	 */
	loadDataURI(data, onload, onerror) {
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
					`Spine plugin: a spine asset given as a data URI is named after its file ("hero.atlas", "hero.json", "hero.skel"), got "${name}"`,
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
					manager.loadTextureAtlas(name, onload, onerror);
				});
				break;
			case "json":
				manager.loadText(name, onload, onerror);
				break;
			default:
				manager.loadBinary(name, onload, onerror);
		}
		return 1;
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
	 * Set a default path prefix for assets location.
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
			onload,
			onerror,
		);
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
	 * from. Of two assets with the same file name, it is the one loaded last.
	 * @param {string} path - the asset's file name (e.g. "alien.atlas")
	 * @returns {*} the loaded asset (TextureAtlas, skeleton data, etc.)
	 */
	require(path) {
		return this.spineAssetManager.require(
			this.locations.get(path) ?? this.pathPrefix + path,
		);
	}

	/**
	 * Dispose all loaded assets and release GPU resources.
	 */
	dispose() {
		this.spineAssetManager.dispose();
		this.locations.clear();
	}
}
