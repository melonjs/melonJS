import {
	type Application,
	event,
	input,
	plugin,
	pool,
	type Renderable,
	state,
	timer,
	utils,
	version,
} from "melonjs";
import packageJson from "../package.json" with { type: "json" };
import { ActionList } from "./actions/actionList.ts";
import { AssetCatalog } from "./assets/assetCatalog.ts";
import { EventLog } from "./events/eventLog.ts";
import { CanvasSpace } from "./geometry/canvasSpace.ts";
import { countScene, type OverlayName } from "./geometry/sceneOverlays.ts";
import { KeyboardController, keyName } from "./input/keyboardController.ts";
import { PointerController } from "./input/pointerController.ts";
import type { PickContext } from "./levels/tileLayers.ts";
import { CostRecorder, type CostRow } from "./perf/costRecorder.ts";
import { FrameMeter, heapBytes } from "./perf/frameMeter.ts";
import { defaultGroups } from "./properties/sections.ts";
import { WatchList } from "./properties/watchList.ts";
import { InspectorQuery } from "./query/inspectorQuery.ts";
import { bookmarkStorage } from "./reload/bookmarkStore.ts";
import { ReloadWatch } from "./reload/reloadWatch.ts";
import { SessionKeeper } from "./reload/sessionKeeper.ts";
import { Bookmarks } from "./scene/bookmarks.ts";
import { ClickCycle } from "./scene/clickCycle.ts";
import { ConsoleHandle } from "./scene/consoleHandle.ts";
import { NodeBadges } from "./scene/nodeBadges.ts";
import { pickAll } from "./scene/picking.ts";
import { isInScene, stageCameras } from "./scene/sceneTree.ts";
import { Selection } from "./scene/selection.ts";
import { SelectionHistory } from "./scene/selectionHistory.ts";
import { Visibility } from "./scene/visibility.ts";
import type {
	InspectorGroup,
	InspectorPluginOptions,
	InspectorProperty,
} from "./types.ts";
import { StatusBar } from "./ui/bars/statusBar.ts";
import { Toolbar } from "./ui/bars/toolbar.ts";
import { ViewBar } from "./ui/bars/viewBar.ts";
import { ActionsPanel } from "./ui/docks/actionsPanel.ts";
import { AssetsDock } from "./ui/docks/assetsDock.ts";
import { InspectorDock } from "./ui/docks/inspectorDock.ts";
import { SceneDock } from "./ui/docks/sceneDock.ts";
import { AnimationPreview } from "./ui/docks/sections/animationPreview.ts";
import { ShaderSource } from "./ui/docks/sections/shaderSource.ts";
import { TabbedDock } from "./ui/docks/tabbedDock.ts";
import { BottomPanels } from "./ui/panels/bottomPanels.ts";
import { EventsPanel } from "./ui/panels/eventsPanel.ts";
import { ProfilerPanel } from "./ui/panels/profilerPanel.ts";
import { AxisGizmo } from "./ui/viewport/axisGizmo.ts";
import { OverlayPainter } from "./ui/viewport/overlayPainter.ts";
import { SelectionOverlay } from "./ui/viewport/selectionOverlay.ts";
import { Workspace } from "./ui/workspace.ts";
import { registerClassNames } from "./util/classNames.ts";
import { CameraHold } from "./view/cameraHold.ts";
import type { ViewControl } from "./view/viewControl.ts";

/** how often the docks read the scene again, in milliseconds */
const REFRESH_INTERVAL = 250;
/** the section a value watched from code is filed under */
const WATCHED = "Watched";
/** how much further a drag on the orientation gizmo turns the view */
const GIZMO_DRAG = 2;

/** the oldest melonJS the plugin works with: its peer dependency */
function minimumEngineVersion(): string {
	const range = packageJson.peerDependencies.melonjs;
	return range.match(/\d+\.\d+\.\d+/)?.[0] ?? range;
}

