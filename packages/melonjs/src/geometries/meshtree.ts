import { Vector3d } from "../math/vector3d.ts";
import { AABB3d } from "../physics/broadphase/aabb3d.ts";
import { rayTriangleList, rayTriangles, rayTrianglesHit } from "./ray3d.ts";
import { boundsOfVertices, type TriangleMesh3d } from "./trianglemesh3d.ts";

/**
 * The tree of a mesh's triangles: which of them are where.
 *
 * A level is one shape, so nothing outside it says which part of it a body
 * or a ray is near. A bounding volume hierarchy, built once per mesh, answers
 * the two questions asked of it: a tree of boxes, each holding the two below
 * it, down to leaves of a few triangles, split where the triangles are, so
 * that a detailed part of a level gets as many levels as it needs and a wide
 * floor as few.
 *
 * - {@link trianglesInBox}: the triangles a box can touch, for a body
 *   against the mesh (the built-in physics' narrowphase);
 * - {@link rayThroughTree}: the first triangle a ray meets, trying only those
 *   in the boxes it goes through, nearer box first (`raycast3d`).
 */

/**
 * The tree of one mesh.
 * @ignore
 */
export interface MeshTree {
	/** the arrays it was made from: another array is another tree */
	vertices: ArrayLike<number>;
	indices: ArrayLike<number>;
	/** which way the triangles' fronts face, relative to their winding */
	frontSign: number;
	/** each triangle's front normal, three numbers each */
	normals: Float64Array;
	/** the box around the triangles */
	minX: number;
	minY: number;
	minZ: number;
	maxX: number;
	maxY: number;
	maxZ: number;
	/**
	 * the triangles that have an area (the others are in no leaf), in the
	 * order of the leaves: each leaf holds a run of them
	 */
	triangles: Uint32Array;
	/** each node's box, a little larger than what it holds: min x, y, z, then max x, y, z */
	boxes: Float64Array;
	/**
	 * for a leaf, where its run starts in {@link MeshTree#triangles}; for
	 * any other node, its second child (its first is the node after it)
	 */
	first: Uint32Array;
	/** for a leaf, how many triangles it holds; `0` for any other node */
	count: Uint32Array;
	/** what {@link trianglesInBox} found, and the triangles of a leaf a ray tries */
	found: Uint32Array;
	/** how many triangles the last query tried or handed out */
	tried: number;
}

/** the most triangles a leaf holds */
const LEAF = 4;

/**
 * A mesh of this many triangles or fewer is not worth a tree for a ray,
 * which is tried against each of them.
 */
const RAY_WALK_MIN = 24;

/**
 * How much larger than what it holds a node's box is made, relative to the
 * size of the mesh: a ray that meets a triangle on the side of its box, to
 * within a rounding, is still let into the box.
 */
const SLACK = 1e-9;

// scratch for the bounds of the mesh, and no offset to add to them
const _meshBounds = new AABB3d();
const _origin = new Vector3d();

/** the tree of each mesh, built the first time a body or a ray comes near */
const _trees = new WeakMap<TriangleMesh3d, MeshTree>();

/**
 * The tree of a mesh. Built once, and again if the mesh is given other
 * vertices or indices: another array, that is. The check is of which array
 * it is, not of what is in it (comparing the numbers would cost what
 * building costs), so numbers written into the same array leave the tree as
 * it was, with its normals and its bounds: see
 * {@link TriangleMesh3d#vertices}, which says so.
 * @param mesh - the mesh
 * @returns its tree
 * @ignore
 */
