import { Camera2d, Container, type Renderable } from "melonjs";
import type { Bookmarks } from "../../scene/bookmarks.ts";
import type { NodeBadge } from "../../scene/nodeBadges.ts";
import {
	classOf,
	detailOf,
	kindOf,
	labelOf,
	type NodeKind,
	nameOf,
	parentOf,
} from "../../scene/nodeKind.ts";
import type { Selection } from "../../scene/selection.ts";
import type { Visibility } from "../../scene/visibility.ts";
import { idOf } from "../../util/identity.ts";
import { Signal, Store } from "../../util/store.ts";

/** how many children of one container are listed before "and n more" */
const MAX_CHILDREN = 200;
/** how many matches a filter lists */
export const MAX_MATCHES = 500;
/** how many containers "expand all" opens: the top of a huge tree, not all of it */
const MAX_EXPANDED = 500;

/** what the Scene dock needs from outside */
export interface SceneModelOptions {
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
	/**
	 * Whether the tree is looked at; always, when left out. While it is not,
	 * nothing is read.
	 */
	isShowing?: () => boolean;
}

/**
 * One line of the tree, as it shows. It does not hold its node, which
 * {@link SceneModel.targetOf} gives: the page keeps the lines it last drew,
 * and would keep a whole level with them once it is unloaded.
 */
export interface SceneRow {
	/** what tells it from the other lines, from one reading to the next */
	key: string;
	/** the icon of its node, or `null` for the "and n more" line */
	kind: NodeKind | null;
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
	/** its name, as it is shown */
	label: string;
	/** beside the name: the class of a named node, and what tells it from others like it */
	beside: string;
	/** whether it is not drawn: of no opacity, or on no camera's layer */
	faded: boolean;
	/** whether the inspector hid it */
	hidden: boolean;
	/** whether it has an eye: not a camera, nor what the game keeps off every camera */
	hasEye: boolean;
	/** how many children it holds */
	count: number;
	badges: readonly NodeBadge[];
	/** whether it is bookmarked; `null` where there are no bookmarks */
	starred: boolean | null;
	/**
	 * All of the above as a text: two readings that are the same text are
	 * drawn the same, so the line is left alone.
	 */
	stamp: string;
}

function childrenOf(target: Renderable): Renderable[] {
	return target instanceof Container ? target.getChildren() : [];
}

/**
 * What the Scene panel shows: the tree of everything in the world, as
 * containers hold it, and the cameras looking at it, with a filter. It
 * reads the tree it is given and writes the selection; a component draws
 * it. It knows nothing of cameras, of the game's canvas or of the other
 * dock.
 *
 * It tells of a reading only when a line of the tree is another, and each
 * line has a stamp of what it shows: drawing again is drawing the lines
 * whose stamp changed.
 */
export class SceneModel extends Store {
	/**
	 * Emitted each time the tree was read, changed or not: for what shows
	 * something of the scene that is not a line of the tree (a bookmark's
	 * name).
	 */
	readonly read = new Signal();
	private readonly options: SceneModelOptions;
	/** the containers shown open */
	private expanded = new WeakSet<Renderable>();
	/** the roots already seen, each opened once */
	private readonly seenRoots = new WeakSet<Renderable>();
	private shownRows: SceneRow[] = [];
	/** the node of each line, by the key of the line */
	private targets = new Map<string, Renderable>();
	private signature = "";
	private filterText = "";
	private readonly stopListening: () => void;

	/** @param options - the tree to show and the selection to write */
	constructor(options: SceneModelOptions) {
		super();
		this.options = options;
		this.stopListening = options.selection.onChange((target) => {
			if (target !== null) {
				this.reveal(target);
			}
			this.refresh(true);
		});
	}

	/** the lines of the tree, from the top */
	get rows(): readonly SceneRow[] {
		return this.shownRows;
	}

	/**
	 * The node a line stands for.
	 * @param key - the key of the line
	 * @returns the node, or `undefined` for a line that has none, or once the
	 * tree is let go of
	 */
	targetOf(key: string): Renderable | undefined {
		return this.targets.get(key);
	}

	/** the renderable that is selected, or `null` */
	get selected(): Renderable | null {
		return this.options.selection.target;
	}

	/** the bookmarked nodes, or `undefined` where there are none to keep */
	get bookmarks(): Bookmarks | undefined {
		return this.options.bookmarks;
	}

	/** what the filter holds */
	get filter(): string {
		return this.filterText;
	}

	/**
	 * Read the tree again, and tell of it if it changed.
	 * @param force - tell of it even if it did not
	 */
	refresh(force = false): void {
		if (this.options.isShowing?.() === false) {
			return;
		}
		this.targets = new Map();
		const roots = this.options.roots();
		const main = roots.at(0);
		if (main !== undefined && !this.seenRoots.has(main)) {
			this.seenRoots.add(main);
			this.expanded.add(main);
		}
		const query = this.filterText.trim().toLowerCase();
		const rows: SceneRow[] = [];
		for (const root of roots) {
			if (query === "") {
				this.collect(root, 0, rows, "", true);
			} else {
				this.search(root, query, rows);
			}
		}
		if (query !== "" && rows.length >= MAX_MATCHES) {
			// there may be more: say so, rather than seem to list them all
			rows.push(this.more(0, "", 0, "matches"));
		}
		const signature = rows.map((row) => row.stamp).join("\n");
		if (force || signature !== this.signature) {
			this.signature = signature;
			this.shownRows = rows;
			this.changed();
		}
		this.read.emit();
	}

