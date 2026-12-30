import {
	type Application,
	audio,
	type Renderable,
	state,
	timer,
} from "melonjs";
import { allSuns, type Sun } from "../../geometry/lightGizmos.ts";
import type { Orientation } from "../../geometry/orientation.ts";
import { countScene } from "../../geometry/sceneOverlays.ts";
import {
	addressRenderer,
	audioState,
	cannotUse,
	RENDERERS,
	type RendererChoice,
	rendererLabel,
	rendererOf,
} from "../../perf/backends.ts";
import type { FrameMeter } from "../../perf/frameMeter.ts";
import type { ProfilerData } from "../../perf/profilerData.ts";
import type { Selection } from "../../scene/selection.ts";
import type { SelectionHistory } from "../../scene/selectionHistory.ts";
import { batch, Cell } from "../../util/store.ts";
import type { CameraHold } from "../../view/cameraHold.ts";
import type { ViewSettings } from "../../view/viewSettings.ts";
import type { DockLayout } from "../docks/dockLayout.ts";
import type { BottomPanels } from "../panels/bottomPanels.ts";
import type { StatusBarState } from "./statusBar.tsx";
import type { ToolbarState } from "./toolbar.tsx";
import type { ViewBarState } from "./viewBar.tsx";

/** what the bars are worked out from */
export interface BarsSources {
	app: Application;
	selection: Selection;
	history: SelectionHistory;
	/** whether a renderable is still part of the game */
	isAlive: (target: Renderable) => boolean;
	camera: CameraHold;
	layout: DockLayout;
	settings: ViewSettings;
	panels: BottomPanels<"profiler" | "events">;
	/** what the last frame took */
	meter: FrameMeter;
	/** what the last few took, as its panel shows */
	profiler: ProfilerData;
	/** what is said of the watching of files, or an empty string for nothing */
	watching: () => string;
	/** what went wrong and is worth saying, or an empty string for nothing */
	notice: () => string;
	/** the key that closes the inspector, as it is printed on a keyboard */
	toggleKey: string;
}

// whether two states hold the same values, key by key
function sameValues(before: object, next: object): boolean {
	const old = before as Record<string, unknown>;
	return Object.entries(next).every(([key, value]) =>
		Object.is(old[key], value),
	);
}

// Give a cell a state only when one of its values is another: a bar whose
// state is the same is not drawn again.
function setIfChanged<T extends object>(cell: Cell<T>, next: T): void {
	if (!sameValues(cell.value, next)) {
		cell.set(next);
	}
}

/**
 * What the bars and the gizmo show, worked out from the state of everything
 * else: whether the game is paused, whether there is somewhere to go back
 * to, how far in the view is, how fast the game runs. Much of it is the
 * engine's or the game's and tells nobody when it changes, so it is read
 * when asked ({@link BarsModel#update}): each time the scene is read, and
 * after what a bar shows was changed. A bar is told only when what it
 * shows is another.
 */
export class BarsModel {
	readonly toolbar: Cell<ToolbarState>;
	readonly viewBar: Cell<ViewBarState>;
	readonly status: Cell<StatusBarState>;
	/** where the world's axes point in the view, or `null` in 2D */
	readonly orientation = new Cell<Orientation | null>(null);
	/** the directional lights the gizmo shows, while the lights are drawn */
	readonly suns = new Cell<Sun[]>([]);
	private readonly sources: BarsSources;

	/** @param sources - what to read */
	constructor(sources: BarsSources) {
		this.sources = sources;
		this.toolbar = new Cell(this.toolbarState());
		this.viewBar = new Cell(this.viewBarState());
		this.status = new Cell(this.statusState());
	}

	/** read everything again, and tell the bars whose state changed */
	update(): void {
		batch(() => {
			setIfChanged(this.toolbar, this.toolbarState());
			setIfChanged(this.viewBar, this.viewBarState());
			setIfChanged(this.status, this.statusState());
			this.orientation.set(this.sources.camera.view?.orientation() ?? null);
			this.updateSuns();
		});
	}

	// a day and night cycle turns them: read each time, told only on a change
	private updateSuns(): void {
		const { app, selection, settings } = this.sources;
		const suns = settings.overlays.lights
			? allSuns(app.world, selection.target)
			: [];
		const before = this.suns.value;
		if (
			suns.length !== before.length ||
			suns.some((sun, i) => !sameValues(before[i], sun))
		) {
			this.suns.set(suns);
		}
	}

	private toolbarState(): ToolbarState {
		const { selection, history, isAlive, camera, layout, settings } =
			this.sources;
		const selected = selection.target;
		return {
			paused: state.isPaused(),
			hasSelection: selected !== null,
			canMoveView: camera.view !== null,
			sceneShowing: layout.isShowing("scene"),
			inspectorShowing: layout.isShowing("inspector"),
			toggleKey: this.sources.toggleKey,
			canGoBack: history.canGoBack(isAlive, selected),
			canGoForward: history.canGoForward(isAlive),
			picking: state.isPaused()
				? settings.picking.paused
				: settings.picking.running,
		};
	}

	private viewBarState(): ViewBarState {
		const { camera, settings } = this.sources;
		return {
			readout: camera.view?.readout ?? null,
			overlays: settings.overlays,
			outline: settings.outline,
		};
	}

	private statusState(): StatusBarState {
		const { app, meter, profiler, panels } = this.sources;
		const frame = meter.last;
		return {
			fps: timer.fps,
			// one frame alone reads in steps of the browser's clock: 0.1 ms in
			// Chrome, a whole one in Safari
			updateTime: profiler.updates.mean(),
			drawTime: profiler.draws.mean(),
			...countScene(app.world),
			drawCalls: frame.drawn === null ? null : frame.drawn.calls,
			profilerShowing: panels.isShowing("profiler"),
			eventsShowing: panels.isShowing("events"),
			watching: this.sources.watching(),
			notice: this.sources.notice(),
			renderer: rendererLabel(app),
			forced: addressRenderer(globalThis.location.hash),
			audio: audio.getBackend(),
			audioState: audioState(),
		};
	}

	/**
	 * The renderers the page can be loaded again on, each with why it
	 * cannot be where it cannot. Asked when the menu opens: whether the
	 * browser gives a WebGPU adapter is only known by asking it for one.
	 * @returns the renderers, in the order the menu lists them
	 */
	async renderers(): Promise<RendererChoice[]> {
		const { app } = this.sources;
		const current = rendererOf(app);
		return Promise.all(
			RENDERERS.map(async ({ name, label }) => ({
				name,
				label,
				current: name === current,
				unavailable: await cannotUse(name, app),
			})),
		);
	}
}
