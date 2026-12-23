import {
	type Application,
	audio,
	Camera2d,
	Camera3d,
	Container,
	Light3d,
	pool,
	type Renderable,
	state,
	timer,
	version,
} from "melonjs";
import type {
	ActionList,
	ActionOrigin,
	ActionOutcome,
} from "../actions/actionList.ts";
import type { AssetCatalog } from "../assets/assetCatalog.ts";
import type { EventLog, LoggedEvent } from "../events/eventLog.ts";
import type { Axis } from "../geometry/orientation.ts";
import { countScene, type OverlayName } from "../geometry/sceneOverlays.ts";
import { screenBoundsOf } from "../geometry/screenBounds.ts";
import { currentLevel, formatOf } from "../levels/currentLevel.ts";
import type { CostRow } from "../perf/costRecorder.ts";
import { type FrameSample, heapBytes } from "../perf/frameMeter.ts";
import {
	type MonitorReport,
	PerformanceMonitor,
} from "../perf/performanceMonitor.ts";
import { animationsOf, playingOf } from "../properties/animations.ts";
import { readValue } from "../properties/rows.ts";
import { effectsOf } from "../properties/shaders.ts";
import {
	classOf,
	detailOf,
	kindOf,
	nameOf,
	parentOf,
} from "../scene/nodeKind.ts";
import { stageCameras } from "../scene/sceneTree.ts";
import type { Selection } from "../scene/selection.ts";
import type { InspectorGroup } from "../types.ts";
import { formatValue, thousandths } from "../util/format.ts";
import { pauseGame } from "../util/gamePause.ts";
import { asText, read } from "../util/read.ts";
import { framePicture } from "./framePicture.ts";
import {
	type QuerySetOutcome,
	type QueryValue,
	readPath,
	writePath,
} from "./paths.ts";
import {
	bodyOf,
	boundsOverlap,
	castRay,
	masksOf,
	overlapping,
	type QueryBodyMasks,
	whyNotColliding,
} from "./physicsProbe.ts";

/**
 * A rectangle on the game's screen, in renderer pixels from its top left
 * corner, in whole pixels: the units of {@link InspectorQuery.at} and of a
 * click on the game.
 * @category Inspector
 */
export interface QueryRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * A node of the scene as a query names it: enough to tell it from its
 * neighbours, to ask for it again, and to find it on the screen.
 * @category Inspector
 */
export interface QueryNode {
	/** what to ask for it by: the same for as long as the node lives, on this page */
	id: string;
	/** its name, or an empty string when it has none */
	name: string;
	/** its class */
	class: string;
	/** what tells it from others of its class: a Tiled class, what it collides as, an id */
	detail: string;
	/** the family it belongs to: `"2d"`, `"3d"`, `"ui"`, `"light"` or `"node"` for a container or a camera */
	kind: string;
	/** how many children it has; 0 for what is not a container */
	children: number;
	/** whether a camera draws it now */
	drawn: boolean;
	/**
	 * Why a camera does not draw it, when `drawn` is false: `"transparent"`,
	 * its opacity is 0; `"layer"`, its visibility layer is off; `"off
	 * camera"`, it is out of every camera's sight; `"parent"`, a container
	 * it is in is not drawn, for one of those reasons. `null` when it is
	 * drawn, and for a camera, which is no part of what is drawn.
	 */
	notDrawn: NotDrawn | null;
	/**
	 * Where its bounds are on the screen, through the game's main camera,
	 * whole: not cut to the screen, so one half off it keeps its size, and
	 * one off it altogether lies outside `overview().screen`. In 3D, a box
	 * the camera stands in or beside (a floor, a wall, water) is cut where
	 * the camera starts to draw, and only the part in front is measured: it
	 * can reach far past the screen's edges.
	 * `null` for what has no place there: a camera, a container of nothing,
	 * or, in 3D, a box wholly behind the camera.
	 */
	screen: QueryRect | null;
}

/**
 * Why a node is not drawn: see {@link QueryNode.notDrawn}.
 * @category Inspector
 */
export type NotDrawn = "transparent" | "layer" | "off camera" | "parent";

/**
 * A node with the nodes inside it, as {@link InspectorQuery.tree} gives it.
 * @category Inspector
 */
export interface QueryTree extends QueryNode {
	/** its children, down to the depth asked for; left out past it */
	nodes?: QueryTree[];
}

/**
 * One value of a node: what the Inspector dock shows on a row.
 * @category Inspector
 */
export interface QueryRow {
	label: string;
	/** the value as the dock writes it */
	value: string;
	/** the value itself, when it is a number, a string or a boolean */
	raw?: number | string | boolean;
}

/**
 * What is known of one node: {@link InspectorQuery.inspect}.
 * @category Inspector
 */
