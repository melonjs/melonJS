import { plugin, registerTiledObjectClass } from "melonjs";
import {
	dependencies,
	homepage,
	name,
	peerDependencies,
	version,
} from "../package.json";
import AssetManager from "./AssetManager";
import Spine from "./Spine.js";

/**
 * additional import for TypeScript
 * @import { Application } from "melonjs";
 */

/**
 * a Spine 4.x plugin implementation for melonJS
 * @augments plugin.BasePlugin
 * @category Plugins
 * @document ../README.md
 */
export class SpinePlugin extends plugin.BasePlugin {
	/**
	 * @param {Application} [app] - the application instance this plugin
	 * belongs to (defaults to the active game instance). Pass it through
	 * `plugin.register(SpinePlugin, "SpinePlugin", app)` when running
	 * multiple applications.
	 */
	constructor(app) {
		// call the super constructor
		super(app);

		// minimum melonJS version expected to run this plugin
		this.version = peerDependencies["melonjs"];

		// hello world
		console.log(
			`${name} ${version} - spine runtime ${dependencies["@esotericsoftware/spine-core"]} | ${homepage}`,
		);

		// instantiate the asset manager
		this.assetManager = new AssetManager(this.app.renderer);

		// register Spine as a Tiled object class
		// (set the object class to "Spine" in Tiled)
		registerTiledObjectClass("Spine", Spine);
	}
}
