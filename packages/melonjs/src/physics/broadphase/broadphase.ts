import { Sphere } from "../../geometries/sphere.ts";
import { warnOnce } from "../../lang/console.ts";
import { Vector2d } from "../../math/vector2d.ts";
import type Renderable from "../../renderable/renderable.js";
import { worldBounds } from "../builtin/detector.js";
import type World from "../world.js";
import type { AABB3d } from "./aabb3d.ts";
import BVH from "./bvh/bvh.ts";

/**
 * What the broadphase holds, or is asked about: a renderable, a pointer, a
 * shape; anything with bounds. `isFloating` says its bounds are on the
 * screen; `isKinematic` and `name` are read when a container is walked.
 * What else an object has (where it is along z, its body, its children) is
 * read where it has it.
 * @ignore
 */
export interface BroadphaseItem {
	getBounds(): { left: number; top: number; width: number; height: number };
	isFloating?: boolean;
	isKinematic?: boolean;
	name?: string;
}

/** what an object may have besides, read where it has it */
type Located = {
	pos?: unknown;
	getAbsolutePosition?: () => { z: number };
	body?: { _depthReach?: () => number } | null;
};

/** a container, walked for what is under it */
type Group = {
	addChild?: unknown;
	getChildren?: () => BroadphaseItem[];
};

/**
 * Where an object is along z: its `pos.z`, or 0.
 * @param item - the object
 * @returns its z
 */
function zOf(item: BroadphaseItem): number {
	const pos = (item as Located).pos;
	if (typeof pos === "object" && pos !== null && "z" in pos) {
		const z = pos.z;
		if (typeof z === "number") {
			return z;
		}
	}
	return 0;
}

/**
 * A plane of a frustum (see `camera/frustum.ts`): `nx·x + ny·y + nz·z + d = 0`,
 * the inside on its positive side.
 * @ignore
 */
export interface FrustumPlane {
	nx: number;
	ny: number;
	nz: number;
	d: number;
}

/** @ignore */
export type BroadphaseSortFn = (a: BroadphaseItem, b: BroadphaseItem) => number;

/**
 * How much larger than an object its leaf's box is made, on every side, as a
 * share of the box's smaller side in x and y: an object that moves less than
 * that from frame to frame is not filed again. A share of its own size, so
 * that it suits a world in pixels as well as one in metres.
 */
const MARGIN = 0.1;

/** the share of the box's larger side added to that, so a line has one too */
const MARGIN_OF_LENGTH = 0.001;

// a floating object's corner, in the world
const _corner = new Vector2d();
// the box of the object being read: its least x, y, z, then greatest x, y, z
const _box = new Float64Array(6);
// a body's box as the collision detector reads it (see `worldBounds`)
const _bodyBox = new Float64Array(6);

/**
 * How far an object reaches along depth, either way, from the point it is
 * at: its body's shapes when it has a body with depth (`Body#_depthReach`),
 * and the ball round its bounds otherwise, whichever is the larger, so that
 * nothing a ray could meet is left out (see `BuiltinAdapter#raycast3d`).
 * @param item - the object
 * @returns its reach; `Infinity` when it cannot be told
 */
function depthReachOf(item: BroadphaseItem): number {
	const bounds = item.getBounds();
	let reach =
		Math.sqrt(bounds.width * bounds.width + bounds.height * bounds.height) / 2;
	const body = (item as Located).body;
	if (
		body !== undefined &&
		body !== null &&
		typeof body._depthReach === "function"
	) {
		const own = body._depthReach();
		// (a flat body has no end along depth: a ray meets the ball round it)
		if (own !== Number.POSITIVE_INFINITY && !(own <= reach)) {
			reach = own;
		}
	}
	return reach >= 0 ? reach : Number.POSITIVE_INFINITY;
}

/**
 * The world's broadphase: which objects are near which, for the built-in
 * physics' collisions, its rays and queries, pointer events and the
 * `Camera3d`'s culling. A bounding volume hierarchy (see `bvh/bvh.ts`),
 * kept from frame to frame: at each step, {@link Broadphase#update} files the
 * objects that came into the world, tells the tree where the others are now
 * (which costs nothing for one that has not left its box), and takes out
 * those that went.
 *
 * An object's box is its bounds in x and y, in the world (a floating one's
 * taken there from the screen). Along z it is where the object is: in a
 * world drawn in depth (`sortOn` `"depth"`), the span it reaches either way
 * from its absolute position; otherwise the point of its own `pos.z`, which
 * there says what it is drawn in front of. The searches made for collisions
 * and pointer events span every depth, so that two objects that meet in x
 * and y are handed to each other whatever their z.
 *
 * Implementation detail: game code uses `world.adapter.queryAABB(rect)`,
 * `world.adapter.querySphere(sphere)` and `world.adapter.raycast(...)`.
 * @ignore
 */
