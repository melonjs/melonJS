import { Renderable } from "melonjs";
import { propertyFilter } from "../../properties/propertyFilter.ts";
import {
	type InnerValue,
	innerValues,
	isExpandable,
} from "../../properties/references.ts";
import { readValue } from "../../properties/rows.ts";
import type { WatchList } from "../../properties/watchList.ts";
import { classOf, labelOf } from "../../scene/nodeKind.ts";
import type { Selection } from "../../scene/selection.ts";
import type { InspectorGroup, InspectorProperty } from "../../types.ts";
import { formatValue } from "../../util/format.ts";
import { NodePath } from "../../util/nodePath.ts";
import { batch, Store } from "../../util/store.ts";
import type { DockSection } from "./sections/dockSection.ts";
import { WatchModel } from "./watchModel.ts";

/** what the Inspector panel needs from outside */
export interface InspectorModelOptions {
	/** the shared selection, whose renderable is shown */
	selection: Selection;
	/** the sections to show, read at each refresh */
	groups: InspectorGroup[];
	/** the name the selection goes by in the console, or `null` for none */
	consoleHandle: () => string | null;
	/** the values kept in view, which the pin on a row adds to and takes from */
	watches: WatchList;
	/**
	 * whether a renderable is still in the game: for the watches on it, and
	 * for a value that is one, which can then be gone to
	 */
	isAlive: (target: Renderable) => boolean;
	/** the sections that are more than rows of values: a preview, a source */
	widgets?: DockSection[];
}

/** a row as it shows: one value read from the selection */
export interface ShownRow {
	/** its section and its label: what it is pinned and opened by */
	key: string;
	label: string;
	property: InspectorProperty;
	/** the value, as it was last read */
	value: unknown;
	/** whether the value is a renderable that can be gone to */
	canJump: boolean;
	/** whether what is in the value shows under the row */
	open: boolean;
	/** what is in it, while it is open */
	inner: InnerValue[];
	/** whether the value is kept in view, in the Watch panel */
	pinned: boolean;
	/** false when the filter leaves it out */
	showing: boolean;
	/**
	 * All of the above as a text: two readings that are the same text are
	 * drawn the same, so the row is left alone.
	 */
	stamp: string;
}

/** what is laid out under the head, in order: a section of rows, or a widget */
export interface ShownSection {
	title: string;
	collapsed: boolean;
	/** the widget that draws it, or `null` for a section of rows */
	widget: DockSection | null;
	/** the keys of its rows, in order; none while it is closed */
	rows: string[];
}

/** one value read from the selection */
interface Entry {
	label: string;
	value: unknown;
	property: InspectorProperty;
}

/**
 * What the Inspector panel shows, read from the selection: its properties
 * in sections that open and close, read again a few times a second so that
 * a running game shows live values, with a filter over them.
 *
 * It reads and keeps; a component draws it. What is laid out (which
 * sections, which rows) has a number that changes only when it does, and
 * each row a stamp of what it shows: drawing again is asking each whether
 * its own changed. It knows nothing of the tree, of cameras or of the
 * game's canvas.
 */
export class InspectorModel extends Store {
	/** the watched values, shown over the sections */
	readonly watch: WatchModel;
	private readonly options: InspectorModelOptions;
	private readonly widgets: DockSection[];
	/** the sections shown closed, by title: kept from one selection to the next */
	private readonly collapsed = new Set<string>();
	/** the rows open on what their object holds, by section and label */
	private readonly opened = new Set<string>();
	private readonly stops: (() => void)[];
	private shownTarget: Renderable | null = null;
	private signature = "";
	private laidOut = 0;
	private shownSections: ShownSection[] = [];
	private rows = new Map<string, ShownRow>();
	/** the sections and widgets the filter keeps in sight, by title */
	private showing = new Set<string>();
	private nothingShows = false;
	private filterText = "";

	/** @param options - the selection to show and the sections to show it in */
	constructor(options: InspectorModelOptions) {
		super();
		this.options = options;
		this.widgets = options.widgets ?? [];
		this.watch = new WatchModel(options);
		this.stops = [
			// a pin changed hands: the rows show which are pinned
			options.watches.onChange(() => {
				this.refresh();
			}),
			options.selection.onChange(() => {
				this.refresh();
			}),
		];
		this.refresh();
	}

