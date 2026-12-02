import { Vector2d } from "../../math/vector2d.ts";
import type { Bounds } from "../bounds.ts";
import type World from "../world.js";
import type { Broadphase } from "./broadphase.ts";

// Moved from `physics/builtin/quadtree.js` in 19.7.0 alongside the
// addition of `Octree`. Lives next to `Octree` and `AABB3d` under
// `physics/broadphase/` because none of the three are built-in-physics
// specific — pointer-event picking and any third-party adapter that
// reads `world.broadphase` use the same surface.

/*
 * A QuadTree implementation in JavaScript, a 2d spatial subdivision algorithm.
 * Based on the QuadTree Library by Timo Hausmann and released under the MIT license
 * https://github.com/timohausmann/quadtree-js/
 */

/**
 * Minimal axis-aligned rectangle shape consumed by `QuadTree` — the
 * full {@link Bounds} class satisfies it structurally, so do the
 * `{ left, top, width, height }` POJOs `split` allocates for
 * subnodes. Kept as an exported interface so any subclass / adapter
 * that constructs its own root bounds doesn't have to import
 * `Bounds`.
 */
export interface QuadRect {
	left: number;
	top: number;
	width: number;
	height: number;
}

/**
 * Structural shape for an item inserted into the `QuadTree`. Every
 * Renderable satisfies it; `getBounds()` is the only required
 * member. `isFloating` triggers the viewport-localToWorld coord
 * remap; `isKinematic` / `name` / `addChild` are consulted only by
 * `insertContainer` / `removeContainer` when walking a subtree.
 */
export interface QuadTreeItem {
	getBounds(): QuadRect;
	isFloating?: boolean;
	isKinematic?: boolean;
	name?: string;
}

/**
 * Optional comparator passed to {@link QuadTree.retrieve} — invoked
 * once on the assembled candidate array, only when `retrieve` was
 * called in root mode (no caller-supplied `result`).
 */
export type QuadTreeSortFn = (a: QuadTreeItem, b: QuadTreeItem) => number;

/**
 * a pool of `QuadTree` objects
 * @ignore
 * @internal
 */
const QT_ARRAY: QuadTree[] = [];

/**
 * will pop a quadtree object from the array
 * or create a new one if the array is empty
 * @ignore
 * @internal
 */
function QT_ARRAY_POP(
	world: World,
	left: number,
	top: number,
	width: number,
	height: number,
	max_objects = 4,
	max_levels = 4,
	level = 0,
): QuadTree {
	if (QT_ARRAY.length > 0) {
		const _qt = QT_ARRAY.pop()!;
		// The box it was given in its last life, written over: a tree is
		// cleared and divided again at every step, and a new box for each
		// node each time is so much for the garbage collector.
		// (a node that was not made here has none yet)
		let box = _qt._box;
		if (box === null) {
			box = _qt._box = { left, top, width, height };
		} else {
			box.left = left;
			box.top = top;
			box.width = width;
			box.height = height;
		}
		_qt.world = world;
		_qt.bounds = box;
		_qt.max_objects = max_objects;
		_qt.max_levels = max_levels;
		_qt.level = level;
		return _qt;
	} else {
		const box = { left, top, width, height };
		const _qt = new QuadTree(world, box, max_objects, max_levels, level);
		_qt._box = box;
		return _qt;
	}
}

/**
 * Push back a quadtree back into the array
 * @ignore
 * @internal
 */
function QT_ARRAY_PUSH(qt: QuadTree) {
	QT_ARRAY.push(qt);
}

/**
 * a temporary vector object to be reused
 * @ignore
 * @internal
 */
const QT_VECTOR = new Vector2d();

/**
 * The box of the item being inserted, as `left, top, right, bottom`: read
 * once, for every level it goes down (see `QuadTree#insert`). Numbers in a
 * typed array, so that nothing is allocated on the way.
 * @ignore
 * @internal
 */
const QT_ITEM = new Float64Array(4);

/**
 * The same for an item `getIndex` is asked about: its own, so that asking
 * never disturbs an insert.
 * @ignore
 * @internal
 */
const QT_PROBE = new Float64Array(4);

/**
 * a QuadTree implementation in JavaScript, a 2d spatial subdivision algorithm.
 * @category Physics
 * @see World.broadphase
 */