export default class Broadphase {
	/** the world this broadphase belongs to */
	world: World;

	/**
	 * the tree of the objects' boxes
	 * @ignore
	 * @internal
	 */
	tree: BVH<BroadphaseItem>;

	/**
	 * what the searches that use it return, from the collision detector and
	 * pointer events: written over by the next one
	 * @ignore
	 */
	_retrieveScratch: BroadphaseItem[];

	/** each object's leaf in the tree */
	private leaves: Map<BroadphaseItem, number>;

	/** the step at which each leaf was last seen, by leaf */
	private seen: Uint32Array;

	/**
	 * objects whose box is not all numbers, or not finite: in no leaf, and
	 * handed to every search; with the step they were last seen at
	 */
	private unbounded: Map<BroadphaseItem, number>;

	/** the step under way */
	private step: number;

	/**
	 * how far into `_retrieveScratch` an answer may have been written since
	 * the last update: let go of then, so that it keeps no object that has
	 * left the world
	 */
	private scratchUsed: number;

	/**
	 * @param world - the world it belongs to
	 */
	constructor(world: World) {
		this.world = world;
		this.tree = new BVH<BroadphaseItem>(0, 2, 64);
		this._retrieveScratch = [];
		this.leaves = new Map();
		this.seen = new Uint32Array(64);
		this.unbounded = new Map();
		this.step = 0;
		this.scratchUsed = 0;
	}

	/**
	 * Bring the tree up to date with what is in a container, the world:
	 * file what came in, move what is there, and take out what went.
	 * @param container - the world
	 */
	update(container: Group) {
		this.step = (this.step + 1) >>> 0;
		// what the last step's searches left in the broadphase's own array
		if (this.scratchUsed > 0) {
			const scratch = this._retrieveScratch as unknown[];
			const used = Math.min(this.scratchUsed, scratch.length);
			for (let i = 0; i < used; i++) {
				scratch[i] = undefined;
			}
			this.scratchUsed = 0;
		}
		this.insertContainer(container);
		const step = this.step;
		const tree = this.tree;
		const height = tree.height;
		const seen = this.seen;
		// (a leaf is not moved by taking another one out: only the node
		// above it, which is not a leaf)
		for (let node = 0; node < height.length; node++) {
			if (height[node] === 0 && seen[node] !== step) {
				const item = tree.items[node];
				tree.remove(node);
				if (item !== undefined) {
					this.leaves.delete(item);
				}
			}
		}
		if (this.unbounded.size > 0) {
			for (const [item, at] of this.unbounded) {
				if (at !== step) {
					this.unbounded.delete(item);
				}
			}
		}
	}

	/**
	 * File, or move, every object under a container that is not kinematic,
	 * and the containers themselves (but the root one), all the way down.
	 * @param container - group of objects to be added
	 */
	insertContainer(container: Group) {
		const children = container.getChildren?.();
		if (!children) {
			return;
		}
		for (let i = children.length - 1; i >= 0; i--) {
			const child = children[i];
			if (child.isKinematic !== true) {
				const group = child as Group;
				if (
					typeof group.addChild === "function" &&
					typeof group.getChildren === "function"
				) {
					if (child.name !== "rootContainer") {
						this.insert(child);
					}
					this.insertContainer(group);
				} else if (typeof child.getBounds === "function") {
					this.insert(child);
				}
			}
		}
	}