export interface QueryReport {
	node: QueryNode;
	/** the node it is in, or `null` for the world and for a camera */
	parent: QueryNode | null;
	/** the sections of the Inspector dock, in its order, with their rows */
	sections: { title: string; rows: QueryRow[] }[];
	/** a sprite's animations, and the one it plays; left out when it has none */
	animations?: {
		playing: string | null;
		frame: number;
		list: { name: string; frames: number }[];
	};
	/** its shader effects, in the order they are applied; left out when it has none */
	effects?: {
		name: string;
		status: string;
		uniforms: Record<string, string>;
		textures: Record<string, string>;
		sources: { glsl?: string; wgsl?: string };
	}[];
}

/**
 * How the game runs: {@link InspectorQuery.performance}.
 * @category Inspector
 */
export interface QueryPerformance {
	/** frames drawn in the last second */
	fps: number;
	/** how long the last update took, in milliseconds */
	updateMs: number;
	/** how long the last draw took, in milliseconds; 0 before one was measured */
	drawMs: number;
	/** draw calls of the last frame, or `null` where they are not counted (inspector closed, Canvas, WebGPU) */
	drawCalls: number | null;
	/** triangles of the last frame, or `null` where they are not counted */
	triangles: number | null;
	/** renderables in the world */
	objects: number;
	/** how many of them a camera shows */
	drawn: number;
	/** the page's heap in bytes, or `null` where the browser does not tell (it does in Chromium ones) */
	heapBytes: number | null;
	/** about what the loaded assets take, in bytes: an estimate */
	assetBytes: number;
	/** objects waiting in the engine's pools */
	pooled: number;
	/** whether what each class costs is being recorded: `inspector.recordCosts(true)` */
	recordingCosts: boolean;
	/** what each class cost a frame, the dearest first; empty unless recording */
	costs: CostRow[];
}

/**
 * A node's values frame after frame: {@link InspectorQuery.trace}.
 * @category Inspector
 */
export interface QueryTrace {
	/** the paths read, in the order of each frame's values */
	paths: string[];
	/** frame 0, as the call found the game, then one row per frame run */
	frames: { frame: number; values: QueryValue[] }[];
	/** how many frames ran: fewer than asked when the game began loading */
	ran: number;
}

/**
 * What a body touches and may collide with: {@link InspectorQuery.collisions}.
 * @category Inspector
 */
export interface QueryCollisions {
	node: QueryNode;
	/** what it collides as, and with what */
	body: QueryBodyMasks;
	/** the bodies whose boxes overlap it now, and whether it may collide with each */
	touching: { node: QueryNode; canCollide: boolean }[];
}

/**
 * Whether two bodies may collide: {@link InspectorQuery.collides}.
 * @category Inspector
 */
export interface QueryCollides {
	/** whether their masks let them collide */
	canCollide: boolean;
	/** what stops them, in words; `null` when nothing does */
	why: string | null;
	/** whether their bounds overlap now */
	overlapping: boolean;
	/** what each collides as, and with what, the first one first */
	bodies: [QueryBodyMasks, QueryBodyMasks];
}

/**
 * What a ray met: {@link InspectorQuery.ray}.
 * @category Inspector
 */
export interface QueryRay {
	/** what it met first, or `null` for nothing */
	hit: QueryNode | null;
	/** whether what it met first is where it was cast to */
	reaches: boolean;
	/** where it met it, in world units; `null` for nothing */
	point: { x: number; y: number; z?: number } | null;
	/** how far along the ray: 0 at the middle of where it was cast from, 1 at the middle of where it goes */
	fraction: number | null;
}

/**
 * The inspector's view after a move: {@link InspectorQuery.view}.
 * @category Inspector
 */
export interface QueryView {
	/** how far in it is, as the toolbar writes it: `"240 away"`, `"150%"` */
	readout: string;
	/** where it stands, in world units: in 3D, the camera's eye; in 2D, the middle of what it shows */
	at: { x: number; y: number; z?: number };
	/**
	 * which way it looks, in 3D, of length 1: `y` grows downward, as on the
	 * screen, so `{ x: 0, y: 1, z: 0 }` looks straight down; `null` in 2D
	 */
	looking: { x: number; y: number; z: number } | null;
}

/** a move of the inspector's view, as the plugin carries it out */
export interface ViewMove {
	/** bring this renderable to the middle of the view */
	target?: Renderable | undefined;
	/** look along this world axis (3D) */
	axis?: Axis | undefined;
	/** from its positive end, or its negative one */
	positive?: boolean | undefined;
	/** notches closer, negative for further */
	closer?: number | undefined;
	/** back to the view the game had */
	reset?: boolean | undefined;
}

