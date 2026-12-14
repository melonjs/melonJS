/*
 * A dynamic bounding volume hierarchy, in two or three dimensions.
 *
 * Derived from planck.js's `DynamicTree` (Copyright (c) Erin Catto, Ali
 * Shakiba, MIT license: see LICENSE in this directory), with the way a moved
 * item is reinserted taken from Box2D 2.4 (Copyright (c) Erin Catto, MIT).
 */

/** no node */
const NONE = -1;

/**
 * The cost of a box: the sum of its sides. For a flat box (no depth) it is
 * half the perimeter the 2D tree it comes from used, so the same choices.
 * @param x0 - the box: its least x
 * @param y0 - its least y
 * @param z0 - its least z
 * @param x1 - its greatest x
 * @param y1 - its greatest y
 * @param z1 - its greatest z
 * @returns its cost
 */
function cost(
	x0: number,
	y0: number,
	z0: number,
	x1: number,
	y1: number,
	z1: number,
): number {
	return x1 - x0 + (y1 - y0) + (z1 - z0);
}

/**
 * A tree of boxes, each holding the two below it, down to the items. It is
 * kept from frame to frame: an item that moves is taken out and put back only
 * when it leaves the box it was filed with, which is its own box made larger
 * by a margin all round, and stretched ahead along the way it moves. A query
 * may therefore be handed items that come up to their margin short of it.
 *
 * Nodes live in typed arrays, by index; no object is made per node.
 * @ignore
 * @internal
 */
export default class BVH<T> {
	/**
	 * how much larger than its item a leaf's box is made, on every side,
	 * when {@link BVH#insert} or {@link BVH#move} is given no margin
	 */
	margin: number;

	/** how far ahead of a moving item its box is stretched, times its move */
	multiplier: number;

	/** the root node, or `-1` when the tree is empty */
	root: number;

	/** each node's box: min x, y, z, then max x, y, z */
	boxes: Float64Array;

	/** each node's parent; for a free node, the next free one */
	parent: Int32Array;

	/** each node's first child, `-1` for a leaf */
	child1: Int32Array;

	/** each node's second child */
	child2: Int32Array;

	/** each node's height: `0` for a leaf, `-1` for a free node */
	height: Int32Array;

	/** each leaf's item */
	items: (T | undefined)[];

	/** each leaf's item's least corner, where it was when last filed or moved */
	last: Float64Array;

	/** the first free node */
	private free: number;

	/**
	 * a stack for walking the tree. A walk holds at most one node more than
	 * the tree is high, and a tree kept balanced as this one is stays under
	 * 46 high with as many nodes as an index can name: 64 is always enough.
	 */
	private stack: Int32Array;

	/**
	 * @param [margin=0] - see {@link BVH#margin}
	 * @param [multiplier=2] - see {@link BVH#multiplier}
	 * @param [capacity=16] - nodes made room for at first
	 */
	constructor(margin = 0, multiplier = 2, capacity = 16) {
		this.margin = margin;
		this.multiplier = multiplier;
		this.root = NONE;
		this.boxes = new Float64Array(0);
		this.parent = new Int32Array(0);
		this.child1 = new Int32Array(0);
		this.child2 = new Int32Array(0);
		this.height = new Int32Array(0);
		this.items = [];
		this.last = new Float64Array(0);
		this.free = NONE;
		this.stack = new Int32Array(64);
		this.grow(capacity);
	}

	/**
	 * Make room for more nodes, and put the new ones on the free list.
	 * @param capacity - the number of nodes to make room for
	 */
	private grow(capacity: number) {
		const old = this.height.length;
		const boxes = new Float64Array(capacity * 6);
		boxes.set(this.boxes);
		this.boxes = boxes;
		const parent = new Int32Array(capacity);
		parent.set(this.parent);
		this.parent = parent;
		const child1 = new Int32Array(capacity);
		child1.set(this.child1);
		this.child1 = child1;
		const child2 = new Int32Array(capacity);
		child2.set(this.child2);
		this.child2 = child2;
		const height = new Int32Array(capacity);
		height.set(this.height);
		this.height = height;
		const last = new Float64Array(capacity * 3);
		last.set(this.last);
		this.last = last;
		// the new nodes, in order, ahead of what was free
		for (let i = capacity - 1; i >= old; i--) {
			this.parent[i] = this.free;
			this.height[i] = NONE;
			this.free = i;
		}
	}

