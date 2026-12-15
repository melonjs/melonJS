import {
	type Application,
	type Container,
	event,
	input,
	plugin,
	type Renderable,
	state,
	utils,
	version,
} from "melonjs";
import packageJson from "../package.json" with { type: "json" };
import { CanvasSpace } from "./canvasSpace.ts";
import { labelOf, parentOf } from "./nodeKind.ts";
import { pickAll } from "./picking.ts";
import { PointerController } from "./pointerController.ts";
import { defaultGroups } from "./properties.ts";
import { screenBoundsOf } from "./screenBounds.ts";
import { Selection } from "./selection.ts";
import type { InspectorGroup, InspectorPluginOptions } from "./types.ts";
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
import { ViewportFit } from "./ui/viewportFit.ts";
import { createView, type ViewControl } from "./view/viewControl.ts";

/** how often the docks read the scene again, in milliseconds */
const REFRESH_INTERVAL = 250;
/** how far apart, in screen pixels, two clicks are still on the same spot */
const SAME_SPOT = 3;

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
	readonly groups: InspectorGroup[] = defaultGroups();

	/** what is selected: read it, set it, or listen to it */
	readonly selection = new Selection();

	private readonly toggleKey: number;
	private readonly pauseOnOpen: boolean;
	private readonly space: CanvasSpace;
	/** the camera, while the inspector holds it */
	private view: ViewControl | null = null;
	private readonly pointer: PointerController;
	private readonly root: HTMLElement;
	private readonly toolbar: Toolbar;
	private readonly sceneDock: SceneDock;
	private readonly inspectorDock: InspectorDock;
	private readonly overlay: SelectionOverlay;
	private readonly fit: ViewportFit;
	private opened = false;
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

		this.toggleKey = options.toggleKey ?? input.KEY.I;
		this.pauseOnOpen = options.pause ?? true;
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
				this.refresh();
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
		});
		this.sceneDock = new SceneDock({
			root: () => this.app.world,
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
		event.on(event.GAME_AFTER_DRAW, this.onAfterDraw);
		event.on(event.STATE_CHANGE, this.onStateChange);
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
		this.view = createView(this.app.viewport, this.app.world);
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
		event.off(event.GAME_AFTER_DRAW, this.onAfterDraw);
		event.off(event.STATE_CHANGE, this.onStateChange);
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
		const sameSpot =
			Math.hypot(x - this.lastClick.x, y - this.lastClick.y) <= SAME_SPOT;
		this.lastClick = { x, y };
		const current = this.selection.target;
		const index = current === null ? -1 : hits.indexOf(current);
		if (hits.length === 0) {
			this.selection.set(null);
		} else if (sameSpot && index !== -1) {
			this.selection.set(hits[(index + 1) % hits.length]);
		} else {
			this.selection.set(hits[0]);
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
		this.fit.apply({
			top: TOOLBAR_HEIGHT,
			left: SCENE_WIDTH,
			right: INSPECTOR_WIDTH,
			bottom: 0,
		});
	}

	private updateToolbar(): void {
		this.toolbar.update({
			paused: state.isPaused(),
			readout: this.view?.readout ?? "",
			hasSelection: this.selection.target !== null,
			toggleKey: keyName(this.toggleKey),
		});
	}

	private updateOverlay(): void {
		const target = this.selection.target;
		if (target === null || !this.opened) {
			this.overlay.show(null);
			return;
		}
		this.overlay.show(
			screenBoundsOf(target, this.app.viewport, this.app.world),
			labelOf(target),
		);
	}

	private readonly onKeyDown = (
		_action: string | undefined,
		keyCode: number,
	): void => {
		if (keyCode === this.toggleKey) {
			this.toggle();
		} else if (this.opened && keyCode === input.KEY.ESC) {
			this.selection.set(null);
		} else if (this.opened && keyCode === input.KEY.F) {
			this.frameSelection();
		}
	};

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

	/** another stage: its camera is the one to move now */
	private readonly onStateChange = (): void => {
		if (this.opened) {
			this.view?.abandon(this.app.viewport);
			this.view = createView(this.app.viewport, this.app.world);
			this.refresh();
		}
	};
}