/** what the query reads from: given by the plugin, which owns each */
export interface QuerySources {
	app: Application;
	groups: InspectorGroup[];
	selection: Selection;
	events: EventLog;
	assets: AssetCatalog;
	/** what each class costs, while that is recorded */
	costs: () => { recording: boolean; rows: CostRow[] };
	/** start recording what each class costs, or stop */
	recordCosts: (record: boolean) => void;
	/** count the draw calls of each frame for a monitoring, or stop */
	countDraws: (count: boolean) => void;
	/** the last frame measured */
	frame: () => FrameSample;
	/** the renderables under a point of the game's screen, front to back */
	pick: (x: number, y: number) => Renderable[];
	/** whether the inspector is open */
	isOpen: () => boolean;
	/** the actions the game added */
	actions: ActionList;
	/** called once an action ran: what it changed is to be drawn and read */
	onActionRan: () => void;
	/** run the paused game for some frames: whether they ran */
	step: (frames: number) => boolean;
	/** open the inspector: the game paused, its camera the inspector's */
	open: () => void;
	/** close the inspector: the game's camera given back, the game running again unless it was paused */
	close: () => void;
	/** move the inspector's view, the inspector open: how far in it is now */
	moveView: (move: ViewMove) => QueryView;
	/** show or hide overlays: which are shown now */
	overlays: (
		show: Partial<Record<OverlayName, boolean>>,
	) => Record<OverlayName, boolean>;
}

/** the axes `view()` looks along, by the end it looks from */
const ALONG: Record<string, [Axis, boolean]> = {
	x: ["x", true],
	"-x": ["x", false],
	y: ["y", true],
	"-y": ["y", false],
	z: ["z", true],
	"-z": ["z", false],
};

/** how many nodes a tree or a search gives at most, unless asked otherwise */
const MOST = 500;

// a row of costs as it is sent: a thousandth of a millisecond is plenty
const shortRow = (row: CostRow): CostRow => ({
	...row,
	update: thousandths(row.update),
	draw: thousandths(row.draw),
});

const isContainer = (target: Renderable): target is Container =>
	target instanceof Container;

/**
 * The inspector as data: what its docks show, as plain objects that can be
 * logged, sent or read by a program. It is what a coding assistant, a test
 * or a script uses to look inside a running game, where a person would open
 * the inspector and look.
 *
 * Everything it returns is plain JSON: numbers, strings, booleans, lists and
 * records of those. It reads the game and changes nothing in it, but for the
 * calls that say so: `select` moves the inspector's own selection, `view`,
 * `overlays` and `closeInspector` open, move and close the inspector's view
 * (which pauses the game while it is open), `runAction` runs what the game
 * itself added as an action, `step` and `trace` run the game for some
 * frames, and `set` changes one value. It works whether the inspector is
 * open or closed.
 * @example
 * const inspector = plugin.cache.inspector;
 * inspector.query.overview();                  // what is running
 * inspector.query.find({ class: "Enemy" });    // the nodes of a class
 * inspector.query.inspect(id);                 // everything about one
 * @category Inspector
 */
export class InspectorQuery {
	private readonly sources: QuerySources;
	/** the id given to each node named so far, kept as long as the node is */
	private readonly given = new WeakMap<object, string>();
	private nextId = 1;
	private readonly monitoring: PerformanceMonitor;
	/** whether the monitoring under way turned the recording of costs on */
	private monitoringCosts = false;

	/** whether the last frame drawn was the loading screen's */
	private unseen: boolean;

	/** @param sources - what to read from */
	constructor(sources: QuerySources) {
		this.sources = sources;
		this.unseen = state.isCurrent(state.LOADING);
		this.monitoring = new PerformanceMonitor(() => ({
			heapBytes: heapBytes() ?? null,
			assetBytes: sources.assets.memory().total,
			objects: countScene(sources.app.world).objects,
			pooled: pool.getInstanceCount(),
		}));
	}

	/**
	 * A frame the game drew: what a monitoring is made of. Called by the
	 * plugin, which measures each frame.
	 * @param frame - the frame, as measured
	 * @ignore
	 */
	frame(frame: FrameSample): void {
		this.unseen = state.isCurrent(state.LOADING);
		this.monitoring.frame(frame);
	}

	/**
	 * Stop a monitoring under way, without a report: when the plugin goes.
	 * @ignore
	 */
	destroy(): void {
		this.sources.countDraws(false);
		if (this.monitoringCosts) {
			this.sources.recordCosts(false);
			this.monitoringCosts = false;
		}
		this.monitoring.cancel();
	}

	/**
	 * What is running: the engine, the renderer, what the sounds play
	 * through (`"webaudio"`, `"html5"` or `"none"`), the camera, the level,
	 * how much is in the scene and how fast it goes. The place to start.
	 * @returns the overview
	 */
	overview(): {
		engine: string;
		renderer: string;
		audio: "webaudio" | "html5" | "none";
		camera: "2d" | "3d";
		screen: { width: number; height: number };
		paused: boolean;
		loading: boolean;
		inspectorOpen: boolean;
		level: { name: string; format: string } | null;
		cameras: QueryNode[];
		selection: QueryNode | null;
		performance: QueryPerformance;
	} {
		const { app, selection } = this.sources;
		const level = currentLevel();
		const levelName = asText(read(level, "name"));
		const selected = selection.target;
		return {
			engine: version,
			renderer: classOf(app.renderer as unknown as Renderable),
			audio: audio.getBackend(),
			camera: app.viewport instanceof Camera3d ? "3d" : "2d",
			screen: { width: app.renderer.width, height: app.renderer.height },
			paused: state.isPaused(),
			loading: this.isLoading(),
			inspectorOpen: this.sources.isOpen(),
			level:
				level === undefined || levelName === undefined
					? null
					: { name: levelName, format: formatOf(level) ?? "unknown" },
			cameras: stageCameras().map((camera) => this.node(camera)),
			selection: selected === null ? null : this.node(selected),
			performance: this.performance(),
		};
	}