/**
 * A read-only editor view of a running game: the tree of everything in the
 * world, the properties of what is selected, and a view that can be moved
 * around the scene while the game is paused.
 *
 * The view is the inspector's to move while the game is paused. Run the game
 * from the toolbar and the camera and the keyboard are the game's again, the
 * docks still showing live values; pause it and the free view is back.
 *
 * Open it with its key (`I` by default) or {@link InspectorPlugin#open}.
 * A click on the game selects what is under the pointer, and a second click
 * on the same spot what is under that. In a 2D game a drag slides the view
 * and the wheel zooms it; under a `Camera3d` a drag orbits, a drag with the
 * right button (or Shift) slides, and the wheel goes closer or further.
 * Closing the inspector puts the camera back and resumes the game.
 *
 * It reads the game and changes nothing in it, but for what its owner asks
 * for: a node hidden from the Scene dock, the pointer given to or taken
 * from the game (the Pick toggle), and an action the game itself added
 * ({@link InspectorPlugin#addAction}).
 *
 * This class only wires the parts together; each does one thing and knows
 * nothing of the others: {@link Selection} holds what is selected, a
 * `CameraHold` takes the camera and gives it back, a `PointerController` and
 * a `KeyboardController` read the canvas and the keys, `pickAll` finds what
 * is under a point, a `SessionKeeper` brings the inspector back after a
 * reload, and the docks, the bars, the panels and the outline draw.
 * @example
 * import { InspectorPlugin } from "@melonjs/inspector-plugin";
 *
 * await app.init();
 * plugin.register(InspectorPlugin, "inspector");
 * // press I, or:
 * plugin.cache.inspector.open();
 */
export class InspectorPlugin extends plugin.BasePlugin {
	/**
	 * The sections of the Inspector dock, in order. Add one to show a
	 * game's own values (see {@link InspectorGroup}).
	 */
	readonly groups: InspectorGroup[];

	/** what is selected: read it, set it, or listen to it */
	readonly selection = new Selection();

	/**
	 * The values kept in view in the Watch panel, whatever is selected: see
	 * {@link InspectorPlugin#watch}.
	 */
	readonly watches = new WatchList();
	/**
	 * The engine's events, as they were published since the plugin was
	 * registered: what the Events panel lists.
	 */
	readonly events = new EventLog();
	/**
	 * The actions the game added, its own debug buttons: what the Actions
	 * tab lists. See {@link InspectorPlugin#addAction}.
	 */
	readonly actions = new ActionList();
	/**
	 * The bookmarked nodes, listed under the Scene tree: what the star on a
	 * row adds to. Kept across reloads, for each page, unless `restore` is
	 * off.
	 */
	readonly bookmarks: Bookmarks;
	/**
	 * The inspector as plain data, for a program to read: the scene, a
	 * node's values, what is under a point, events, assets, performance.
	 * Also `$inspector` in the browser's console.
	 */
	readonly query: InspectorQuery;

	/** what the inspector has hidden, to show again when it closes */
	private readonly visibility = new Visibility(() => {
		this.app.repaint();
		this.refresh();
	});
	/** where the click that made the selection landed */
	private readonly picked: PickContext = { pick: null };
	/** which of the things under a click the click selects */
	private readonly clicks = new ClickCycle();
	/** what was selected, to go back through */
	private readonly history = new SelectionHistory();
	/** what each node of the tree has, as the marks of its row */
	private readonly badges = new NodeBadges();
	/** whether a click on the game selects: off, the pointer is the game's */
	private picking: boolean;
	/** whether the selection is outlined over the game */
	private outline: boolean;
	private readonly toggleKey: number;
	private readonly pauseOnOpen: boolean;
	private readonly space: CanvasSpace;
	/** the game's camera, which the inspector holds while the game is paused */
	private readonly camera: CameraHold;
	private readonly pointer: PointerController;
	private readonly keyboard: KeyboardController;
	/** where everything is on the page */
	private readonly workspace: Workspace;
	private readonly toolbar: Toolbar;
	private readonly viewBar: ViewBar;
	private readonly gizmo: AxisGizmo;
	private readonly sceneDock: SceneDock;
	/** what the game has loaded, and the panel that lists it */
	private readonly assets: AssetCatalog;
	private readonly assetsDock: AssetsDock;
	/** the dock on the left: the scene and the assets, behind tabs */
	private readonly leftDock: TabbedDock;
	private readonly inspectorDock: InspectorDock;
	private readonly actionsPanel: ActionsPanel;
	/** the dock on the right: the inspector and the game's actions, behind tabs */
	private readonly rightDock: TabbedDock;
	/** what is drawn over the game, and what works it out */
	private readonly painter: OverlayPainter;
	/** what is drawn over the whole scene */
	private readonly overlays: Record<OverlayName, boolean>;
	private readonly status: StatusBar;
	private readonly profiler: ProfilerPanel;
	/** the strip under the viewport: the profiler, or the events */
	private readonly panels: BottomPanels<"profiler" | "events">;
	/** what each frame takes, and what each class costs */
	private readonly meter: FrameMeter;
	private readonly costs = new CostRecorder();
	/** reloads the page when one of its files changes */
	private readonly reload: ReloadWatch;
	/** what the inspector looks like, kept for the next load of the page */
	private readonly session: SessionKeeper;
	/** the global the selection is kept in for the console */
	private readonly handle: ConsoleHandle;
	/** the query, within reach of the console and of a tool driving the page */
	private readonly queryHandle: ConsoleHandle;
	/** what each class cost when it was last read, for whoever asks next */
	private lastCosts: CostRow[] = [];
	private opened = false;
	private destroyed = false;
	/** whether the game was already paused when the inspector opened */
	private wasPaused = false;
	private timer: ReturnType<typeof setInterval> | undefined;

