import { Renderable } from "melonjs";
import { propertyFilter } from "../../properties/propertyFilter.ts";
import { innerValues, isExpandable } from "../../properties/references.ts";
import { readValue } from "../../properties/rows.ts";
import type { WatchList } from "../../properties/watchList.ts";
import { classOf, kindOf, labelOf, nameOf } from "../../scene/nodeKind.ts";
import type { Selection } from "../../scene/selection.ts";
import type { InspectorGroup, InspectorProperty } from "../../types.ts";
import { formatValue } from "../../util/format.ts";
import { NodePath } from "../../util/nodePath.ts";
import { el } from "../widgets/dom.ts";
import { filterInput } from "../widgets/filterInput.ts";
import { sectionOf, sectionTitle } from "../widgets/sectionTitle.ts";
import {
	PIN,
	propertyRow,
	renderInner,
	renderValue,
} from "../widgets/valueCell.ts";
import type { DockWidget } from "./sections/dockWidget.ts";
import { WatchPanel } from "./watchPanel.ts";

/** what the Inspector panel needs from outside */
export interface InspectorDockOptions {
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
	widgets?: DockWidget[];
}

/** one value read from the selection */
interface Entry {
	label: string;
	value: unknown;
	property: InspectorProperty;
}

/** one section, with what it shows now */
interface Section {
	title: string;
	entries: Entry[];
}

/** a row as it is laid out: where its value is written, and what it last was */
interface ShownRow {
	row: HTMLElement;
	cell: HTMLElement;
	/** its section and its label: what it is pinned and opened by */
	key: string;
	/** the value it showed when last read, for a click on it */
	value: unknown;
	/** the lines under it, while it is open on an object */
	inner: HTMLElement | null;
}

/** a section as it is laid out: its heading, and what is under it */
interface ShownSection {
	heading: HTMLElement;
	body: HTMLElement | null;
}

/**
 * The Inspector panel: the selected renderable's properties, in collapsible
 * sections, read again a few times a second so that a running game shows
 * live values, with a filter over them. It reads the selection and the
 * groups it is given, and gives each widget its place among them; it knows
 * nothing of what a widget shows, of the tree, of cameras or of the game's
 * canvas.
 */
export class InspectorDock {
	/** the panel, to put in a dock */
	readonly element: HTMLElement;
	private readonly options: InspectorDockOptions;
	private readonly scroll: HTMLElement;
	private readonly filter: HTMLInputElement;
	private readonly watchPanel: WatchPanel;
	/** the sections that are more than rows: a preview, a source */
	private readonly widgets: DockWidget[];
	/** the properties of the rows shown, by section and label, for their pins */
	private readonly shownProperties = new Map<string, InspectorProperty>();
	private readonly stopWatching: () => void;
	/** the sections shown closed, by title: kept from one selection to the next */
	private readonly collapsed = new Set<string>();
	/** the rows open on what their object holds, by section and label */
	private readonly opened = new Set<string>();
	/** the rows, in the order the sections give them */
	private rows: ShownRow[] = [];
	/** the sections and the widgets laid out, by title */
	private readonly laidOut = new Map<string, ShownSection>();
	/** said when the filter leaves nothing */
	private readonly nothing: HTMLElement;
	private shown: Renderable | null = null;
	private signature = "";
	private readonly stopListening: () => void;

	/** @param options - the selection to show and the sections to show it in */
	constructor(options: InspectorDockOptions) {
		this.options = options;
		this.widgets = options.widgets ?? [];
		this.element = el("div", "mji-body mji-inspector-body");
		this.filter = filterInput("Filter properties", () => {
			this.refresh();
		});
		this.filter.title =
			"Keep the rows whose name or value holds this; a|b keeps either";
		this.scroll = el("div", "mji-scroll");
		this.scroll.addEventListener("click", this.onClick);
		this.nothing = el("div", "mji-nothing", "No property matches the filter.");
		this.watchPanel = new WatchPanel({
			watches: options.watches,
			selection: options.selection,
			isAlive: options.isAlive,
		});
		this.element.append(this.filter, this.watchPanel.element, this.scroll);
		// a pin changed hands: the rows show which are pinned
		this.stopWatching = options.watches.onChange(() => {
			this.signature = "";
			this.refresh();
		});

		this.stopListening = options.selection.onChange(() => {
			this.refresh();
		});
		this.refresh();
	}