export function treeOf(mesh: TriangleMesh3d): MeshTree {
	const cached = _trees.get(mesh);
	if (
		cached !== undefined &&
		cached.vertices === mesh.vertices &&
		cached.indices === mesh.indices &&
		cached.frontSign === mesh._frontSign
	) {
		return cached;
	}
	const frontSign = mesh._frontSign === -1 ? -1 : 1;
	const v = mesh.vertices;
	const idx = mesh.indices;
	const total = idx.length / 3;

	// each triangle's front normal; a triangle with no area has none and is
	// left out of the tree, in which the others are held
	const normals = new Float64Array(total * 3);
	const triangles = new Uint32Array(total);
	let used = 0;
	for (let t = 0; t < total; t++) {
		const a = idx[t * 3] * 3;
		const b = idx[t * 3 + 1] * 3;
		const c = idx[t * 3 + 2] * 3;
		const e1x = v[b] - v[a];
		const e1y = v[b + 1] - v[a + 1];
		const e1z = v[b + 2] - v[a + 2];
		const e2x = v[c] - v[a];
		const e2y = v[c + 1] - v[a + 1];
		const e2z = v[c + 2] - v[a + 2];
		const nx = e1y * e2z - e1z * e2y;
		const ny = e1z * e2x - e1x * e2z;
		const nz = e1x * e2y - e1y * e2x;
		const len = Math.hypot(nx, ny, nz);
		// also false for a vertex that is not a number; and one that is
		// infinite has no place in the tree either
		if (!(len > 1e-12) || len === Infinity) {
			continue;
		}
		triangles[used++] = t;
		normals[t * 3] = (nx / len) * frontSign;
		normals[t * 3 + 1] = (ny / len) * frontSign;
		normals[t * 3 + 2] = (nz / len) * frontSign;
	}
	// the box around the mesh's vertices: the one its own bounds are, less
	// the shape's offset
	const box = boundsOfVertices(v, _origin, _meshBounds);

	// (a leaf holds one at least, and there is one node fewer above the
	// leaves than leaves)
	const nodes = Math.max(1, 2 * used - 1);
	const tree: MeshTree = {
		vertices: v,
		indices: idx,
		frontSign,
		normals,
		minX: box.min.x,
		minY: box.min.y,
		minZ: box.min.z,
		maxX: box.max.x,
		maxY: box.max.y,
		maxZ: box.max.z,
		triangles: triangles.subarray(0, used),
		boxes: new Float64Array(nodes * 6),
		first: new Uint32Array(nodes),
		count: new Uint32Array(nodes),
		found: new Uint32Array(used),
		tried: 0,
	};
	build(tree);
	_trees.set(mesh, tree);
	return tree;
}

/**
 * Each of the 1024 numbers of 10 bits, its bits spread to every third place:
 * one axis of a Morton code.
 */
const SPREAD = new Uint32Array(1024);
for (let v = 0; v < 1024; v++) {
	let spread = 0;
	for (let bit = 0; bit < 10; bit++) {
		spread |= ((v >> bit) & 1) << (3 * bit);
	}
	SPREAD[v] = spread;
}

/**
 * Build a mesh's tree from the top down. The triangles are first put in the
 * order of a Z-order curve through their centres (a Morton code of 10 bits
 * an axis, sorted in two passes of 15 bits): a run of them is then a part of
 * space, and is split in two halves at its middle one without sorting it
 * again. A run whose triangles all have one code, the fine detail of a mesh,
 * is split instead at its middle one along the longest side of the box
 * around their centres. Until a node holds a few.
 * @param tree - the tree, its triangles listed and its arrays made
 * @ignore
 */