export default class QuadTree implements Broadphase<QuadTreeItem> {
	world: World;
	bounds: QuadRect | Bounds;
	max_objects: number;
	max_levels: number;
	level: number;
	objects: QuadTreeItem[];
	nodes: QuadTree[];

	/**
	 * Total number of objects in this subtree (this node's own
	 * `objects` plus every descendant's). Maintained by `insert`
	 * and `remove` so `isPrunable` / `hasChildren` are O(1) reads
	 * instead of O(tree-size) walks. Reset to 0 in `clear`.
	 * @ignore
	 * @internal
	 */
	_subtreeCount: number;

	/**
	 * Root-only scratch array reused across `retrieve` calls to
	 * avoid allocating a fresh array per pointer event / per
	 * narrow-phase query. Only the root allocates one; recursive
	 * subnode calls receive the array via the `result` arg.
	 * @ignore
	 * @internal
	 */
	_retrieveScratch: QuadTreeItem[] | null;

	/**
	 * The box of a node that came from the pool, kept for its next life
	 * (see `QT_ARRAY_POP`); `null` for a tree made with `new`.
	 * @ignore
	 * @internal
	 */
	_box: QuadRect | null;

	/**
	 * The most entries `_candidates` has written into the scratch since
	 * the tree was last cleared: what `clear` has to let go of.
	 * @ignore
	 * @internal
	 */
	_scratchUsed: number;

	/**
	 * @param world - the physic world this QuadTree belongs to
	 * @param bounds - bounds of the node
	 * @param [max_objects=4] - max objects a node can hold before splitting into 4 subnodes
	 * @param [max_levels=4] - total max levels inside root QuadTree
	 * @param [level] - depth level, required for subnodes
	 */
	constructor(
		world: World,
		bounds: QuadRect | Bounds,
		max_objects = 4,
		max_levels = 4,
		level = 0,
	) {
		this.world = world;
		this.bounds = bounds;

		this.max_objects = max_objects;
		this.max_levels = max_levels;

		this.level = level;

		this.objects = [];
		this.nodes = [];

		this._subtreeCount = 0;
		this._retrieveScratch = level === 0 ? [] : null;
		this._box = null;
		this._scratchUsed = 0;
	}

	/*
	 * Split the node into 4 subnodes
	 */
	split() {
		const nextLevel = this.level + 1;
		const subWidth = this.bounds.width / 2;
		const subHeight = this.bounds.height / 2;
		const left = this.bounds.left;
		const top = this.bounds.top;

		//top right node
		this.nodes[0] = QT_ARRAY_POP(
			this.world,
			left + subWidth,
			top,
			subWidth,
			subHeight,
			this.max_objects,
			this.max_levels,
			nextLevel,
		);

		//top left node
		this.nodes[1] = QT_ARRAY_POP(
			this.world,
			left,
			top,
			subWidth,
			subHeight,
			this.max_objects,
			this.max_levels,
			nextLevel,
		);

		//bottom left node
		this.nodes[2] = QT_ARRAY_POP(
			this.world,
			left,
			top + subHeight,
			subWidth,
			subHeight,
			this.max_objects,
			this.max_levels,
			nextLevel,
		);

		//bottom right node
		this.nodes[3] = QT_ARRAY_POP(
			this.world,
			left + subWidth,
			top + subHeight,
			subWidth,
			subHeight,
			this.max_objects,
			this.max_levels,
			nextLevel,
		);
	}

	/*
	 * Determine which node the object belongs to
	 * @param item - the object to be classified
	 * @returns integer index of the subnode (0-3), or -1 if the item
	 * cannot completely fit within a subnode and is part of the
	 * parent node
	 */
	getIndex(item: QuadTreeItem): number {
		return this._indexOf(this._read(item, QT_PROBE));
	}

	/**
	 * Read the box an item is sorted by: where it is in the game world.
	 * @param item - the item
	 * @param out - where it is written, as `left, top, right, bottom`
	 * @returns `out`
	 * @ignore
	 */
	private _read(item: QuadTreeItem, out: Float64Array): Float64Array {
		const bounds = item.getBounds();
		let rx = bounds.left;
		let ry = bounds.top;

		// use game world coordinates for floating items
		if (item.isFloating === true) {
			const pos = this.world.app.viewport.localToWorld(rx, ry, QT_VECTOR);
			rx = pos.x;
			ry = pos.y;
		}

		out[0] = rx;
		out[1] = ry;
		out[2] = rx + bounds.width;
		out[3] = ry + bounds.height;
		return out;
	}