	/** read the selection's values again, and draw what changed */
	refresh(): void {
		this.watchPanel.refresh();
		const target = this.options.selection.target;
		if (target === null) {
			if (this.shown !== null || this.signature !== "none") {
				this.shown = null;
				this.signature = "none";
				this.rows = [];
				this.laidOut.clear();
				this.scroll.replaceChildren(
					el(
						"div",
						"mji-empty",
						"Click something in the game, or in the Scene dock, to inspect it.",
					),
				);
			}
			return;
		}
		const sections = this.read(target);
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
		if (target !== this.shown || signature !== this.signature) {
			this.shown = target;
			this.signature = signature;
			this.build(target, sections, widgets);
		}
		for (const widget of widgets) {
			if (!this.collapsed.has(widget.title)) {
				widget.refresh();
			}
		}
		// the values, into the rows the build laid out in the same order;
		// then what the filter keeps of them
		const match = propertyFilter(this.filter.value);
		let index = 0;
		let kept = 0;
		for (const section of sections) {
			let showing = 0;
			if (this.collapsed.has(section.title)) {
				// closed: it stays in sight if what is in it would
				showing =
					match === null
						? 1
						: section.entries.filter((entry) =>
								match(entry.label, formatValue(entry.value)),
							).length;
			} else {
				for (const entry of section.entries) {
					const row = this.rows[index++];
					const text = this.write(row, entry.value);
					const keep = match === null || match(entry.label, text);
					row.row.hidden = !keep;
					if (row.inner !== null) {
						row.inner.hidden = !keep;
					}
					showing += keep ? 1 : 0;
				}
			}
			this.setShowing(section.title, showing > 0);
			kept += showing;
		}
		for (const widget of widgets) {
			// a preview has no row to match: it shows for its own name
			const keep = match === null || match(widget.title, "");
			this.setShowing(widget.title, keep);
			kept += keep ? 1 : 0;
		}
		this.nothing.hidden = kept > 0;
	}

	/** stop listening */
	destroy(): void {
		this.stopListening();
		this.stopWatching();
		this.watchPanel.destroy();
		for (const widget of this.widgets) {
			widget.destroy();
		}
		this.rows = [];
		this.laidOut.clear();
		this.shown = null;
		this.element.remove();
	}