function build(tree: MeshTree) {
	const v = tree.vertices;
	const idx = tree.indices;
	const triangles = tree.triangles;
	const used = triangles.length;
	// Each triangle's box, by its place in `triangles`'s first order (read
	// at the leaves only), and its centre, kept in step with `triangles` as
	// it is sorted: what the splitting reads, read in order.
	const lo = new Float64Array(used * 3);
	const hi = new Float64Array(used * 3);
	const keys = [
		new Float64Array(used),
		new Float64Array(used),
		new Float64Array(used),
	];
	// where each triangle's box is, kept in step too
	const slot = new Uint32Array(used);
	for (let i = 0; i < used; i++) {
		const t = triangles[i];
		const a = idx[t * 3] * 3;
		const b = idx[t * 3 + 1] * 3;
		const c = idx[t * 3 + 2] * 3;
		for (let k = 0; k < 3; k++) {
			const l = Math.min(v[a + k], v[b + k], v[c + k]);
			const h = Math.max(v[a + k], v[b + k], v[c + k]);
			lo[i * 3 + k] = l;
			hi[i * 3 + k] = h;
			keys[k][i] = (l + h) / 2;
		}
		slot[i] = i;
	}
	const [cx, cy, cz] = keys;

	// each triangle's Morton code, over the box around the centres (the same
	// size along each axis, so that a flat mesh is not cut along its height)
	let mx = Infinity;
	let my = Infinity;
	let mz = Infinity;
	let extent = 0;
	for (let i = 0; i < used; i++) {
		if (cx[i] < mx) mx = cx[i];
		if (cy[i] < my) my = cy[i];
		if (cz[i] < mz) mz = cz[i];
	}
	for (let i = 0; i < used; i++) {
		extent = Math.max(extent, cx[i] - mx, cy[i] - my, cz[i] - mz);
	}
	const scale = extent > 0 ? 1023 / extent : 0;
	const codes = new Uint32Array(used);
	for (let i = 0; i < used; i++) {
		codes[i] =
			SPREAD[Math.min(1023, Math.floor((cx[i] - mx) * scale))] |
			(SPREAD[Math.min(1023, Math.floor((cy[i] - my) * scale))] << 1) |
			(SPREAD[Math.min(1023, Math.floor((cz[i] - mz) * scale))] << 2);
	}
	sortByCode(codes, triangles, slot, keys);

	const pad =
		SLACK *
		Math.max(
			1,
			tree.maxX - tree.minX,
			tree.maxY - tree.minY,
			tree.maxZ - tree.minZ,
			Math.abs(tree.minX),
			Math.abs(tree.minY),
			Math.abs(tree.minZ),
			Math.abs(tree.maxX),
			Math.abs(tree.maxY),
			Math.abs(tree.maxZ),
		);

	const boxes = tree.boxes;
	const first = tree.first;
	const count = tree.count;
	// The nodes are numbered as they are built, a node's first child next
	// after it and its whole first half before its second child, which is
	// then given its parent's `first`. Still to build: each one's parent, the
	// run of triangles it holds, and whether it is a second child.
	let next = 0;
	_pick = 0;
	const pending: number[] = [-1, 0, used, 0];
	while (pending.length > 0) {
		const p = pending.length - 4;
		const parent = pending[p];
		const start = pending[p + 1];
		const end = pending[p + 2];
		const second = pending[p + 3];
		pending.length = p;
		const node = next++;
		if (second === 1) {
			first[parent] = node;
		}
		const o = node * 6;

		const n = end - start;
		if (n <= LEAF) {
			first[node] = start;
			count[node] = n;
			// a leaf's box: around its triangles, a little larger
			let x0 = Infinity;
			let y0 = Infinity;
			let z0 = Infinity;
			let x1 = -Infinity;
			let y1 = -Infinity;
			let z1 = -Infinity;
			for (let i = start; i < end; i++) {
				const s = slot[i] * 3;
				if (lo[s] < x0) x0 = lo[s];
				if (lo[s + 1] < y0) y0 = lo[s + 1];
				if (lo[s + 2] < z0) z0 = lo[s + 2];
				if (hi[s] > x1) x1 = hi[s];
				if (hi[s + 1] > y1) y1 = hi[s + 1];
				if (hi[s + 2] > z1) z1 = hi[s + 2];
			}
			boxes[o] = x0 - pad;
			boxes[o + 1] = y0 - pad;
			boxes[o + 2] = z0 - pad;
			boxes[o + 3] = x1 + pad;
			boxes[o + 4] = y1 + pad;
			boxes[o + 5] = z1 + pad;
			continue;
		}

		count[node] = 0;
		const differ = codes[start] ^ codes[end - 1];
		if (differ !== 0) {
			// A part of space: split where its codes first differ, which is
			// a plane through the middle of the cell of the curve they share.
			// They are sorted: those with that bit unset come first.
			const bit = 1 << (31 - Math.clz32(differ));
			let split = start;
			let last = end - 1;
			while (split < last) {
				const m = (split + last) >>> 1;
				if ((codes[m] & bit) === 0) {
					split = m + 1;
				} else {
					last = m;
				}
			}
			pending.push(node, split, end, 1);
			pending.push(node, start, split, 0);
			continue;
		}
		const mid = (start + end) >>> 1;

		// the box around the centres of what it holds, which says where to
		// split it (its own box is made from its children's, below)
		let cx0 = Infinity;
		let cy0 = Infinity;
		let cz0 = Infinity;
		let cx1 = -Infinity;
		let cy1 = -Infinity;
		let cz1 = -Infinity;
		for (let i = start; i < end; i++) {
			const x = cx[i];
			const y = cy[i];
			const z = cz[i];
			if (x < cx0) cx0 = x;
			if (x > cx1) cx1 = x;
			if (y < cy0) cy0 = y;
			if (y > cy1) cy1 = y;
			if (z < cz0) cz0 = z;
			if (z > cz1) cz1 = z;
		}
		// split at the middle triangle along the longest side of the centres
		const ex = cx1 - cx0;
		const ey = cy1 - cy0;
		const ez = cz1 - cz0;
		const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
		select(triangles, slot, keys, axis, start, end - 1, mid);
		// (the first half on top: built next)
		pending.push(node, mid, end, 1);
		pending.push(node, start, mid, 0);
	}
	// each other node's box, around its children's: a child comes after its
	// parent, so going back from the last node finds both children done
	for (let node = next - 1; node >= 0; node--) {
		if (count[node] > 0) {
			continue;
		}
		const o = node * 6;
		const a = (node + 1) * 6;
		const b = first[node] * 6;
		boxes[o] = Math.min(boxes[a], boxes[b]);
		boxes[o + 1] = Math.min(boxes[a + 1], boxes[b + 1]);
		boxes[o + 2] = Math.min(boxes[a + 2], boxes[b + 2]);
		boxes[o + 3] = Math.max(boxes[a + 3], boxes[b + 3]);
		boxes[o + 4] = Math.max(boxes[a + 4], boxes[b + 4]);
		boxes[o + 5] = Math.max(boxes[a + 5], boxes[b + 5]);
	}
}

