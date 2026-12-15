import type { EventLog, LoggedEvent } from "../eventLog.ts";
import { el } from "./dom.ts";

/** how many rows the list shows: the latest */
const ROWS = 200;

// "12.345 s": when an event happened, since the page loaded
function clock(time: number): string {
	return `${(time / 1000).toFixed(3)} s`;
}

/**
 * The Events panel, under the viewport: the engine's events as they are
 * published, the latest at the bottom, with a filter. It shows the log it is
 * given, and changes nothing but what that log keeps.
 */
export class EventsPanel {
	readonly element: HTMLElement;
	private readonly log: EventLog;
	private readonly list: HTMLElement;
	private readonly filter: HTMLInputElement;
	private readonly count: HTMLElement;
	private readonly pause: HTMLButtonElement;
	private readonly everyFrame: HTMLInputElement;
	private drawn = "";

	/** @param log - the events to show */
	constructor(log: EventLog) {
		this.log = log;
		this.element = el("div", "mji-profiler mji-events");
		this.element.hidden = true;

		const bar = el("div", "mji-events-bar");
		this.filter = el("input", "mji-filter mji-events-filter");
		this.filter.type = "search";
		this.filter.placeholder = "Filter events";
		this.filter.setAttribute("aria-label", "Filter events");
		this.filter.addEventListener("input", () => {
			this.render();
		});

		const label = el("label", "mji-events-option");
		label.title =
			"Also keep the events published every frame: GAME_UPDATE, POINTERMOVE, WORLD_STEP...";
		this.everyFrame = el("input", "");
		this.everyFrame.type = "checkbox";
		this.everyFrame.addEventListener("change", () => {
			log.includeEveryFrame(this.everyFrame.checked);
			this.render();
		});
		label.append(this.everyFrame, " every frame");

		this.pause = el("button", "mji-button", "Pause");
		this.pause.type = "button";
		this.pause.addEventListener("click", () => {
			log.pause(!log.isPaused);
			this.pause.blur();
			this.render();
		});
		const clear = el("button", "mji-button", "Clear");
		clear.type = "button";
		clear.addEventListener("click", () => {
			log.clear();
			clear.blur();
			this.render();
		});
		this.count = el("span", "mji-graph-note");
		bar.append(
			el("b", "mji-events-title", "Events"),
			this.filter,
			label,
			this.pause,
			clear,
			el("span", "mji-spacer"),
			this.count,
		);

		this.list = el("div", "mji-events-list");
		this.element.append(bar, this.list);
	}

	/** whether the panel is showing */
	get showing(): boolean {
		return !this.element.hidden;
	}

	/**
	 * Show the panel, or hide it. The log goes on while it is hidden, so
	 * that it opens on what just happened.
	 * @param show - true to show it
	 */
	setShowing(show: boolean): void {
		this.element.hidden = !show;
		if (show) {
			this.drawn = "";
			this.render();
		}
	}

	/** draw the list again, when the log or the filter changed */
	render(): void {
		if (!this.showing) {
			return;
		}
		const wanted = this.filter.value.trim().toLowerCase();
		const signature = `${String(this.log.version)}\n${wanted}`;
		if (signature === this.drawn) {
			return;
		}
		this.drawn = signature;
		this.everyFrame.checked = this.log.includesEveryFrame;
		this.pause.textContent = this.log.isPaused ? "Resume" : "Pause";
		this.pause.setAttribute("aria-pressed", String(this.log.isPaused));

		const matching =
			wanted === ""
				? this.log.entries
				: this.log.entries.filter((entry) =>
						`${entry.name} ${entry.detail}`.toLowerCase().includes(wanted),
					);
		// at the bottom: stay there as events come in
		const follow =
			this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 8;
		const rows = matching.slice(-ROWS).map((entry) => this.row(entry));
		if (rows.length === 0) {
			rows.push(
				el(
					"div",
					"mji-empty",
					this.log.entries.length === 0
						? "No event yet. The engine's events are listed here as they are published."
						: "No event matches the filter.",
				),
			);
		}
		this.list.replaceChildren(...rows);
		if (follow) {
			this.list.scrollTop = this.list.scrollHeight;
		}
		const paused = this.log.isPaused ? "paused · " : "";
		this.count.textContent =
			matching.length === this.log.entries.length
				? `${paused}${String(matching.length)} events`
				: `${paused}${String(matching.length)} of ${String(this.log.entries.length)} events`;
	}

	private row(entry: LoggedEvent): HTMLElement {
		const row = el("div", "mji-event");
		row.append(
			el("span", "mji-event-time", clock(entry.time)),
			el("span", "mji-event-name", entry.name),
			el("span", "mji-event-detail", entry.detail),
		);
		if (entry.count > 1) {
			const count = el("span", "mji-event-count", `×${String(entry.count)}`);
			count.title = `Published ${String(entry.count)} times in a row with the same values`;
			row.append(count);
		}
		row.title = `event.${entry.name}${entry.detail === "" ? "" : `  (${entry.detail})`}`;
		return row;
	}
}
