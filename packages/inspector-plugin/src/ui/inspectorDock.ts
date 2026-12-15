import type { Renderable } from "melonjs";
import { formatValue, isColor } from "../format.ts";
import { classOf, kindOf, labelOf, nameOf } from "../nodeKind.ts";
import type { Selection } from "../selection.ts";
import type { InspectorGroup } from "../types.ts";
import { el } from "./dom.ts";

/** what the Inspector dock needs from outside */
export interface InspectorDockOptions {
	/** the shared selection, whose renderable is shown */
	selection: Selection;
	/** the sections to show, read at each refresh */
	groups: InspectorGroup[];
}

/** one value read from the selection */
interface Entry {
	label: string;
	value: unknown;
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
		body.append(this.scroll);
		this.element.append(el("div", "mji-tab", "Inspector"), body);

		this.stopListening = options.selection.onChange(() => {
			this.refresh();
		});
		this.refresh();
	}

	/** read the selection's values again, and draw what changed */
	refresh(): void {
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
		const signature = sections
			.map((section) => {
				const labels = this.collapsed.has(section.title)
					? "-"
					: section.entries.map((entry) => entry.label).join(",");
				return `${section.title}:${labels}`;
			})
			.concat(labelOf(target), classOf(target))
			.join("\n");
		if (target !== this.shown || signature !== this.signature) {
			this.shown = target;
			this.signature = signature;
			this.build(target, sections);
		}
		// the values, into the cells the build laid out in the same order
		let index = 0;
		for (const section of sections) {
			if (this.collapsed.has(section.title)) {
				continue;
			}
			for (const entry of section.entries) {
				this.renderValue(this.cells[index++], entry.value);
			}
		}
	}

	/** stop listening */
	destroy(): void {
		this.stopListening();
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
					entries.push({ label: property.label, value });
				}
			}
			if (entries.length > 0) {
				sections.push({ title: group.title, entries });
			}
		}
		return sections;
	}

	private build(target: Renderable, sections: Section[]): void {
		const kind = kindOf(target);
		const head = el("div", "mji-head");
		head.append(
			el("span", `mji-icon mji-tone-${kind.tone}`, kind.glyph),
			el("span", "mji-name", labelOf(target)),
		);
		if (nameOf(target) !== "") {
			head.append(el("span", "mji-class", classOf(target)));
		}

		this.cells = [];
		const nodes: HTMLElement[] = [head];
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
				continue;
			}
			const rows = el("div", "mji-group");
			for (const entry of section.entries) {
				const row = el("div", "mji-prop");
				const label = el("span", "mji-prop-label", entry.label);
				label.title = entry.label;
				const cell = el("span", "mji-prop-value");
				this.cells.push(cell);
				row.append(label, cell);
				rows.append(row);
			}
			nodes.push(rows);
		}
		this.scroll.replaceChildren(...nodes);
	}

	// write a value into its cell, only if what it reads as has changed
	private renderValue(cell: HTMLElement, value: unknown): void {
		const text = formatValue(value);
		if (cell.dataset.text === text) {
			return;
		}
		cell.dataset.text = text;
		cell.title = text;
		const label = el("span", "mji-prop-text", text);
		if (typeof value === "boolean") {
			label.classList.add(value ? "mji-true" : "mji-false");
		}
		if (isColor(value)) {
			const swatch = el("span", "mji-swatch");
			swatch.style.background = value.toHex8();
			cell.replaceChildren(swatch, label);
		} else {
			cell.replaceChildren(label);
		}
	}

	private readonly onClick = (event: MouseEvent): void => {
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
