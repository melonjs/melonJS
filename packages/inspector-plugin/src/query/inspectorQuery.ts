import {
	type Application,
	Camera3d,
	Container,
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
import { countScene } from "../geometry/sceneOverlays.ts";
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
import { formatValue } from "../util/format.ts";
import { asText, read } from "../util/read.ts";

/**
 * A node of the scene as a query names it: enough to tell it from its
 * neighbours and to ask for it again.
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
}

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
}

/** how many nodes a tree or a search gives at most, unless asked otherwise */
const MOST = 500;

// a row of costs as it is sent: a thousandth of a millisecond is plenty
const shortRow = (row: CostRow): CostRow => ({
	...row,
	update: Math.round(row.update * 1000) / 1000,
	draw: Math.round(row.draw * 1000) / 1000,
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
 * records of those. It reads the game and changes nothing in it, but for
 * three calls: `select` moves the inspector's own selection, `runAction`
 * runs what the game itself added as an action, and `step` runs the game
 * for some frames. It works whether the inspector is open or closed.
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

	/** @param sources - what to read from */
	constructor(sources: QuerySources) {
		this.sources = sources;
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
		this.monitoring.frame(frame);
	}

	/**
	 * Stop a monitoring under way, without a report: when the plugin goes.
	 * @ignore
	 */
	destroy(): void {
		if (this.monitoringCosts) {
			this.sources.recordCosts(false);
			this.monitoringCosts = false;
		}
		this.monitoring.cancel();
	}

	/**
	 * What is running: the engine, the renderer, the camera, the level, how
	 * much is in the scene and how fast it goes. The place to start.
	 * @returns the overview
	 */
	overview(): {
		engine: string;
		renderer: string;
		camera: "2d" | "3d";
		screen: { width: number; height: number };
		paused: boolean;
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
			camera: app.viewport instanceof Camera3d ? "3d" : "2d",
			screen: { width: app.renderer.width, height: app.renderer.height },
			paused: state.isPaused(),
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
	 * reading: with `runAction`, one of the two calls that change the game,
	 * here by letting it run. It returns once the frames are done, and the
	 * next call reads the game as they left it.
	 * @param [frames] - how many frames to run (1)
	 * @param [options] - what to do about a game that runs
	 * @param [options.pause] - pause a running game first, rather than
	 * refuse (false)
	 * @param [options.resume] - run the game again once the frames are done
	 * (false: it stays paused)
	 * @returns true once the frames have run; false, and nothing run, when
	 * the game is not paused (and `pause` was not asked for), is loading,
	 * or `frames` is less than 1
	 * @example
	 * $inspector.step(1, { pause: true });   // stop the game, one frame on
	 * $inspector.step(30);                   // thirty more
	 * $inspector.inspect(id);                // as they left it
	 */
	step(
		frames = 1,
		options: { pause?: boolean; resume?: boolean } = {},
	): boolean {
		if (options.pause === true && !state.isPaused()) {
			state.pause();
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
		if (this.monitoringCosts) {
			this.sources.recordCosts(false);
			this.monitoringCosts = false;
		}
		return { ...this.monitoring.stop(), costs: rows };
	}

	/** whether a monitoring is under way */
	get isMonitoring(): boolean {
		return this.monitoring.isRunning;
	}

	// a node as a query names it
	private node(target: Renderable): QueryNode {
		return {
			id: this.idOf(target),
			name: nameOf(target),
			class: classOf(target),
			detail: detailOf(target),
			kind: kindOf(target).tone,
			children: isContainer(target) ? target.getChildren().length : 0,
			// a camera is no part of what is drawn, and has neither flag
			drawn:
				target.getOpacity() > 0 &&
				target.visibilityLayer !== 0 &&
				(read(target, "inViewport") === true ||
					read(target, "isFloating") === true),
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