	/**
	 * File an object, or tell the tree where it is now if it is filed.
	 * @param item - the object
	 */
	insert(item: BroadphaseItem) {
		let box: Float64Array;
		try {
			box = this.read(item);
		} catch {
			// bounds that cannot be read (a renderable destroyed and left in
			// its container is one): held as an object with no box, as the
			// trees before held it unread, and named to every search, which
			// a game is told of, as it makes every search longer
			warnOnce(
				"melonJS: an object in the world has bounds that cannot be read (a renderable destroyed and left in its container is one): it is offered to every collision and pointer search, which slows them down",
			);
			box = _box.fill(Number.NaN);
		}
		const step = this.step;
		let leaf = this.leaves.get(item);
		if (
			!(
				Number.isFinite(box[0]) &&
				Number.isFinite(box[1]) &&
				Number.isFinite(box[2]) &&
				Number.isFinite(box[3]) &&
				Number.isFinite(box[4]) &&
				Number.isFinite(box[5])
			)
		) {
			// no place in the tree: handed to every search instead
			if (leaf !== undefined) {
				this.tree.remove(leaf);
				this.leaves.delete(item);
			}
			this.unbounded.set(item, step);
			return;
		}
		if (this.unbounded.size > 0) {
			this.unbounded.delete(item);
		}
		const w = box[3] - box[0];
		const h = box[4] - box[1];
		const margin = MARGIN * Math.min(w, h) + MARGIN_OF_LENGTH * Math.max(w, h);
		if (leaf === undefined) {
			leaf = this.tree.insert(
				item,
				box[0],
				box[1],
				box[2],
				box[3],
				box[4],
				box[5],
				margin,
			);
			this.leaves.set(item, leaf);
		} else {
			this.tree.move(
				leaf,
				box[0],
				box[1],
				box[2],
				box[3],
				box[4],
				box[5],
				margin,
			);
		}
		if (leaf >= this.seen.length) {
			const seen = new Uint32Array(this.tree.height.length);
			seen.set(this.seen);
			this.seen = seen;
		}
		this.seen[leaf] = step;
	}

	/**
	 * Take an object out.
	 * @param item - the object
	 * @returns true if it was in
	 */
	remove(item: BroadphaseItem): boolean {
		const leaf = this.leaves.get(item);
		if (leaf !== undefined) {
			this.tree.remove(leaf);
			this.leaves.delete(item);
			return true;
		}
		return this.unbounded.delete(item);
	}

	/**
	 * Take out everything under a container, all the way down (kinematic or
	 * not: one may have become kinematic since it was filed).
	 * @param container - group of objects to be removed
	 */
	removeContainer(container: Group) {
		const children = container.getChildren?.();
		if (!children) {
			return;
		}
		for (let i = children.length - 1; i >= 0; i--) {
			const child = children[i];
			this.remove(child);
			const group = child as Group;
			if (typeof group.getChildren === "function") {
				this.removeContainer(group);
			}
		}
	}

	/**
	 * Take everything out, and let go of what the last search named.
	 */
	clear() {
		this.tree = new BVH<BroadphaseItem>(0, 2, 64);
		this.leaves.clear();
		this.unbounded.clear();
		this.seen = new Uint32Array(64);
		this._retrieveScratch.length = 0;
		this.scratchUsed = 0;
	}

	/**
	 * The box an object is filed with (see the class's description). Under
	 * the built-in physics, an object with a body is filed with the box the
	 * collision detector measures it by, which holds its body's shapes
	 * wherever they reach from it (see `worldBounds`), and stretched to where
	 * its velocity takes it in the step about to be run. A floating object's
	 * box, on the screen, is taken to where that is in the world.
	 * @param item - the object
	 * @returns the box, as least x, y, z, then greatest x, y, z
	 */
	private read(item: BroadphaseItem): Float64Array {
		const body = (item as Located).body as
			| { vel?: { x: number; y: number }; getBounds?: unknown }
			| null
			| undefined;
		let x0: number;
		let y0: number;
		let x1: number;
		let y1: number;
		if (
			body !== undefined &&
			body !== null &&
			typeof body.getBounds === "function" &&
			body.vel !== undefined &&
			this.world.physic === "builtin"
		) {
			// (an object with a body is a renderable)
			worldBounds(_bodyBox, 0, item as Renderable, 0);
			x0 = _bodyBox[0];
			y0 = _bodyBox[1];
			x1 = _bodyBox[2];
			y1 = _bodyBox[3];
			const vx = body.vel.x;
			const vy = body.vel.y;
			if (vx < 0) {
				x0 += vx;
			} else {
				x1 += vx;
			}
			if (vy < 0) {
				y0 += vy;
			} else {
				y1 += vy;
			}
		} else {
			const bounds = item.getBounds();
			x0 = bounds.left;
			y0 = bounds.top;
			x1 = x0 + bounds.width;
			y1 = y0 + bounds.height;
		}
		if (item.isFloating === true) {
			// on the screen: filed where it is in the world, as the detector
			// and pointer events ask for it
			const viewport = this.world.app.viewport;
			let corner = viewport.localToWorld(x0, y0, _corner);
			const wx0 = corner.x;
			const wy0 = corner.y;
			corner = viewport.localToWorld(x1, y1, _corner);
			x0 = Math.min(wx0, corner.x);
			y0 = Math.min(wy0, corner.y);
			x1 = Math.max(wx0, corner.x);
			y1 = Math.max(wy0, corner.y);
		}
		_box[0] = x0;
		_box[1] = y0;
		_box[3] = x1;
		_box[4] = y1;
		if (this.world.sortOn === "depth") {
			const located = item as Located;
			const z =
				typeof located.getAbsolutePosition === "function"
					? located.getAbsolutePosition().z
					: zOf(item);
			const reach = depthReachOf(item);
			_box[2] = z - reach;
			_box[5] = z + reach;
		} else {
			const z = zOf(item);
			_box[2] = z;
			_box[5] = z;
		}
		return _box;
	}

