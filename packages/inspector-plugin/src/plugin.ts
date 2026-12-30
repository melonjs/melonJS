import {
	type Application,
	event,
	input,
	plugin,
	pool,
	type Renderable,
	state,
	utils,
	version,
} from "melonjs";
import { createElement } from "react";
import packageJson from "../package.json" with { type: "json" };
import { ActionList } from "./actions/actionList.ts";
import { UserActions } from "./actions/userActions.ts";
import { AssetCatalog } from "./assets/assetCatalog.ts";
import { EventLog } from "./events/eventLog.ts";
import { CanvasSpace } from "./geometry/canvasSpace.ts";
import { lightsAt } from "./geometry/lightGizmos.ts";
import type { OverlayName } from "./geometry/sceneOverlays.ts";
import { KeyboardController, keyName } from "./input/keyboardController.ts";
import { PointerController } from "./input/pointerController.ts";
import type { PickContext } from "./levels/tileLayers.ts";
import { addressFor, type RendererName } from "./perf/backends.ts";
import { CostRecorder, type CostRow } from "./perf/costRecorder.ts";
import { CostRecording } from "./perf/costRecording.ts";
import { FrameMeter, heapBytes } from "./perf/frameMeter.ts";
import { ProfilerData } from "./perf/profilerData.ts";
import { defaultGroups } from "./properties/sections.ts";
import { WatchList } from "./properties/watchList.ts";
import {
	InspectorQuery,
	type QueryView,
	type ViewMove,
} from "./query/inspectorQuery.ts";
import { bookmarkStorage } from "./reload/bookmarkStore.ts";
import { popoutStorage } from "./reload/popoutStore.ts";
import { ReloadWatch } from "./reload/reloadWatch.ts";
import { SessionKeeper } from "./reload/sessionKeeper.ts";
import { userActionStorage } from "./reload/userActionStore.ts";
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
	InspectorPane,
	InspectorPluginOptions,
	InspectorProperty,
} from "./types.ts";
import { BarsModel } from "./ui/bars/barsModel.ts";
import { ActionRunner } from "./ui/docks/actionRunner.ts";
import { AssetsModel } from "./ui/docks/assetsModel.ts";
import { DockTabs } from "./ui/docks/dockTabs.ts";
import { InspectorModel } from "./ui/docks/inspectorModel.ts";
import { SceneModel } from "./ui/docks/sceneModel.ts";
import {
	animationSection,
	shaderSection,
} from "./ui/docks/sections/sections.ts";
import { Inspector, type InspectorUi } from "./ui/inspector.tsx";
import { Launcher } from "./ui/launcher.ts";
import { BottomPanels } from "./ui/panels/bottomPanels.ts";
import { PopoutDesk } from "./ui/popout/popoutDesk.ts";
import { Popouts } from "./ui/popout/popouts.ts";
import { UiRoot } from "./ui/root.tsx";
import { OverlayPainter } from "./ui/viewport/overlayPainter.ts";
import { SelectionOverlay } from "./ui/viewport/selectionOverlay.ts";
import { Workspace } from "./ui/workspace.ts";
import { registerClassNames } from "./util/classNames.ts";
import { className } from "./util/format.ts";
import { holdSounds, pauseGame } from "./util/gamePause.ts";
import { batch, Cell, Signal } from "./util/store.ts";
import { CameraHold } from "./view/cameraHold.ts";
import { ViewSettings } from "./view/viewSettings.ts";

/** how often the docks read the scene again, in milliseconds */
const REFRESH_INTERVAL = 250;
/** how often, in frames, the costs recorded while closed follow the scene */
const COSTS_FOLLOWED = 30;

/**
 * the longest a pause asked for on the loading screen waits, once it is
 * down, for the game's cameras to finish their effects, in milliseconds
 */
