import { Camera2d, Container, type Renderable } from "melonjs";
import type { Bookmarks } from "../../scene/bookmarks.ts";
import type { NodeBadge } from "../../scene/nodeBadges.ts";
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
import { button } from "../widgets/button.ts";
import { el } from "../widgets/dom.ts";
import { filterInput } from "../widgets/filterInput.ts";
import { twisty } from "../widgets/sectionTitle.ts";
import { BookmarksPanel } from "./bookmarksPanel.ts";

/** how many children of one container are listed before "and n more" */
const MAX_CHILDREN = 200;
/** how many matches a filter lists */
const MAX_MATCHES = 500;
/** how many containers "expand all" opens: the top of a huge tree, not all of it */
const MAX_EXPANDED = 500;

/** the lines of a row's indent, one sign a level: how each is drawn */
const GUIDES: Record<string, string> = {
	"|": "mji-guide mji-guide-line",
	" ": "mji-guide",
	"+": "mji-guide mji-guide-tee",
	"`": "mji-guide mji-guide-end",
};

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
	/**
	 * What a node has, as the marks of its row. Asked for every row at each
	 * refresh: whoever answers keeps what it read.
	 */
	badges?: (target: Renderable) => readonly NodeBadge[];
	/** the bookmarked nodes, which the star on a row adds to and takes from */
	bookmarks?: Bookmarks;
}

/** one line of the tree */
interface Row {
	/** the renderable, or `null` for the "and n more" line */
	target: Renderable | null;
	depth: number;
	/**
	 * The lines linking it to what holds it, a sign for each level of its
	 * indent: `|` a line going by, a space none, then `+` for a child with
	 * others after it and a backtick for the last.
	 */
	guides: string;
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
 * it, and the cameras looking at it, with a filter, and under it the nodes
 * that were bookmarked. A click selects, a double click asks for the view
 * to go there. It reads the tree it is given and writes the selection; it
 * knows nothing of cameras, of the game's canvas or of the other dock.
 */
export class SceneDock {
	/** the panel, to put in a dock */
	readonly element: HTMLElement;
	private readonly options: SceneDockOptions;
	private readonly list: HTMLElement;
	private readonly filter: HTMLInputElement;
	/** the containers shown open */
	private expanded = new WeakSet<Renderable>();
	private readonly bookmarksPanel: BookmarksPanel | null;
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

		const head = el("div", "mji-dock-head");
		head.append(
			this.filter,
			button({
				className: "mji-icon-button",
				text: "⊞",
				title: "Expand all",
				label: "Expand all",
				onClick: () => {
					this.expandAll();
				},
			}),
			button({
				className: "mji-icon-button",
				text: "⊟",
				title: "Collapse all",
				label: "Collapse all",
				onClick: () => {
					this.collapseAll();
				},
			}),
		);
		body.append(head, this.list);
		const bookmarks = options.bookmarks;
		if (bookmarks === undefined) {
			this.bookmarksPanel = null;
		} else {
			this.bookmarksPanel = new BookmarksPanel({
				bookmarks,
				onOpen: options.onActivate,
			});
			body.append(this.bookmarksPanel.element);
		}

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
				this.collect(root, 0, rows, "", true);
			} else {
				this.search(root, query, rows);
			}
		}
		if (query !== "" && rows.length >= MAX_MATCHES) {
			// there may be more: say so, rather than seem to list them all
			rows.push({
				target: null,
				depth: 0,
				guides: "",
				expandable: false,
				expanded: false,
				more: 0,
			});
		}
		const { badges, bookmarks } = this.options;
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
							row.guides,
							badges === undefined
								? ""
								: badges(target)
										.map((badge) => badge.title)
										.join(","),
							bookmarks?.has(target) === true ? 1 : 0,
						].join("|");
			})
			.join("\n");
		this.bookmarksPanel?.refresh();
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

	/**
	 * Close every container but the first root: the tree as it was first
	 * shown, when a long look around has left it open everywhere.
	 */
	collapseAll(): void {
		this.expanded = new WeakSet();
		const main = this.options.roots().at(0);
		if (main !== undefined) {
			this.expanded.add(main);
		}
		this.refresh();
	}

	/**
	 * Open every container, the nearest to the roots first: all of an
	 * ordinary tree, and the top of one too large to list.
	 */
	expandAll(): void {
		const queue = this.options.roots();
		let opened = 0;
		for (let next = 0; next < queue.length && opened < MAX_EXPANDED; next++) {
			const children = childrenOf(queue[next]);
			if (children.length > 0) {
				this.expanded.add(queue[next]);
				opened++;
				queue.push(...children.slice(0, MAX_CHILDREN));
			}
		}
		this.refresh();
	}

	/** stop listening, and forget the tree */
	destroy(): void {
		this.bookmarksPanel?.destroy();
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

	// `trail` is the lines going by a row of this depth, and `last` whether
	// the node closes its parent's list: the lines are drawn from both
	private collect(
		target: Renderable,
		depth: number,
		rows: Row[],
		trail: string,
		last: boolean,
	): void {
		const children = childrenOf(target);
		const expandable = children.length > 0;
		const expanded = expandable && this.expanded.has(target);
		rows.push({
			target,
			depth,
			guides: depth === 0 ? "" : `${trail}${last ? "`" : "+"}`,
			expandable,
			expanded,
			more: 0,
		});
		if (!expanded) {
			return;
		}
		const below = depth === 0 ? "" : `${trail}${last ? " " : "|"}`;
		const shown = Math.min(children.length, MAX_CHILDREN);
		for (let i = 0; i < shown; i++) {
			this.collect(
				children[i],
				depth + 1,
				rows,
				below,
				i === children.length - 1,
			);
		}
		if (shown < children.length) {
			rows.push({
				target: null,
				depth: depth + 1,
				guides: `${below}\``,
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
				guides: "",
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
		// the indent, a level at a time, each with the line that goes by it
		for (const sign of row.guides) {
			element.append(el("span", GUIDES[sign] ?? "mji-guide"));
		}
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
		// at the end of the row: what it has, how many it holds, its star
		// and its eye
		const end = el("span", "mji-row-end");
		for (const badge of this.options.badges?.(target) ?? []) {
			const mark = el("span", `mji-badge mji-badge-${badge.kind}`, badge.mark);
			mark.title = badge.title;
			mark.setAttribute("role", "img");
			mark.setAttribute("aria-label", badge.title);
			end.append(mark);
		}
		const count = childrenOf(target).length;
		if (count > 0) {
			end.append(el("span", "mji-count", String(count)));
		}
		const bookmarks = this.options.bookmarks;
		if (bookmarks !== undefined) {
			const starred = bookmarks.has(target);
			const star = el("span", "mji-star", starred ? "★" : "☆");
			star.classList.toggle("mji-starred", starred);
			star.title = starred ? "Remove the bookmark" : "Bookmark";
			star.setAttribute("role", "button");
			star.setAttribute("aria-pressed", String(starred));
			star.setAttribute("aria-label", `Bookmark ${label}`);
			end.append(star);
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
			end.append(eye);
			if (hidden) {
				element.classList.add("mji-hidden-node");
			}
		}
		if (end.childElementCount > 0) {
			element.append(end);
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
		if (
			event.target instanceof Element &&
			event.target.closest(".mji-star") !== null
		) {
			this.options.bookmarks?.toggle(row.target);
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