/**
 * Put the triangles in the order of their codes, with all that is kept in
 * step with them: a radix sort, in two passes of 15 bits (a code has 30), each
 * keeping the order of the pass before for equal digits.
 * @ignore
 */
function sortByCode(
	codes: Uint32Array,
	triangles: Uint32Array,
	slot: Uint32Array,
	keys: Float64Array[],
) {
	const n = codes.length;
	const counts = new Uint32Array(32768);
	const codes2 = new Uint32Array(n);
	const triangles2 = new Uint32Array(n);
	const slot2 = new Uint32Array(n);
	const k0 = new Float64Array(n);
	const k1 = new Float64Array(n);
	const k2 = new Float64Array(n);
	for (const shift of [0, 15]) {
		counts.fill(0);
		for (let i = 0; i < n; i++) {
			counts[(codes[i] >>> shift) & 32767]++;
		}
		let sum = 0;
		for (let d = 0; d < 32768; d++) {
			const c = counts[d];
			counts[d] = sum;
			sum += c;
		}
		for (let i = 0; i < n; i++) {
			const at = counts[(codes[i] >>> shift) & 32767]++;
			codes2[at] = codes[i];
			triangles2[at] = triangles[i];
			slot2[at] = slot[i];
			k0[at] = keys[0][i];
			k1[at] = keys[1][i];
			k2[at] = keys[2][i];
		}
		codes.set(codes2);
		triangles.set(triangles2);
		slot.set(slot2);
		keys[0].set(k0);
		keys[1].set(k1);
		keys[2].set(k2);
	}
}

// where the next pivot is taken: the same sequence for every build, so the
// same mesh always gives the same tree
let _pick = 0;

/**
 * Put the triangles of a run in order along an axis far enough that the one
 * at `k` is where it would be in full order, those before it no further
 * along and those after it no nearer (Hoare's selection). Its pivot is taken
 * at a place picked at random: a mesh often lists its triangles in order, or
 * in runs that are, and a pivot always taken at the same place then makes
 * the work grow with the square of the run.
 * @ignore
 */
function select(
	triangles: Uint32Array,
	slot: Uint32Array,
	keys: Float64Array[],
	axis: number,
	left: number,
	right: number,
	k: number,
) {
	const key = keys[axis];
	const k0 = keys[0];
	const k1 = keys[1];
	const k2 = keys[2];
	while (right > left) {
		_pick = (_pick * 1664525 + 1013904223) >>> 0;
		const pivot = key[left + (_pick % (right - left + 1))];
		let i = left;
		let j = right;
		while (i <= j) {
			while (key[i] < pivot) i++;
			while (key[j] > pivot) j--;
			if (i <= j) {
				// the triangle and all that is kept in step with it
				let t = triangles[i];
				triangles[i] = triangles[j];
				triangles[j] = t;
				t = slot[i];
				slot[i] = slot[j];
				slot[j] = t;
				let f = k0[i];
				k0[i] = k0[j];
				k0[j] = f;
				f = k1[i];
				k1[i] = k1[j];
				k1[j] = f;
				f = k2[i];
				k2[i] = k2[j];
				k2[j] = f;
				i++;
				j--;
			}
		}
		if (k <= j) {
			right = j;
		} else if (k >= i) {
			left = i;
		} else {
			return;
		}
	}
}

