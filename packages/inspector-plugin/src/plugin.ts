import {
	type Application,
	Camera2d,
	type Container,
	event,
	input,
	plugin,
	type Renderable,
	state,
	timer,
	utils,
	version,
} from "melonjs";
import packageJson from "../package.json" with { type: "json" };
import { allBounds } from "./allBounds.ts";
import { bodyOutlines } from "./bodyOutlines.ts";
import { CanvasSpace } from "./canvasSpace.ts";
import { registerClassNames } from "./classNames.ts";
import { labelOf, parentOf } from "./nodeKind.ts";
import { pickAll } from "./picking.ts";
import { PointerController } from "./pointerController.ts";
import { defaultGroups, type PickContext } from "./properties.ts";
import { type ScreenRect, screenBoundsOf } from "./screenBounds.ts";
import { Selection } from "./selection.ts";
import type { InspectorGroup, InspectorPluginOptions } from "./types.ts";
import { AxisGizmo } from "./ui/axisGizmo.ts";
import { DockLayout } from "./ui/dockLayout.ts";
import { el } from "./ui/dom.ts";
import { InspectorDock } from "./ui/inspectorDock.ts";
import { SceneDock } from "./ui/sceneDock.ts";
import { SelectionOverlay } from "./ui/selectionOverlay.ts";
import {
	INSPECTOR_WIDTH,
	installTheme,
	SCENE_WIDTH,
	TOOLBAR_HEIGHT,
} from "./ui/theme.ts";
import { Toolbar } from "./ui/toolbar.ts";
import { ViewBar } from "./ui/viewBar.ts";
import { ViewportFit } from "./ui/viewportFit.ts";
import { createView, type ViewControl } from "./view/viewControl.ts";

/** how often the docks read the scene again, in milliseconds */
const REFRESH_INTERVAL = 250;
/** how far apart, in screen pixels, two clicks are still on the same spot */
const SAME_SPOT = 3;
/** how far an arrow key moves the view, in screen pixels */
const KEY_STEP = 40;
/** how much further a drag on the orientation gizmo turns the view */
const GIZMO_DRAG = 2;

/** the oldest melonJS the plugin works with: its peer dependency */
function minimumEngineVersion(): string {
	const range = packageJson.peerDependencies.melonjs;
	return range.match(/\d+\.\d+\.\d+/)?.[0] ?? range;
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
	private readonly inspectorDock: InspectorDock;
	private readonly overlay: SelectionOverlay;
	private readonly fit: ViewportFit;
	/** whether the bounding box of everything on screen is drawn */
	private showsBounds: boolean;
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
		this.showsBounds = options.bounds ?? false;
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
			onToggleBounds: () => {
				this.toggleBounds();
			},
			onToggleScene: () => {
				this.layout.toggle("scene");
			},
			onToggleInspector: () => {
				this.layout.toggle("inspector");
			},
		});
		this.viewBar = new ViewBar({
			onStep: (closer) => {
				this.view?.step(closer);
				this.viewChanged();
			},
			onReset: () => {
				this.resetView();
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
		});
		this.inspectorDock = new InspectorDock({
			selection: this.selection,
			groups: this.groups,
		});
		this.overlay = new SelectionOverlay(this.space);
		this.fit = new ViewportFit(this.space.canvas);

		this.root = el("div", "mji");
		this.root.hidden = true;
		this.root.append(
			this.overlay.element,
			this.sceneDock.element,
			this.inspectorDock.element,
			this.toolbar.element,
			this.viewBar.element,
			this.gizmo.element,
		);
		this.layout = new DockLayout(
			this.root,
			{ scene: this.sceneDock.element, inspector: this.inspectorDock.element },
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

		const onSelect = options.onSelect;
		this.selection.onChange((target) => {
			this.updateOverlay();
			this.updateToolbar();
			onSelect?.(target);
		});

		event.on(event.KEYDOWN, this.onKeyDown);
		event.on(event.KEYUP, this.onKeyUp);
		event.on(event.GAME_AFTER_DRAW, this.onAfterDraw);
		event.on(event.STATE_CHANGE, this.onStateChange);
		event.on(event.STATE_PAUSE, this.onPauseChange);
		event.on(event.STATE_RESUME, this.onPauseChange);
		event.on(event.CANVAS_ONRESIZE, this.onResize);
		globalThis.addEventListener("resize", this.onResize);

		if (options.open === true) {
			this.open();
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
		this.pointer.enable();
		this.root.hidden = false;
		this.fitViewport();
		this.timer = setInterval(() => {
			this.refresh();
		}, REFRESH_INTERVAL);
		this.refresh();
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
		this.pointer.disable();
		this.view?.release();
		this.view = null;
		if (!this.wasPaused && state.isPaused()) {
			state.resume();
		}
		this.app.repaint();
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
	 * Draw the bounding box of everything on screen, or stop drawing them:
	 * the toolbar's Bounds button, and the B key.
	 * @param [show] - true to draw them, false not to; the other way round
	 * when left out
	 */
	toggleBounds(show = !this.showsBounds): void {
		this.showsBounds = show;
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
		this.destroyed = true;
		event.off(event.KEYDOWN, this.onKeyDown);
		event.off(event.KEYUP, this.onKeyUp);
		event.off(event.GAME_AFTER_DRAW, this.onAfterDraw);
		event.off(event.STATE_CHANGE, this.onStateChange);
		event.off(event.STATE_PAUSE, this.onPauseChange);
		event.off(event.STATE_RESUME, this.onPauseChange);
		event.off(event.CANVAS_ONRESIZE, this.onResize);
		globalThis.removeEventListener("resize", this.onResize);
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
		this.dropStaleSelection();
		this.sceneDock.refresh();
		this.inspectorDock.refresh();
		this.updateToolbar();
		this.updateOverlay();
	}

	/** a selection that left the world is no longer one */
	private dropStaleSelection(): void {
		const target = this.selection.target;
		if (target === null) {
			return;
		}
		if (target instanceof Camera2d && this.cameras().includes(target)) {
			return;
		}
		const world: Container = this.app.world;
		let node: Renderable | undefined = target;
		while (node !== undefined && node !== world) {
			node = parentOf(node);
		}
		if (node === undefined) {
			this.selection.set(null);
		}
	}

	// show the game between the docks, under the toolbar
	private fitViewport(): void {
		const widths = this.layout.widths();
		this.fit.apply({
			top: TOOLBAR_HEIGHT,
			left: widths.scene,
			right: widths.inspector,
			bottom: 0,
		});
	}

	private updateToolbar(): void {
		this.toolbar.update({
			paused: state.isPaused(),
			hasSelection: this.selection.target !== null,
			canMoveView: this.view !== null,
			fps: timer.fps,
			boundsShowing: this.showsBounds,
			sceneShowing: this.layout.isShowing("scene"),
			inspectorShowing: this.layout.isShowing("inspector"),
			toggleKey: keyName(this.toggleKey),
		});
		this.viewBar.update({
			readout: this.view?.readout ?? null,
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
		this.overlay.showBounds(
			this.opened && this.showsBounds
				? allBounds(this.app.world, this.app.viewport, width, height)
				: [],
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
		this.overlay.showShapes(
			bodyOutlines(target, this.app.viewport, this.app.world),
		);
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
					this.toggleBounds();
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

	/** a frame was drawn: the selection may have moved on the screen */
	private readonly onAfterDraw = (): void => {
		if (this.opened) {
			this.updateOverlay();
		}
	};

	/** the window or the canvas changed size: fit the game between the docks again */
	private readonly onResize = (): void => {
		if (this.opened) {
			this.fitViewport();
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