	/** the selection as it is laid out, or `null` while there is none */
	get target(): Renderable | null {
		return this.shownTarget;
	}

	/**
	 * A number that changes when what is laid out does: another selection,
	 * a section gained or lost a row, opened or closed.
	 */
	get layout(): number {
		return this.laidOut;
	}

	/** the sections and the widgets, in the order they are laid out */
	get sections(): readonly ShownSection[] {
		return this.shownSections;
	}

	/** the name the selection goes by in the console, or `null` for none */
	get consoleHandle(): string | null {
		return this.options.consoleHandle();
	}

	/** what the filter holds */
	get filter(): string {
		return this.filterText;
	}

	/** whether the filter leaves nothing of the selection in sight */
	get nothing(): boolean {
		return this.nothingShows;
	}

	/**
	 * A row, as it was last read.
	 * @param key - its section and its label
	 */
	row(key: string): ShownRow | undefined {
		return this.rows.get(key);
	}

	/**
	 * Whether the filter keeps a section, or a widget, in sight.
	 * @param title - its title
	 */
	isShowing(title: string): boolean {
		return this.showing.has(title);
	}

	/**
	 * Keep the rows whose name or value holds a text.
	 * @param text - what was typed in the filter
	 */
	setFilter(text: string): void {
		this.filterText = text;
		this.refresh();
	}

	/**
	 * Close a section that is open, open one that is closed.
	 * @param title - its title
	 */
	toggleSection(title: string): void {
		if (this.collapsed.has(title)) {
			this.collapsed.delete(title);
		} else {
			this.collapsed.add(title);
		}
		this.refresh();
	}

	/**
	 * Show what is in a row's object under it, or stop.
	 * @param key - the row
	 */
	toggleOpen(key: string): void {
		if (this.opened.has(key)) {
			this.opened.delete(key);
		} else {
			this.opened.add(key);
		}
		this.refresh();
	}

	/**
	 * Keep a row's value in view in the Watch panel, or let it go.
	 * @param key - the row
	 */
	togglePin(key: string): void {
		const target = this.options.selection.target;
		const row = this.rows.get(key);
		if (target !== null && row !== undefined) {
			this.options.watches.toggle(target, key.split("\n")[0], row.property);
		}
	}

	/**
	 * Select what a row's value leads to: the renderable it is, or a part
	 * of the path it is.
	 * @param key - the row
	 * @param crumb - for a path, which part, counted from the root
	 */
	follow(key: string, crumb?: number): void {
		const value = this.rows.get(key)?.value;
		let goTo: Renderable | undefined;
		if (crumb !== undefined && value instanceof NodePath) {
			goTo = value.nodes.at(crumb);
		} else if (crumb === undefined && value instanceof Renderable) {
			goTo = value;
		}
		if (goTo !== undefined && this.options.isAlive(goTo)) {
			this.options.selection.set(goTo);
		}
	}

	/** read the selection's values again, and tell of what changed */
	refresh(): void {
		// drawn once, the watches and the rows together
		batch(() => {
			this.watch.refresh();
			this.read();
			this.changed();
		});
	}

	/** stop listening */
	destroy(): void {
		for (const stop of this.stops) {
			stop();
		}
		this.watch.destroy();
		for (const widget of this.widgets) {
			widget.destroy();
		}
		this.rows = new Map();
		this.shownSections = [];
		this.shownTarget = null;
		this.forgetListeners();
	}