	/**
	 * @param [options] - the key, and whether opening pauses the game
	 * @param [app] - the application to inspect, the running one by
	 * default: `plugin.register(InspectorPlugin, "inspector", options, app)`
	 */
	constructor(options: InspectorPluginOptions = {}, app?: Application) {
		super(app);
		this.version = minimumEngineVersion();

		// checked here rather than left to `plugin.register`, which only
		// checks once the constructor has hooked everything
		if (utils.checkVersion(this.version, version) > 0) {
			throw new Error(
				`InspectorPlugin needs melonJS ${this.version} or later, not ${version}`,
			);
		}
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		if (!this.app?.isInitialized) {
			throw new Error("InspectorPlugin: register it once app.init() is done");
		}

		// from here on, what listens is let go of by destroy()
		this.assets = new AssetCatalog();
		this.groups = defaultGroups(this.picked);
		this.toggleKey = options.toggleKey ?? input.KEY.I;
		this.pauseOnOpen = options.pause ?? true;
		// as it was before the page was loaded again, where there is a before
		this.session = new SessionKeeper(options.restore ?? true);
		const saved = this.session.saved;
		this.overlays = saved?.overlays ?? {
			bounds: options.overlays?.bounds ?? false,
			shapes: options.overlays?.shapes ?? false,
			velocity: options.overlays?.velocity ?? false,
		};
		this.picking = saved?.pick ?? options.pick ?? true;
		this.outline = saved?.outline ?? options.outline ?? true;
		this.bookmarks = new Bookmarks({
			root: () => this.app.world,
			isAlive: this.isAlive,
			// kept for the next load unless nothing is to come back
			...((options.restore ?? true) ? { storage: bookmarkStorage() } : {}),
		});
		this.space = new CanvasSpace(this.app);
		this.camera = new CameraHold(this.app);

		// each moves the view through this: nothing happens while the camera
		// is the game's
		const move = (act: (view: ViewControl) => void): void => {
			const view = this.camera.view;
			if (view !== null) {
				act(view);
			}
			this.viewChanged();
		};

		this.pointer = new PointerController(this.space, {
			onClick: (x, y) => {
				this.clickAt(x, y);
			},
			onDrag: (dx, dy, secondary) => {
				move((view) => {
					view.drag(dx, dy, secondary);
				});
			},
			onZoom: (factor, x, y) => {
				move((view) => {
					view.zoomAt(factor, x, y);
				});
			},
		});
		this.keyboard = new KeyboardController(this.toggleKey, {
			onToggle: () => {
				this.toggle();
			},
			// while the game runs, the keyboard is the game's
			isActive: () => this.opened && this.camera.view !== null,
			onDeselect: () => {
				this.selection.set(null);
			},
			onFrame: () => {
				this.frameSelection();
			},
			onOverlay: (name) => {
				this.toggleOverlay(name);
			},
			onHide: (all) => {
				const target = this.selection.target;
				if (all) {
					this.visibility.showAll();
				} else if (target !== null) {
					this.visibility.toggle(target);
				}
			},
			onProfiler: () => {
				this.toggleProfiler();
			},
			onEvents: () => {
				this.toggleEvents();
			},
			onHistory: (back) => {
				this.goThroughHistory(back);
			},
			onOutline: () => {
				this.toggleOutline();
			},
			onResetView: () => {
				this.resetView();
			},
			onStep: (closer) => {
				move((view) => {
					view.step(closer);
				});
			},
			onDrag: (dx, dy, secondary) => {
				move((view) => {
					view.drag(dx, dy, secondary);
				});
			},
		});

		this.toolbar = new Toolbar({
			onTogglePause: () => {
				if (state.isPaused()) {
					state.resume();
				} else {
					state.pause();
				}
			},
			onResetView: () => {
				this.resetView();
			},
			onFrameSelection: () => {
				this.frameSelection();
			},
			onClose: () => {
				this.close();
			},
			onToggleScene: () => {
				this.workspace.layout.toggle("scene");
			},
			onToggleInspector: () => {
				this.workspace.layout.toggle("inspector");
			},
			onHistory: (back) => {
				this.goThroughHistory(back);
			},
			onTogglePick: () => {
				this.togglePick();
			},
		});
		this.status = new StatusBar({
			onToggleProfiler: () => {
				this.toggleProfiler();
			},
			onToggleEvents: () => {
				this.toggleEvents();
			},
		});
		const eventsPanel = new EventsPanel(this.events);
		this.events.start();
		this.profiler = new ProfilerPanel({
			onRecord: (record) => {
				this.recordCosts(record);
			},
			onClass: (name) => {
				// the instances of that class, in the Scene panel
				this.leftDock.show("Scene");
				this.workspace.layout.showTab("scene");
				this.sceneDock.setFilter(name);
			},
		});
		this.panels = new BottomPanels(
			{ profiler: this.profiler, events: eventsPanel },
			() => {
				this.persist();
				if (this.opened) {
					this.workspace.show();
					this.panels.render();
					this.paint();
					this.updateBars();
				}
			},
		);
		// one panel under the viewport at a time: the profiler, when both
		// are asked for
		if (saved?.profiler ?? options.profiler ?? false) {
			this.panels.show("profiler", true);
		} else if (saved?.events ?? options.events ?? false) {
			this.panels.show("events", true);
		}
		this.viewBar = new ViewBar({
			onStep: (closer) => {
				move((view) => {
					view.step(closer);
				});
			},
			onReset: () => {
				this.resetView();
			},
			onOverlay: (name, show) => {
				this.toggleOverlay(name, show);
			},
			onOutline: (show) => {
				this.toggleOutline(show);
			},
		});
		this.gizmo = new AxisGizmo({
			onAxis: (axis, positive) => {
				move((view) => {
					view.lookAlong(axis, positive);
				});
			},
			onDrag: (dx, dy) => {
				// the gizmo is small: a short drag on it is a wide turn
				move((view) => {
					view.drag(dx * GIZMO_DRAG, dy * GIZMO_DRAG, false);
				});
			},
		});
		this.sceneDock = new SceneDock({
			roots: () => [this.app.world, ...stageCameras()],
			selection: this.selection,
			onActivate: (target) => {
				this.selection.set(target);
				this.frameSelection();
			},
			visibility: this.visibility,
			badges: (target) => this.badges.of(target),
			bookmarks: this.bookmarks,
		});
		this.assetsDock = new AssetsDock({ catalog: this.assets });
		this.leftDock = new TabbedDock(
			"mji-scene",
			[
				{ label: "Scene", body: this.sceneDock.element },
				{ label: "Assets", body: this.assetsDock.element },
			],
			() => {
				// a panel is read when it is brought forward
				this.refresh();
			},
		);
		this.handle = new ConsoleHandle(options.consoleHandle ?? "$me");
		this.query = new InspectorQuery({
			app: this.app,
			groups: this.groups,
			selection: this.selection,
			events: this.events,
			assets: this.assets,
			costs: () => ({
				recording: this.costs.isRecording,
				rows: this.readCosts(),
			}),
			recordCosts: (record) => {
				this.recordCosts(record);
			},
			frame: () => this.meter.last,
			pick: (x, y) => this.pick(x, y),
			isOpen: () => this.opened,
			actions: this.actions,
			onActionRan: this.onActionRan,
		});
		this.queryHandle = new ConsoleHandle(
			options.consoleHandle === false ? false : "$inspector",
		);
		this.queryHandle.set(this.query);
		this.inspectorDock = new InspectorDock({
			selection: this.selection,
			groups: this.groups,
			consoleHandle: () => this.handle.name,
			watches: this.watches,
			isAlive: this.isAlive,
			widgets: [new AnimationPreview(), new ShaderSource()],
		});
		this.actionsPanel = new ActionsPanel({
			actions: this.actions,
			onRan: this.onActionRan,
		});
		this.rightDock = new TabbedDock("mji-inspector", [
			{ label: "Inspector", body: this.inspectorDock.element },
			{ label: "Actions", body: this.actionsPanel.element },
		]);
		this.watches.onChange(() => {
			this.persist();
		});
		const overlay = new SelectionOverlay(this.space);
		this.painter = new OverlayPainter(this.app, overlay);
		this.workspace = new Workspace({
			canvas: this.space.canvas,
			docks: {
				scene: this.leftDock.element,
				inspector: this.rightDock.element,
			},
			parts: [
				overlay.element,
				this.leftDock.element,
				this.rightDock.element,
				this.toolbar.element,
				this.profiler.element,
				eventsPanel.element,
				this.status.element,
				this.viewBar.element,
				this.gizmo.element,
			],
			panelHeight: (compact) => this.panels.height(compact),
			onChange: () => {
				if (this.opened) {
					this.workspace.show();
					this.paint();
					this.updateBars();
				}
			},
		});

		const onSelect = options.onSelect;
		this.selection.onChange((target) => {
			// the click that selected something says nothing of what is
			// selected another way
			if (this.picked.pick?.target !== target) {
				this.picked.pick = null;
			}
			this.handle.set(target);
			this.history.visit(target);
			this.paint();
			this.updateBars();
			this.persist();
			onSelect?.(target);
		});

		this.reload = new ReloadWatch(options.watch, () => {
			this.persist();
			this.updateBars();
		});
		this.meter = new FrameMeter(this.app, (measured) => {
			if (measured) {
				const frame = this.meter.last;
				this.costs.frame();
				this.query.frame(frame);
				// collected whether or not it shows: it opens on what just happened
				this.profiler.setDrawn(frame.drawn);
				this.profiler.addFrame(frame.updateTime, frame.drawTime);
			}
			// a frame was drawn: the selection may have moved on the screen
			if (this.opened) {
				this.paint();
			}
		});

		event.on(event.STATE_CHANGE, this.onStateChange);
		event.on(event.LEVEL_LOADED, this.onLevelLoaded);
		event.on(event.LOADER_COMPLETE, this.onLevelLoaded);
		event.on(event.STATE_PAUSE, this.onPauseChange);
		event.on(event.STATE_RESUME, this.onPauseChange);
		event.on(event.CANVAS_ONRESIZE, this.onResize);
		globalThis.addEventListener("resize", this.onResize);

		if (saved?.open ?? options.open === true) {
			this.open();
			// it was left running: run again
			if (saved?.paused === false && state.isPaused()) {
				state.resume();
			}
		}
	}

