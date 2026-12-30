/**
 * Documentation entry point: the engine plus every official plugin.
 *
 * Typedoc is pointed at THIS file rather than at each package, and that is
 * deliberate. Given several entry points it namespaces every symbol by its
 * module, so `classes/Sprite.html` becomes `classes/melonjs_src.Sprite.html`
 * and every published link, wiki page and bookmark breaks. With one entry
 * point the layout stays flat, so the plugins join the site without moving
 * the engine's pages.
 *
 * One site rather than one per plugin, so that a single search index covers
 * engine and plugins together, `llms.txt` indexes the plugin pages with
 * everything else, and `{@link}` references from a plugin resolve to the
 * engine types they are about. The cost is that a plugin's README is a
 * linked page rather than its landing page; `@document` on each plugin class
 * is what carries it in.
 *
 * Plugin symbols are re-exported by name rather than with `export *`, because
 * both physics adapters export a `REQUIRED_MELONJS_VERSION` constant and a
 * flat namespace cannot hold two of them. Each plugin's own `@category
 * Plugins` tag is what groups them in the navigation.
 *
 * Not part of the published package: `files` ships `build/` only.
 */
export * from "../../src/index.ts";
// not exported by the engine: listed for the methods that the WebGL and WebGPU
// renderers have from it
export { default as GPURenderer } from "../../src/video/gpu/gpurenderer.ts";

export { CapacitorPlugin } from "../../../capacitor-plugin/src/index.ts";
export { DebugPanelPlugin } from "../../../debug-plugin/src/index.js";
export { GLTFCompressionPlugin } from "../../../gltf-compression-plugin/src/index.ts";
export {
	type ButtonOptions,
	type ControlArea,
	GamepadPlugin,
	type GamepadPluginOptions,
	type Placement,
	type StickKeys,
	type StickOptions,
	type StickTap,
	type VirtualButton,
	type VirtualStick,
} from "../../../gamepad-plugin/src/index.ts";
export {
	ActionList,
	type ActionOutcome,
	Bookmarks,
	FileWatcher,
	type FileWatcherOptions,
	type InspectorAction,
	type InspectorGroup,
	type InspectorPane,
	InspectorPlugin,
	type InspectorPluginOptions,
	InspectorQuery,
	type MonitorReport,
	type MonitorSample,
	type Spread,
	type NotDrawn,
	type QueryBodyMasks,
	type QueryCollides,
	type QueryCollisions,
	type QueryNode,
	type QueryPerformance,
	type QueryRay,
	type QueryRect,
	type QueryReport,
	type QueryRow,
	type QuerySetOutcome,
	type QueryTrace,
	type QueryTree,
	type QueryValue,
	type QueryView,
	type InspectorProperty,
	type RendererName,
	type OverlayName,
	registerClassNames,
	Selection,
	type SelectionListener,
	type Watch,
	WatchList,
	EventLog,
	type LoggedEvent,
	type UserAction,
	UserActions,
	type UserActionStorage,
} from "../../../inspector-plugin/src/index.ts";
export {
	MatterAdapter,
	type MatterAdapterOptions,
} from "../../../matter-adapter/src/index.ts";
export {
	type BodiesOptions,
	type CellRegion,
	type CellShape,
	type DiagonalMode,
	Grid,
	type GridSettings,
	type Heuristic,
	PathfindingPlugin,
	type PathfindingPluginOptions,
	type PathOptions,
	type PathResult,
	type TileLayerOptions,
} from "../../../pathfinding-plugin/src/index.ts";
export {
	PlanckAdapter,
	type PlanckAdapterOptions,
	type PlanckJointDefinition,
} from "../../../planck-adapter/src/index.ts";
export {
	RapierAdapter,
	type RapierAdapterOptions,
	type RapierJointDefinition,
} from "../../../rapier2d-adapter/src/index.ts";
export {
	type CenterOfMass,
	Rapier3dAdapter,
	type Rapier3dAdapterOptions,
	type Rapier3dJointDefinition,
	Vehicle,
	type VehicleDefinition,
	VehicleWheel,
	type VehicleWheelDefinition,
	type VehicleWheelSettings,
	type Vector3Like,
} from "../../../rapier3d-adapter/src/index.ts";
export { SpinePlugin } from "../../../spine-plugin/src/index.js";
export { TiledInflatePlugin } from "../../../tiled-inflate-plugin/src/index.js";