	/**
	 * Which subnode a box belongs to: what `getIndex` answers for the item
	 * it was read from.
	 * @param box - the box, as `_read` writes it
	 * @returns integer index of the subnode (0-3), or -1
	 * @ignore
	 */
	private _indexOf(box: Float64Array): number {
		const rx = box[0];
		const ry = box[1];
		const right = box[2];
		const bottom = box[3];

		let index = -1;
		const verticalMidpoint = this.bounds.left + this.bounds.width / 2;
		const horizontalMidpoint = this.bounds.top + this.bounds.height / 2;
		//rect can completely fit within the top quadrants
		const topQuadrant = ry < horizontalMidpoint && bottom < horizontalMidpoint;
		//rect can completely fit within the bottom quadrants
		const bottomQuadrant = ry > horizontalMidpoint;

		//rect can completely fit within the left quadrants
		if (rx < verticalMidpoint && right < verticalMidpoint) {
			if (topQuadrant) {
				index = 1;
			} else if (bottomQuadrant) {
				index = 2;
			}
		} else if (rx > verticalMidpoint) {
			//rect can completely fit within the right quadrants
			if (topQuadrant) {
				index = 0;
			} else if (bottomQuadrant) {
				index = 3;
			}
		}

		return index;
	}

	/**
	 * Insert the given object container into the node.
	 *
	 * Typed against the structural duck shape (`getChildren() →
	 * ContainerOrChild[]`) rather than the concrete `Container` class
	 * so the recursive call below — where `child` is the structural
	 * `ContainerOrChild` shape from `getChildren()`, not a `Container`
	 * instance — type-checks without an `as unknown as Container` cast.
	 * `Container` itself satisfies the shape (its `getChildren()`
	 * returns `Renderable[]`, which matches the looser structural
	 * `ContainerOrChild[]`).
	 * @param container - group of objects to be added
	 */
	insertContainer(container: ContainerLike) {
		// use getChildren() to lazily initialise an empty array — Container
		// stores `children` as `undefined` until first access, which would
		// otherwise crash here for a freshly-constructed world.
		const children = container.getChildren();
		const childrenLength = children.length;
		for (
			let i = childrenLength, child: ContainerOrChild;
			i--, (child = children[i]);
		) {
			if (child.isKinematic !== true) {
				if (typeof child.addChild === "function" && hasGetChildren(child)) {
					// `rootContainer` is the world itself — it owns the
					// quadtree, it isn't an item inside it.
					if (child.name !== "rootContainer") {
						this.insert(child);
					}
					// `child` narrowed by `hasGetChildren` — no assertion.
					this.insertContainer(child);
				} else {
					// only insert object with a bounding box
					// Probably redundant with `isKinematic`
					if (typeof child.getBounds === "function") {
						this.insert(child);
					}
				}
			}
		}
	}

	/**
	 * Insert the given object into the node. If the node
	 * exceeds the capacity, it will split and add all
	 * objects to their corresponding subnodes.
	 * @param item - object to be added
	 */
	insert(item: QuadTreeItem) {
		this._insert(item, false);
	}

	/**
	 * Insert an item, reading its box once for every level it goes down
	 * and not at each of them: a tree is filled again at every step, and
	 * each reading goes through the item's bounds (and the camera, for a
	 * floating one).
	 *
	 * It is read at the first node that has subnodes to choose from, as it
	 * always was: an item put into a tree that has not divided is not
	 * looked at, and one whose bounds cannot be read (a renderable that was
	 * destroyed and left in its container) is held without complaint.
	 * @param item - object to be added
	 * @param known - true when `QT_ITEM` holds this item's box already
	 * @ignore
	 */
	private _insert(item: QuadTreeItem, known: boolean) {
		// Subtree count: this insert adds one object SOMEWHERE in
		// this subtree (either to `this.objects` or, by recursion,
		// to a descendant's subtree). Bumping at every level entered
		// gives every ancestor a correct running total.
		this._subtreeCount++;

		//if we have subnodes ...
		if (this.nodes.length > 0) {
			if (!known) {
				this._read(item, QT_ITEM);
			}
			const index = this._indexOf(QT_ITEM);

			if (index !== -1) {
				this.nodes[index]._insert(item, true);
				return;
			}
		}

		this.objects.push(item);

		if (
			this.objects.length > this.max_objects &&
			this.level < this.max_levels
		) {
			//split if we don't already have subnodes
			if (this.nodes.length === 0) {
				this.split();
			}

			//add all objects to their corresponding subnodes
			let writeIdx = 0;
			for (let i = 0, len = this.objects.length; i < len; i++) {
				// (the box of the item that was being inserted is done with:
				// it is in `this.objects` by now, with the others)
				const subIndex = this._indexOf(this._read(this.objects[i], QT_ITEM));
				if (subIndex !== -1) {
					// Redistribution: the item is being MOVED from
					// `this.objects` into a subnode. The total in this
					// subtree is unchanged, so we DON'T touch
					// `this._subtreeCount`. The subnode's `insert`
					// will increment its own count for the moved item.
					this.nodes[subIndex]._insert(this.objects[i], true);
				} else {
					this.objects[writeIdx++] = this.objects[i];
				}
			}
			this.objects.length = writeIdx;
		}
	}

