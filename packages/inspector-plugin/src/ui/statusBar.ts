import { formatNumber } from "../format.ts";
import { el } from "./dom.ts";

/** what the status bar shows */
export interface StatusBarState {
	/** the frames drawn in the last second */
	fps: number;
	/** how long the last update took, in milliseconds */
	updateTime: number;
	/** how long the last draw took, in milliseconds */
	drawTime: number;
	/** how many renderables there are in the world */
	objects: number;
	/** how many of them a camera shows */
	drawn: number;
	/**
	 * how many draw calls the last frame made, or `null` where they cannot
	 * be counted
	 */
	drawCalls: number | null;
	/** whether the profiler is showing */
	profilerShowing: boolean;
	/** whether the Events panel is showing */
	eventsShowing: boolean;
	/** what is said of the watching of files, or an empty string for nothing */
	watching: string;
}

/** what the status bar's controls ask for */
export interface StatusBarActions {
	/** show or hide the profiler */
	onToggleProfiler: () => void;
	/** show or hide the Events panel */
	onToggleEvents: () => void;
}

/** the numbers the status bar prints */
type StatusNumbers = Omit<
	StatusBarState,
	"profilerShowing" | "eventsShowing" | "watching" | "drawCalls"
>;

/**
 * The strip under the viewport: how fast the game runs, how much it holds,
 * and the way into the profiler. It measures nothing itself: it prints the
 * numbers it is given.
 */
export class StatusBar {
	readonly element: HTMLElement;
	private readonly cells: Record<keyof StatusNumbers, HTMLElement>;
	private readonly profiler: HTMLButtonElement;
	private readonly events: HTMLButtonElement;
	private readonly watching: HTMLElement;
	private readonly drawCalls: HTMLElement;

	/** @param actions - what its button does */
	constructor(actions: StatusBarActions) {
		this.element = el("div", "mji-status");
		// `wide` for what a narrow screen has no room for
		const cell = (label: string, title: string, wide = false): HTMLElement => {
			const wrap = el(
				"span",
				wide ? "mji-status-item mji-wide-only" : "mji-status-item",
			);
			wrap.title = title;
			const value = el("b", "");
			wrap.append(value, ` ${label}`);
			this.element.append(wrap);
			return value;
		};
		this.cells = {
			fps: cell("fps", "Frames drawn in the last second"),
			updateTime: cell("ms update", "How long the last update took"),
			drawTime: cell("ms draw", "How long the last draw took"),
			objects: cell("objects", "Renderables in the world", true),
			drawn: cell("drawn", "Renderables a camera shows", true),
		};
		this.drawCalls = cell(
			"draw calls",
			"How many times the last frame asked the graphics card to draw: fewer is better, and batching is what keeps it low",
			true,
		);
		this.profiler = el("button", "mji-button mji-status-button", "Profiler");
		this.profiler.type = "button";
		this.profiler.title = "Frame times and memory, over time (P)";
		this.profiler.addEventListener("click", () => {
			actions.onToggleProfiler();
			this.profiler.blur();
		});
		this.events = el("button", "mji-button mji-status-button", "Events");
		this.events.type = "button";
		this.events.title = "The engine's events, as they are published (E)";
		this.events.addEventListener("click", () => {
			actions.onToggleEvents();
			this.events.blur();
		});
		this.watching = el("span", "mji-status-item mji-status-watch");
		this.watching.title =
			"The page is loaded again when one of its files changes";
		this.element.append(
			el("span", "mji-spacer"),
			this.watching,
			this.events,
			this.profiler,
		);
	}

	/**
	 * Print a state.
	 * @param state - the numbers to show
	 */
	update(state: StatusBarState): void {
		this.cells.fps.textContent = String(Math.round(state.fps));
		this.cells.updateTime.textContent = formatNumber(
			Math.round(state.updateTime * 10) / 10,
		);
		this.cells.drawTime.textContent = formatNumber(
			Math.round(state.drawTime * 10) / 10,
		);
		this.cells.objects.textContent = String(state.objects);
		this.cells.drawn.textContent = String(state.drawn);
		this.drawCalls.textContent =
			state.drawCalls === null ? "" : String(state.drawCalls);
		const calls = this.drawCalls.parentElement;
		if (calls !== null) {
			calls.hidden = state.drawCalls === null;
		}
		this.watching.textContent = state.watching;
		this.profiler.textContent = state.profilerShowing
			? "Profiler ▾"
			: "Profiler ▴";
		this.profiler.setAttribute("aria-pressed", String(state.profilerShowing));
		this.events.textContent = state.eventsShowing ? "Events ▾" : "Events ▴";
		this.events.setAttribute("aria-pressed", String(state.eventsShowing));
	}
}