	/** whether the inspector is showing */
	get isOpen(): boolean {
		return this.opened;
	}

	/** Show the inspector, take the pointer and the camera, pause the game. */
	open(): void {
		if (this.opened || this.destroyed) {
			return;
		}
		this.opened = true;
		this.wasPaused = state.isPaused();
		if (this.pauseOnOpen && !this.wasPaused) {
			state.pause();
		}
		this.takeCamera();
		this.meter.countDraws(true);
		this.givePointer();
		this.workspace.show();
		this.timer = setInterval(() => {
			this.refresh();
		}, REFRESH_INTERVAL);
		this.refresh();
		this.persist();
	}

	/**
	 * Hide the inspector: the camera goes back to the view the game had, the
	 * pointer back to the game, and the game runs again unless it was
	 * already paused when the inspector opened.
	 */
	close(): void {
		if (!this.opened) {
			return;
		}
		this.opened = false;
		clearInterval(this.timer);
		this.timer = undefined;
		this.workspace.hide();
		this.meter.countDraws(false);
		this.recordCosts(false);
		// the game gets back everything it had: what was hidden shows again
		this.visibility.showAll();
		this.givePointer();
		this.camera.release();
		if (!this.wasPaused && state.isPaused()) {
			state.resume();
		}
		this.app.repaint();
		this.persist();
	}