	/**
	 * Write the objects whose box meets a box into an array, from an index
	 * on, and those that have no box.
	 * @returns the index after the last one written
	 */
	private collect(
		x0: number,
		y0: number,
		z0: number,
		x1: number,
		y1: number,
		z1: number,
		out: BroadphaseItem[],
		n: number,
	): number {
		n = this.tree.query(x0, y0, z0, x1, y1, z1, out, n);
		return this.withUnbounded(out, n);
	}

	/**
	 * Add the objects that have no box to an array, from an index on.
	 * @returns the index after the last one written
	 */
	private withUnbounded(out: BroadphaseItem[], n: number): number {
		if (this.unbounded.size > 0) {
			for (const item of this.unbounded.keys()) {
				out[n++] = item;
			}
		}
		return n;
	}

	/**
	 * The objects an object could collide with, or a pointer or a shape
	 * reach: those that meet its bounds in x and y, at any depth.
	 *
	 * Re-entrancy: with no `result`, the answer is written into an array
	 * the broadphase keeps, which the next call writes over: the collision
	 * detector and pointer events use it, and do not call again while they
	 * go through it. Anything that may be called from a collision handler
	 * passes its own array (see `adapter.queryAABB`, `adapter.raycast`).
	 * @param item - the object, pointer or shape
	 * @param [fn] - how to sort the answer (when it is the broadphase's own array)
	 * @param [result] - an array to add the answer to
	 * @returns the array the answer is in
	 */
	retrieve(
		item: BroadphaseItem,
		fn?: BroadphaseSortFn,
		result?: BroadphaseItem[],
	): BroadphaseItem[] {
		const own = typeof result === "undefined";
		const out = own ? this._retrieveScratch : result;
		const count = this.near(item, out, own ? 0 : out.length);
		if (own) {
			this.wrote(count);
			if (out.length !== count) {
				out.length = count;
			}
			if (typeof fn === "function") {
				out.sort(fn);
			}
		} else {
			out.length = count;
		}
		return out;
	}

	/**
	 * For the collision detector: the objects whose box meets a box in x and
	 * y, at any depth, into the broadphase's own array, which is not cut to
	 * size (that would hand its storage back, to be allocated again for the
	 * next body).
	 * @param minX - the box: its least x
	 * @param minY - its least y
	 * @param maxX - its greatest x
	 * @param maxY - its greatest y
	 * @returns how many of the array's first entries are the answer
	 * @ignore
	 */
	_candidatesIn(
		minX: number,
		minY: number,
		maxX: number,
		maxY: number,
	): number {
		return this.wrote(
			this.collect(
				minX,
				minY,
				Number.NEGATIVE_INFINITY,
				maxX,
				maxY,
				Number.POSITIVE_INFINITY,
				this._retrieveScratch,
				0,
			),
		);
	}

	/**
	 * Write the objects that meet an object's bounds in x and y into an
	 * array, from an index on.
	 * @returns the index after the last one written
	 */
	private near(item: BroadphaseItem, out: BroadphaseItem[], n: number) {
		const bounds = item.getBounds();
		let x = bounds.left;
		let y = bounds.top;
		if (item.isFloating === true) {
			const corner = this.world.app.viewport.localToWorld(x, y, _corner);
			x = corner.x;
			y = corner.y;
		}
		return this.collect(
			x,
			y,
			Number.NEGATIVE_INFINITY,
			x + bounds.width,
			y + bounds.height,
			Number.POSITIVE_INFINITY,
			out,
			n,
		);
	}

	/**
	 * Note how far an answer went into the broadphase's own array (see
	 * {@link Broadphase#update}).
	 * @param n - its length
	 * @returns the same length
	 */
	private wrote(n: number): number {
		if (n > this.scratchUsed) {
			this.scratchUsed = n;
		}
		return n;
	}

