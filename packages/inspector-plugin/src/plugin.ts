import {
	type Application,
	Camera2d,
	type Container,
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
import { AssetCatalog } from "./assets.ts";
import { CanvasSpace } from "./canvasSpace.ts";
import { registerClassNames } from "./classNames.ts";
import { EventLog } from "./eventLog.ts";
import type { PickContext } from "./levels/tileLayers.ts";
import { labelOf, parentOf } from "./nodeKind.ts";
import { CostRecorder } from "./perf/costRecorder.ts";
import { DrawCounter, type DrawStats } from "./perf/drawCounter.ts";
import { pickAll } from "./picking.ts";
import { PointerController } from "./pointerController.ts";
import { defaultGroups } from "./properties.ts";
import { FileWatcher, hasDevServerReload } from "./reload/fileWatcher.ts";
import {
	follow,
	loadSession,
	type PathStep,
	pathTo,
	type SavedWatch,
	saveSession,
} from "./reload/sessionState.ts";
import {
	allBounds,
	allShapes,
	allVelocities,
	countScene,
	type OverlayName,
	shapeLines,
} from "./sceneOverlays.ts";
import { type ScreenRect, screenBoundsOf } from "./screenBounds.ts";
import { Selection } from "./selection.ts";
import type {
	InspectorGroup,
	InspectorPluginOptions,
	InspectorProperty,
} from "./types.ts";
import { AssetsDock } from "./ui/assetsDock.ts";
import { AxisGizmo } from "./ui/axisGizmo.ts";
import { DockLayout } from "./ui/dockLayout.ts";
import { el } from "./ui/dom.ts";
import { EventsPanel } from "./ui/eventsPanel.ts";
import { InspectorDock } from "./ui/inspectorDock.ts";
import { ProfilerPanel } from "./ui/profilerPanel.ts";
import { SceneDock } from "./ui/sceneDock.ts";
import { SelectionOverlay } from "./ui/selectionOverlay.ts";
import { StatusBar } from "./ui/statusBar.ts";
import { TabbedDock } from "./ui/tabbedDock.ts";
import {
	INSPECTOR_WIDTH,
	installTheme,
	PROFILER_HEIGHT,
	SCENE_WIDTH,
	STATUS_HEIGHT,
	TOOLBAR_HEIGHT,
} from "./ui/theme.ts";
import { Toolbar } from "./ui/toolbar.ts";
import { ViewBar } from "./ui/viewBar.ts";
import { ViewportFit } from "./ui/viewportFit.ts";
import { createView, type ViewControl } from "./view/viewControl.ts";
import { Visibility } from "./visibility.ts";
import { WatchList } from "./watchList.ts";

/** how often the docks read the scene again, in milliseconds */
const REFRESH_INTERVAL = 250;
/** how far apart, in screen pixels, two clicks are still on the same spot */
const SAME_SPOT = 3;
/** how far an arrow key moves the view, in screen pixels */
const KEY_STEP = 40;
/** the section a value watched from code is filed under */
const WATCHED = "Watched";
/** under this width, in CSS pixels, the docks go under the game */
const COMPACT_WIDTH = 760;
/** how many refreshes a selection is looked for after a reload: 10 seconds */
const RESTORE_TRIES = 40;
/** how much further a drag on the orientation gizmo turns the view */
const GIZMO_DRAG = 2;

/** the oldest melonJS the plugin works with: its peer dependency */
function minimumEngineVersion(): string {
	const range = packageJson.peerDependencies.melonjs;
	return range.match(/\d+\.\d+\.\d+/)?.[0] ?? range;
}

// How much memory the page uses, where the browser tells: Chromium ones do,
// through a `performance.memory` that is in no standard.
function heapBytes(): number | undefined {
	const memory = (
		globalThis.performance as { memory?: { usedJSHeapSize?: unknown } }
	).memory;
	return typeof memory?.usedJSHeapSize === "number"
		? memory.usedJSHeapSize
		: undefined;
}

// the name of a key, as `input.KEY` spells it
function keyName(keyCode: number): string {
	const keys = input.KEY as Record<string, number>;
	return (
		Object.keys(keys).find((name) => keys[name] === keyCode) ?? String(keyCode)
	);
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
 * This class only wires the parts together; each does one thing and knows
 * nothing of the others: {@link Selection} holds what is selected,
 * a `ViewControl` moves the camera (one kind for 2D, one for 3D), `PointerController` reads the canvas,
 * `pickAll` finds what is under a point, and the docks, the toolbar and the
 * outline draw.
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

	/** what the inspector has hidden, to show again when it closes */
	private readonly visibility = new Visibility(() => {
		this.app.repaint();
		this.refresh();
	});
	/** where the click that made the selection landed */
	private readonly picked: PickContext = { pick: null };
	private readonly toggleKey: number;
	private readonly pauseOnOpen: boolean;
	private readonly space: CanvasSpace;
	/** the camera, while the inspector holds it */
	private view: ViewControl | null = null;
	private readonly pointer: PointerController;
	private readonly root: HTMLElement;
	private readonly toolbar: Toolbar;
	private readonly viewBar: ViewBar;
	private readonly gizmo: AxisGizmo;
	private readonly layout: DockLayout;
	private readonly sceneDock: SceneDock;
	/** what the game has loaded, and the panel that lists it */
	private readonly assets = new AssetCatalog();
	private readonly assetsDock: AssetsDock;
	/** the dock on the left: the scene and the assets, behind tabs */
	private readonly leftDock: TabbedDock;
	private readonly inspectorDock: InspectorDock;
	private readonly overlay: SelectionOverlay;
	private readonly fit: ViewportFit;
	/** what is drawn over the whole scene */
	private readonly overlays: Record<OverlayName, boolean>;
	private readonly status: StatusBar;
	private readonly profiler: ProfilerPanel;
	private readonly eventsPanel: EventsPanel;
	/** what each frame asks of the graphics card, and what each class costs */
	private readonly drawCounter = new DrawCounter();
	private readonly costs = new CostRecorder();
	private drawn: DrawStats | null = null;
	/** when the frame being drawn started, and how long the last one took */
	private drawStart = 0;
	private drawTime = 0;
	/** watches the page's files, where no development server already does */
	private watcher: FileWatcher | null = null;
	/** what the status bar says of that */
	private watchNote = "";
	/** whether what the inspector looks like is kept for the next load */
	private readonly restores: boolean;
	/** a selection to find again once the world of a new load is built */
	private pendingSelection: PathStep[] | null = null;
	/** the watches of before a reload, each to find again the same way */
	private pendingWatches: SavedWatch[] = [];
	private pendingTries = 0;
	/** the global the selection is kept in for the console, or `null` for none */
	private readonly handle: string | null;
	private opened = false;
	/** whether Shift is down, for the arrow keys */
	private shiftHeld = false;
	private destroyed = false;
	/** whether the game was already paused when the inspector opened */
	private wasPaused = false;
	private timer: ReturnType<typeof setInterval> | undefined;
	/** the last click, to go one deeper when the next lands on the same spot */
	private lastClick = { x: Number.NaN, y: Number.NaN };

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

		this.groups = defaultGroups(this.picked);
		this.toggleKey = options.toggleKey ?? input.KEY.I;
		this.pauseOnOpen = options.pause ?? true;
		// as it was before the page was loaded again, where there is a before
		this.restores = options.restore ?? true;
		const session = this.restores ? loadSession() : null;
		this.overlays = session?.overlays ?? {
			bounds: options.overlays?.bounds ?? false,
			shapes: options.overlays?.shapes ?? false,
			velocity: options.overlays?.velocity ?? false,
		};
		this.space = new CanvasSpace(this.app);

		this.pointer = new PointerController(this.space, {
			onClick: (x, y) => {
				this.clickAt(x, y);
			},
			onDrag: (dx, dy, secondary) => {
				this.view?.drag(dx, dy, secondary);
				this.viewChanged();
			},
			onZoom: (factor, x, y) => {
				this.view?.zoomAt(factor, x, y);
				this.viewChanged();
			},
		});

		installTheme();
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
				this.layout.toggle("scene");
			},
			onToggleInspector: () => {
				this.layout.toggle("inspector");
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
		this.eventsPanel = new EventsPanel(this.events);
		this.events.start();
		this.profiler = new ProfilerPanel({
			onRecord: (record) => {
				this.recordCosts(record);
			},
			onClass: (name) => {
				// the instances of that class, in the Scene panel
				this.leftDock.show("Scene");
				this.layout.showTab("scene");
				this.sceneDock.setFilter(name);
			},
		});
		this.profiler.setShowing(session?.profiler ?? options.profiler ?? false);
		// one panel under the viewport at a time
		this.eventsPanel.setShowing(
			!this.profiler.showing && (session?.events ?? options.events ?? false),
		);
		this.viewBar = new ViewBar({
			onStep: (closer) => {
				this.view?.step(closer);
				this.viewChanged();
			},
			onReset: () => {
				this.resetView();
			},
			onOverlay: (name, show) => {
				this.toggleOverlay(name, show);
			},
		});
		this.gizmo = new AxisGizmo({
			onAxis: (axis, positive) => {
				this.view?.lookAlong(axis, positive);
				this.viewChanged();
			},
			onDrag: (dx, dy) => {
				// the gizmo is small: a short drag on it is a wide turn
				this.view?.drag(dx * GIZMO_DRAG, dy * GIZMO_DRAG, false);
				this.viewChanged();
			},
		});
		this.sceneDock = new SceneDock({
			roots: () => [this.app.world, ...this.cameras()],
			selection: this.selection,
			onActivate: (target) => {
				this.selection.set(target);
				this.frameSelection();
			},
			visibility: this.visibility,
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
		this.inspectorDock = new InspectorDock({
			selection: this.selection,
			groups: this.groups,
			consoleHandle: () => this.handle,
			watches: this.watches,
			isAlive: (target) => this.isInScene(target),
		});
		this.watches.onChange(() => {
			this.persist();
		});
		this.overlay = new SelectionOverlay(this.space);
		this.fit = new ViewportFit(this.space.canvas);

		this.root = el("div", "mji");
		this.root.hidden = true;
		this.root.append(
			this.overlay.element,
			this.leftDock.element,
			this.inspectorDock.element,
			this.toolbar.element,
			this.profiler.element,
			this.eventsPanel.element,
			this.status.element,
			this.viewBar.element,
			this.gizmo.element,
		);
		this.layout = new DockLayout(
			this.root,
			{ scene: this.leftDock.element, inspector: this.inspectorDock.element },
			{ scene: SCENE_WIDTH, inspector: INSPECTOR_WIDTH },
			() => {
				if (this.opened) {
					this.fitViewport();
					this.updateOverlay();
					this.updateToolbar();
				}
			},
		);
		// on <html>, not in the body: the engine watches the body for changes
		// to resize the canvas, and the docks are none of its business
		document.documentElement.appendChild(this.root);

		// The selection, within reach of the console: a canvas gives it no
		// handle on what is drawn. A name the page uses already is left alone.
		const handle = options.consoleHandle ?? "$me";
		this.handle = handle === false || handle in globalThis ? null : handle;
		this.setHandle(null);

		const onSelect = options.onSelect;
		this.selection.onChange((target) => {
			this.setHandle(target);
			this.updateOverlay();
			this.updateToolbar();
			this.persist();
			onSelect?.(target);
		});

		const watch = options.watch ?? true;
		if (watch !== false) {
			const settings = watch === true ? {} : watch;
			if (hasDevServerReload()) {
				this.watchNote = "reloads with the dev server";
			} else {
				this.watcher = new FileWatcher({
					...(settings.interval === undefined
						? {}
						: { interval: settings.interval }),
					onChange: (url) => {
						this.persist();
						this.watchNote = `${url.split("/").pop() ?? "a file"} changed, reloading`;
						this.updateToolbar();
						if (settings.reload === undefined) {
							globalThis.location.reload();
						} else {
							settings.reload(url);
						}
					},
				});
				this.watcher.start();
			}
		}

		event.on(event.KEYDOWN, this.onKeyDown);
		event.on(event.KEYUP, this.onKeyUp);
		event.on(event.GAME_BEFORE_DRAW, this.onBeforeDraw);
		event.on(event.GAME_AFTER_DRAW, this.onAfterDraw);
		event.on(event.STATE_CHANGE, this.onStateChange);
		event.on(event.LEVEL_LOADED, this.onLevelLoaded);
		event.on(event.LOADER_COMPLETE, this.onLevelLoaded);
		event.on(event.STATE_PAUSE, this.onPauseChange);
		event.on(event.STATE_RESUME, this.onPauseChange);
		event.on(event.CANVAS_ONRESIZE, this.onResize);
		globalThis.addEventListener("resize", this.onResize);

		if (session?.open ?? options.open === true) {
			this.open();
			// it was left running: run again
			if (session?.paused === false && state.isPaused()) {
				state.resume();
			}
			this.pendingSelection = session?.selection ?? null;
		}
		this.pendingWatches = session?.watches ?? [];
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
		this.drawCounter.install(this.app.renderer);
		this.pointer.enable();
		this.root.hidden = false;
		this.fitViewport();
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
		this.root.hidden = true;
		this.fit.restore();
		this.drawCounter.remove();
		this.recordCosts(false);
		// the game gets back everything it had: what was hidden shows again
		this.visibility.showAll();
		this.pointer.disable();
		this.view?.release();
		this.view = null;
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
	toggleProfiler(show = !this.profiler.showing): void {
		this.showBelow(show ? "profiler" : null);
	}

	/**
	 * Show the Events panel, the list of the engine's events as they are
	 * published, under the viewport, or hide it: the status bar's Events
	 * button, and the E key. It takes the profiler's place, and the profiler
	 * takes its own back.
	 * @param [show] - true to show it, false to hide it; the other way round
	 * when left out
	 */
	toggleEvents(show = !this.eventsPanel.showing): void {
		this.showBelow(show ? "events" : null);
	}

	// the panel under the viewport: one at a time, or none
	private showBelow(panel: "profiler" | "events" | null): void {
		this.profiler.setShowing(panel === "profiler");
		this.eventsPanel.setShowing(panel === "events");
		this.persist();
		if (this.opened) {
			this.fitViewport();
			this.profiler.render();
			this.eventsPanel.render();
			this.updateOverlay();
			this.updateToolbar();
		}
	}

	/**
	 * Measure what each class of renderable costs a frame, or stop: the
	 * profiler's Record button. While it records, the `update` and the
	 * `draw` of every renderable are timed, which slows the game a little;
	 * the profiler's table lists the classes, the dearest first.
	 * @param record - true to start, false to stop
	 */
	recordCosts(record: boolean): void {
		if (record === this.costs.isRecording) {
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
		this.updateOverlay();
		this.updateToolbar();
	}

	/** Centre the view on the selection. Does nothing when it has no size. */
	frameSelection(): void {
		const target = this.selection.target;
		if (target === null || this.view === null) {
			return;
		}
		this.view.frame(target);
		this.viewChanged();
	}

	/** Back to the view the game had when the inspector opened. */
	resetView(): void {
		this.view?.reset();
		this.viewChanged();
	}

	/** Close the inspector for good, and remove everything it added. */
	destroy(): void {
		if (this.destroyed) {
			return;
		}
		this.close();
		// also what was hidden from code while it was closed
		this.visibility.showAll();
		this.destroyed = true;
		event.off(event.KEYDOWN, this.onKeyDown);
		event.off(event.KEYUP, this.onKeyUp);
		event.off(event.GAME_BEFORE_DRAW, this.onBeforeDraw);
		event.off(event.GAME_AFTER_DRAW, this.onAfterDraw);
		this.viewBar.destroy();
		event.off(event.STATE_CHANGE, this.onStateChange);
		event.off(event.LEVEL_LOADED, this.onLevelLoaded);
		event.off(event.LOADER_COMPLETE, this.onLevelLoaded);
		this.watcher?.stop();
		event.off(event.STATE_PAUSE, this.onPauseChange);
		event.off(event.STATE_RESUME, this.onPauseChange);
		event.off(event.CANVAS_ONRESIZE, this.onResize);
		globalThis.removeEventListener("resize", this.onResize);
		if (this.handle !== null) {
			Reflect.deleteProperty(globalThis, this.handle);
		}
		this.assets.destroy();
		this.events.stop();
		this.sceneDock.destroy();
		this.inspectorDock.destroy();
		this.selection.destroy();
		this.root.remove();
	}

	// a click on the game: select what is there, or what is under it
	private clickAt(x: number, y: number): void {
		const hits = this.pick(x, y);
		const select = (target: Renderable | null): void => {
			// where in the world the click landed, for what reads it (a tile)
			const at = this.app.viewport.localToWorld(x, y);
			this.picked.pick = target === null ? null : { target, x: at.x, y: at.y };
			this.selection.set(target);
			this.inspectorDock.refresh();
			// on a narrow screen, what was tapped is what one wants to read
			if (target !== null) {
				this.layout.showTab("inspector");
			}
		};
		const sameSpot =
			Math.hypot(x - this.lastClick.x, y - this.lastClick.y) <= SAME_SPOT;
		this.lastClick = { x, y };
		const current = this.selection.target;
		const index = current === null ? -1 : hits.indexOf(current);
		if (hits.length === 0) {
			select(null);
		} else if (sameSpot && index !== -1) {
			select(hits[(index + 1) % hits.length]);
		} else {
			select(hits[0]);
		}
	}

	/** the camera moved: draw the game again, and what follows it */
	private viewChanged(): void {
		this.app.repaint();
		this.updateOverlay();
		this.updateToolbar();
	}

	/** read the scene again: the docks, the toolbar, the outline */
	private refresh(): void {
		if (!this.opened) {
			return;
		}
		this.restoreSelection();
		this.dropStaleSelection();
		this.profiler.addMemory(heapBytes(), pool.getInstanceCount());
		this.profiler.setAssetBytes(this.assets.memory().total);
		if (this.costs.isRecording) {
			// what was made since is measured too
			this.costs.include(this.app.world);
			this.profiler.setCosts(true, this.costs.take());
		}
		this.sceneDock.refresh();
		this.assetsDock.refresh();
		this.inspectorDock.refresh();
		this.eventsPanel.render();
		this.updateToolbar();
		this.updateOverlay();
	}

	// What the inspector looks like, kept for the next load of the page in
	// this tab: a reload on a changed file opens it where it was.
	private persist(): void {
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		if (!this.restores || this.destroyed || this.profiler === undefined) {
			return;
		}
		const target = this.selection.target;
		saveSession({
			open: this.opened,
			paused: state.isPaused(),
			profiler: this.profiler.showing,
			events: this.eventsPanel.showing,
			overlays: this.overlays,
			selection:
				target === null
					? this.pendingSelection
					: pathTo(target, this.app.world),
			watches: this.pendingWatches.concat(
				this.watches.entries.flatMap((watch) => {
					const path = pathTo(watch.target, this.app.world);
					return path === null
						? []
						: [{ path, group: watch.group, label: watch.property.label }];
				}),
			),
		});
	}

	// The selection of before the reload, looked for until the world it was
	// in has been built again: a level loads after the plugin is registered.
	private restoreSelection(): void {
		if (this.pendingSelection === null && this.pendingWatches.length === 0) {
			return;
		}
		const world = this.app.world;
		const lastTry = ++this.pendingTries > RESTORE_TRIES;
		if (this.pendingSelection !== null) {
			const found = follow(this.pendingSelection, world);
			if (found !== null && found !== world) {
				this.pendingSelection = null;
				this.selection.set(found);
			} else if (lastTry) {
				this.pendingSelection = null;
			}
		}
		// each watch, once its owner is there and has the property again
		const waiting = this.pendingWatches;
		this.pendingWatches = [];
		const still = waiting.filter((saved) => {
			const owner = follow(saved.path, world);
			const property =
				owner === null
					? undefined
					: this.groups
							.find((group) => group.title === saved.group)
							?.properties(owner)
							.find((candidate) => candidate.label === saved.label);
			if (owner === null || property === undefined) {
				return true;
			}
			this.watches.add(owner, saved.group, property);
			return false;
		});
		this.pendingWatches = lastTry ? [] : still.concat(this.pendingWatches);
	}

	private setHandle(target: Renderable | null): void {
		if (this.handle !== null) {
			Reflect.set(globalThis, this.handle, target);
		}
	}

	/** a selection that left the world is no longer one */
	private dropStaleSelection(): void {
		const target = this.selection.target;
		if (target !== null && !this.isInScene(target)) {
			this.selection.set(null);
		}
	}

	// whether a renderable is in the world, or is one of the stage's cameras
	private isInScene(target: Renderable): boolean {
		if (target instanceof Camera2d && this.cameras().includes(target)) {
			return true;
		}
		const world: Container = this.app.world;
		let node: Renderable | undefined = target;
		while (node !== undefined && node !== world) {
			node = parentOf(node);
		}
		return node !== undefined;
	}

	// the profiler's panel is taller on a narrow screen, its graphs stacked
	private profilerHeight(): number {
		return this.layout.isCompact ? PROFILER_HEIGHT * 2 - 40 : PROFILER_HEIGHT;
	}

	// show the game between the docks, under the toolbar
	private fitViewport(): void {
		// too narrow for a dock on each side: they go under the game
		// (the screen's own width too: a phone lays a page that overflows out
		// wider than it is, and shows it smaller)
		this.layout.setCompact(
			Math.min(globalThis.innerWidth, globalThis.screen.width) < COMPACT_WIDTH,
		);
		const widths = this.layout.widths();
		this.fit.apply({
			top: TOOLBAR_HEIGHT,
			left: widths.scene,
			right: widths.inspector,
			bottom:
				this.layout.bottom() +
				STATUS_HEIGHT +
				(this.profiler.showing || this.eventsPanel.showing
					? this.profilerHeight()
					: 0),
		});
	}

	private updateToolbar(): void {
		this.toolbar.update({
			paused: state.isPaused(),
			hasSelection: this.selection.target !== null,
			canMoveView: this.view !== null,
			sceneShowing: this.layout.isShowing("scene"),
			inspectorShowing: this.layout.isShowing("inspector"),
			toggleKey: keyName(this.toggleKey),
		});
		this.viewBar.update({
			readout: this.view?.readout ?? null,
			overlays: this.overlays,
		});
		this.status.update({
			fps: timer.fps,
			updateTime: this.app.lastUpdateDelta,
			drawTime: this.drawTime,
			...countScene(this.app.world),
			drawCalls: this.drawn === null ? null : this.drawn.calls,
			profilerShowing: this.profiler.showing,
			eventsShowing: this.eventsPanel.showing,
			watching:
				this.watcher === null || this.watchNote !== ""
					? this.watchNote
					: `watching ${String(this.watcher.watched)} files`,
		});
		this.gizmo.update(this.view?.orientation() ?? null);
	}

	// the cameras of the stage that is running: they are not in the world
	private cameras(): Camera2d[] {
		const stage = state.current() as
			| { cameras?: Map<string, Camera2d> }
			| undefined;
		return stage?.cameras === undefined
			? []
			: Array.from(stage.cameras.values());
	}

	private updateOverlay(): void {
		const { width, height } = this.app.renderer;
		const world = this.app.world;
		const camera = this.app.viewport;
		const shown = (name: OverlayName): boolean =>
			this.opened && this.overlays[name];
		this.overlay.showBounds(
			shown("bounds") ? allBounds(world, camera, width, height) : [],
		);
		this.overlay.showAllShapes(shown("shapes") ? allShapes(world, camera) : []);
		this.overlay.showVelocities(
			shown("velocity") ? allVelocities(world, camera) : [],
		);
		this.overlay.showGameFrame(this.gameFrame());
		this.overlay.showGameCamera(
			this.opened ? (this.view?.gameCamera() ?? null) : null,
		);
		const target = this.selection.target;
		// a camera is the view itself: there is nothing to outline
		if (target === null || !this.opened || target instanceof Camera2d) {
			this.overlay.show(null);
			this.overlay.showShapes([]);
			return;
		}
		this.overlay.showShapes(shapeLines(target, camera, world));
		this.overlay.show(
			screenBoundsOf(target, this.app.viewport, this.app.world),
			labelOf(target),
		);
	}

	// The frame of the game's own view, once the inspector's has moved away
	// from it: while the two are the same, it would only outline the canvas.
	private gameFrame(): ScreenRect | null {
		const frame = this.opened ? (this.view?.gameFrame() ?? null) : null;
		if (frame === null) {
			return null;
		}
		const { width, height } = this.app.renderer;
		const same =
			Math.abs(frame.x) < 1 &&
			Math.abs(frame.y) < 1 &&
			Math.abs(frame.width - width) < 1 &&
			Math.abs(frame.height - height) < 1;
		return same ? null : frame;
	}

	private readonly onKeyDown = (
		_action: string | undefined,
		keyCode: number,
		edge: boolean,
	): void => {
		// a held key repeats: only its first press opens, closes or selects
		if (edge && keyCode === this.toggleKey) {
			this.toggle();
			return;
		}
		// while the game runs, the keyboard is the game's
		if (!this.opened || this.view === null) {
			return;
		}
		const { KEY } = input;
		switch (keyCode) {
			case KEY.SHIFT:
				this.shiftHeld = true;
				break;
			case KEY.ESC:
				if (edge) {
					this.selection.set(null);
				}
				break;
			case KEY.F:
				if (edge) {
					this.frameSelection();
				}
				break;
			case KEY.B:
				if (edge) {
					this.toggleOverlay("bounds");
				}
				break;
			case KEY.C:
				if (edge) {
					this.toggleOverlay("shapes");
				}
				break;
			case KEY.H:
				// hide the selection, or show it again; with Shift, show all
				if (edge) {
					const target = this.selection.target;
					if (this.shiftHeld) {
						this.visibility.showAll();
					} else if (target !== null) {
						this.visibility.toggle(target);
					}
				}
				break;
			case KEY.P:
				if (edge) {
					this.toggleProfiler();
				}
				break;
			case KEY.E:
				if (edge) {
					this.toggleEvents();
				}
				break;
			case KEY.V:
				if (edge) {
					this.toggleOverlay("velocity");
				}
				break;
			case KEY.HOME:
				this.resetView();
				break;
			// the view, a step at a time while the key is held
			case KEY.PLUS:
				this.view.step(true);
				this.viewChanged();
				break;
			case KEY.MINUS:
				this.view.step(false);
				this.viewChanged();
				break;
			case KEY.LEFT:
				this.keyDrag(KEY_STEP, 0);
				break;
			case KEY.RIGHT:
				this.keyDrag(-KEY_STEP, 0);
				break;
			case KEY.UP:
				this.keyDrag(0, KEY_STEP);
				break;
			case KEY.DOWN:
				this.keyDrag(0, -KEY_STEP);
				break;
			default:
				break;
		}
	};

	private readonly onKeyUp = (
		_action: string | undefined,
		keyCode: number,
	): void => {
		if (keyCode === input.KEY.SHIFT) {
			this.shiftHeld = false;
		}
	};

	// An arrow key: the view goes the way the arrow points, as if the scene
	// were dragged the other way. With Shift, the other kind of drag.
	private keyDrag(dx: number, dy: number): void {
		this.view?.drag(dx, dy, this.shiftHeld);
		this.viewChanged();
	}

	private readonly onBeforeDraw = (time: number): void => {
		this.drawStart = time;
	};

	// a frame was drawn: the selection may have moved on the screen
	private readonly onAfterDraw = (time?: number): void => {
		if (typeof time === "number") {
			this.drawTime = time - this.drawStart;
			this.drawn = this.drawCounter.take();
			this.costs.frame();
			// collected whether or not it shows: it opens on what just happened
			this.profiler.setDrawn(this.drawn);
			this.profiler.addFrame(this.app.lastUpdateDelta, this.drawTime);
		}
		if (this.opened) {
			this.updateOverlay();
		}
	};

	/** the window or the canvas changed size: fit the game between the docks again */
	private readonly onResize = (): void => {
		if (this.opened) {
			this.fitViewport();
			this.profiler.render();
			this.updateOverlay();
		}
	};

	// The camera is the inspector's while the game is paused, and the game's
	// while it runs: a game that places its camera every frame would
	// otherwise fight the inspector over it, one frame each.
	private takeCamera(): void {
		if (this.view === null && this.opened && state.isPaused()) {
			this.view = createView(this.app.viewport, this.app.world);
		}
	}

	/** paused or running again: the camera changes hands */
	private readonly onPauseChange = (): void => {
		if (!this.opened) {
			return;
		}
		if (state.isPaused()) {
			this.takeCamera();
		} else {
			this.view?.release();
			this.view = null;
		}
		this.app.repaint();
		this.refresh();
		this.persist();
	};

	// Another level, or another batch of assets: the docks say so at once,
	// rather than at their next reading.
	private readonly onLevelLoaded = (): void => {
		if (this.opened) {
			this.refresh();
		}
	};

	/** another stage: its camera is the one to move now */
	private readonly onStateChange = (): void => {
		if (this.opened) {
			this.view?.abandon(this.app.viewport);
			this.view = null;
			this.takeCamera();
			this.refresh();
		}
	};
}