	/** open the inspector if it is closed, close it if it is open */
	toggle(): void {
		if (this.opened) {
			this.close();
		} else {
			this.open();
		}
	}

	/**
	 * Select a renderable, or `null` for none: the same as
	 * `selection.set(target)`.
	 * @param target - the renderable to inspect
	 */
	select(target: Renderable | null): void {
		this.selection.set(target);
	}

	/**
	 * What is under a point of the game's screen, the one on top first (see
	 * `pickAll`).
	 * @param screenX - x, in renderer pixels (a pointer's `gameScreenX`)
	 * @param screenY - y, in renderer pixels (a pointer's `gameScreenY`)
	 * @returns the renderables under the point, front to back
	 */
	pick(screenX: number, screenY: number): Renderable[] {
		return pickAll(this.app.world, this.app.viewport, screenX, screenY);
	}

	/**
	 * Name classes for the docks. A minified build shortens every class
	 * name: the engine's own are recovered, and a game's are whatever it
	 * gives here. Not needed in a development build.
	 * @param classes - the classes, keyed by name
	 * @example
	 * plugin.cache.inspector.registerClassNames({ PlayerEntity, CoinEntity });
	 */
	registerClassNames(classes: Parameters<typeof registerClassNames>[0]): void {
		registerClassNames(classes);
		this.refresh();
	}

	/**
	 * Keep a value of a renderable in view, in the Watch panel at the top of
	 * the Inspector dock, whatever is selected: what the pin on a row of the
	 * dock does. Read again a few times a second, so it follows a running
	 * game.
	 * @param target - the renderable
	 * @param property - the name of one of its fields, or a property with a
	 * label and a `get`, for a value that is worked out
	 * @example
	 * inspector.watch(player, "health");
	 * inspector.watch(player, {
	 *     label: "speed",
	 *     get: (target) => Math.hypot(target.body.vel.x, target.body.vel.y),
	 * });
	 */
	watch(target: Renderable, property: string | InspectorProperty): void {
		this.watches.add(
			target,
			WATCHED,
			typeof property === "string"
				? {
						label: property,
						get: (owner) =>
							(owner as unknown as Record<string, unknown>)[property],
					}
				: property,
		);
	}

