import { Camera2d, Container, type Renderable } from "melonjs";
import {
	classOf,
	detailOf,
	kindOf,
	labelOf,
	nameOf,
	parentOf,
} from "../../scene/nodeKind.ts";
import type { Selection } from "../../scene/selection.ts";
import type { Visibility } from "../../scene/visibility.ts";
import { el } from "../widgets/dom.ts";
import { filterInput } from "../widgets/filterInput.ts";
import { twisty } from "../widgets/sectionTitle.ts";

/** how many children of one container are listed before "and n more" */
const MAX_CHILDREN = 200;
/** how many matches a filter lists */
const MAX_MATCHES = 500;
/** the indent of one level, in CSS pixels */
const INDENT = 14;

/** the eye of a row, open and closed: drawn here, so nothing is downloaded */
const EYE_OPEN =
	'<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1.5 8s2.4-4.2 6.5-4.2S14.5 8 14.5 8s-2.4 4.2-6.5 4.2S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9" fill="currentColor" stroke="none"/></svg>';
const EYE_CLOSED =
	'<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1.5 8s2.4-4.2 6.5-4.2S14.5 8 14.5 8s-2.4 4.2-6.5 4.2S1.5 8 1.5 8z" opacity="0.45"/><path d="M3 13L13 3" stroke-linecap="round"/></svg>';

/** what the Scene dock needs from outside */
export interface SceneDockOptions {
	/**
	 * The roots of the tree, read at each refresh: the world, then what is
	 * not in it and still worth a row (the stage's cameras). The first is
	 * shown open.
	 */
	roots: () => Renderable[];
	/** the shared selection, which a click on a row sets */
	selection: Selection;
	/** a double click on a row */
	onActivate: (target: Renderable) => void;
	/** what the inspector has hidden, which the eye on a row shows and sets */
	visibility: Visibility;
}

/** one line of the tree */
interface Row {
	/** the renderable, or `null` for the "and n more" line */
	target: Renderable | null;
	depth: number;
	expandable: boolean;
	expanded: boolean;
	/**
	 * how many siblings the "and n more" line stands for; none for the line
	 * that says a filter matched more than is listed
	 */
	more: number;
}

function childrenOf(target: Renderable): Renderable[] {
	return target instanceof Container ? target.getChildren() : [];
}

/**
 * The Scene panel: the tree of everything in the world, as containers hold
 * it, and the cameras looking at it, with a filter. A click selects, a double click asks for the view to
 * go there. It reads the tree it is given and writes the selection; it
 * knows nothing of cameras, of the game's canvas or of the other dock.
 */
export class SceneDock {
	/** the panel, to put in a dock */
	readonly element: HTMLElement;
	private readonly options: SceneDockOptions;
	private readonly list: HTMLElement;
	private readonly filter: HTMLInputElement;
	/** the containers shown open */
	private readonly expanded = new WeakSet<Renderable>();
	/** the roots already seen, each opened once */
	private readonly seenRoots = new WeakSet<Renderable>();
	private rows: Row[] = [];
	private signature = "";
	private readonly stopListening: () => void;

	/** @param options - the tree to show and the selection to write */
	constructor(options: SceneDockOptions) {
		this.options = options;
		this.element = el("div", "mji-body");
		const body = this.element;

		this.filter = filterInput("Filter nodes", () => {
			this.refresh();
		});

		this.list = el("div", "mji-scroll");
		this.list.addEventListener("click", this.onClick);
		this.list.addEventListener("dblclick", this.onDoubleClick);

		body.append(this.filter, this.list);

		this.stopListening = options.selection.onChange((target) => {
			if (target !== null) {
				this.reveal(target);
			}
			this.refresh(true);
		});
	}

	/**
	 * Read the tree again, and draw it if it changed.
	 * @param force - draw it even if it did not
	 */
	refresh(force = false): void {
		const roots = this.options.roots();
		const main = roots.at(0);
		if (main !== undefined && !this.seenRoots.has(main)) {
			this.seenRoots.add(main);
			this.expanded.add(main);
		}
		const query = this.filter.value.trim().toLowerCase();
		const rows: Row[] = [];
		for (const root of roots) {
			if (query === "") {
				this.collect(root, 0, rows);
			} else {
				this.search(root, query, rows);
			}
		}
		if (query !== "" && rows.length >= MAX_MATCHES) {
			// there may be more: say so, rather than seem to list them all
			rows.push({
				target: null,
				depth: 0,
				expandable: false,
				expanded: false,
				more: 0,
			});
		}
		const signature = rows
			.map((row) => {
				const target = row.target;
				return target === null
					? `+${String(row.more)}`
					: [
							target.GUID,
							row.depth,
							labelOf(target),
							classOf(target),
							detailOf(target),
							childrenOf(target).length,
							row.expanded ? 1 : 0,
							target.getOpacity() > 0 ? 1 : 0,
							target.visibilityLayer,
							this.options.visibility.isHidden(target) ? 1 : 0,
						].join("|");
			})
			.join("\n");
		if (!force && signature === this.signature) {
			return;
		}
		this.signature = signature;
		this.rows = rows;
		this.render();
	}

	/**
	 * List only what a text names: as typing it in the filter does.
	 * @param text - a name, a class or a detail; an empty string for all
	 */
	setFilter(text: string): void {
		this.filter.value = text;
		this.refresh(true);
	}

	/** stop listening, and forget the tree */
	destroy(): void {
		this.stopListening();
		this.rows = [];
		this.element.remove();
	}