	/**
	 * List only what a text names: as typing it in the filter does.
	 * @param text - a name, a class or a detail; an empty string for all
	 */
	setFilter(text: string): void {
		this.filterText = text;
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

	/**
	 * A click on a line: select its node, or let go of it when it is the one
	 * selected.
	 * @param target - the node
	 */
	select(target: Renderable): void {
		const { selection } = this.options;
		selection.set(selection.target === target ? null : target);
	}

	/**
	 * A double click on a line: go to its node.
	 * @param target - the node
	 */
	activate(target: Renderable): void {
		this.options.onActivate(target);
	}

	/**
	 * Open a container that is closed, close one that is open.
	 * @param target - the container
	 */
	toggleExpanded(target: Renderable): void {
		if (this.expanded.has(target)) {
			this.expanded.delete(target);
		} else {
			this.expanded.add(target);
		}
		this.refresh();
	}

	/**
	 * Hide a node that shows, show one the inspector hid.
	 * @param target - the node
	 */
	toggleHidden(target: Renderable): void {
		this.options.visibility.toggle(target);
		this.refresh();
	}

	/**
	 * Bookmark a node that is not, let go of one that is.
	 * @param target - the node
	 */
	toggleBookmark(target: Renderable): void {
		this.options.bookmarks?.toggle(target);
		this.refresh();
	}

	/**
	 * Let go of the nodes that were listed: the inspector closed, and the
	 * game may unload them. What was open stays so for the next refresh.
	 */
	release(): void {
		this.targets = new Map();
		this.shownRows = [];
		this.signature = "";
	}

	/** stop listening, and forget the tree */
	destroy(): void {
		this.stopListening();
		this.release();
		this.forgetListeners();
	}

	// open every container above a renderable, so that its row exists
	private reveal(target: Renderable): void {
		let node = parentOf(target);
		while (node !== undefined) {
			this.expanded.add(node);
			node = parentOf(node);
		}
	}

	// a line for a renderable, with everything it shows
	private row(
		target: Renderable,
		depth: number,
		guides: string,
		expandable: boolean,
		expanded: boolean,
	): SceneRow {
		const { badges: badgesOf, bookmarks, visibility } = this.options;
		const label = labelOf(target);
		// beside the name: the class of a named node, and what tells it
		// from others like it
		const beside = [
			nameOf(target) !== "" ? classOf(target) : "",
			detailOf(target),
		]
			.filter((part) => part !== "")
			.join(" · ");
		const hidden = visibility.isHidden(target);
		const faded = target.getOpacity() <= 0 || target.visibilityLayer === 0;
		const badges = badgesOf?.(target) ?? [];
		const count = childrenOf(target).length;
		const starred = bookmarks === undefined ? null : bookmarks.has(target);
		const id = idOf(target);
		const key = String(id);
		this.targets.set(key, target);
		return {
			key,
			kind: kindOf(target),
			depth,
			guides,
			expandable,
			expanded,
			more: 0,
			label,
			beside,
			faded,
			hidden,
			// The eye: not on a camera, which draws nothing, nor on what the
			// game itself keeps off every camera.
			hasEye:
				!(target instanceof Camera2d) &&
				(hidden || target.visibilityLayer !== 0),
			count,
			badges,
			starred,
			stamp: [
				id,
				depth,
				label,
				beside,
				count,
				expandable ? (expanded ? 2 : 1) : 0,
				faded ? 1 : 0,
				target.visibilityLayer,
				hidden ? 1 : 0,
				guides,
				badges.map((badge) => badge.title).join(","),
				starred === true ? 1 : 0,
			].join("|"),
		};
	}

	// the line that stands for what is not listed
	private more(
		depth: number,
		guides: string,
		more: number,
		of: string,
	): SceneRow {
		return {
			key: `more ${of}`,
			kind: null,
			depth,
			guides,
			expandable: false,
			expanded: false,
			more,
			label: "",
			beside: "",
			faded: false,
			hidden: false,
			hasEye: false,
			count: 0,
			badges: [],
			starred: null,
			stamp: `+${String(more)}|${guides}|${of}`,
		};
	}

	// `trail` is the lines going by a row of this depth, and `last` whether
	// the node closes its parent's list: the lines are drawn from both
	private collect(
		target: Renderable,
		depth: number,
		rows: SceneRow[],
		trail: string,
		last: boolean,
	): void {
		const children = childrenOf(target);
		const expandable = children.length > 0;
		const expanded = expandable && this.expanded.has(target);
		rows.push(
			this.row(
				target,
				depth,
				depth === 0 ? "" : `${trail}${last ? "`" : "+"}`,
				expandable,
				expanded,
			),
		);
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
			rows.push(
				this.more(
					depth + 1,
					`${below}\``,
					children.length - shown,
					String(idOf(target)),
				),
			);
		}
	}

	// every renderable whose name or class holds the query, as a flat list
	private search(target: Renderable, query: string, rows: SceneRow[]): void {
		if (rows.length >= MAX_MATCHES) {
			return;
		}
		if (
			labelOf(target).toLowerCase().includes(query) ||
			classOf(target).toLowerCase().includes(query) ||
			detailOf(target).toLowerCase().includes(query)
		) {
			rows.push(this.row(target, 0, "", false, false));
		}
		for (const child of childrenOf(target)) {
			this.search(child, query, rows);
		}
	}
}