	/**
	 * Stop watching a value {@link InspectorPlugin#watch} added.
	 * @param target - the renderable
	 * @param label - the field's name, or the property's label
	 */
	unwatch(target: Renderable, label: string): void {
		this.watches.remove(target, WATCHED, label);
	}

	/**
	 * Hide a renderable, and everything in it, while the inspector is open:
	 * the eye on its row of the Scene dock, and the H key for the selection.
	 * It is put on no visibility layer (`visibilityLayer` 0), which no camera
	 * draws; its opacity is not touched. It is shown again, as it was, when
	 * the inspector closes.
	 * @param target - the renderable to hide
	 */
	hide(target: Renderable): void {
		this.visibility.hide(target);
	}

	/**
	 * Show a renderable that {@link InspectorPlugin#hide} hid.
	 * @param target - the renderable to show
	 */
	show(target: Renderable): void {
		this.visibility.show(target);
	}

	/** Show everything that was hidden from the inspector. */
	showAll(): void {
		this.visibility.showAll();
	}

	/**
	 * Whether a renderable was hidden from the inspector.
	 * @param target - the renderable
	 */
	isHidden(target: Renderable): boolean {
		return this.visibility.isHidden(target);
	}

	/**
	 * Show the profiler, the frame-time and memory graphs under the
	 * viewport, or hide it: the status bar's Profiler button, and the P key.
	 * @param [show] - true to show it, false to hide it; the other way round
	 * when left out
	 */
	toggleProfiler(show?: boolean): void {
		this.panels.toggle("profiler", show);
	}

	/**
	 * Show the Events panel, the list of the engine's events as they are
	 * published, under the viewport, or hide it: the status bar's Events
	 * button, and the E key. It takes the profiler's place, and the profiler
	 * takes its own back.
	 * @param [show] - true to show it, false to hide it; the other way round
	 * when left out
	 */
	toggleEvents(show?: boolean): void {
		this.panels.toggle("events", show);
	}

	/**
	 * Measure what each class of renderable costs a frame, or stop: the
	 * profiler's Record button. While it records, the `update` and the
	 * `draw` of every renderable are timed, which slows the game a little;
	 * the profiler's table lists the classes, the dearest first.
	 * @param record - true to start, false to stop
	 */
	recordCosts(record: boolean): void {
		if (record === this.costs.isRecording || this.destroyed) {
			return;
		}
		if (record) {
			this.costs.start(this.app.world);
		} else {
			this.costs.stop();
		}
		this.profiler.setCosts(record, []);
	}

	/**
	 * Draw one of the overlays over the whole scene, or stop drawing it: the
	 * viewport's Overlays menu, and the B, C and V keys.
	 * @param name - `"bounds"`, every bounding box; `"shapes"`, every body's
	 * collision shapes; `"velocity"`, an arrow on every moving body
	 * @param [show] - true to draw it, false not to; the other way round
	 * when left out
	 */
	toggleOverlay(name: OverlayName, show = !this.overlays[name]): void {
		this.overlays[name] = show;
		this.persist();
		this.paint();
		this.updateBars();
	}

	/** whether a click on the game selects, rather than going to the game */
	get isPicking(): boolean {
		return this.picking;
	}

	/**
	 * Say who the pointer on the game belongs to while the inspector is
	 * open: the toolbar's Pick button. On, a click on the game selects what
	 * is under it and a drag moves the view. Off, the pointer and touches go
	 * to the game, as with the inspector closed: a game played with the
	 * mouse, or with on-screen touch controls, is played with the docks
	 * showing its values. The Scene dock still selects.
	 * @param [pick] - true for the inspector, false for the game; the other
	 * way round when left out
	 */
	togglePick(pick = !this.picking): void {
		this.picking = pick;
		this.givePointer();
		this.persist();
		this.updateBars();
	}

	/**
	 * Outline the selection over the game, with its name and its collision
	 * shapes, or stop: the Overlays menu's first line, and the O key. Off
	 * when the outline is in the way of what it surrounds.
	 * @param [show] - true to outline it, false not to; the other way round
	 * when left out
	 */
	toggleOutline(show = !this.outline): void {
		this.outline = show;
		this.persist();
		this.paint();
		this.updateBars();
	}

