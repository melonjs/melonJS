/**
 * @typedef {object} Registration
 * @property {string} className - the plugin's class, a named export of its package
 * @property {string} [name] - the name it is registered under
 * @property {boolean} [withApp] - its constructor takes the Application
 * @property {boolean} [devOnly] - registered in development only
 */

/**
 * @typedef {object} PluginEntry
 * @property {string} id - what `add` takes
 * @property {string} pkg - its npm package
 * @property {string} about - what it does, in a few words
 * @property {boolean} [dev] - a development dependency
 * @property {Registration} [register] - how `add` registers it, when it can
 * @property {string} [usage] - what to write, when `add` cannot
 */

const README = "https://github.com/melonjs/melonJS/tree/master/packages";

/** @type {PluginEntry[]} */
export const PLUGINS = [
	{
		id: "inspector",
		pkg: "@melonjs/inspector-plugin",
		about: "look inside the running game: scene tree, properties, profiler",
		dev: true,
		register: {
			className: "InspectorPlugin",
			name: "inspector",
			devOnly: true,
		},
	},
	{
		id: "debug",
		pkg: "@melonjs/debug-plugin",
		about: "a panel with the frame rate, hitboxes and velocities",
		dev: true,
		register: {
			className: "DebugPanelPlugin",
			name: "debugPanel",
			devOnly: true,
		},
	},
	{
		id: "gamepad",
		pkg: "@melonjs/gamepad-plugin",
		about: "on-screen touch controls, reported as a gamepad",
		usage: `import { GamepadPlugin } from "@melonjs/gamepad-plugin";

// after app.init(): a stick and two buttons, shown on touch screens
plugin.register(GamepadPlugin, "gamepad", {
	buttons: [{ label: "A" }, { label: "B" }],
});`,
	},
	{
		id: "tiled-inflate",
		pkg: "@melonjs/tiled-inflate-plugin",
		about: "Tiled maps saved with compressed layers (gzip, zlib, zstd)",
		register: { className: "TiledInflatePlugin" },
	},
	{
		id: "spine",
		pkg: "@melonjs/spine-plugin",
		about: "Spine skeletal animation",
		register: { className: "SpinePlugin", name: "SpinePlugin", withApp: true },
		usage: `// its assets, in the manifest, with the "spine" type
{ name: "hero.json", type: "spine", src: "data/spine/hero.json" },
{ name: "hero.atlas", type: "spine", src: "data/spine/hero.atlas" },

// once loaded
import Spine from "@melonjs/spine-plugin";
const hero = new Spine(100, 100, { atlasFile: "hero.atlas", jsonFile: "hero.json" });
hero.setAnimation(0, "idle", true);
app.world.addChild(hero);`,
	},
	{
		id: "gltf-compression",
		pkg: "@melonjs/gltf-compression-plugin",
		about: "compressed glTF models: Draco, meshopt and KTX2 textures",
		register: { className: "GLTFCompressionPlugin" },
	},
	{
		id: "pathfinding",
		pkg: "@melonjs/pathfinding-plugin",
		about: "A* paths on a grid, from a Tiled layer",
		usage: `import { Grid } from "@melonjs/pathfinding-plugin";

// one cell per tile of the "walls" layer: a tile is solid
const walls = app.world.getChildByName("walls")[0];
const grid = Grid.fromTileLayer(walls);
const { path, found } = grid.findPath(enemy.pos, player.pos);`,
	},
	{
		id: "matter",
		pkg: "@melonjs/matter-adapter",
		about: "physics by Matter.js, in place of the built-in one",
		usage: `import { MatterAdapter } from "@melonjs/matter-adapter";

const app = new Application(800, 600, {
	parent: "screen",
	physic: await MatterAdapter.create({ gravity: { x: 0, y: 5 } }),
});`,
	},
	{
		id: "planck",
		pkg: "@melonjs/planck-adapter",
		about: "physics by Planck.js (Box2D), in place of the built-in one",
		usage: `import { PlanckAdapter } from "@melonjs/planck-adapter";

const app = new Application(800, 600, {
	parent: "screen",
	physic: await PlanckAdapter.create({ gravity: { x: 0, y: 320 } }),
});`,
	},
	{
		id: "rapier2d",
		pkg: "@melonjs/rapier2d-adapter",
		about: "physics by Rapier 2D, in place of the built-in one",
		usage: `import { RapierAdapter } from "@melonjs/rapier2d-adapter";

const app = new Application(800, 600, {
	parent: "screen",
	physic: await RapierAdapter.create({ gravity: { x: 0, y: 320 } }),
});`,
	},
	{
		id: "rapier3d",
		pkg: "@melonjs/rapier3d-adapter",
		about: "3D physics by Rapier, for a Camera3d game",
		usage: `import { Rapier3dAdapter } from "@melonjs/rapier3d-adapter";

const app = new Application(800, 600, {
	parent: "screen",
	cameraClass: Camera3d,
	physic: await Rapier3dAdapter.create(),
});`,
	},
	{
		id: "capacitor",
		pkg: "@melonjs/capacitor-plugin",
		about: "a Capacitor app: pause in the background, the back button",
		usage: `import { CapacitorPlugin } from "@melonjs/capacitor-plugin";

// after app.init()
plugin.register(CapacitorPlugin, "capacitor", { pauseAudio: true });`,
	},
];

/**
 * Where a plugin's guide is.
 * @param {PluginEntry} entry - the plugin
 * @returns {string}
 */
export function guideOf(entry) {
	return `${README}/${entry.pkg.replace("@melonjs/", "")}#readme`;
}

/**
 * A plugin, by what `add` takes: its id, or its package's name.
 * @param {string} id - its id or package
 * @returns {PluginEntry | undefined}
 */
export function findPlugin(id) {
	const wanted = id.toLowerCase().replace(/^@melonjs\//, "");
	return PLUGINS.find(
		(entry) => entry.id === wanted || entry.pkg === `@melonjs/${wanted}`,
	);
}