	/**
	 * Take a node off the free list.
	 * @returns the node
	 */
	private allocate(): number {
		if (this.free === NONE) {
			this.grow(Math.max(16, this.height.length * 2));
		}
		const node = this.free;
		this.free = this.parent[node];
		this.parent[node] = NONE;
		this.child1[node] = NONE;
		this.child2[node] = NONE;
		this.height[node] = 0;
		return node;
	}

	/**
	 * Put a node back on the free list.
	 * @param node - the node
	 */
	private release(node: number) {
		this.parent[node] = this.free;
		this.height[node] = NONE;
		this.items[node] = undefined;
		this.free = node;
	}

	/**
	 * Add an item.
	 * @param item - the item
	 * @param x0 - its box: its least x
	 * @param y0 - its least y
	 * @param z0 - its least z
	 * @param x1 - its greatest x
	 * @param y1 - its greatest y
	 * @param z1 - its greatest z
	 * @param [margin] - how much larger its leaf's box is made, on every
	 * side: {@link BVH#margin} by default
	 * @returns the item's leaf, which {@link BVH#move} and
	 * {@link BVH#remove} take
	 */
	insert(
		item: T,
		x0: number,
		y0: number,
		z0: number,
		x1: number,
		y1: number,
		z1: number,
		margin = this.margin,
	): number {
		const leaf = this.allocate();
		const r = margin;
		const l = leaf * 3;
		this.last[l] = x0;
		this.last[l + 1] = y0;
		this.last[l + 2] = z0;
		const b = this.boxes;
		const o = leaf * 6;
		b[o] = x0 - r;
		b[o + 1] = y0 - r;
		b[o + 2] = z0 - r;
		b[o + 3] = x1 + r;
		b[o + 4] = y1 + r;
		b[o + 5] = z1 + r;
		this.items[leaf] = item;
		this.insertLeaf(leaf);
		return leaf;
	}

	/**
	 * Remove an item.
	 * @param leaf - the item's leaf, as {@link BVH#insert} returned it
	 */
	remove(leaf: number) {
		this.removeLeaf(leaf);
		this.release(leaf);
	}

	/**
	 * Tell the tree where an item is now. Its leaf is filed again only when
	 * the item has left the leaf's box, or the box has grown much larger
	 * than the item needs (after a fast move, once it has slowed down). How
	 * far it moved since it was last told says which way to stretch the box,
	 * and is its margin when larger than the one given.
	 * @param leaf - the item's leaf
	 * @param x0 - its box: its least x
	 * @param y0 - its least y
	 * @param z0 - its least z
	 * @param x1 - its greatest x
	 * @param y1 - its greatest y
	 * @param z1 - its greatest z
	 * @param [margin] - how much larger its leaf's box is made, on every
	 * side, when it is filed again: {@link BVH#margin} by default
	 * @returns true when the leaf was filed again
	 */
	move(
		leaf: number,
		x0: number,
		y0: number,
		z0: number,
		x1: number,
		y1: number,
		z1: number,
		margin = this.margin,
	): boolean {
		const last = this.last;
		const l = leaf * 3;
		const dx = x0 - last[l];
		const dy = y0 - last[l + 1];
		const dz = z0 - last[l + 2];
		last[l] = x0;
		last[l + 1] = y0;
		last[l + 2] = z0;
		// a margin no smaller than its move: one that moves further than
		// four margins a time would find its box always too large, and be
		// filed again at every move
		const r = Math.max(margin, Math.abs(dx), Math.abs(dy), Math.abs(dz));
		// the box it would be filed with now: its own, larger all round, and
		// stretched ahead along its move
		let fx0 = x0 - r;
		let fy0 = y0 - r;
		let fz0 = z0 - r;
		let fx1 = x1 + r;
		let fy1 = y1 + r;
		let fz1 = z1 + r;
		const m = this.multiplier;
		if (dx < 0) {
			fx0 += dx * m;
		} else {
			fx1 += dx * m;
		}
		if (dy < 0) {
			fy0 += dy * m;
		} else {
			fy1 += dy * m;
		}
		if (dz < 0) {
			fz0 += dz * m;
		} else {
			fz1 += dz * m;
		}

		const b = this.boxes;
		const o = leaf * 6;
		if (
			b[o] <= x0 &&
			b[o + 1] <= y0 &&
			b[o + 2] <= z0 &&
			x1 <= b[o + 3] &&
			y1 <= b[o + 4] &&
			z1 <= b[o + 5]
		) {
			// still inside its box: kept, unless the box is now far larger
			// than the one it would be given
			const h = 4 * r;
			if (
				fx0 - h <= b[o] &&
				fy0 - h <= b[o + 1] &&
				fz0 - h <= b[o + 2] &&
				b[o + 3] <= fx1 + h &&
				b[o + 4] <= fy1 + h &&
				b[o + 5] <= fz1 + h
			) {
				return false;
			}
		}

		this.removeLeaf(leaf);
		b[o] = fx0;
		b[o + 1] = fy0;
		b[o + 2] = fz0;
		b[o + 3] = fx1;
		b[o + 4] = fy1;
		b[o + 5] = fz1;
		this.insertLeaf(leaf);
		return true;
	}