	// Whether the loading screen is up, or was in the last frame drawn: until
	// the game has a frame of its own, nothing in it was updated, nor found in
	// a camera's sight. A paused game may have none coming.
	private isLoading(): boolean {
		if (state.isCurrent(state.LOADING)) {
			this.unseen = true;
			return true;
		}
		return this.unseen && !state.isPaused();
	}

	/**
	 * The scene as a tree, from the world down. Children come in the order
	 * their container keeps them, which for a world sorted on depth is the
	 * one drawn on top first.
	 * @param [options] - how much of it
	 * @param [options.depth] - how many levels of children to give (3)
	 * @param [options.from] - the id of the node to start from, instead of the world
	 * @param [options.limit] - how many nodes to give at most (500)
	 * @returns the tree, or `null` when `from` names no node of the scene
	 */
	tree(
		options: { depth?: number; from?: string; limit?: number } = {},
	): QueryTree | null {
		const root =
			options.from === undefined
				? this.sources.app.world
				: this.resolve(options.from);
		if (root === null) {
			return null;
		}
		let left = options.limit ?? MOST;
		const build = (target: Renderable, depth: number): QueryTree => {
			const tree: QueryTree = this.node(target);
			left--;
			if (isContainer(target) && depth > 0) {
				tree.nodes = [];
				for (const child of target.getChildren()) {
					if (left <= 0) {
						break;
					}
					tree.nodes.push(build(child, depth - 1));
				}
			}
			return tree;
		};
		return build(root, options.depth ?? 3);
	}

	/**
	 * The nodes of the scene that match, wherever they are in it.
	 * @param [match] - what to look for; every part given must match
	 * @param [match.name] - a part of the node's name, in any case
	 * @param [match.class] - the node's class, or a part of it, in any case
	 * @param [match.text] - a part of its name, class or detail, in any case
	 * @param [match.limit] - how many to give at most (500)
	 * @returns the nodes, in the order of the tree
	 */
	find(
		match: {
			name?: string;
			class?: string;
			text?: string;
			limit?: number;
		} = {},
	): QueryNode[] {
		const wanted = (part: string | undefined): string | undefined =>
			part === undefined ? undefined : part.toLowerCase();
		const name = wanted(match.name);
		const type = wanted(match.class);
		const text = wanted(match.text);
		const limit = match.limit ?? MOST;
		const found: QueryNode[] = [];
		const visit = (target: Renderable): void => {
			if (found.length >= limit) {
				return;
			}
			const node = this.node(target);
			if (
				(name === undefined || node.name.toLowerCase().includes(name)) &&
				(type === undefined || node.class.toLowerCase().includes(type)) &&
				(text === undefined ||
					`${node.name} ${node.class} ${node.detail}`
						.toLowerCase()
						.includes(text))
			) {
				found.push(node);
			}
			if (isContainer(target)) {
				for (const child of target.getChildren()) {
					visit(child);
				}
			}
		};
		for (const child of this.sources.app.world.getChildren()) {
			visit(child);
		}
		return found;
	}

	/**
	 * Everything the inspector shows of one node: each section of the
	 * Inspector dock with its rows, a sprite's animations, shader effects
	 * with their uniforms and their source.
	 * @param [id] - the node's id; the inspector's selection when left out
	 * @returns the report, or `null` when there is no such node
	 */
	inspect(id?: string): QueryReport | null {
		const target =
			id === undefined ? this.sources.selection.target : this.resolve(id);
		if (target === null) {
			return null;
		}
		const sections: QueryReport["sections"] = [];
		for (const group of this.sources.groups) {
			let properties: ReturnType<InspectorGroup["properties"]>;
			try {
				properties = group.properties(target);
			} catch {
				continue;
			}
			const rows: QueryRow[] = [];
			for (const property of properties) {
				const value = readValue(property, target);
				if (value === undefined) {
					continue;
				}
				const row: QueryRow = {
					label: property.label,
					value: formatValue(value),
				};
				if (
					typeof value === "number" ||
					typeof value === "string" ||
					typeof value === "boolean"
				) {
					row.raw = value;
				}
				rows.push(row);
			}
			if (rows.length > 0) {
				sections.push({ title: group.title, rows });
			}
		}
		const parent = parentOf(target);
		const report: QueryReport = {
			node: this.node(target),
			parent: parent === undefined ? null : this.node(parent),
			sections,
		};
		const animations = animationsOf(target);
		if (animations.length > 0) {
			const playing = playingOf(target);
			report.animations = {
				playing: playing?.name ?? null,
				frame: playing?.index ?? 0,
				list: animations.map((animation) => ({
					name: animation.name,
					frames: animation.frames.length,
				})),
			};
		}
		const effects = effectsOf(target);
		if (effects.length > 0) {
			report.effects = effects.map((effect) => ({
				name: effect.name,
				status: effect.status,
				uniforms: Object.fromEntries(
					effect.uniforms.map(([name, value]) => [name, formatValue(value)]),
				),
				textures: Object.fromEntries(effect.textures),
				sources: { ...effect.sources },
			}));
		}
		return report;
	}