	/**
	 * Recursively remove the given container and its descendants from
	 * the quadtree. Mirrors `insertContainer` so the broadphase can be
	 * kept in sync when a subtree is detached via
	 * `Container.removeChildNow` between two `world.update()` rebuilds
	 * (pointer events fire async in that window and would otherwise
	 * hit destroyed renderables).
	 * @param container - group of objects to be removed
	 */
	removeContainer(container: ContainerLikeOptional) {
		const children = container.getChildren?.();
		if (!children) {
			return;
		}
		const childrenLength = children.length;
		for (
			let i = childrenLength, child: ContainerOrChild;
			i--, (child = children[i]);
		) {
			if (child.isKinematic !== true) {
				if (typeof child.addChild === "function") {
					// `rootContainer` is the world itself — it owns the
					// quadtree, it isn't an item inside it. Mirrors the
					// `insertContainer` guard above.
					if (child.name !== "rootContainer") {
						this.remove(child);
					}
					this.removeContainer(child);
				} else if (typeof child.getBounds === "function") {
					this.remove(child);
				}
			}
		}
	}

	/**
	 * Return all objects that could collide with the given object.
	 *
	 * **Re-entrancy contract:** when called with no explicit `result`
	 * argument, this method reuses a single root-level scratch array to
	 * avoid per-frame allocations. The returned reference is therefore
	 * **not safe to retain** past the next `retrieve()` call, AND it is
	 * **not safe to issue another scratch-mode `retrieve()` while iterating
	 * the previous result** — the second call clears the scratch and
	 * refills it, corrupting the outer iteration. In-engine callers
	 * (`pointerevent.ts`, `detector.js`) iterate synchronously and never
	 * recurse into `retrieve()`, so they're fine. User-facing portable
	 * APIs (`adapter.queryAABB`, `adapter.raycast`) pass their own array
	 * via the `result` parameter, which bypasses the scratch entirely
	 * and is safe to call from inside collision handlers.
	 * @param item - object to be checked against
	 * @param [fn] - a sorting function for the returned array
	 * @param [result] - optional caller-supplied result array. Pass an
	 *   explicit (typically empty) array to sidestep the shared scratch —
	 *   required for re-entrancy safety.
	 * @returns array with all detected objects
	 */
	retrieve(
		item: QuadTreeItem,
		fn?: QuadTreeSortFn,
		result?: QuadTreeItem[],
	): QuadTreeItem[] {
		// Reuse the root's scratch array across calls. Pointer events
		// fire on every mouse move and each one used to allocate a
		// fresh `[]`. See the JSDoc above for the re-entrancy contract
		// that this optimization implies.
		const isRoot = typeof result === "undefined";
		const out = isRoot ? this._retrieveScratch! : result;

		// The scratch is written over from its start and cut to size once
		// filled. Emptying it first (`length = 0`) hands its storage back,
		// and filling it again allocates that storage anew, a few times
		// over as it grows: for every body, at every step.
		const count = this._collect(item, out, isRoot ? 0 : out.length);
		if (isRoot) {
			if (out.length !== count) {
				out.length = count;
			}
			if (typeof fn === "function") {
				out.sort(fn);
			}
		}

		return out;
	}

