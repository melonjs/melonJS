import type { Renderable } from "melonjs";
import { classOf, kindOf, labelOf, nameOf } from "../nodeKind.ts";
import type { Selection } from "../selection.ts";
import type { InspectorGroup, InspectorProperty } from "../types.ts";
import type { WatchList } from "../watchList.ts";
import { AnimationPreview } from "./animationPreview.ts";
import type { DockWidget } from "./dockWidget.ts";
import { el } from "./dom.ts";
import { ShaderSource } from "./shaderSource.ts";
import { PIN, renderValue } from "./valueCell.ts";
import { WatchPanel } from "./watchPanel.ts";

/** what the Inspector dock needs from outside */
export interface InspectorDockOptions {
	/** the shared selection, whose renderable is shown */
	selection: Selection;
	/** the sections to show, read at each refresh */
	groups: InspectorGroup[];
	/** the name the selection goes by in the console, or `null` for none */
	consoleHandle: () => string | null;
	/** the values kept in view, which the pin on a row adds to and takes from */
	watches: WatchList;
	/** whether a renderable is still in the game, for the watches on it */
	isAlive: (target: Renderable) => boolean;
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

/** shown in place of a value whose getter threw */
const FAILED = "(could not be read)";

/**
 * The Inspector dock: the selected renderable's properties, in collapsible
 * sections, read again a few times a second so that a running game shows
 * live values. It reads the selection and the groups it is given; it knows
 * nothing of the tree, of cameras or of the game's canvas.
 */
export class InspectorDock {
	readonly element: HTMLElement;
	private readonly options: InspectorDockOptions;
	private readonly scroll: HTMLElement;
	private readonly watchPanel: WatchPanel;
	/** the sections that are more than rows: a preview, a source */
	private readonly widgets: DockWidget[] = [
		new AnimationPreview(),
		new ShaderSource(),
	];
	/** the properties of the rows shown, by section and label, for their pins */
	private readonly shownProperties = new Map<string, InspectorProperty>();
	private readonly stopWatching: () => void;
	/** the sections shown closed, by title: kept from one selection to the next */
	private readonly collapsed = new Set<string>();
	/** the cell of each value, in the order the sections give them */
	private cells: HTMLElement[] = [];
	private shown: Renderable | null = null;
	private signature = "";
	private readonly stopListening: () => void;

	/** @param options - the selection to show and the sections to show it in */
	constructor(options: InspectorDockOptions) {
		this.options = options;
		this.element = el("div", "mji-dock mji-inspector");
		const body = el("div", "mji-body");
		this.scroll = el("div", "mji-scroll");
		this.scroll.addEventListener("click", this.onClick);
		this.watchPanel = new WatchPanel({
			watches: options.watches,
			selection: options.selection,
			isAlive: options.isAlive,
		});
		body.append(this.watchPanel.element, this.scroll);
		const strip = el("div", "mji-tabs");
		const tab = el("div", "mji-tab", "Inspector");
		tab.setAttribute("aria-pressed", "true");
		strip.append(tab);
		this.element.append(strip, body);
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
				this.cells = [];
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
		// the values, into the cells the build laid out in the same order
		let index = 0;
		for (const section of sections) {
			if (this.collapsed.has(section.title)) {
				continue;
			}
			for (const entry of section.entries) {
				renderValue(this.cells[index++], entry.value);
			}
		}
	}

	/** stop listening */
	destroy(): void {
		this.stopListening();
		this.stopWatching();
		this.watchPanel.destroy();
		for (const widget of this.widgets) {
			widget.destroy();
		}
		this.cells = [];
		this.shown = null;
		this.element.remove();
	}

	private read(target: Renderable): Section[] {
		const sections: Section[] = [];
		for (const group of this.options.groups) {
			const entries: Entry[] = [];
			for (const property of group.properties(target)) {
				let value: unknown;
				try {
					value = property.get(target);
				} catch {
					value = FAILED;
				}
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

		this.cells = [];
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
			const title = el("div", "mji-group-title");
			title.dataset.group = section.title;
			title.append(
				el("span", "mji-twisty", collapsed ? "▸" : "▾"),
				el("span", "", section.title),
			);
			nodes.push(title);
			if (collapsed) {
				place(section.title);
				continue;
			}
			const rows = el("div", "mji-group");
			for (const entry of section.entries) {
				const row = el("div", "mji-prop");
				const label = el("span", "mji-prop-label", entry.label);
				label.title = entry.label;
				const cell = el("span", "mji-prop-value");
				this.cells.push(cell);
				// the pin: keep this value in view, in the Watch panel
				const key = `${section.title}\n${entry.label}`;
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
				pin.title = pinned ? "Stop watching" : "Watch";
				row.append(label, cell, pin);
				rows.append(row);
			}
			nodes.push(rows);
			place(section.title);
		}
		this.scroll.replaceChildren(...nodes);
	}

	// a widget's section: its title, and the widget unless it is closed
	private addWidget(nodes: HTMLElement[], widget: DockWidget): void {
		const collapsed = this.collapsed.has(widget.title);
		const title = el("div", "mji-group-title");
		title.dataset.group = widget.title;
		title.append(
			el("span", "mji-twisty", collapsed ? "▸" : "▾"),
			el("span", "", widget.title),
		);
		nodes.push(title);
		if (!collapsed) {
			nodes.push(widget.element);
		}
	}

	private readonly onClick = (event: MouseEvent): void => {
		const pin =
			event.target instanceof Element
				? event.target.closest<HTMLElement>(".mji-pin")
				: null;
		const key = pin?.dataset.pin;
		const target = this.options.selection.target;
		if (key !== undefined && target !== null) {
			const property = this.shownProperties.get(key);
			if (property !== undefined) {
				this.options.watches.toggle(target, key.split("\n")[0], property);
			}
			return;
		}
		const title =
			event.target instanceof Element
				? event.target.closest<HTMLElement>(".mji-group-title")
				: null;
		const group = title?.dataset.group;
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