	/**
	 * Add a button of the game's own to the Actions tab: a shortcut to a
	 * state that takes time to reach by playing. A click runs it; so does
	 * `inspector.query.runAction(label)`, and the `run_action` tool of the
	 * MCP server. An action that throws is reported in the tab, and the
	 * inspector carries on. One of the same label takes the place of the
	 * first.
	 * @param label - what the button says, and what the action is run and
	 * removed by
	 * @param run - what it does; a promise is waited for
	 * @param [options] - where it is listed
	 * @param [options.group] - the heading it is listed under
	 * @example
	 * inspector.addAction("Give 100 coins", () => { game.coins += 100; });
	 * inspector.addAction("Skip to level 3", () => level.load("level3"), {
	 *     group: "Levels",
	 * });
	 */
	addAction(
		label: string,
		run: () => unknown,
		options: { group?: string } = {},
	): void {
		this.actions.add(label, run, options.group);
	}

	/**
	 * Take away an action {@link InspectorPlugin#addAction} added.
	 * @param label - its label
	 */
	removeAction(label: string): void {
		this.actions.remove(label);
	}

	/**
	 * Select what was selected before: the toolbar's back button, and the
	 * `[` key. What left the scene since is passed over.
	 */
	selectionBack(): void {
		this.goThroughHistory(true);
	}

	/**
	 * Select again what was selected before going back: the toolbar's
	 * forward button, and the `]` key.
	 */
	selectionForward(): void {
		this.goThroughHistory(false);
	}

	/** Centre the view on the selection. Does nothing when it has no size. */
	frameSelection(): void {
		const target = this.selection.target;
		const view = this.camera.view;
		if (target === null || view === null) {
			return;
		}
		view.frame(target);
		this.viewChanged();
	}

	/** Back to the view the game had when the inspector opened. */
	resetView(): void {
		this.camera.view?.reset();
		this.viewChanged();
	}

	/** Close the inspector for good, and remove everything it added. */
	destroy(): void {
		if (this.destroyed) {
			return;
		}
		this.close();
		// also what was hidden, or recorded, from code while it was closed
		this.visibility.showAll();
		this.costs.stop();
		this.destroyed = true;
		this.session.stop();
		event.off(event.STATE_CHANGE, this.onStateChange);
		event.off(event.LEVEL_LOADED, this.onLevelLoaded);
		event.off(event.LOADER_COMPLETE, this.onLevelLoaded);
		event.off(event.STATE_PAUSE, this.onPauseChange);
		event.off(event.STATE_RESUME, this.onPauseChange);
		event.off(event.CANVAS_ONRESIZE, this.onResize);
		globalThis.removeEventListener("resize", this.onResize);
		this.keyboard.destroy();
		this.meter.destroy();
		this.reload.stop();
		this.viewBar.destroy();
		this.handle.release();
		this.queryHandle.release();
		this.query.destroy();
		this.assets.destroy();
		this.events.stop();
		this.sceneDock.destroy();
		this.inspectorDock.destroy();
		this.actionsPanel.destroy();
		this.actions.clear();
		this.history.clear();
		this.selection.destroy();
		this.workspace.destroy();
	}

	// a click on the game: select what is there, or what is under it
	private clickAt(x: number, y: number): void {
		const target = this.clicks.next(
			this.pick(x, y),
			this.selection.target,
			x,
			y,
		);
		// where in the world the click landed, for what reads it (a tile)
		const at = this.app.viewport.localToWorld(x, y);
		this.picked.pick = target === null ? null : { target, x: at.x, y: at.y };
		this.selection.set(target);
		this.inspectorDock.refresh();
		// on a narrow screen, what was tapped is what one wants to read
		if (target !== null) {
			this.rightDock.show("Inspector");
			this.workspace.layout.showTab("inspector");
		}
	}

	// whether a renderable is still part of the game
	private readonly isAlive = (target: Renderable): boolean =>
		isInScene(target, this.app.world);

	// The pointer on the game is the inspector's while it is open and picks;
	// otherwise the game's own.
	private givePointer(): void {
		if (this.opened && this.picking) {
			this.pointer.enable();
		} else {
			this.pointer.disable();
		}
	}

	// back to what was selected before, or forward again
	private goThroughHistory(back: boolean): void {
		const target = back
			? this.history.back(this.isAlive, this.selection.target)
			: this.history.forward(this.isAlive);
		if (target !== null) {
			this.selection.set(target);
		}
		this.updateBars();
	}

	/** an action of the game's ran: what it changed is drawn, and read */
	private readonly onActionRan = (): void => {
		if (!this.destroyed) {
			this.app.repaint();
			this.refresh();
		}
	};

	/** the camera moved: draw the game again, and what follows it */
	private viewChanged(): void {
		this.app.repaint();
		this.paint();
		this.updateBars();
	}