	private read(target: Renderable): Section[] {
		const sections: Section[] = [];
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

	// a value into its row, and what is in it under the row while it is open
	private write(row: ShownRow, value: unknown): string {
		row.value = value;
		const open = this.opened.has(row.key) && isExpandable(value);
		const text = renderValue(row.cell, value, {
			canJump: this.options.isAlive,
			expanded: open,
		});
		if (open) {
			if (row.inner === null) {
				row.inner = el("div", "mji-inner");
				row.row.after(row.inner);
			}
			renderInner(row.inner, innerValues(value));
		} else if (row.inner !== null) {
			row.inner.remove();
			row.inner = null;
		}
		return text;
	}

	private setShowing(title: string, showing: boolean): void {
		const section = this.laidOut.get(title);
		if (section !== undefined) {
			section.heading.hidden = !showing;
			if (section.body !== null) {
				section.body.hidden = !showing;
			}
		}
	}

	private build(
		target: Renderable,
		sections: Section[],
		widgets: DockWidget[],
	): void {
		const kind = kindOf(target);
		const head = el("div", "mji-head");
		head.append(
			el("span", `mji-icon mji-tone-${kind.tone}`, kind.glyph),
			el("span", "mji-name", labelOf(target)),
		);
		if (nameOf(target) !== "") {
			head.append(el("span", "mji-class", classOf(target)));
		}

		// how to reach it from the console
		const handle = this.options.consoleHandle();
		if (handle !== null) {
			const hint = el("span", "mji-handle", handle);
			hint.title = `In the browser's console, ${handle} is this object`;
			head.append(el("span", "mji-spacer"), hint);
		}

		this.rows = [];
		this.laidOut.clear();
		this.shownProperties.clear();
		const nodes: HTMLElement[] = [head];
		// a widget comes after the section it names, or first when that one
		// is not shown
		const pending = new Set(widgets);
		const place = (after: string | null): void => {
			for (const widget of pending) {
				const known = sections.some(
					(section) => section.title === widget.after,
				);
				if (after === null ? !known : widget.after === after) {
					pending.delete(widget);
					this.addWidget(nodes, widget);
				}
			}
		};
		place(null);
		for (const section of sections) {
			const collapsed = this.collapsed.has(section.title);
			const heading = sectionTitle(section.title, collapsed);
			nodes.push(heading);
			if (collapsed) {
				this.laidOut.set(section.title, { heading, body: null });
				place(section.title);
				continue;
			}
			const rows = el("div", "mji-group");
			for (const entry of section.entries) {
				const { row, cell } = propertyRow(entry.label);
				// the pin: keep this value in view, in the Watch panel
				const key = `${section.title}\n${entry.label}`;
				row.dataset.row = String(this.rows.length);
				this.rows.push({ row, cell, key, value: undefined, inner: null });
				this.shownProperties.set(key, entry.property);
				const pin = el("span", "mji-pin");
				pin.innerHTML = PIN;
				pin.dataset.pin = key;
				const pinned = this.options.watches.has(
					target,
					section.title,
					entry.label,
				);
				pin.classList.toggle("mji-pinned", pinned);
				pin.title = pinned
					? "Stop watching"
					: "Watch: keep this value in view, whatever is selected";
				row.append(pin);
				rows.append(row);
			}
			nodes.push(rows);
			this.laidOut.set(section.title, { heading, body: rows });
			place(section.title);
		}
		this.nothing.hidden = true;
		nodes.push(this.nothing);
		this.scroll.replaceChildren(...nodes);
	}

	// a widget's section: its title, and the widget unless it is closed
	private addWidget(nodes: HTMLElement[], widget: DockWidget): void {
		const collapsed = this.collapsed.has(widget.title);
		const heading = sectionTitle(widget.title, collapsed);
		nodes.push(heading);
		if (!collapsed) {
			nodes.push(widget.element);
		}
		this.laidOut.set(widget.title, {
			heading,
			body: collapsed ? null : widget.element,
		});
	}

	// A click in a value: a part of a path or the arrow beside a renderable
	// selects it, the mark before an object opens it. Returns whether the
	// click was one of those.
	private onValueClick(part: Element): boolean {
		const index = part.closest<HTMLElement>(".mji-prop")?.dataset.row;
		const row = index === undefined ? undefined : this.rows.at(Number(index));
		if (row === undefined) {
			return false;
		}
		const crumb = part.closest<HTMLElement>(".mji-crumb")?.dataset.crumb;
		let goTo: Renderable | undefined;
		if (crumb !== undefined && row.value instanceof NodePath) {
			goTo = row.value.nodes.at(Number(crumb));
		} else if (
			part.closest(".mji-jump") !== null &&
			row.value instanceof Renderable
		) {
			goTo = row.value;
		}
		if (goTo !== undefined) {
			if (this.options.isAlive(goTo)) {
				this.options.selection.set(goTo);
			}
			return true;
		}
		if (part.closest(".mji-expand") !== null) {
			if (this.opened.has(row.key)) {
				this.opened.delete(row.key);
			} else {
				this.opened.add(row.key);
			}
			this.refresh();
			return true;
		}
		return false;
	}

	private readonly onClick = (event: MouseEvent): void => {
		if (!(event.target instanceof Element)) {
			return;
		}
		const pin = event.target.closest<HTMLElement>(".mji-pin");
		const key = pin?.dataset.pin;
		const target = this.options.selection.target;
		if (key !== undefined && target !== null) {
			const property = this.shownProperties.get(key);
			if (property !== undefined) {
				this.options.watches.toggle(target, key.split("\n")[0], property);
			}
			return;
		}
		if (this.onValueClick(event.target)) {
			return;
		}
		const group = sectionOf(event);
		if (group === undefined) {
			return;
		}
		if (this.collapsed.has(group)) {
			this.collapsed.delete(group);
		} else {
			this.collapsed.add(group);
		}
		this.refresh();
	};
}