	private read(): void {
		const target = this.options.selection.target;
		if (target === null) {
			if (this.shownTarget !== null || this.signature !== "none") {
				this.shownTarget = null;
				this.signature = "none";
				// nor does a widget keep the last it showed
				for (const widget of this.widgets) {
					widget.show(null);
				}
				this.shownSections = [];
				this.rows = new Map();
				this.showing = new Set();
				this.nothingShows = false;
				this.laidOut++;
			}
			return;
		}
		const sections = this.readSections(target);
		const widgets = this.widgets.filter((widget) => widget.show(target));
		const signature = sections
			.map((section) => {
				const labels = this.collapsed.has(section.title)
					? "-"
					: section.entries.map((entry) => entry.label).join(",");
				return `${section.title}:${labels}`;
			})
			.concat(
				labelOf(target),
				classOf(target),
				...widgets.map(
					(widget) =>
						`${widget.title}:${String(this.collapsed.has(widget.title))}`,
				),
			)
			.join("\n");
		if (target !== this.shownTarget || signature !== this.signature) {
			this.shownTarget = target;
			this.signature = signature;
			this.shownSections = this.layOut(sections, widgets);
			this.laidOut++;
		}
		for (const widget of widgets) {
			if (!this.collapsed.has(widget.title)) {
				widget.refresh();
			}
		}
		// the values, and what the filter keeps of them
		const match = propertyFilter(this.filterText);
		const rows = new Map<string, ShownRow>();
		const showing = new Set<string>();
		let kept = 0;
		for (const section of sections) {
			let count = 0;
			if (this.collapsed.has(section.title)) {
				// closed: it stays in sight if what is in it would
				count =
					match === null
						? 1
						: section.entries.filter((entry) =>
								match(entry.label, formatValue(entry.value)),
							).length;
			} else {
				for (const entry of section.entries) {
					const row = this.readRow(target, section.title, entry);
					row.showing =
						match === null || match(entry.label, formatValue(entry.value));
					row.stamp += row.showing ? "" : "\nhidden";
					rows.set(row.key, row);
					count += row.showing ? 1 : 0;
				}
			}
			if (count > 0) {
				showing.add(section.title);
			}
			kept += count;
		}
		for (const widget of widgets) {
			// a preview has no row to match: it shows for its own name
			if (match === null || match(widget.title, "")) {
				showing.add(widget.title);
				kept++;
			}
		}
		this.rows = rows;
		this.showing = showing;
		this.nothingShows = kept === 0;
	}

	private readSections(
		target: Renderable,
	): { title: string; entries: Entry[] }[] {
		const sections: { title: string; entries: Entry[] }[] = [];
		for (const group of this.options.groups) {
			const entries: Entry[] = [];
			let properties: InspectorProperty[];
			try {
				properties = group.properties(target);
			} catch {
				// a section that cannot say what it shows for this one shows
				// nothing: the others still do
				properties = [];
			}
			for (const property of properties) {
				const value = readValue(property, target);
				if (value !== undefined) {
					entries.push({ label: property.label, value, property });
				}
			}
			if (entries.length > 0) {
				sections.push({ title: group.title, entries });
			}
		}
		return sections;
	}

	// a value as its row shows it, and what is in it while the row is open
	private readRow(target: Renderable, section: string, entry: Entry): ShownRow {
		const { value } = entry;
		const key = `${section}\n${entry.label}`;
		const expandable = isExpandable(value);
		const open = this.opened.has(key) && expandable;
		const canJump = value instanceof Renderable && this.options.isAlive(value);
		const inner = open ? innerValues(value) : [];
		const pinned = this.options.watches.has(target, section, entry.label);
		const stamp = [
			formatValue(value),
			canJump ? "j" : "",
			expandable ? `o${String(open)}` : "",
			pinned ? "p" : "",
			...inner.map((line) => line.join("\t")),
		].join("\n");
		return {
			key,
			label: entry.label,
			property: entry.property,
			value,
			canJump,
			open,
			inner,
			pinned,
			showing: true,
			stamp,
		};
	}

	// A widget comes after the section it names, or first when that one is
	// not shown.
	private layOut(
		sections: { title: string; entries: Entry[] }[],
		widgets: DockSection[],
	): ShownSection[] {
		const shown: ShownSection[] = [];
		const pending = new Set(widgets);
		const place = (after: string | null): void => {
			for (const widget of pending) {
				const known = sections.some(
					(section) => section.title === widget.after,
				);
				if (after === null ? !known : widget.after === after) {
					pending.delete(widget);
					shown.push({
						title: widget.title,
						collapsed: this.collapsed.has(widget.title),
						widget,
						rows: [],
					});
				}
			}
		};
		place(null);
		for (const section of sections) {
			const collapsed = this.collapsed.has(section.title);
			shown.push({
				title: section.title,
				collapsed,
				widget: null,
				rows: collapsed
					? []
					: section.entries.map((entry) => `${section.title}\n${entry.label}`),
			});
			place(section.title);
		}
		return shown;
	}
}