	/**
	 * Fill the tree's own array with the objects that could collide with an
	 * item, for the collision detector: as `retrieve(item)`, but the array
	 * is left at the length it has grown to, and only its first `count`
	 * entries are this answer. Cutting it to size after each body makes
	 * the engine give its storage back and allocate it again for the next
	 * body that has more candidates.
	 * @param item - the item to look round
	 * @returns how many entries of `_retrieveScratch` are candidates
	 * @ignore
	 * @internal
	 */
	_candidates(item: QuadTreeItem): number {
		const count = this._collect(item, this._retrieveScratch!, 0);
		if (count > this._scratchUsed) {
			this._scratchUsed = count;
		}
		return count;
	}

	/**
	 * Write the objects that could collide with an item into an array, from
	 * an index on.
	 * @param item - the item to look round
	 * @param out - the array to write into
	 * @param n - the index to write the first one at
	 * @returns the index after the last one written
	 * @ignore
	 */
	private _collect(item: QuadTreeItem, out: QuadTreeItem[], n: number): number {
		// the item's box, read once for the whole walk
		const bounds = item.getBounds();
		let left = bounds.left;
		let top = bounds.top;

		// use game world coordinates for floating items
		if (item.isFloating === true) {
			const pos = this.world.app.viewport.localToWorld(left, top, QT_VECTOR);
			left = pos.x;
			top = pos.y;
		}

		return this._collectBox(
			left,
			top,
			left + bounds.width,
			top + bounds.height,
			out,
			n,
		);
	}

	/**
	 * Write the objects that could collide with a box into an array: this
	 * node's, then those of the subnodes the box reaches.
	 *
	 * A subnode holds only the items that lie wholly on its side of both
	 * midlines (see `getIndex`), so a box that stops short of a midline
	 * cannot meet anything held on the far side of it. A box over one
	 * midline is given the two subnodes it reaches, not all four.
	 * @ignore
	 */
	private _collectBox(
		left: number,
		top: number,
		right: number,
		bottom: number,
		out: QuadTreeItem[],
		n: number,
	): number {
		// add objects at this level
		const objects = this.objects;
		for (let i = 0, len = objects.length; i < len; i++) {
			out[n++] = objects[i];
		}

		//if we have subnodes ...
		const nodes = this.nodes;
		if (nodes.length > 0) {
			const verticalMidpoint = this.bounds.left + this.bounds.width / 2;
			const horizontalMidpoint = this.bounds.top + this.bounds.height / 2;
			// (said the other way round, so that a box that is not a number
			// reaches every side and misses nothing)
			const reachesLeft = !(left > verticalMidpoint);
			const reachesRight = !(right < verticalMidpoint);

			// the subnodes in their own order: 0 top right, 1 top left,
			// 2 bottom left, 3 bottom right
			if (!(top > horizontalMidpoint)) {
				if (reachesRight) {
					n = nodes[0]._collectBox(left, top, right, bottom, out, n);
				}
				if (reachesLeft) {
					n = nodes[1]._collectBox(left, top, right, bottom, out, n);
				}
			}
			if (!(bottom < horizontalMidpoint)) {
				if (reachesLeft) {
					n = nodes[2]._collectBox(left, top, right, bottom, out, n);
				}
				if (reachesRight) {
					n = nodes[3]._collectBox(left, top, right, bottom, out, n);
				}
			}
		}
		return n;
	}

	/**
	 * Remove the given item from the quadtree.
	 * (this function won't recalculate the impacted node)
	 * @param item - object to be removed
	 * @returns true if the item was found and removed.
	 */
	remove(item: QuadTreeItem): boolean {
		let found = false;

		if (typeof item.getBounds === "undefined") {
			// ignore object that cannot be added in the first place
			return false;
		}

		//if we have subnodes ...
		if (this.nodes.length > 0) {
			// determine which subnode the item's CURRENT bounds maps
			// to. If the item moved between insert and remove, this
			// might point to a different subnode than where the item
			// actually lives — the fallback walk below handles that.
			const index = this.getIndex(item);

			if (index !== -1) {
				found = this.nodes[index].remove(item);
			}
		}

		if (!found) {
			// try and remove the item from the list of items in this node
			const idx = this.objects.indexOf(item);
			if (idx !== -1) {
				this.objects.splice(idx, 1);
				found = true;
			}
		}

		// Stale-bounds fallback: the item didn't fit in the expected
		// subnode and wasn't at this level either. The item's bounds
		// may have changed since insert (the broadphase wasn't
		// rebuilt in between). Walk every subnode as a last resort.
		// Costs O(subtree) in the worst case, but only fires on the
		// stale-position path; happy path stays O(log n).
		if (!found && this.nodes.length > 0) {
			for (let i = 0; i < this.nodes.length; i++) {
				if (this.nodes[i].remove(item)) {
					found = true;
					break;
				}
			}
		}

		if (found) {
			this._subtreeCount--;

			// Collapse: if this subtree is now fully empty (no own
			// objects, all subnodes are empty), recycle the subnodes
			// back to the global `QT_ARRAY` pool and drop them. Keeps
			// the tree compact across the deferred-destroy churn that
			// `Container.removeChildNow` produces, and lets the pool
			// reuse the QuadTree instances on the next split.
			if (
				this.nodes.length > 0 &&
				this.objects.length === 0 &&
				this._subtreeCount === 0
			) {
				for (let i = 0; i < this.nodes.length; i++) {
					this.nodes[i].clear();
					QT_ARRAY_PUSH(this.nodes[i]);
				}
				this.nodes.length = 0;
			}
		}

		return found;
	}