	/**
	 * What is under a point of the game's screen, the one on top first:
	 * what a click there would select.
	 * @param x - x on the game's screen, in renderer pixels
	 * @param y - y on the game's screen, in renderer pixels
	 * @returns the nodes under the point, front to back
	 */
	at(x: number, y: number): QueryNode[] {
		return this.sources.pick(x, y).map((target) => this.node(target));
	}

	/**
	 * Select a node in the inspector, as a click on it does: it is outlined
	 * over the game and shown in the Inspector dock, for the person looking.
	 * @param id - the node's id, or `null` to select nothing
	 * @returns whether there is such a node
	 */
	select(id: string | null): boolean {
		const target = id === null ? null : this.resolve(id);
		if (id !== null && target === null) {
			return false;
		}
		this.sources.selection.set(target);
		return true;
	}

	/**
	 * The actions of the Actions tab: those the game added with
	 * `inspector.addAction()`, and those someone wrote in the tab itself.
	 * @returns each action's label, the heading it is under (an empty
	 * string for none), and where it comes from: `"code"` for one the game
	 * registered, `"user"` for one written in the tab
	 */
	actions(): { label: string; group: string; origin: ActionOrigin }[] {
		return this.sources.actions.entries.map((action) => ({
			label: action.label,
			group: action.group,
			origin: action.origin,
		}));
	}

	/**
	 * Run one of the actions, as a click on its button does. It changes the
	 * game: it runs the code the game registered under that label, or that
	 * someone wrote under it in the Actions tab, and nothing else. There is
	 * no call that makes an action from text.
	 * @param label - the action's label, as {@link InspectorQuery.actions} gives it
	 * @returns whether it ran, and the error it threw when it did not; also
	 * for a label that names no action
	 */
	async runAction(label: string): Promise<ActionOutcome> {
		const outcome = await this.sources.actions.run(label);
		this.sources.onActionRan();
		return outcome;
	}

	/**
	 * Run the paused game for whole frames, and leave it paused: each frame
	 * updated and drawn as a frame of the running game is, one logic step
	 * long, so that the same calls give the same game on every run. Not a
	 * reading: it changes the game, by letting it run. It returns once the
	 * frames are done, and the next call reads the game as they left it.
	 * `step(0, { pause: true })` pauses the game and runs no frame: what to
	 * do before holding keys down for the frames to come, so that no frame
	 * of the running game takes the press first.
	 * @param [frames] - how many frames to run (1)
	 * @param [options] - what to do about a game that runs
	 * @param [options.pause] - pause a running game first, rather than
	 * refuse (false)
	 * @param [options.resume] - run the game again once the frames are done
	 * (false: it stays paused)
	 * @returns true once the frames have run; false, and nothing run, when
	 * the game is not paused (and `pause` was not asked for), is loading,
	 * or `frames` is less than 1 (the game is still paused when `pause` was
	 * asked for)
	 * @example
	 * $inspector.step(1, { pause: true });   // stop the game, one frame on
	 * $inspector.step(30);                   // thirty more
	 * $inspector.inspect(id);                // as they left it
	 */
	step(
		frames = 1,
		options: { pause?: boolean; resume?: boolean } = {},
	): boolean {
		if (options.pause === true) {
			pauseGame();
		}
		const ran = this.sources.step(frames);
		if (ran && options.resume === true && state.isPaused()) {
			state.resume();
		}
		return ran;
	}

	/**
	 * The engine's events, as they were published since the plugin was
	 * registered: the latest last.
	 * @param [options] - which of them
	 * @param [options.filter] - a part of an event's name or values, in any case
	 * @param [options.limit] - how many to give at most, the latest (50)
	 * @returns the events
	 */
	events(options: { filter?: string; limit?: number } = {}): LoggedEvent[] {
		const wanted = options.filter?.toLowerCase();
		const entries =
			wanted === undefined
				? this.sources.events.entries
				: this.sources.events.entries.filter((entry) =>
						`${entry.name} ${entry.detail}`.toLowerCase().includes(wanted),
					);
		return entries.slice(-(options.limit ?? 50)).map((entry) => ({ ...entry }));
	}