// the nodes a query has still to look at
const _stack = new Uint32Array(128);
const _enter = new Float64Array(128);

/**
 * The triangles a box can touch: those of the leaves whose box reaches it,
 * each once, left in {@link MeshTree#found}.
 * @param tree - the mesh's tree
 * @param minX - the box, in the mesh's own space: its least x
 * @param minY - its least y
 * @param minZ - its least z
 * @param maxX - its greatest x
 * @param maxY - its greatest y
 * @param maxZ - its greatest z
 * @returns how many there are
 * @ignore
 */
export function trianglesInBox(
	tree: MeshTree,
	minX: number,
	minY: number,
	minZ: number,
	maxX: number,
	maxY: number,
	maxZ: number,
): number {
	const triangles = tree.triangles;
	const found = tree.found;
	let n = 0;
	if (triangles.length > 0) {
		const boxes = tree.boxes;
		const first = tree.first;
		const count = tree.count;
		let top = 0;
		_stack[top++] = 0;
		while (top > 0) {
			const node = _stack[--top];
			const o = node * 6;
			if (
				boxes[o] > maxX ||
				boxes[o + 3] < minX ||
				boxes[o + 1] > maxY ||
				boxes[o + 4] < minY ||
				boxes[o + 2] > maxZ ||
				boxes[o + 5] < minZ
			) {
				continue;
			}
			const held = count[node];
			if (held > 0) {
				const start = first[node];
				for (let i = 0; i < held; i++) {
					found[n++] = triangles[start + i];
				}
			} else {
				_stack[top++] = first[node];
				_stack[top++] = node + 1;
			}
		}
	}
	tree.tried = n;
	return n;
}

/**
 * Where a ray enters a node's box, or `Infinity` when it misses it or
 * enters at or beyond `limit`: the box's slabs along each axis, the ray in a
 * slab or not along an axis it does not move on. Written so that a number
 * that is not one is a miss.
 * @ignore
 */
function enters(
	boxes: Float64Array,
	o: number,
	ox: number,
	oy: number,
	oz: number,
	ix: number,
	iy: number,
	iz: number,
	dx: number,
	dy: number,
	dz: number,
	limit: number,
): number {
	let enter = 0;
	let exit = limit;
	if (dx === 0) {
		if (!(ox >= boxes[o] && ox <= boxes[o + 3])) return Infinity;
	} else {
		const a = (boxes[o] - ox) * ix;
		const b = (boxes[o + 3] - ox) * ix;
		enter = Math.max(enter, Math.min(a, b));
		exit = Math.min(exit, Math.max(a, b));
	}
	if (dy === 0) {
		if (!(oy >= boxes[o + 1] && oy <= boxes[o + 4])) return Infinity;
	} else {
		const a = (boxes[o + 1] - oy) * iy;
		const b = (boxes[o + 4] - oy) * iy;
		enter = Math.max(enter, Math.min(a, b));
		exit = Math.min(exit, Math.max(a, b));
	}
	if (dz === 0) {
		if (!(oz >= boxes[o + 2] && oz <= boxes[o + 5])) return Infinity;
	} else {
		const a = (boxes[o + 2] - oz) * iz;
		const b = (boxes[o + 5] - oz) * iz;
		enter = Math.max(enter, Math.min(a, b));
		exit = Math.min(exit, Math.max(a, b));
	}
	return enter <= exit ? enter : Infinity;
}

/**
 * The first triangle a ray meets, trying only the triangles of the leaves
 * whose box it goes through: the answer of {@link rayTriangles}, without
 * trying every triangle.
 *
 * Of a node's two children the one the ray enters first is looked in first,
 * and a box the ray enters beyond the nearest hit found so far is not looked
 * in at all: nothing in it is nearer. One it enters right at that hit is,
 * for a triangle there as near and first in the mesh.
 * @param tree - the mesh's tree
 * @param ox - the ray's origin, in the mesh's own space: its x
 * @param oy - its y
 * @param oz - its z
 * @param dx - the ray's direction, of any length: its x
 * @param dy - its y
 * @param dz - its z
 * @param maxT - ignore a hit at or beyond this ray parameter
 * @param [side=0] - which side of a triangle the ray may come to, as for
 * {@link rayTriangles}
 * @returns which triangle (its place in the mesh's indices, over three), or
 * -1 on a miss; its ray parameter is left in {@link rayTrianglesHit}
 * @ignore
 */
