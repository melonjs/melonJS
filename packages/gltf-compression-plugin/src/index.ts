// a namespace import: on a melonJS without `GLTFUtils` a named import would
// fail to link, before the engine's version check could say why
import * as melonjs from "melonjs";
// a named import, without the JSON attribute (which allows a default one
// only): the build keeps this one key of package.json, not the whole file
import { peerDependencies } from "../package.json";
import { basisDecoder } from "./basis.ts";
import { dracoDecoder } from "./draco.ts";
import { meshoptDecoder } from "./meshopt.ts";

/**
 * the lowest melonJS version supported, taken from the peer dependency
 * @ignore
 */
function minimumEngineVersion(): string {
	const range = peerDependencies.melonjs;
	return range.match(/\d+\.\d+\.\d+/)?.[0] ?? range;
}

/**
 * Loads compressed glTF models: geometry compressed with Draco
 * (`KHR_draco_mesh_compression`) or meshopt (`EXT_meshopt_compression`,
 * `KHR_meshopt_compression`), and KTX2 textures in Basis Universal
 * (`KHR_texture_basisu`), which also load on their own as `.ktx2` images.
 *
 * Registering it sets the glTF loader's decoders (see `GLTFUtils.setDecoder`).
 * Each decoder is WebAssembly, embedded in a chunk of its own and downloaded
 * the first time a model needs it: a game whose models use meshopt only never
 * downloads the others.
 * @example
 * import { GLTFCompressionPlugin } from "@melonjs/gltf-compression-plugin";
 * import { plugin } from "melonjs";
 *
 * plugin.register(GLTFCompressionPlugin);
 * // then preload compressed models as any other
 * @category Plugins
 * @document ../README.md
 */
export class GLTFCompressionPlugin extends melonjs.plugin.BasePlugin {
	/**
	 * @param [app] - the application (the decoders serve every application)
	 */
	constructor(app?: melonjs.Application) {
		super(app);
		this.version = minimumEngineVersion();
		// a melonJS older than the plugin has no decoders to set: leave
		// `plugin.register` to refuse it, with its version mismatch error
		const utils = (melonjs as Partial<typeof melonjs>).GLTFUtils;
		if (utils === undefined) {
			return;
		}
		utils.setDecoder("EXT_meshopt_compression", meshoptDecoder);
		utils.setDecoder("KHR_meshopt_compression", meshoptDecoder);
		utils.setDecoder("KHR_draco_mesh_compression", dracoDecoder);
		utils.setDecoder("KHR_texture_basisu", basisDecoder);
	}
}