	/**
	 * What the game has loaded, by kind, with about what each takes in
	 * memory.
	 * @returns the assets, and what they take in all
	 */
	assets(): {
		bytes: number;
		kinds: { type: string; count: number; bytes: number }[];
		list: {
			type: string;
			name: string;
			source: string | null;
			bytes: number | null;
			detail: string;
		}[];
	} {
		const { assets } = this.sources;
		const list = assets.list().map((entry) => {
			const info = assets.info(entry);
			return {
				type: entry.type,
				name: entry.name,
				source: entry.src ?? null,
				bytes: info.bytes ?? null,
				detail: info.detail,
			};
		});
		const memory = assets.memory();
		return {
			bytes: memory.total,
			kinds: memory.kinds.map((kind) => ({
				type: kind.type,
				count: list.filter((entry) => entry.type === kind.type).length,
				bytes: kind.bytes,
			})),
			list,
		};
	}

	/**
	 * How the game runs now: frame rate, the time of an update and of a
	 * draw, what is in the scene, memory, and what each class costs while
	 * that is being recorded.
	 * @returns the figures
	 */
	performance(): QueryPerformance {
		const { app, assets } = this.sources;
		const frame = this.sources.frame();
		const costs = this.sources.costs();
		return {
			fps: timer.fps,
			updateMs: app.lastUpdateDelta,
			drawMs: frame.drawTime,
			drawCalls: frame.drawn?.calls ?? null,
			triangles: frame.drawn?.triangles ?? null,
			...countScene(app.world),
			heapBytes: heapBytes() ?? null,
			assetBytes: assets.memory().total,
			pooled: pool.getInstanceCount(),
			recordingCosts: costs.recording,
			costs: costs.rows.map(shortRow),
		};
	}

	/**
	 * Follow how the game runs for a while, and say what was measured: every
	 * frame's update and draw time, with the slow ones counted, and memory
	 * as it moved. Where `performance()` is one reading, this is a stretch of
	 * time, for a figure that can be compared with the next run's.
	 *
	 * The game has to be running: a paused game draws no frame of its own,
	 * and the report then counts none.
	 * @param [options] - how to monitor
	 * @param [options.seconds] - for how long (5)
	 * @param [options.interval] - the time between two readings of memory, in milliseconds (250)
	 * @param [options.costs] - also record what each class costs over that time, which slows the game a little (false)
	 * @returns the report, once the time is up
	 * @example
	 * const run = await inspector.query.monitor({ seconds: 10 });
	 * run.fps;                    // frames a second over the ten
	 * run.frameMs.p95;            // 95 frames in 100 took less than this
	 * run.slowFrames;             // how many missed a sixtieth of a second
	 * run.heap?.growthPerSecond;  // bytes: climbing all along is a leak
	 */
	async monitor(
		options: { seconds?: number; interval?: number; costs?: boolean } = {},
	): Promise<MonitorReport & { costs: CostRow[] }> {
		this.startMonitoring(options);
		await new Promise<void>((resolve) => {
			setTimeout(resolve, Math.max(options.seconds ?? 5, 0) * 1000);
		});
		return this.stopMonitoring();
	}

	/**
	 * Start following how the game runs, until `stopMonitoring()`: for a
	 * stretch that ends on something happening rather than on a clock, as a
	 * script playing a level through. One under way is started again.
	 * @param [options] - how to monitor
	 * @param [options.interval] - the time between two readings of memory, in milliseconds (250)
	 * @param [options.costs] - also record what each class costs, which slows the game a little (false)
	 */
	startMonitoring(options: { interval?: number; costs?: boolean } = {}): void {
		this.sources.countDraws(true);
		if (options.costs === true && !this.sources.costs().recording) {
			this.sources.recordCosts(true);
			this.monitoringCosts = true;
		}
		this.monitoring.start(options.interval);
	}

	/**
	 * Stop following how the game runs.
	 * @returns what was measured since `startMonitoring()`; a report of no
	 * frame when none was under way
	 */
	stopMonitoring(): MonitorReport & { costs: CostRow[] } {
		const costs = this.sources.costs();
		const rows = costs.recording ? costs.rows.map(shortRow) : [];
		this.sources.countDraws(false);
		if (this.monitoringCosts) {
			this.sources.recordCosts(false);
			this.monitoringCosts = false;
		}
		return { ...this.monitoring.stop(), costs: rows };
	}

	/**
	 * The game's frame as its renderer draws it, as a PNG: its own pixels, at
	 * the renderer's size, without the inspector's overlays. A frame is
	 * drawn for it, and read in the task that drew it: what a measurement of
	 * colours is taken from, rather than the canvas as the page shows it,
	 * larger or smaller and smoothed.
	 * @returns the PNG, in base64
	 */
	async picture(): Promise<string> {
		return framePicture(this.sources.app);
	}

