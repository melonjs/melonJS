import type { Container, Renderable } from "melonjs";
import { follow, type PathStep, pathTo } from "../reload/sessionState.ts";
import { Store } from "../util/store.ts";

/** how many times a bookmark kept from another load is looked for: 10 seconds */
const RESTORE_TRIES = 40;

/**
 * Where bookmarks are kept from one load of the page to the next: each as
 * the way down the tree to its node.
 */
export interface BookmarkStorage {
	/** the ways kept by an earlier load, or none */
	load: () => PathStep[][];
	/** keep these, in place of what was kept */
	save: (paths: PathStep[][]) => void;
}

/** what the bookmarks need from outside */
export interface BookmarksOptions {
	/** the root of the scene, the ways down the tree start from */
	root: () => Container;
	/** whether a renderable is still part of the game */
	isAlive: (target: Renderable) => boolean;
	/** where they are kept across reloads; nowhere when left out */
	storage?: BookmarkStorage;
}

/**
 * The nodes a developer keeps at hand: a few among hundreds, to come back
 * to without looking for them in the tree. It holds the list and tells
 * whoever listens when it changes; it draws nothing.
 *
 * A bookmark is kept across reloads as the way down the tree to its node,
 * and looked for again once the scene of the new load is built. One whose
 * node left the game is dropped.
 * @category Inspector
 */
export class Bookmarks extends Store {
	private readonly options: BookmarksOptions;
	private readonly nodes: Renderable[] = [];
	/** the bookmarks of an earlier load, each until its node is found */
	private pending: PathStep[][];
	private tries = 0;

	/**
	 * Made by the plugin: `inspector.bookmarks`.
	 * @param options - the scene they are in, and where they are kept
	 * @ignore
	 */
	constructor(options: BookmarksOptions) {
		super();
		this.options = options;
		this.pending = options.storage?.load() ?? [];
	}

	/** the bookmarked nodes, in the order they were added */
	get entries(): readonly Renderable[] {
		return this.nodes;
	}

	/**
	 * Whether a node is bookmarked.
	 * @param target - the node
	 */
	has(target: Renderable): boolean {
		return this.nodes.includes(target);
	}

	/**
	 * Bookmark a node. Does nothing if it already is.
	 * @param target - the node
	 */
	add(target: Renderable): void {
		if (!this.has(target)) {
			this.nodes.push(target);
			this.changed();
		}
	}

	/**
	 * Let a bookmark go.
	 * @param target - the node
	 */
	remove(target: Renderable): void {
		const index = this.nodes.indexOf(target);
		if (index !== -1) {
			this.nodes.splice(index, 1);
			this.changed();
		}
	}

	/**
	 * Bookmark a node that is not, let go of one that is.
	 * @param target - the node
	 */
	toggle(target: Renderable): void {
		if (this.has(target)) {
			this.remove(target);
		} else {
			this.add(target);
		}
	}

	/** let every bookmark go, those still looked for included */
	clear(): void {
		if (this.nodes.length > 0 || this.pending.length > 0) {
			this.nodes.length = 0;
			this.pending = [];
			this.changed();
		}
	}

	/**
	 * Let go of the nodes, and leave what is stored as it is, for the next
	 * load: the inspector is destroyed.
	 * @ignore
	 */
	release(): void {
		this.nodes.length = 0;
		this.pending = [];
	}

	/**
	 * Listen to the list changing.
	 * @param listener - called after a bookmark is added, removed or dropped
	 * @returns a function that stops listening
	 */
	onChange(listener: () => void): () => void {
		return this.subscribe(listener);
	}

	/**
	 * Bring the list up to date with the scene: called now and then. The
	 * bookmarks whose node left the game are dropped, and those kept from
	 * an earlier load are looked for, until each is found or was looked for
	 * long enough.
	 */
	sync(): void {
		let changed = false;
		for (let index = this.nodes.length - 1; index >= 0; index--) {
			if (!this.options.isAlive(this.nodes[index])) {
				this.nodes.splice(index, 1);
				changed = true;
			}
		}
		if (this.pending.length > 0) {
			const root = this.options.root();
			const lastTry = ++this.tries > RESTORE_TRIES;
			const still: PathStep[][] = [];
			for (const path of this.pending) {
				const found = follow(path, root);
				if (found === null || found === root) {
					still.push(path);
				} else if (!this.has(found)) {
					this.nodes.push(found);
					changed = true;
				}
			}
			if (lastTry && still.length > 0) {
				changed = true;
			}
			this.pending = lastTry ? [] : still;
		}
		if (changed) {
			this.changed();
		}
	}

	protected override changed(): void {
		const storage = this.options.storage;
		if (storage !== undefined) {
			const root = this.options.root();
			// what is still looked for is kept for the load after this one
			storage.save(
				this.pending.concat(
					this.nodes.flatMap((node) => {
						const path = pathTo(node, root);
						return path === null ? [] : [path];
					}),
				),
			);
		}
		super.changed();
	}
}
