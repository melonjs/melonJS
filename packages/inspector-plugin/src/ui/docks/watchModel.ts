import type { Renderable } from "melonjs";
import { readValue } from "../../properties/rows.ts";
import type { Watch, WatchList } from "../../properties/watchList.ts";
import { labelOf } from "../../scene/nodeKind.ts";
import type { Selection } from "../../scene/selection.ts";
import { formatValue } from "../../util/format.ts";
import { idOf } from "../../util/identity.ts";
import { Store } from "../../util/store.ts";

/** what the Watch panel needs from outside */
export interface WatchModelOptions {
	/** what is watched */
	watches: WatchList;
	/** the shared selection, which a click on a watch sets */
	selection: Selection;
	/** whether a renderable is still in the game: a watch on one that is not is dimmed */
	isAlive: (target: Renderable) => boolean;
}

/** shown in place of a value whose owner is gone */
const GONE = "(gone)";

/** a watched value as it shows */
export interface ShownWatch {
	watch: Watch;
	/** what tells it from the others, for as long as it is watched */
	key: string;
	/** the name of what it belongs to */
	owner: string;
	/** the value as it was last read, or a text saying its owner is gone */
	value: unknown;
	gone: boolean;
	/** the value as it reads: the row is drawn again when this changes */
	stamp: string;
}

/**
 * What the Watch panel shows: the values that were pinned, each with the
 * name of what it belongs to, read again when the dock it is in is. It
 * reads and keeps; a component draws it.
 */
export class WatchModel extends Store {
	private readonly options: WatchModelOptions;
	private shown: ShownWatch[] = [];
	private closed = false;
	private built = "";
	private laidOut = 0;

	/** @param options - what is watched, and the selection to write */
	constructor(options: WatchModelOptions) {
		super();
		this.options = options;
	}

	/** the watched values, in the order they were pinned */
	get entries(): readonly ShownWatch[] {
		return this.shown;
	}

	/** whether the panel is closed on its title */
	get collapsed(): boolean {
		return this.closed;
	}

	/** a number that changes when what is watched, or by what name, does */
	get layout(): number {
		return this.laidOut;
	}

	/** close the panel on its title, or open it */
	toggle(): void {
		this.closed = !this.closed;
		this.refresh();
	}

	/** stop watching everything */
	clear(): void {
		this.options.watches.clear();
	}

	/**
	 * Stop watching one value.
	 * @param shown - the value
	 */
	remove(shown: ShownWatch): void {
		const { target, group, property } = shown.watch;
		this.options.watches.remove(target, group, property.label);
	}

	/**
	 * Select what a watched value belongs to, while it is in the game.
	 * @param shown - the value
	 */
	select(shown: ShownWatch): void {
		if (this.options.isAlive(shown.watch.target)) {
			this.options.selection.set(shown.watch.target);
		}
	}

	/** read the watched values again, and tell of what changed */
	refresh(): void {
		this.shown = this.options.watches.entries.map((watch) => {
			const owner = labelOf(watch.target);
			const gone = !this.options.isAlive(watch.target);
			const value = gone
				? GONE
				: (readValue(watch.property, watch.target) ?? "");
			return {
				watch,
				key: `${String(idOf(watch.target))}|${watch.group}|${watch.property.label}`,
				owner,
				value,
				gone,
				stamp: `${formatValue(value)}\n${String(gone)}`,
			};
		});
		// laid out again only when what is watched has changed
		const built = `${String(this.closed)}\n${this.shown
			.map((shown) => `${shown.key}|${shown.owner}`)
			.join("\n")}`;
		if (built !== this.built) {
			this.built = built;
			this.laidOut++;
		}
		this.changed();
	}

	/** forget what was read, and who listens */
	destroy(): void {
		this.shown = [];
		this.forgetListeners();
	}
}