	/**
	 * Follow values of a node frame after frame: the paused game is run for
	 * some frames, as `step` runs it, and each value is read after each one.
	 * A running game is paused first, and stays paused. Not a reading: it
	 * runs the game.
	 * @param id - the node's id
	 * @param paths - what to read, as dotted paths on the node: `"pos.y"`,
	 * `"body.vel.y"`, `"alpha"`; at most 8
	 * @param [frames] - how many frames to run (60), at most 600
	 * @returns the values, frame 0 as the call found them; `null` when there
	 * is no such node
	 * @example
	 * // a jump, frame by frame
	 * $inspector.trace(player.id, ["pos.y", "body.vel.y"], 40);
	 */
	trace(id: string, paths: string[], frames = 60): QueryTrace | null {
		const target = this.resolve(id);
		if (target === null) {
			return null;
		}
		const read8 = paths.slice(0, 8);
		const count = Math.max(0, Math.min(600, Math.floor(frames)));
		const values = () => read8.map((path) => readPath(target, path));
		const trace: QueryTrace = {
			paths: read8,
			frames: [{ frame: 0, values: values() }],
			ran: 0,
		};
		if (count > 0) {
			pauseGame();
		}
		for (let frame = 1; frame <= count; frame++) {
			if (!this.sources.step(1)) {
				break;
			}
			trace.ran = frame;
			trace.frames.push({ frame, values: values() });
		}
		return trace;
	}

	/**
	 * What a node's physics body collides as and with what, and the bodies
	 * whose boxes overlap it now, by the physics' own region query: each
	 * with whether the two masks let them collide.
	 * @param id - the node's id
	 * @returns the collisions, or `null` when there is no such node, or it
	 * has no body
	 */
	collisions(id: string): QueryCollisions | null {
		const target = this.resolve(id);
		const body = target === null ? null : bodyOf(target);
		if (target === null || body === null) {
			return null;
		}
		return {
			node: this.node(target),
			body: masksOf(body),
			touching: overlapping(this.sources.app, target).map((other) => {
				const otherBody = bodyOf(other);
				return {
					node: this.node(other),
					canCollide:
						otherBody !== null && whyNotColliding(body, otherBody) === null,
				};
			}),
		};
	}

	/**
	 * Whether two nodes' bodies may collide, by the engine's rule (each
	 * one's mask holds a type of the other), what stops them when they may
	 * not, and whether their bounds overlap now.
	 * @param a - one node's id
	 * @param b - the other's
	 * @returns the answer, or `null` when either is no node or has no body
	 */
	collides(a: string, b: string): QueryCollides | null {
		const first = this.resolve(a);
		const second = this.resolve(b);
		const bodyA = first === null ? null : bodyOf(first);
		const bodyB = second === null ? null : bodyOf(second);
		if (first === null || second === null || bodyA === null || bodyB === null) {
			return null;
		}
		const why = whyNotColliding(bodyA, bodyB);
		return {
			canCollide: why === null,
			why,
			overlapping: boundsOverlap(this.sources.app, first, second),
			bodies: [masksOf(bodyA), masksOf(bodyB)],
		};
	}

	/**
	 * Cast a ray through the physics from the middle of one node to the
	 * middle of another, and say what it meets first: whether anything
	 * stands between them. The node it starts from is not met.
	 * @param from - the id of the node it starts from
	 * @param to - the id of the node it goes to
	 * @returns what it met, or `null` when either is no node, or the physics
	 * casts no rays
	 */
	ray(from: string, to: string): QueryRay | null {
		const start = this.resolve(from);
		const end = this.resolve(to);
		if (start === null || end === null) {
			return null;
		}
		const hit = castRay(this.sources.app, start, end);
		if (hit === null) {
			return null;
		}
		return {
			hit: hit.renderable === null ? null : this.node(hit.renderable),
			reaches: hit.renderable === end,
			point: hit.point,
			fraction: hit.fraction,
		};
	}

	/**
	 * Open the inspector's view, and move it: onto a node, along a world
	 * axis, closer or further. Opening it pauses the game and lends its
	 * camera to the inspector until `closeInspector()`, which gives both
	 * back; a screenshot then shows the view, with the overlays shown.
	 * @param [move] - how to move it; nothing, to open it as it is
	 * @param [move.node] - the id of a node to bring to the middle, whole
	 * @param [move.along] - look along a world axis, from its positive end
	 * (`"x"`, `"y"`, `"z"`) or its negative one (`"-x"`, `"-y"`, `"-z"`); 3D
	 * @param [move.closer] - notches closer, or further when negative
	 * @param [move.reset] - back to the view the game had, before the rest
	 * @returns how far in the view is, where it stands and which way it
	 * looks; `null` when `node` names no node
	 */
	view(
		move: {
			node?: string;
			along?: "x" | "-x" | "y" | "-y" | "z" | "-z";
			closer?: number;
			reset?: boolean;
		} = {},
	): QueryView | null {
		const target =
			move.node === undefined ? undefined : this.resolve(move.node);
		if (target === null) {
			return null;
		}
		const along = move.along === undefined ? undefined : ALONG[move.along];
		this.sources.open();
		return this.sources.moveView({
			target,
			axis: along?.[0],
			positive: along?.[1],
			closer: move.closer,
			reset: move.reset,
		});
	}