const SETTLE_TIME = 1000;
/** the section a value watched from code is filed under */
const WATCHED = "Watched";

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
 * from the game (the Pick toggle), a frame the paused game is run by
 * ({@link InspectorPlugin#step}), and an action the game itself added
 * ({@link InspectorPlugin#addAction}) or its developer wrote in the Actions
 * tab.
 *
 * This class holds the parts and says what each call does; each part does
 * one thing and knows nothing of the others. What the inspector knows is
 * kept in stores ({@link Selection}, the watches, the bookmarks, where the
 * docks are, what each dock last read of the scene). A `CameraHold` takes
 * the camera and gives it back, a `PointerController` and a
 * `KeyboardController` read the canvas and the keys, `pickAll` finds what
 * is under a point, a `SessionKeeper` brings the inspector back after a
 * reload. What is on the page is one React tree drawn from the stores.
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
	 * tab lists, with those written in the tab itself
	 * ({@link InspectorPlugin#userActions}). See
	 * {@link InspectorPlugin#addAction}.
	 */
	readonly actions = new ActionList();
	/**
	 * The actions written in the Actions tab: a name and a few lines of
	 * JavaScript each, run with `$me` (the selection) and `inspector` (this
	 * plugin). They are in {@link InspectorPlugin#actions} with the game's
	 * own, and kept for each page across reloads unless `restore` is off.
	 */
	readonly userActions: UserActions;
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
	/** what is drawn over the game, and whether a click on it selects */
	private readonly settings: ViewSettings;
	private readonly toggleKey: number;
	private readonly pauseOnOpen: boolean;
	private readonly space: CanvasSpace;
	/** the game's camera, which the inspector holds while the game is paused */
	private readonly camera: CameraHold;
	private readonly pointer: PointerController;
	private readonly keyboard: KeyboardController;
	/** where everything is on the page */
	private readonly workspace: Workspace;
	/** the button that opens it while it is closed, or `null` for none */
	private readonly launcher: Launcher | null;
	/** what the game has loaded */
	private readonly assets: AssetCatalog;
	/** what each dock last read of the scene, for what draws it */
	private readonly sceneDock: SceneModel;
	private readonly assetsDock: AssetsModel;
	private readonly inspectorDock: InspectorModel;
	private readonly actionRunner: ActionRunner;
	/** which panel of each dock is in front */
	private readonly leftTabs = new DockTabs(["Scene", "Assets"] as const);
	private readonly rightTabs = new DockTabs(["Inspector", "Actions"] as const);
	/** the strip under the viewport: the profiler, or the events */
	private readonly panels = new BottomPanels<"profiler" | "events">();
	/** the panes that were moved to a window of their own */
	private readonly popouts: Popouts;
	/** what a pane moving out or coming back changes around it */
	private readonly desk: PopoutDesk;
	/** what the bars and the gizmo show, worked out from everything else */
	private readonly bars: BarsModel;
	/** whether the list of keys shows: `?`, or the toolbar's button */
	private readonly shortcuts = new Cell(false);
	/** tells that the scene was read again */
	private readonly tick = new Signal();
	/** what is drawn over the game, and what works it out */
	private readonly painter: OverlayPainter;
	/** the figures the profiler shows */
	private readonly profiler = new ProfilerData();
	/** what each frame takes, and what each class costs */
	private readonly meter: FrameMeter;
	private readonly costs = new CostRecorder();
	/** what was measured since Record was pressed */
	private recording: CostRecording | null = null;
	/** reloads the page when one of its files changes */
	private readonly reload: ReloadWatch;
	/** what the inspector looks like, kept for the next load of the page */
	private readonly session: SessionKeeper;
	/** the global the selection is kept in for the console */
	private readonly handle: ConsoleHandle;
	/** the query, within reach of the console and of a tool driving the page */
	private readonly queryHandle: ConsoleHandle;
	/** everything on the page: one React tree, drawn from the stores */
	private readonly root: UiRoot;
	/** what stops each of the plugin's own listenings to its stores */
	private readonly stops: (() => void)[] = [];
	/** what each class cost when it was last read, for whoever asks next */
	private lastCosts: CostRow[] = [];
	private opened = false;
	private destroyed = false;
	/** whether the game was already paused when the inspector opened */
	private wasPaused = false;
	/**
	 * a pause asked for while the loading screen was up, where the engine
	 * pauses nothing, or one taken back for a loading screen to load: made
	 * once it is down
	 */
	private pauseWhenLoaded = false;
	/** a pause that waits, after loading, for the cameras' effects to end */
	private settling: (() => void) | undefined;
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
		this.settings = new ViewSettings({
			overlays: saved?.overlays ?? {
				bounds: options.overlays?.bounds ?? false,
				shapes: options.overlays?.shapes ?? false,
				velocity: options.overlays?.velocity ?? false,
				lights: options.overlays?.lights ?? true,
			},
			picking: {
				paused: saved?.pick ?? options.pick ?? true,
				running: saved?.pickRunning ?? options.pick ?? false,
			},
			outline: saved?.outline ?? options.outline ?? true,
		});
		this.bookmarks = new Bookmarks({
			root: () => this.app.world,
			isAlive: this.isAlive,
			// kept for the next load unless nothing is to come back
			...((options.restore ?? true) ? { storage: bookmarkStorage() } : {}),
		});
		this.userActions = new UserActions({
			actions: this.actions,
			selected: () => this.selection.target,
			inspector: this,
			...((options.restore ?? true) ? { storage: userActionStorage() } : {}),
		});
		this.space = new CanvasSpace(this.app);
		this.camera = new CameraHold(this.app);

		this.pointer = new PointerController(this.space, {
			onClick: (x, y) => {
				this.clickAt(x, y);
			},
			onDrag: (dx, dy, secondary) => {
				this.camera.move((view) => {
					view.drag(dx, dy, secondary);
				});
			},
			onZoom: (factor, x, y) => {
				this.camera.move((view) => {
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
			// Escape puts the list of keys away first, then lets go of the
			// selection
			onDeselect: () => {
				if (this.shortcuts.value) {
					this.toggleShortcuts(false);
				} else {
					this.selection.set(null);
				}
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
			onStepFrame: () => {
				this.step();
			},
			onStep: (closer) => {
				this.camera.move((view) => {
					view.step(closer);
				});
			},
			onDrag: (dx, dy, secondary) => {
				this.camera.move((view) => {
					view.drag(dx, dy, secondary);
				});
			},
			onShortcuts: () => {
				this.toggleShortcuts();
			},
		});

		this.events.start();
		// one panel under the viewport at a time: the profiler, when both
		// are asked for
		if (saved?.profiler ?? options.profiler ?? false) {
			this.panels.show("profiler");
		} else if (saved?.events ?? options.events ?? false) {
			this.panels.show("events");
		}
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
			countDraws: (count) => {
				this.meter.countDraws(count, "monitor");
			},
			frame: () => this.meter.last,
			pick: (x, y) => this.pick(x, y),
			isOpen: () => this.opened,
			actions: this.actions,
			onActionRan: this.onActionRan,
			step: (frames) => this.step(frames),
			open: () => {
				this.open();
			},
			close: () => {
				this.close();
			},
			moveView: (move) => this.moveView(move),
			overlays: (show) => {
				for (const [name, on] of Object.entries(show)) {
					if (typeof on === "boolean") {
						this.toggleOverlay(name as OverlayName, on);
					}
				}
				return { ...this.settings.overlays };
			},
		});
		this.queryHandle = new ConsoleHandle(
			options.consoleHandle === false ? false : "$inspector",
		);
		this.queryHandle.set(this.query);

		// What each dock shows. Each listens to the selection itself, before
		// the plugin does below: the docks have the new selection when
		// `onSelect` is called.
		this.sceneDock = new SceneModel({
			isShowing: () => this.opened,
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
		this.assetsDock = new AssetsModel({
			catalog: this.assets,
			isShowing: () =>
				this.leftTabs.active === "Assets" || this.popouts.isOut("assets"),
		});
		this.inspectorDock = new InspectorModel({
			selection: this.selection,
			groups: this.groups,
			consoleHandle: () => this.handle.name,
			watches: this.watches,
			isAlive: this.isAlive,
			widgets: [animationSection(), shaderSection()],
		});
		this.actionRunner = new ActionRunner({
			actions: this.actions,
			onRan: this.onActionRan,
		});
		const overlay = new SelectionOverlay(this.space);
		this.painter = new OverlayPainter(this.app, overlay);
		this.workspace = new Workspace({
			canvas: this.space.canvas,
			panelHeight: (compact) => this.panels.height(compact),
		});
		// shown unless asked not to, or where a script drives the browser
		this.launcher =
			(options.button ?? !globalThis.navigator.webdriver)
				? new Launcher({
						canvas: this.space.canvas,
						keyName: keyName(this.toggleKey),
						onOpen: () => {
							this.open();
						},
					})
				: null;

		this.popouts = new Popouts({
			wanted: saved?.popouts ?? [],
			linger: options.restore ?? true,
			...((options.restore ?? true) ? { storage: popoutStorage() } : {}),
			refusal: () =>
				this.workspace.layout.isCompact
					? "A narrow screen has no room for a pane in a window of its own."
					: null,
			// the inspector's keys, with the keyboard in that window
			onWindow: (view) => this.keyboard.listenTo(view),
		});
		this.desk = new PopoutDesk({
			popouts: this.popouts,
			layout: this.workspace.layout,
			leftTabs: this.leftTabs,
			rightTabs: this.rightTabs,
			panels: this.panels,
		});

		const onSelect = options.onSelect;
		this.stops.push(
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
			}),
			this.watches.onChange(() => {
				this.persist();
			}),
			// a panel is read when it is brought forward
			this.leftTabs.subscribe(() => {
				this.refresh();
			}),
			// a pane moved out, or put back: read at once where it is now
			this.popouts.subscribe(() => {
				this.persist();
				this.updateBars();
				if (this.opened) {
					this.refresh();
				}
			}),
			// another panel under the viewport, or none: the game has another room
			this.panels.subscribe(() => {
				this.makeRoomForPanel();
				this.persist();
				if (this.opened) {
					this.workspace.show();
				}
			}),
			// and the sheet of a narrow screen, raised, takes a panel's place
			this.workspace.layout.subscribe(() => {
				const { isCompact, isSheetUp } = this.workspace.layout;
				if (isCompact && isSheetUp && this.panels.current !== null) {
					this.panels.show(null);
				}
			}),
			// the game was fitted between the docks again: what is over it moved
			this.workspace.subscribe(() => {
				if (this.opened) {
					this.paint();
					this.updateBars();
				}
			}),
			this.settings.subscribe(() => {
				this.givePointer();
				this.persist();
				this.paint();
				this.updateBars();
			}),
			// the view moved: draw the game again, and what follows it
			this.camera.subscribe(() => {
				this.app.repaint();
				this.paint();
				this.updateBars();
			}),
		);

		// a panel that was asked for from the start
		this.makeRoomForPanel();

		this.reload = new ReloadWatch(options.watch, () => {
			this.persist();
			this.updateBars();
		});
		this.meter = new FrameMeter(this.app, (measured) => {
			if (measured) {
				const frame = this.meter.last;
				this.costs.frame();
				this.followCosts();
				this.query.frame(frame);
				// collected whether or not it shows: it opens on what just happened
				this.profiler.setDrawn(frame.drawn);
				this.profiler.addFrame(frame.updateTime, frame.drawTime);
			}
			// a frame was drawn: the selection may have moved on the screen
			if (this.opened) {
				this.paint(true);
			}
		});

		event.on(event.STATE_CHANGE, this.onStateChange);
		event.on(event.LEVEL_LOADED, this.onLevelLoaded);
		event.on(event.LOADER_COMPLETE, this.onLevelLoaded);
		event.on(event.STATE_PAUSE, this.onPauseChange);
		event.on(event.STATE_RESUME, this.onPauseChange);
		event.on(event.CANVAS_ONRESIZE, this.onResize);
		globalThis.addEventListener("resize", this.onResize);

		this.bars = new BarsModel({
			app: this.app,
			selection: this.selection,
			history: this.history,
			isAlive: this.isAlive,
			camera: this.camera,
			layout: this.workspace.layout,
			settings: this.settings,
			panels: this.panels,
			meter: this.meter,
			profiler: this.profiler,
			watching: () => this.reload.note,
			notice: () => this.popouts.problem ?? "",
			toggleKey: keyName(this.toggleKey),
		});
		// Everything the page is drawn from, handed to React once. What its
		// controls ask for is asked of the plugin itself.
		const ui: InspectorUi = {
			layout: this.workspace.layout,
			fitted: this.workspace,
			leftTabs: this.leftTabs,
			rightTabs: this.rightTabs,
			panels: this.panels,
			scene: this.sceneDock,
			assets: this.assetsDock,
			inspector: this.inspectorDock,
			actions: this.actionRunner,
			userActions: this.userActions,
			shortcuts: this.shortcuts,
			profiler: this.profiler,
			events: this.events,
			tick: this.tick,
			overlay,
			bars: this.bars,
			camera: this.camera,
			popouts: this.popouts,
			commands: this,
		};
		this.root = new UiRoot(
			this.workspace.root,
			createElement(Inspector, { ui }),
		);

		if (saved?.open ?? options.open === true) {
			this.open();
			// as it was left: running, or paused (where opening does not pause)
			if (saved?.paused === false && state.isPaused()) {
				state.resume();
			} else if (saved?.paused === true && !state.isPaused()) {
				this.pauseGame();
			}
		} else {
			this.launcher?.show();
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
		this.launcher?.hide();
		this.wasPaused = state.isPaused();
		if (this.pauseOnOpen && !this.wasPaused) {
			this.pauseGame();
		}
		this.takeCamera();
		this.meter.countDraws(true);
		this.givePointer();
		this.workspace.show();
		// the panes that were in a window of their own are moved out again
		this.popouts.show();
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
		this.pauseWhenLoaded = false;
		this.stopSettling();
		clearInterval(this.timer);
		this.timer = undefined;
		this.shortcuts.set(false);
		// its windows close with it, and open again with it
		this.popouts.hide();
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
		// closed, it holds nothing of a level the game may unload
		this.sceneDock.release();
		this.paint();
		this.launcher?.show();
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
	 * Run the paused game for whole frames, and leave it paused: the
	 * toolbar's Step button, and the N key. Each frame is updated and drawn
	 * as a frame of the running game is, one logic step long (the engine's
	 * `state.step()`). The game runs them with its own camera, then the
	 * inspector's view is back where it was, and the docks read the game
	 * again.
	 * @param [frames] - how many frames to run
	 * @returns true once the frames have run; false, and nothing run, when
	 * the game is not paused, is loading, or `frames` is less than 1
	 * @example
	 * inspector.step();      // the next frame
	 * inspector.step(30);    // half a second of the game
	 */
	step(frames = 1): boolean {
		if (this.destroyed) {
			return false;
		}
		const ran = this.camera.lend(() => this.app.step(frames));
		if (ran) {
			holdSounds();
			this.refresh();
		}
		return ran;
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
	 * `pickAll`): a light whose icon is there before anything, while the
	 * lights are drawn.
	 * @param screenX - x, in renderer pixels (a pointer's `gameScreenX`)
	 * @param screenY - y, in renderer pixels (a pointer's `gameScreenY`)
	 * @returns the renderables under the point, front to back
	 */
	pick(screenX: number, screenY: number): Renderable[] {
		const { world, viewport } = this.app;
		const hits = pickAll(world, viewport, screenX, screenY);
		if (!this.opened || !this.settings.overlays.lights) {
			return hits;
		}
		const lights = lightsAt(
			world,
			viewport,
			screenX,
			screenY,
			this.space.scale().x,
		);
		return lights.concat(hits.filter((hit) => !lights.includes(hit)));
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
	 * Show the list of the inspector's keys over the view, or put it away:
	 * the toolbar's `?` button, and the `?` key. Escape puts it away too.
	 * @param [show] - true to show it, false to put it away; the other way
	 * round when left out
	 */
	toggleShortcuts(show?: boolean): void {
		this.shortcuts.set(show ?? !this.shortcuts.value);
	}

	/**
	 * Load the page again on another renderer: the flag the engine reads at
	 * start (`#webgpu`, `#webgl`, `#canvas`) is set in the page's address,
	 * the other flags kept, or taken out with `null` for the game to choose
	 * again. The status bar's renderer menu. The game starts over, paused,
	 * and the inspector opens as it was, unless `restore` is off.
	 * @param renderer - the renderer to start on, or `null` for the game's choice
	 * @example
	 * inspector.reloadOn("webgpu");   // the page again, with #webgpu
	 */
	reloadOn(renderer: RendererName | null): void {
		const address = new URL(globalThis.location.href);
		address.hash = addressFor(address.hash, renderer);
		// it comes back paused, to be looked at before it plays
		if (!state.isPaused()) {
			this.pauseGame();
		}
		this.persist();
		// in place, without a hash change a router of the page would act on
		globalThis.history.replaceState(globalThis.history.state, "", address);
		globalThis.location.reload();
	}

	/**
	 * Show the profiler, the frame-time and memory graphs under the
	 * viewport, or hide it: the status bar's Profiler button, and the P key.
	 * @param [show] - true to show it, false to hide it; the other way round
	 * when left out
	 */
	toggleProfiler(show?: boolean): void {
		this.desk.togglePanel("profiler", show);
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
		this.desk.togglePanel("events", show);
	}

	/**
	 * Move a pane of the inspector into a browser window of its own, to put
	 * on another screen: the button at the end of a dock's tabs, or of a
	 * panel under the viewport. The pane is as live there as in its dock,
	 * and the inspector's keys work with the keyboard in its window.
	 * Closing the window, or its Dock button, puts the pane back.
	 *
	 * A browser opens a window for a click or a key, not for a script
	 * running on its own: call it from one. The windows close while the
	 * inspector is closed, and open again with it; where each was is
	 * remembered for the page. After a reload, a pane that was out is out
	 * again, in the same window.
	 * @param pane - `"scene"`, `"assets"`, `"inspector"`, `"actions"`,
	 * `"profiler"` or `"events"`
	 * @returns whether the pane is in a window of its own: false, and the
	 * pane left where it is, when the browser opened none (a pop-up
	 * blocker, a sandboxed frame), while the inspector is closed, and on a
	 * narrow screen. The status bar says why.
	 * @example
	 * button.onclick = () => inspector.popOut("profiler");
	 */
	popOut(pane: InspectorPane): boolean {
		return this.popouts.popOut(pane);
	}

	/**
	 * Put a pane back in the inspector, and close its window: what the Dock
	 * button of the window does.
	 * @param pane - the pane {@link InspectorPlugin#popOut} moved out
	 */
	dock(pane: InspectorPane): void {
		this.popouts.dock(pane);
	}

	/** the panes that are in a window of their own now */
	get poppedOut(): readonly InspectorPane[] {
		return this.popouts.out;
	}

	/**
	 * Measure what each class of renderable costs a frame, or stop: the
	 * profiler's Record button. While it records, the `update` and the
	 * `draw` of every renderable are timed, which slows the game a little;
	 * the profiler's table lists the classes, the dearest first. Stopped,
	 * the average over the recording stays there, to be downloaded as a file
	 * or discarded.
	 * @param record - true to start, false to stop
	 */
	recordCosts(record: boolean): void {
		if (record === this.costs.isRecording || this.destroyed) {
			return;
		}
		if (record) {
			this.costs.start(this.app.world);
			this.recording = new CostRecording({
				engine: version,
				inspector: packageJson.version,
				renderer: className(this.app.renderer),
			});
			this.profiler.setCosts([]);
			return;
		}
		// what went by since the last reading is part of it
		this.readCosts(true);
		this.costs.stop();
		if (this.recording !== null) {
			this.recording.stop();
			this.profiler.keepRecording(this.recording);
			this.recording = null;
		}
	}

	/**
	 * Draw one of the overlays over the whole scene, or stop drawing it: the
	 * viewport's Overlays menu, and the B, C, V and L keys.
	 * @param name - `"bounds"`, every bounding box; `"shapes"`, every body's
	 * collision shapes; `"velocity"`, an arrow on every moving body;
	 * `"lights"`, an icon where each light stands, a directional light on the
	 * orientation gizmo, and the selected light's reach
	 * @param [show] - true to draw it, false not to; the other way round
	 * when left out
	 */
	toggleOverlay(name: OverlayName, show = !this.settings.overlays[name]): void {
		this.settings.setOverlay(name, show);
	}

	/**
	 * whether a click on the game selects, rather than going to the game: as
	 * the game is now, paused or running
	 */
	get isPicking(): boolean {
		const { paused, running } = this.settings.picking;
		return state.isPaused() ? paused : running;
	}

	/**
	 * Say who the pointer on the game belongs to while the inspector is
	 * open: the toolbar's Pick button. On, a click on the game selects what
	 * is under it and a drag moves the view. Off, the pointer and touches go
	 * to the game, as with the inspector closed: a game played with the
	 * mouse, or with on-screen touch controls, is played with the docks
	 * showing its values. The Scene dock still selects.
	 *
	 * To begin with it is on while the game is paused, and off while it runs.
	 * @param [pick] - true for the inspector, false for the game, paused or
	 * running; left out, the other way round for as the game is now, and the
	 * other of the two stays as it was
	 */
	togglePick(pick?: boolean): void {
		if (pick !== undefined) {
			this.settings.setPicking({ paused: pick, running: pick });
		} else if (state.isPaused()) {
			this.settings.setPicking({ paused: !this.isPicking });
		} else {
			this.settings.setPicking({ running: !this.isPicking });
		}
	}

	/**
	 * Outline the selection over the game, with its name and its collision
	 * shapes, or stop: the Overlays menu's first line, and the O key. Off
	 * when the outline is in the way of what it surrounds.
	 * @param [show] - true to outline it, false not to; the other way round
	 * when left out
	 */
	toggleOutline(show = !this.settings.outline): void {
		this.settings.setOutline(show);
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
		const target = this.liveSelection();
		const view = this.camera.view;
		if (target === null || view === null) {
			return;
		}
		this.camera.move(() => {
			view.frame(target);
		});
	}

	/**
	 * Move the view, the inspector open: what the query's `view()` asks.
	 * @param move - how: back to the game's view first, then onto a
	 * renderable, along an axis, closer or further
	 * @returns how far in the view is now, as the toolbar writes it, where
	 * it stands and which way it looks
	 * @ignore
	 */
	moveView(move: ViewMove): QueryView {
		this.camera.move((view) => {
			if (move.reset === true) {
				view.reset();
			}
			if (move.target !== undefined) {
				view.frame(move.target);
			}
			if (move.axis !== undefined) {
				view.lookAlong(move.axis, move.positive !== false);
			}
			const notches = Math.trunc(move.closer ?? 0);
			for (let i = 0; i < Math.min(Math.abs(notches), 20); i++) {
				view.step(notches > 0);
			}
		});
		const view = this.camera.view;
		return view === null
			? { readout: "", at: { x: 0, y: 0 }, looking: null }
			: { readout: view.readout, ...view.place() };
	}

	/** Back to the view the game had when the inspector opened. */
	resetView(): void {
		this.camera.move((view) => {
			view.reset();
		});
	}

	/** Close the inspector for good, and remove everything it added. */
	destroy(): void {
		if (this.destroyed) {
			return;
		}
		this.close();
		this.launcher?.destroy();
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
		for (const stop of this.stops) {
			stop();
		}
		this.desk.destroy();
		this.popouts.destroy();
		this.keyboard.destroy();
		this.meter.destroy();
		this.reload.stop();
		this.handle.release();
		this.queryHandle.release();
		this.query.destroy();
		this.assets.destroy();
		this.events.stop();
		// the page first: nothing is drawn from a store that was let go of
		this.root.destroy();
		this.sceneDock.destroy();
		this.assetsDock.destroy();
		this.inspectorDock.destroy();
		this.actionRunner.destroy();
		// before the list is emptied: what was written here stays stored
		this.userActions.destroy();
		this.actions.clear();
		// the engine keeps the plugin: it is not to keep the game in turn
		this.watches.clear();
		this.bookmarks.release();
		this.picked.pick = null;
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
			this.rightTabs.show("Inspector");
			this.workspace.layout.showTab("inspector");
		}
	}

	// whether a renderable is still part of the game
	private readonly isAlive = (target: Renderable): boolean =>
		isInScene(target, this.app.world);

	// The selection, while it is still part of the game. One the game took
	// out of the world (an enemy stomped on, a coin picked up) is let go of
	// before anything reads it: destroyed, it has given back its bounds.
	private liveSelection(): Renderable | null {
		const target = this.selection.target;
		if (target !== null && !this.isAlive(target)) {
			this.selection.set(null);
			return null;
		}
		return target;
	}

	// A narrow screen has room under the game for a panel or for the sheet of
	// docks, not for both: the one that is asked for takes the other's place.
	private makeRoomForPanel(): void {
		if (this.panels.current !== null) {
			this.workspace.layout.lowerSheet();
		}
	}

	// The pointer on the game is the inspector's while it is open and picks;
	// otherwise the game's own.
	private givePointer(): void {
		if (this.opened && this.isPicking) {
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

	/** read the scene again: the docks, the bars, the outline */
	private refresh(): void {
		if (!this.opened) {
			return;
		}
		// everything that is read, then the page once
		batch(() => {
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
			this.liveSelection();
			this.bookmarks.sync();
			this.history.prune(this.isAlive);
			// a window closed without a word: its pane is back in its dock
			this.popouts.sweep();
			this.profiler.setAssetBytes(this.assets.memory().total);
			this.profiler.addMemory(heapBytes(), pool.getInstanceCount());
			if (this.costs.isRecording) {
				this.profiler.setCosts(this.readCosts(true));
			}
			this.sceneDock.refresh();
			this.assetsDock.refresh();
			this.inspectorDock.refresh();
			this.tick.emit();
			this.updateBars();
			this.paint();
		});
	}

	// With the inspector closed, nothing reads the costs that a query records:
	// what was made since is taken in here, and what is gone let go of.
	private followCosts(): void {
		if (!this.opened && this.costs.frameCount % COSTS_FOLLOWED === 0) {
			this.costs.include(this.app.world);
		}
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
			const frames = this.costs.frameCount;
			const rows = this.costs.take();
			if (rows.length > 0) {
				this.lastCosts = rows;
				this.recording?.add(rows, frames);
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
				paused:
					state.isPaused() ||
					this.pauseWhenLoaded ||
					this.settling !== undefined,
				profiler: this.panels.isShowing("profiler"),
				events: this.panels.isShowing("events"),
				overlays: this.settings.overlays,
				pick: this.settings.picking.paused,
				pickRunning: this.settings.picking.running,
				outline: this.settings.outline,
				popouts: [...this.popouts.wanted],
			},
			this.app.world,
			this.selection.target,
			this.watches.entries,
		);
	}

	// what the bars and the gizmo show is read again
	private updateBars(): void {
		this.bars.update();
	}

	// what is drawn over the game: the outline, the overlays, the game's view
	private paint(betweenReadings = false): void {
		this.painter.paint({
			betweenReadings,
			showing: this.opened,
			overlays: this.settings.overlays,
			view: this.camera.view,
			// painted on every frame drawn, which may be the first since the
			// game destroyed what was selected
			selected: this.liveSelection(),
			outline: this.settings.outline,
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
		this.givePointer();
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
	// Pause once the game shows itself: its cameras' effects over, such as
	// a transition's cover coming down, or a second at most. Paused on the
	// first frame, it would be paused behind them.
	private pauseWhenShown(): void {
		this.stopSettling();
		const since = globalThis.performance.now();
		const check = (): void => {
			const covered = [this.app.viewport, ...stageCameras()].some(
				(camera) => camera.cameraEffects.length > 0,
			);
			if (covered && globalThis.performance.now() - since < SETTLE_TIME) {
				return;
			}
			this.stopSettling();
			if (this.opened) {
				pauseGame();
			}
		};
		this.settling = check;
		event.on(event.GAME_AFTER_DRAW, check);
	}

	// a pause that waits no longer
	private stopSettling(): void {
		if (this.settling !== undefined) {
			event.off(event.GAME_AFTER_DRAW, this.settling);
			this.settling = undefined;
		}
	}

	// Pause the game, or, while the loading screen is up, where the engine
	// pauses nothing, as soon as it is down.
	private pauseGame(): void {
		if (state.isCurrent(state.LOADING)) {
			this.pauseWhenLoaded = true;
		} else {
			pauseGame();
		}
	}

	private readonly onStateChange = (): void => {
		this.sceneChanged();
		if (this.opened) {
			this.camera.abandon();
			this.takeCamera();
			this.refresh();
		}
		// once the view is on the new stage's camera
		if (state.isCurrent(state.LOADING)) {
			// A paused loading screen loads nothing: it runs until it is done.
			// The game asks for it on the next turn of the event loop, so an
			// inspector reopened after a reload had paused it before.
			if (this.opened && state.isPaused()) {
				state.resume();
				this.pauseWhenLoaded = true;
			}
		} else if (this.pauseWhenLoaded) {
			this.pauseWhenLoaded = false;
			this.pauseWhenShown();
		}
	};
}