	/**
	 * Cut an answer to its length, noting it when it is in the broadphase's
	 * own array (see {@link Broadphase#update}).
	 * @param out - the array the answer is in
	 * @param n - its length
	 * @returns the array
	 */
	private answered(out: BroadphaseItem[], n: number): BroadphaseItem[] {
		out.length = n;
		if (out === this._retrieveScratch) {
			this.wrote(n);
		}
		return out;
	}

	/**
	 * The array an answer goes into: the caller's, added to, or the
	 * broadphase's own, from its start.
	 */
	private answerIn(result?: BroadphaseItem[]): [BroadphaseItem[], number] {
		if (typeof result === "undefined") {
			return [this._retrieveScratch, 0];
		}
		return [result, result.length];
	}

	/**
	 * The objects whose box meets a 3D box.
	 * @param aabb - the box
	 * @param [result] - an array to add the answer to
	 * @returns the array the answer is in
	 */
	queryAABB(aabb: AABB3d, result?: BroadphaseItem[]): BroadphaseItem[] {
		const [out, start] = this.answerIn(result);
		return this.answered(
			out,
			this.collect(
				aabb.min.x,
				aabb.min.y,
				aabb.min.z,
				aabb.max.x,
				aabb.max.y,
				aabb.max.z,
				out,
				start,
			),
		);
	}

	/**
	 * The objects whose box a sphere reaches.
	 * @param sphere - the sphere
	 * @param [result] - an array to add the answer to
	 * @returns the array the answer is in
	 */
	querySphere(sphere: Sphere, result?: BroadphaseItem[]): BroadphaseItem[];
	/**
	 * @param cx - its centre: x
	 * @param cy - y
	 * @param cz - z
	 * @param r - its radius
	 * @param [result] - an array to add the answer to
	 * @returns the array the answer is in
	 */
	querySphere(
		cx: number,
		cy: number,
		cz: number,
		r: number,
		result?: BroadphaseItem[],
	): BroadphaseItem[];
	querySphere(
		sphereOrCx: Sphere | number,
		cyOrResult?: number | BroadphaseItem[],
		cz?: number,
		r?: number,
		result?: BroadphaseItem[],
	): BroadphaseItem[] {
		let x: number;
		let y: number;
		let z: number;
		let radius: number;
		let into: BroadphaseItem[] | undefined;
		if (sphereOrCx instanceof Sphere) {
			x = sphereOrCx.pos.x;
			y = sphereOrCx.pos.y;
			z = sphereOrCx.pos.z;
			radius = sphereOrCx.radius;
			into = cyOrResult as BroadphaseItem[] | undefined;
		} else {
			x = sphereOrCx;
			y = cyOrResult as number;
			z = cz ?? 0;
			radius = r ?? 0;
			into = result;
		}
		const [out, start] = this.answerIn(into);
		const n = this.tree.querySphere(x, y, z, radius, out, start);
		return this.answered(out, this.withUnbounded(out, n));
	}

	/**
	 * The objects whose box is not wholly outside a frustum.
	 * @param planes - the frustum's planes (`Frustum#planes`)
	 * @param [result] - an array to add the answer to
	 * @returns the array the answer is in
	 */
	queryFrustum(
		planes: FrustumPlane[],
		result?: BroadphaseItem[],
	): BroadphaseItem[] {
		const [out, start] = this.answerIn(result);
		const n = this.tree.queryFrustum(planes, out, start);
		return this.answered(out, this.withUnbounded(out, n));
	}

	/**
	 * The objects whose box the segment `from + t · dir`, `t` from 0 to
	 * `tMax`, meets, in no particular order.
	 * @param fromX - where it starts: x
	 * @param fromY - y
	 * @param fromZ - z
	 * @param dirX - its direction (`to - from`, of any length): x
	 * @param dirY - y
	 * @param dirZ - z
	 * @param tMax - how far along the direction it goes (`1` for `to`)
	 * @param [result] - an array to add the answer to
	 * @returns the array the answer is in
	 */
	queryRay(
		fromX: number,
		fromY: number,
		fromZ: number,
		dirX: number,
		dirY: number,
		dirZ: number,
		tMax: number,
		result?: BroadphaseItem[],
	): BroadphaseItem[] {
		const [out, start] = this.answerIn(result);
		const n = this.tree.queryRay(
			fromX,
			fromY,
			fromZ,
			dirX,
			dirY,
			dirZ,
			tMax,
			out,
			start,
		);
		return this.answered(out, this.withUnbounded(out, n));
	}
}