	// open every container above a renderable, so that its row exists
	private reveal(target: Renderable): void {
		let node = parentOf(target);
		while (node !== undefined) {
			this.expanded.add(node);
			node = parentOf(node);
		}
	}

	private collect(target: Renderable, depth: number, rows: Row[]): void {
		const children = childrenOf(target);
		const expandable = children.length > 0;
		const expanded = expandable && this.expanded.has(target);
		rows.push({ target, depth, expandable, expanded, more: 0 });
		if (!expanded) {
			return;
		}
		const shown = Math.min(children.length, MAX_CHILDREN);
		for (let i = 0; i < shown; i++) {
			this.collect(children[i], depth + 1, rows);
		}
		if (shown < children.length) {
			rows.push({
				target: null,
				depth: depth + 1,
				expandable: false,
				expanded: false,
				more: children.length - shown,
			});
		}
	}

	// every renderable whose name or class holds the query, as a flat list
	private search(target: Renderable, query: string, rows: Row[]): void {
		if (rows.length >= MAX_MATCHES) {
			return;
		}
		if (
			labelOf(target).toLowerCase().includes(query) ||
			classOf(target).toLowerCase().includes(query) ||
			detailOf(target).toLowerCase().includes(query)
		) {
			rows.push({
				target,
				depth: 0,
				expandable: false,
				expanded: false,
				more: 0,
			});
		}
		for (const child of childrenOf(target)) {
			this.search(child, query, rows);
		}
	}

	private render(): void {
		const selected = this.options.selection.target;
		let selectedRow: HTMLElement | null = null;
		const elements = this.rows.map((row, index) => {
			const element = this.renderRow(row, index);
			if (row.target !== null && row.target === selected) {
				element.classList.add("mji-selected");
				selectedRow = element;
			}
			return element;
		});
		if (elements.length === 0) {
			elements.push(el("div", "mji-empty", "Nothing matches the filter."));
		}
		this.list.replaceChildren(...elements);
		(selectedRow as HTMLElement | null)?.scrollIntoView({ block: "nearest" });
	}

	private renderRow(row: Row, index: number): HTMLElement {
		const element = el("div", "mji-row");
		element.dataset.index = String(index);
		element.style.paddingLeft = `${String(4 + row.depth * INDENT)}px`;
		const target = row.target;
		if (target === null) {
			element.classList.add("mji-more");
			element.append(
				el("span", "mji-twisty"),
				el(
					"span",
					"mji-name",
					row.more > 0
						? `and ${String(row.more)} more`
						: `the first ${String(MAX_MATCHES)} are listed: type more to narrow them down`,
				),
			);
			return element;
		}
		if (target.getOpacity() <= 0 || target.visibilityLayer === 0) {
			element.classList.add("mji-faded");
		}
		const kind = kindOf(target);
		const label = labelOf(target);
		element.append(
			el("span", "mji-twisty", row.expandable ? twisty(row.expanded) : ""),
			el("span", `mji-icon mji-tone-${kind.tone}`, kind.glyph),
			el("span", "mji-name", label),
		);
		// beside the name: the class of a named node, and what tells it
		// from others like it
		const beside = [
			nameOf(target) !== "" ? classOf(target) : "",
			detailOf(target),
		]
			.filter((part) => part !== "")
			.join(" · ");
		if (beside !== "") {
			element.append(el("span", "mji-class", beside));
		}
		// a name cut short by a narrow dock is still read
		element.title = beside === "" ? label : `${label} (${beside})`;
		const count = childrenOf(target).length;
		if (count > 0) {
			element.append(el("span", "mji-count", String(count)));
		}
		// The eye: hide this node, or show it again. Not on a camera, which
		// draws nothing, nor on what the game itself keeps off every camera.
		const hidden = this.options.visibility.isHidden(target);
		if (
			!(target instanceof Camera2d) &&
			(hidden || target.visibilityLayer !== 0)
		) {
			const eye = el("span", "mji-eye");
			eye.innerHTML = hidden ? EYE_CLOSED : EYE_OPEN;
			eye.title = hidden ? "Show" : "Hide (H)";
			element.append(eye);
			if (hidden) {
				element.classList.add("mji-hidden-node");
			}
		}
		return element;
	}

	private rowOf(event: Event): Row | undefined {
		const element =
			event.target instanceof Element
				? event.target.closest<HTMLElement>(".mji-row")
				: null;
		const index = element?.dataset.index;
		return index === undefined ? undefined : this.rows[Number(index)];
	}

	private readonly onClick = (event: MouseEvent): void => {
		const row = this.rowOf(event);
		if (row === undefined || row.target === null) {
			return;
		}
		if (
			event.target instanceof Element &&
			event.target.closest(".mji-eye") !== null
		) {
			this.options.visibility.toggle(row.target);
			this.refresh();
			return;
		}
		const onTwisty =
			event.target instanceof Element &&
			event.target.classList.contains("mji-twisty");
		if (onTwisty && row.expandable) {
			if (row.expanded) {
				this.expanded.delete(row.target);
			} else {
				this.expanded.add(row.target);
			}
			this.refresh();
			return;
		}
		this.options.selection.set(row.target);
	};

	private readonly onDoubleClick = (event: MouseEvent): void => {
		const row = this.rowOf(event);
		if (row !== undefined && row.target !== null) {
			this.options.onActivate(row.target);
		}
	};
}