	/**
	 * Show or hide the overlays drawn over the game while the inspector is
	 * open: every bounding box, every body's collision shapes, an arrow on
	 * every moving body, the lights. What is not named stays as it is.
	 * @param show - which to show (`true`) or hide (`false`)
	 * @returns which are shown now
	 */
	overlays(
		show: Partial<Record<OverlayName, boolean>>,
	): Record<OverlayName, boolean> {
		return this.sources.overlays(show);
	}

	/**
	 * Close the inspector: the game's camera goes back to its own view, and
	 * the game runs again unless it was paused when the inspector opened.
	 * @returns whether it was open
	 */
	closeInspector(): boolean {
		const open = this.sources.isOpen();
		this.sources.close();
		return open;
	}

	/**
	 * Change one value of a node, as an assignment in the game's code does:
	 * a property it has already, by its dotted path, to a value of the kind
	 * it holds (a number, a string or a boolean). For trying a fix before
	 * writing it. It changes the game.
	 * @param id - the node's id
	 * @param path - the property, as a dotted path on the node: `"alpha"`,
	 * `"pos.x"`, `"shadowGroundY"`
	 * @param value - the new value
	 * @returns what became of it: whether it was changed, the value before
	 * and after, and why not when it was not
	 */
	set(id: string, path: string, value: unknown): QuerySetOutcome {
		const target = this.resolve(id);
		if (target === null) {
			return {
				set: false,
				before: null,
				after: null,
				error: `No node ${id} in the scene.`,
			};
		}
		const outcome = writePath(target, path, value);
		if (outcome.set) {
			this.sources.onActionRan();
		}
		return outcome;
	}

	/** whether a monitoring is under way */
	get isMonitoring(): boolean {
		return this.monitoring.isRunning;
	}

	// a node as a query names it
	private node(target: Renderable): QueryNode {
		const camera = target instanceof Camera2d;
		const notDrawn = camera ? null : this.notDrawnOf(target);
		return {
			id: this.idOf(target),
			name: nameOf(target),
			class: classOf(target),
			detail: detailOf(target),
			kind: kindOf(target).tone,
			children: isContainer(target) ? target.getChildren().length : 0,
			// a camera is no part of what is drawn
			drawn: !camera && notDrawn === null,
			notDrawn,
			screen: this.screenOf(target),
		};
	}

	// why a renderable is not drawn, its containers first: `null` when it is
	private notDrawnOf(target: Renderable): NotDrawn | null {
		const world = this.sources.app.world;
		for (
			let parent = parentOf(target);
			parent !== undefined && parent !== world;
			parent = parentOf(parent)
		) {
			if (this.ownReason(parent) !== null) {
				return "parent";
			}
		}
		return this.ownReason(target);
	}

	// why a renderable is not drawn by its own flags, its containers aside
	private ownReason(target: Renderable): NotDrawn | null {
		if (target.getOpacity() <= 0) {
			return "transparent";
		}
		if (target.visibilityLayer === 0) {
			return "layer";
		}
		// the world is what the cameras look at, not something in their sight,
		// and a 3D light shines from its own `position`, in view or not
		if (
			target !== this.sources.app.world &&
			!(target instanceof Light3d) &&
			read(target, "inViewport") !== true &&
			read(target, "isFloating") !== true
		) {
			return "off camera";
		}
		return null;
	}

	// a node's bounds on the screen, through the game's main camera, in
	// whole pixels that cover it
	private screenOf(target: Renderable): QueryRect | null {
		// a camera is what the screen is seen through, not a part of it
		if (target instanceof Camera2d) {
			return null;
		}
		const { app } = this.sources;
		const rect = screenBoundsOf(target, app.viewport, app.world);
		if (
			rect === null ||
			!Number.isFinite(rect.x + rect.y + rect.width + rect.height)
		) {
			return null;
		}
		const x = Math.floor(rect.x);
		const y = Math.floor(rect.y);
		return {
			x,
			y,
			width: Math.ceil(rect.x + rect.width) - x,
			height: Math.ceil(rect.y + rect.height) - y,
		};
	}

	// An id of the query's own, given to a node the first time it is named
	// and kept for as long as the node lives. Not the engine's `GUID`: the
	// world and the cameras have none, and nothing says two never share one.
	private idOf(target: Renderable): string {
		let id = this.given.get(target);
		if (id === undefined) {
			id = `n${String(this.nextId++)}`;
			this.given.set(target, id);
		}
		return id;
	}

	// the node an id names, in the world or among the cameras
	private resolve(id: string): Renderable | null {
		const world = this.sources.app.world;
		if (this.idOf(world) === id) {
			return world;
		}
		for (const camera of stageCameras()) {
			if (this.idOf(camera) === id) {
				return camera;
			}
		}
		let found: Renderable | null = null;
		const visit = (container: Container): void => {
			for (const child of container.getChildren()) {
				if (found !== null) {
					return;
				}
				if (this.idOf(child) === id) {
					found = child;
					return;
				}
				if (isContainer(child)) {
					visit(child);
				}
			}
		};
		visit(world);
		return found;
	}
}