export function rayThroughTree(
	tree: MeshTree,
	ox: number,
	oy: number,
	oz: number,
	dx: number,
	dy: number,
	dz: number,
	maxT: number,
	side = 0,
): number {
	let best = maxT;
	let nearest = -1;
	let tried = 0;
	const triangles = tree.triangles;
	if (triangles.length > 0) {
		const boxes = tree.boxes;
		const first = tree.first;
		const count = tree.count;
		const found = tree.found;
		const v = tree.vertices;
		const idx = tree.indices;
		const ix = 1 / dx;
		const iy = 1 / dy;
		const iz = 1 / dz;
		let top = 0;
		const rootEnter = enters(
			boxes,
			0,
			ox,
			oy,
			oz,
			ix,
			iy,
			iz,
			dx,
			dy,
			dz,
			maxT,
		);
		if (rootEnter !== Infinity) {
			_stack[top] = 0;
			_enter[top++] = rootEnter;
		}
		while (top > 0) {
			top--;
			// entered beyond the nearest hit since it was put here
			if (_enter[top] > best) {
				continue;
			}
			const node = _stack[top];
			const held = count[node];
			if (held > 0) {
				const start = first[node];
				for (let i = 0; i < held; i++) {
					found[i] = triangles[start + i];
				}
				tried += held;
				nearest = rayTriangleList(
					ox,
					oy,
					oz,
					dx,
					dy,
					dz,
					v,
					idx,
					found,
					held,
					best,
					side,
					nearest,
				);
				best = rayTrianglesHit[0];
				continue;
			}
			// both children, the nearer one looked in first (on top)
			const a = node + 1;
			const b = first[node];
			const ea = enters(boxes, a * 6, ox, oy, oz, ix, iy, iz, dx, dy, dz, best);
			const eb = enters(boxes, b * 6, ox, oy, oz, ix, iy, iz, dx, dy, dz, best);
			if (ea <= eb) {
				if (eb !== Infinity) {
					_stack[top] = b;
					_enter[top++] = eb;
				}
				if (ea !== Infinity) {
					_stack[top] = a;
					_enter[top++] = ea;
				}
			} else {
				if (ea !== Infinity) {
					_stack[top] = a;
					_enter[top++] = ea;
				}
				_stack[top] = b;
				_enter[top++] = eb;
			}
		}
	}
	tree.tried = tried;
	rayTrianglesHit[0] = best;
	return nearest;
}

/**
 * The first triangle of a mesh a ray meets, found the cheaper way: through
 * the mesh's tree ({@link rayThroughTree}), or one triangle after another
 * for a mesh of a few, which is then given no tree for it.
 * @param mesh - the mesh
 * @param ox - the ray's origin, in the mesh's own space: its x
 * @param oy - its y
 * @param oz - its z
 * @param dx - the ray's direction, of any length: its x
 * @param dy - its y
 * @param dz - its z
 * @param maxT - ignore a hit at or beyond this ray parameter
 * @param [side=0] - which side of a triangle the ray may come to, as for
 * {@link rayTriangles}
 * @returns which triangle (its place in the mesh's indices, over three), or
 * -1 on a miss; its ray parameter is left in {@link rayTrianglesHit}
 * @ignore
 */
export function rayThroughMesh(
	mesh: TriangleMesh3d,
	ox: number,
	oy: number,
	oz: number,
	dx: number,
	dy: number,
	dz: number,
	maxT: number,
	side = 0,
): number {
	const indices = mesh.indices;
	if (indices.length <= RAY_WALK_MIN * 3) {
		return rayTriangles(
			ox,
			oy,
			oz,
			dx,
			dy,
			dz,
			mesh.vertices,
			indices,
			maxT,
			side,
		);
	}
	return rayThroughTree(treeOf(mesh), ox, oy, oz, dx, dy, dz, maxT, side);
}