	/**
	 * Write the box around two nodes' boxes into a third node's.
	 */
	private combine(into: number, a: number, c: number) {
		const b = this.boxes;
		const o = into * 6;
		const oa = a * 6;
		const oc = c * 6;
		b[o] = Math.min(b[oa], b[oc]);
		b[o + 1] = Math.min(b[oa + 1], b[oc + 1]);
		b[o + 2] = Math.min(b[oa + 2], b[oc + 2]);
		b[o + 3] = Math.max(b[oa + 3], b[oc + 3]);
		b[o + 4] = Math.max(b[oa + 4], b[oc + 4]);
		b[o + 5] = Math.max(b[oa + 5], b[oc + 5]);
	}

	/**
	 * The cost of the box around two nodes' boxes.
	 */
	private combinedCost(a: number, c: number): number {
		const b = this.boxes;
		const oa = a * 6;
		const oc = c * 6;
		return cost(
			Math.min(b[oa], b[oc]),
			Math.min(b[oa + 1], b[oc + 1]),
			Math.min(b[oa + 2], b[oc + 2]),
			Math.max(b[oa + 3], b[oc + 3]),
			Math.max(b[oa + 4], b[oc + 4]),
			Math.max(b[oa + 5], b[oc + 5]),
		);
	}

	/**
	 * The cost of a node's box.
	 */
	private nodeCost(node: number): number {
		const b = this.boxes;
		const o = node * 6;
		return cost(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5]);
	}

	/**
	 * File a leaf: next to the node that makes the boxes above it grow the
	 * least, then balance the tree on the way back up.
	 * @param leaf - the leaf, its box set
	 */
	private insertLeaf(leaf: number) {
		if (this.root === NONE) {
			this.root = leaf;
			this.parent[leaf] = NONE;
			return;
		}

		// (taken again below: making the new parent can grow the arrays)
		let child1 = this.child1;
		let child2 = this.child2;

		// the best sibling for the leaf
		let index = this.root;
		while (child1[index] !== NONE) {
			const c1 = child1[index];
			const c2 = child2[index];

			const area = this.nodeCost(index);
			const combinedArea = this.combinedCost(index, leaf);

			// a new parent for this node and the leaf
			const here = 2 * combinedArea;

			// the least that taking the leaf further down costs
			const inheritance = 2 * (combinedArea - area);

			let cost1 = this.combinedCost(leaf, c1) + inheritance;
			if (child1[c1] !== NONE) {
				cost1 -= this.nodeCost(c1);
			}
			let cost2 = this.combinedCost(leaf, c2) + inheritance;
			if (child1[c2] !== NONE) {
				cost2 -= this.nodeCost(c2);
			}

			if (here < cost1 && here < cost2) {
				break;
			}
			index = cost1 < cost2 ? c1 : c2;
		}

		const sibling = index;

		// a new parent for the sibling and the leaf
		const oldParent = this.parent[sibling];
		const newParent = this.allocate();
		child1 = this.child1;
		child2 = this.child2;
		this.parent[newParent] = oldParent;
		this.combine(newParent, leaf, sibling);
		this.height[newParent] = this.height[sibling] + 1;
		child1[newParent] = sibling;
		child2[newParent] = leaf;
		this.parent[sibling] = newParent;
		this.parent[leaf] = newParent;

		if (oldParent !== NONE) {
			if (child1[oldParent] === sibling) {
				child1[oldParent] = newParent;
			} else {
				child2[oldParent] = newParent;
			}
		} else {
			this.root = newParent;
		}

		// back up the tree, balancing it and fixing heights and boxes
		index = this.parent[leaf];
		while (index !== NONE) {
			index = this.balance(index);
			this.height[index] =
				1 + Math.max(this.height[child1[index]], this.height[child2[index]]);
			this.combine(index, child1[index], child2[index]);
			index = this.parent[index];
		}
	}

	/**
	 * Take a leaf out of the tree: its sibling takes its parent's place.
	 * @param leaf - the leaf
	 */
	private removeLeaf(leaf: number) {
		if (leaf === this.root) {
			this.root = NONE;
			return;
		}

		const child1 = this.child1;
		const child2 = this.child2;
		const parent = this.parent[leaf];
		const grandParent = this.parent[parent];
		const sibling = child1[parent] === leaf ? child2[parent] : child1[parent];

		if (grandParent !== NONE) {
			if (child1[grandParent] === parent) {
				child1[grandParent] = sibling;
			} else {
				child2[grandParent] = sibling;
			}
			this.parent[sibling] = grandParent;
			this.release(parent);

			let index = grandParent;
			while (index !== NONE) {
				index = this.balance(index);
				this.combine(index, child1[index], child2[index]);
				this.height[index] =
					1 + Math.max(this.height[child1[index]], this.height[child2[index]]);
				index = this.parent[index];
			}
		} else {
			this.root = sibling;
			this.parent[sibling] = NONE;
			this.release(parent);
		}
	}

	/**
	 * Rotate a node's taller child up when its two children differ in height
	 * by more than one.
	 * @param a - the node
	 * @returns the node now in its place
	 */
	private balance(a: number): number {
		const child1 = this.child1;
		const child2 = this.child2;
		const height = this.height;
		const parent = this.parent;

		if (child1[a] === NONE || height[a] < 2) {
			return a;
		}

		const b = child1[a];
		const c = child2[a];
		const balance = height[c] - height[b];

		// rotate c up
		if (balance > 1) {
			const f = child1[c];
			const g = child2[c];

			child1[c] = a;
			parent[c] = parent[a];
			parent[a] = c;

			if (parent[c] !== NONE) {
				if (child1[parent[c]] === a) {
					child1[parent[c]] = c;
				} else {
					child2[parent[c]] = c;
				}
			} else {
				this.root = c;
			}

			if (height[f] > height[g]) {
				child2[c] = f;
				child2[a] = g;
				parent[g] = a;
				this.combine(a, b, g);
				this.combine(c, a, f);
				height[a] = 1 + Math.max(height[b], height[g]);
				height[c] = 1 + Math.max(height[a], height[f]);
			} else {
				child2[c] = g;
				child2[a] = f;
				parent[f] = a;
				this.combine(a, b, f);
				this.combine(c, a, g);
				height[a] = 1 + Math.max(height[b], height[f]);
				height[c] = 1 + Math.max(height[a], height[g]);
			}
			return c;
		}

		// rotate b up
		if (balance < -1) {
			const d = child1[b];
			const e = child2[b];

			child1[b] = a;
			parent[b] = parent[a];
			parent[a] = b;

			if (parent[b] !== NONE) {
				if (child1[parent[b]] === a) {
					child1[parent[b]] = b;
				} else {
					child2[parent[b]] = b;
				}
			} else {
				this.root = b;
			}

			if (height[d] > height[e]) {
				child2[b] = d;
				child1[a] = e;
				parent[e] = a;
				this.combine(a, c, e);
				this.combine(b, a, d);
				height[a] = 1 + Math.max(height[c], height[e]);
				height[b] = 1 + Math.max(height[a], height[d]);
			} else {
				child2[b] = e;
				child1[a] = d;
				parent[d] = a;
				this.combine(a, c, d);
				this.combine(b, a, e);
				height[a] = 1 + Math.max(height[c], height[d]);
				height[b] = 1 + Math.max(height[a], height[e]);
			}
			return b;
		}

		return a;
	}

	/**
	 * Write the items whose leaf box meets a box into an array, from an index
	 * on. Boxes that only touch meet.
	 * @param x0 - the box: its least x
	 * @param y0 - its least y
	 * @param z0 - its least z
	 * @param x1 - its greatest x
	 * @param y1 - its greatest y
	 * @param z1 - its greatest z
	 * @param out - the array to write into
	 * @param n - the index to write the first one at
	 * @returns the index after the last one written
	 */
	query(
		x0: number,
		y0: number,
		z0: number,
		x1: number,
		y1: number,
		z1: number,
		out: T[],
		n: number,
	): number {
		if (this.root === NONE) {
			return n;
		}
		const b = this.boxes;
		const child1 = this.child1;
		const child2 = this.child2;
		const stack = this.stack;
		let top = 0;
		stack[top++] = this.root;
		while (top > 0) {
			const node = stack[--top];
			const o = node * 6;
			if (
				b[o] > x1 ||
				b[o + 1] > y1 ||
				b[o + 2] > z1 ||
				b[o + 3] < x0 ||
				b[o + 4] < y0 ||
				b[o + 5] < z0
			) {
				continue;
			}
			const c1 = child1[node];
			if (c1 === NONE) {
				out[n++] = this.items[node] as T;
			} else {
				stack[top++] = c1;
				stack[top++] = child2[node];
			}
		}
		return n;
	}

	/**
	 * Write the items whose leaf box meets a sphere into an array, from an
	 * index on.
	 * @param cx - the sphere's centre, x
	 * @param cy - the same, y
	 * @param cz - the same, z
	 * @param r - its radius
	 * @param out - the array to write into
	 * @param n - the index to write the first one at
	 * @returns the index after the last one written
	 */
	querySphere(
		cx: number,
		cy: number,
		cz: number,
		r: number,
		out: T[],
		n: number,
	): number {
		if (this.root === NONE) {
			return n;
		}
		const b = this.boxes;
		const child1 = this.child1;
		const child2 = this.child2;
		const rr = r * r;
		const stack = this.stack;
		let top = 0;
		stack[top++] = this.root;
		while (top > 0) {
			const node = stack[--top];
			const o = node * 6;
			// how far the centre is from the box, along each axis
			const dx = cx < b[o] ? b[o] - cx : cx > b[o + 3] ? cx - b[o + 3] : 0;
			const dy =
				cy < b[o + 1] ? b[o + 1] - cy : cy > b[o + 4] ? cy - b[o + 4] : 0;
			const dz =
				cz < b[o + 2] ? b[o + 2] - cz : cz > b[o + 5] ? cz - b[o + 5] : 0;
			if (!(dx * dx + dy * dy + dz * dz <= rr)) {
				continue;
			}
			const c1 = child1[node];
			if (c1 === NONE) {
				out[n++] = this.items[node] as T;
			} else {
				stack[top++] = c1;
				stack[top++] = child2[node];
			}
		}
		return n;
	}

	/**
	 * Write the items whose leaf box is not wholly outside a frustum into an
	 * array, from an index on. A box is outside when its corner furthest
	 * along a plane's normal is behind that plane.
	 * @param planes - the frustum's planes, each `nx·x + ny·y + nz·z + d = 0`,
	 * the inside on the positive side
	 * @param out - the array to write into
	 * @param n - the index to write the first one at
	 * @returns the index after the last one written
	 */
	queryFrustum(
		planes: { nx: number; ny: number; nz: number; d: number }[],
		out: T[],
		n: number,
	): number {
		if (this.root === NONE) {
			return n;
		}
		const b = this.boxes;
		const child1 = this.child1;
		const child2 = this.child2;
		const count = planes.length;
		const stack = this.stack;
		let top = 0;
		stack[top++] = this.root;
		walk: while (top > 0) {
			const node = stack[--top];
			const o = node * 6;
			for (let i = 0; i < count; i++) {
				const p = planes[i];
				const px = p.nx > 0 ? b[o + 3] : b[o];
				const py = p.ny > 0 ? b[o + 4] : b[o + 1];
				const pz = p.nz > 0 ? b[o + 5] : b[o + 2];
				if (p.nx * px + p.ny * py + p.nz * pz + p.d < 0) {
					continue walk;
				}
			}
			const c1 = child1[node];
			if (c1 === NONE) {
				out[n++] = this.items[node] as T;
			} else {
				stack[top++] = c1;
				stack[top++] = child2[node];
			}
		}
		return n;
	}

	/**
	 * Write the items whose leaf box the segment `from + t · dir`, `t` from 0
	 * to `tMax`, meets into an array, from an index on. They come in no
	 * particular order.
	 * @param fx - where the ray starts, x
	 * @param fy - the same, y
	 * @param fz - the same, z
	 * @param dx - its direction, x (need not be of unit length)
	 * @param dy - the same, y
	 * @param dz - the same, z
	 * @param tMax - how far along the direction it goes
	 * @param out - the array to write into
	 * @param n - the index to write the first one at
	 * @returns the index after the last one written
	 */
	queryRay(
		fx: number,
		fy: number,
		fz: number,
		dx: number,
		dy: number,
		dz: number,
		tMax: number,
		out: T[],
		n: number,
	): number {
		if (this.root === NONE) {
			return n;
		}
		const b = this.boxes;
		const child1 = this.child1;
		const child2 = this.child2;
		const ix = 1 / dx;
		const iy = 1 / dy;
		const iz = 1 / dz;
		const stack = this.stack;
		let top = 0;
		stack[top++] = this.root;
		while (top > 0) {
			const node = stack[--top];
			const o = node * 6;
			// where the segment enters and leaves the box's slab on each
			// axis; along an axis it does not move, it is in the slab or not
			let enter = 0;
			let exit = tMax;
			if (dx === 0) {
				if (fx < b[o] || fx > b[o + 3]) continue;
			} else {
				const t1 = (b[o] - fx) * ix;
				const t2 = (b[o + 3] - fx) * ix;
				if (t1 < t2) {
					if (t1 > enter) enter = t1;
					if (t2 < exit) exit = t2;
				} else {
					if (t2 > enter) enter = t2;
					if (t1 < exit) exit = t1;
				}
				if (enter > exit) continue;
			}
			if (dy === 0) {
				if (fy < b[o + 1] || fy > b[o + 4]) continue;
			} else {
				const t1 = (b[o + 1] - fy) * iy;
				const t2 = (b[o + 4] - fy) * iy;
				if (t1 < t2) {
					if (t1 > enter) enter = t1;
					if (t2 < exit) exit = t2;
				} else {
					if (t2 > enter) enter = t2;
					if (t1 < exit) exit = t1;
				}
				if (enter > exit) continue;
			}
			if (dz === 0) {
				if (fz < b[o + 2] || fz > b[o + 5]) continue;
			} else {
				const t1 = (b[o + 2] - fz) * iz;
				const t2 = (b[o + 5] - fz) * iz;
				if (t1 < t2) {
					if (t1 > enter) enter = t1;
					if (t2 < exit) exit = t2;
				} else {
					if (t2 > enter) enter = t2;
					if (t1 < exit) exit = t1;
				}
				if (enter > exit) continue;
			}
			const c1 = child1[node];
			if (c1 === NONE) {
				out[n++] = this.items[node] as T;
			} else {
				stack[top++] = c1;
				stack[top++] = child2[node];
			}
		}
		return n;
	}
}