	/**
	 * return true if the node is prunable
	 * @returns true if the node is prunable
	 */
	isPrunable(): boolean {
		// O(1) thanks to the cached subtree count maintained by
		// insert/remove. Previously a recursive `hasChildren()` walk.
		return this._subtreeCount === 0;
	}

	/**
	 * return true if the node has any children
	 * @returns true if the node has any children
	 */
	hasChildren(): boolean {
		// Descendant content exists iff total subtree count exceeds
		// our own object count (anything counted at this level beyond
		// `objects` must live in a subnode).
		return this._subtreeCount > this.objects.length;
	}

	/**
	 * clear the quadtree
	 * @param [bounds] - the bounds to be cleared
	 */
	clear(bounds?: Bounds) {
		this.objects.length = 0;

		// let go of what the detector's candidates left in the scratch (see
		// `_candidates`): past the latest answer, it would keep objects that
		// have left the world from being collected
		if (this._scratchUsed > 0) {
			const scratch = this._retrieveScratch as unknown[];
			const used = Math.min(this._scratchUsed, scratch.length);
			for (let i = 0; i < used; i++) {
				scratch[i] = undefined;
			}
			this._scratchUsed = 0;
		}

		for (let i = 0; i < this.nodes.length; i++) {
			this.nodes[i].clear();
			// recycle the quadTree object
			QT_ARRAY_PUSH(this.nodes[i]);
		}
		// empty the array
		this.nodes.length = 0;

		this._subtreeCount = 0;

		// resize the root bounds if required
		if (typeof bounds !== "undefined") {
			(this.bounds as Bounds).setMinMax(
				bounds.min.x,
				bounds.min.y,
				bounds.max.x,
				bounds.max.y,
			);
		}
	}
}

/**
 * Structural shape consumed by `insertContainer` / `removeContainer`
 * when walking a Container's `getChildren()`. Captures only the
 * fields the walk inspects — keeps the conversion strict-mode clean
 * without leaking `any`.
 *
 * `getChildren` is optional because leaf renderables don't have it;
 * the recursive `insertContainer` narrows via {@link hasGetChildren}.
 */
export interface ContainerOrChild extends QuadTreeItem {
	addChild?: (...args: unknown[]) => unknown;
	getChildren?: () => ContainerOrChild[];
}

/**
 * Structural shape used as the `insertContainer` /
 * `removeContainer` parameter type. Named (rather than inline) so the
 * JSDoc-aware lint doesn't require nested `@param container.getChildren`
 * documentation at every call site. `Container` itself satisfies this
 * shape; the optional variant covers the case where the World's lazy
 * `children` accessor returns `undefined`.
 */
export type ContainerLike = { getChildren(): ContainerOrChild[] };
/**
 * The same shape with `getChildren` optional, for a container whose lazy
 * `children` accessor may not have produced one yet.
 */
export type ContainerLikeOptional = { getChildren?(): ContainerOrChild[] };

/**
 * Type predicate: narrows a `ContainerOrChild` to one whose
 * `getChildren` is definitely a function. Lets the recursive
 * `insertContainer(child)` call pass without an
 * `as Required<Pick<..., "getChildren">>` assertion.
 * @param c - the candidate to test
 * @returns true if `c` has a callable `getChildren`
 */
function hasGetChildren(
	c: ContainerOrChild,
): c is ContainerOrChild & ContainerLike {
	return typeof c.getChildren === "function";
}