	/** read the scene again: the docks, the bars, the outline */
	private refresh(): void {
		if (!this.opened) {
			return;
		}
		const world = this.app.world;
		this.session.restore(world, {
			selected: this.selection.target,
			groups: this.groups,
			select: (target) => {
				this.selection.set(target);
			},
			watch: (owner, group, property) => {
				this.watches.add(owner, group, property);
			},
		});
		// a selection that left the world is no longer one
		const target = this.selection.target;
		if (target !== null && !this.isAlive(target)) {
			this.selection.set(null);
		}
		this.bookmarks.sync();
		this.profiler.addMemory(heapBytes(), pool.getInstanceCount());
		this.profiler.setAssetBytes(this.assets.memory().total);
		if (this.costs.isRecording) {
			this.profiler.setCosts(true, this.readCosts(true));
		}
		this.sceneDock.refresh();
		this.assetsDock.refresh();
		this.inspectorDock.refresh();
		this.panels.render();
		this.updateBars();
		this.paint();
	}

	// What each class costs, while that is recorded. Reading the recorder
	// starts its count again, so the last reading is kept for the next one
	// who asks: the profiler reads at each refresh, a query when it likes.
	private readCosts(fresh = !this.opened): CostRow[] {
		if (!this.costs.isRecording) {
			this.lastCosts = [];
		} else if (fresh || this.lastCosts.length === 0) {
			// what was made since is measured too
			this.costs.include(this.app.world);
			const rows = this.costs.take();
			if (rows.length > 0) {
				this.lastCosts = rows;
			}
		}
		return this.lastCosts;
	}

	// What the inspector looks like, kept for the next load of the page in
	// this tab: a reload on a changed file opens it where it was.
	private persist(): void {
		this.session.save(
			{
				open: this.opened,
				paused: state.isPaused(),
				profiler: this.panels.isShowing("profiler"),
				events: this.panels.isShowing("events"),
				overlays: this.overlays,
				pick: this.picking,
				outline: this.outline,
			},
			this.app.world,
			this.selection.target,
			this.watches.entries,
		);
	}

	// what the bars and the gizmo show, from the state of everything else
	private updateBars(): void {
		const view = this.camera.view;
		const frame = this.meter.last;
		this.toolbar.update({
			paused: state.isPaused(),
			hasSelection: this.selection.target !== null,
			canMoveView: view !== null,
			sceneShowing: this.workspace.layout.isShowing("scene"),
			inspectorShowing: this.workspace.layout.isShowing("inspector"),
			toggleKey: keyName(this.toggleKey),
			canGoBack: this.history.canGoBack(this.isAlive, this.selection.target),
			canGoForward: this.history.canGoForward(this.isAlive),
			picking: this.picking,
		});
		this.viewBar.update({
			readout: view?.readout ?? null,
			overlays: this.overlays,
			outline: this.outline,
		});
		this.status.update({
			fps: timer.fps,
			updateTime: this.app.lastUpdateDelta,
			drawTime: frame.drawTime,
			...countScene(this.app.world),
			drawCalls: frame.drawn === null ? null : frame.drawn.calls,
			profilerShowing: this.panels.isShowing("profiler"),
			eventsShowing: this.panels.isShowing("events"),
			watching: this.reload.note,
		});
		this.gizmo.update(view?.orientation() ?? null);
	}

	// what is drawn over the game: the outline, the overlays, the game's view
	private paint(): void {
		this.painter.paint({
			showing: this.opened,
			overlays: this.overlays,
			view: this.camera.view,
			selected: this.selection.target,
			outline: this.outline,
		});
	}

	// the camera is the inspector's while it is open and the game is paused
	private takeCamera(): void {
		if (this.opened && state.isPaused()) {
			this.camera.take();
		}
	}

	// Another level, another stage: what the one before placed is not what
	// this one did, and what was selected in it is let go of.
	private sceneChanged(): void {
		this.badges.forget();
		this.history.prune(this.isAlive);
	}

	/** the window or the canvas changed size: fit the game between the docks again */
	private readonly onResize = (): void => {
		if (this.opened) {
			this.workspace.show();
			this.panels.render();
			this.paint();
		}
	};

	/** paused or running again: the camera changes hands */
	private readonly onPauseChange = (): void => {
		if (!this.opened) {
			return;
		}
		if (state.isPaused()) {
			this.takeCamera();
		} else {
			this.camera.release();
		}
		this.app.repaint();
		this.refresh();
		this.persist();
	};

	// Another level, or another batch of assets: the docks say so at once,
	// rather than at their next reading.
	private readonly onLevelLoaded = (): void => {
		this.sceneChanged();
		if (this.opened) {
			this.refresh();
		}
	};

	/** another stage: its camera is the one to move now */
	private readonly onStateChange = (): void => {
		this.sceneChanged();
		if (this.opened) {
			this.camera.abandon();
			this.takeCamera();
			this.refresh();
		}
	};
}
