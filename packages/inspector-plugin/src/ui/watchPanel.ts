import type { Renderable } from "melonjs";
import { labelOf } from "../nodeKind.ts";
import type { Selection } from "../selection.ts";
import type { WatchList } from "../watchList.ts";
import { el } from "./dom.ts";
import { renderValue } from "./valueCell.ts";

/** what the Watch panel needs from outside */
export interface WatchPanelOptions {
	/** what is watched */
	watches: WatchList;
	/** the shared selection, which a click on a watch sets */
	selection: Selection;
	/** whether a renderable is still in the game: a watch on one that is not is dimmed */
	isAlive: (target: Renderable) => boolean;
}

/** shown in place of a value whose getter threw, or whose owner is gone */
const FAILED = "(could not be read)";
const GONE = "(gone)";

/**
 * The Watch panel, at the top of the Inspector dock: the values that were
 * pinned, each with the name of what it belongs to, read again as often as
 * the dock is. A click on one selects its owner, and its cross lets it go.
 * Hidden while nothing is watched.
 */
export class WatchPanel {
	readonly element: HTMLElement;
	private readonly options: WatchPanelOptions;
	private readonly rows: HTMLElement;
	private cells: HTMLElement[] = [];
	private collapsed = false;
	private built = "";
	private readonly stopListening: () => void;

	/** @param options - what is watched, and the selection to write */
	constructor(options: WatchPanelOptions) {
		this.options = options;
		this.element = el("div", "mji-watch");
		this.element.hidden = true;
		const title = el("div", "mji-group-title mji-watch-title");
		title.append(el("span", "mji-twisty", "▾"), el("span", "", "Watch"));
		const clear = el("span", "mji-watch-clear", "Clear");
		clear.title = "Stop watching everything";
		title.append(el("span", "mji-spacer"), clear);
		title.addEventListener("click", (event) => {
			if (event.target === clear) {
				options.watches.clear();
				return;
			}
			this.collapsed = !this.collapsed;
			this.built = "";
			this.refresh();
		});
		this.rows = el("div", "mji-group");
		this.rows.addEventListener("click", this.onClick);
		this.element.append(title, this.rows);
		this.stopListening = options.watches.onChange(() => {
			this.refresh();
		});
	}

	/** read the watched values again, and draw what changed */
	refresh(): void {
		const entries = this.options.watches.entries;
		this.element.hidden = entries.length === 0;
		const twisty = this.element.querySelector(".mji-twisty");
		if (twisty !== null) {
			twisty.textContent = this.collapsed ? "▸" : "▾";
		}
		// the rows are laid out again only when what is watched has changed
		const built = this.collapsed
			? "-"
			: entries
					.map(
						(watch) =>
							`${labelOf(watch.target)}|${watch.group}|${watch.property.label}`,
					)
					.join("\n");
		if (built !== this.built) {
			this.built = built;
			this.cells = [];
			this.rows.replaceChildren(
				...(this.collapsed
					? []
					: entries.map((watch, index) => {
							const row = el("div", "mji-prop mji-watch-row");
							row.dataset.index = String(index);
							const label = el("span", "mji-prop-label");
							label.append(
								el("b", "", labelOf(watch.target)),
								` ${watch.property.label}`,
							);
							label.title = `${labelOf(watch.target)}: ${watch.group}, ${watch.property.label}`;
							const cell = el("span", "mji-prop-value");
							this.cells.push(cell);
							const remove = el("span", "mji-pin mji-pinned", "✕");
							remove.title = "Stop watching";
							row.append(label, cell, remove);
							return row;
						})),
			);
		}
		if (this.collapsed) {
			return;
		}
		entries.forEach((watch, index) => {
			const cell = this.cells.at(index);
			if (cell === undefined) {
				return;
			}
			let value: unknown;
			if (!this.options.isAlive(watch.target)) {
				value = GONE;
			} else {
				try {
					value = watch.property.get(watch.target) ?? "";
				} catch {
					value = FAILED;
				}
			}
			renderValue(cell, value);
			cell.parentElement?.classList.toggle("mji-watch-gone", value === GONE);
		});
	}

	/** stop listening */
	destroy(): void {
		this.stopListening();
		this.cells = [];
		this.element.remove();
	}

	private readonly onClick = (event: MouseEvent): void => {
		const row =
			event.target instanceof Element
				? event.target.closest<HTMLElement>(".mji-watch-row")
				: null;
		const watch =
			row?.dataset.index === undefined
				? undefined
				: this.options.watches.entries.at(Number(row.dataset.index));
		if (watch === undefined) {
			return;
		}
		if (
			event.target instanceof Element &&
			event.target.closest(".mji-pin") !== null
		) {
			this.options.watches.remove(
				watch.target,
				watch.group,
				watch.property.label,
			);
		} else if (this.options.isAlive(watch.target)) {
			this.options.selection.set(watch.target);
		}
	};
}
