import { describe, expect, it } from "vitest";
import BVH from "../src/physics/broadphase/bvh/bvh.ts";

/**
 * The BVH: a tree of boxes kept from frame to frame. Every search is checked
 * against trying every item in turn, and the tree's own structure after every
 * kind of change.
 */

function random(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

// a box at a random place, flat (2D) or not
function randomBox(next, flat) {
	const w = 1 + next() * 40;
	const h = 1 + next() * 40;
	const d = flat ? 0 : 1 + next() * 40;
	const x = next() * 1000;
	const y = next() * 1000;
	const z = flat ? Math.floor(next() * 5) : next() * 1000;
	return [x, y, z, x + w, y + h, z + d];
}

// every node reached once from the root, its links, box, height and balance
// right, and the leaves exactly the items still in the tree
function validate(tree, live) {
	const seen = new Set();
	const leaves = new Set();
	if (tree.root === -1) {
		expect(live.size).toBe(0);
		return;
	}
	expect(tree.parent[tree.root]).toBe(-1);
	const visit = (node) => {
		expect(seen.has(node)).toBe(false);
		seen.add(node);
		expect(tree.height[node]).toBeGreaterThanOrEqual(0);
		const c1 = tree.child1[node];
		const c2 = tree.child2[node];
		if (c1 === -1) {
			expect(tree.height[node]).toBe(0);
			leaves.add(node);
			return;
		}
		expect(tree.parent[c1]).toBe(node);
		expect(tree.parent[c2]).toBe(node);
		visit(c1);
		visit(c2);
		expect(tree.height[node]).toBe(
			1 + Math.max(tree.height[c1], tree.height[c2]),
		);
		expect(Math.abs(tree.height[c1] - tree.height[c2])).toBeLessThanOrEqual(1);
		// a node's box is exactly the box around its children's
		const b = tree.boxes;
		for (let k = 0; k < 3; k++) {
			expect(b[node * 6 + k]).toBe(Math.min(b[c1 * 6 + k], b[c2 * 6 + k]));
			expect(b[node * 6 + 3 + k]).toBe(
				Math.max(b[c1 * 6 + 3 + k], b[c2 * 6 + 3 + k]),
			);
		}
	};
	visit(tree.root);
	expect(leaves.size).toBe(live.size);
	for (const leaf of live.keys()) {
		expect(leaves.has(leaf)).toBe(true);
	}
}

function leafBox(tree, leaf) {
	return Array.from(tree.boxes.subarray(leaf * 6, leaf * 6 + 6));
}

const boxesMeet = (a, b) => {
	return (
		a[0] <= b[3] &&
		a[3] >= b[0] &&
		a[1] <= b[4] &&
		a[4] >= b[1] &&
		a[2] <= b[5] &&
		a[5] >= b[2]
	);
};

function sorted(items, n) {
	return items.slice(0, n).sort((a, b) => {
		return a - b;
	});
}

// a tree of `count` items numbered from 0, with no margin and no stretch
// along a move, so that each leaf's box is the item's own
function filled(count, seed, flat = false) {
	const next = random(seed);
	const tree = new BVH(0, 0, 4);
	const live = new Map();
	const boxes = [];
	for (let i = 0; i < count; i++) {
		const box = randomBox(next, flat);
		boxes.push(box);
		live.set(tree.insert(i, ...box), i);
	}
	return { tree, live, boxes, next };
}

describe("BVH", () => {
	describe("its structure", () => {
		it("is empty, and answers nothing, before anything is added", () => {
			const tree = new BVH();
			const out = [];
			expect(tree.root).toBe(-1);
			expect(tree.query(0, 0, 0, 10, 10, 10, out, 3)).toBe(3);
			expect(tree.querySphere(0, 0, 0, 10, out, 3)).toBe(3);
			expect(tree.queryRay(0, 0, 0, 1, 1, 1, 10, out, 3)).toBe(3);
			expect(tree.queryFrustum([], out, 3)).toBe(3);
		});

		it("holds one item as its root", () => {
			const tree = new BVH();
			const leaf = tree.insert("a", 1, 2, 3, 4, 5, 6);
			expect(tree.root).toBe(leaf);
			validate(tree, new Map([[leaf, "a"]]));
			tree.remove(leaf);
			expect(tree.root).toBe(-1);
		});

		it("stays whole and balanced through inserts, moves and removes, growing from room for one node", () => {
			const next = random(11);
			// room for one node: the arrays grow while leaves are filed
			const tree = new BVH(2, 2, 1);
			const live = new Map();
			for (let i = 0; i < 300; i++) {
				live.set(tree.insert(i, ...randomBox(next, false)), i);
			}
			validate(tree, live);
			const leaves = [...live.keys()];
			for (let round = 0; round < 3; round++) {
				for (const leaf of leaves) {
					if (live.has(leaf)) {
						const box = randomBox(next, false);
						tree.move(leaf, ...box);
					}
				}
				validate(tree, live);
				// a third of them go, and as many come
				for (let i = 0; i < leaves.length; i += 3) {
					if (live.has(leaves[i])) {
						tree.remove(leaves[i]);
						live.delete(leaves[i]);
					}
				}
				validate(tree, live);
				for (let i = 0; i < 100; i++) {
					const leaf = tree.insert(1000 + i, ...randomBox(next, true));
					live.set(leaf, 1000 + i);
					leaves.push(leaf);
				}
				validate(tree, live);
			}
		});

		it("grows from room for no node at all", () => {
			const tree = new BVH(0, 2, 0);
			const live = new Map();
			for (let i = 0; i < 40; i++) {
				live.set(tree.insert(i, i, 0, 0, i + 1, 1, 0), i);
			}
			validate(tree, live);
			// 79 nodes, in room that doubles from 16
			expect(tree.height.length).toBe(128);
		});

		it("reuses the nodes it frees", () => {
			const tree = new BVH(0, 2, 64);
			const leaves = [];
			for (let i = 0; i < 20; i++) {
				leaves.push(tree.insert(i, i, 0, 0, i + 1, 1, 0));
			}
			const size = tree.height.length;
			for (let round = 0; round < 10; round++) {
				for (const leaf of leaves.splice(0)) {
					tree.remove(leaf);
				}
				for (let i = 0; i < 20; i++) {
					leaves.push(tree.insert(i, i, 0, 0, i + 1, 1, 0));
				}
			}
			expect(tree.height.length).toBe(size);
			// and once it is empty, every node is free again
			for (const leaf of leaves.splice(0)) {
				tree.remove(leaf);
			}
			expect(tree.root).toBe(-1);
			expect(
				Array.from(tree.height).every((h) => {
					return h === -1;
				}),
			).toBe(true);
		});

		it("keeps neighbours together, whatever order they come in", () => {
			// 256 boxes side by side along x, filed in a shuffled order
			const next = random(13);
			const order = Array.from({ length: 256 }, (_, i) => {
				return i;
			});
			for (let i = order.length - 1; i > 0; i--) {
				const j = Math.floor(next() * (i + 1));
				[order[i], order[j]] = [order[j], order[i]];
			}
			const tree = new BVH();
			for (const i of order) {
				tree.insert(i, i * 10, 0, 0, i * 10 + 10, 10, 0);
			}
			// the sum of every inner box's length along x, against the row's:
			// 9 to 19 for this tree, depending on the order (8 at best, one
			// row's length per level), about 160 when it pairs boxes far apart
			const b = tree.boxes;
			let sum = 0;
			for (let node = 0; node < tree.height.length; node++) {
				if (tree.height[node] > 0) {
					sum += b[node * 6 + 3] - b[node * 6];
				}
			}
			expect(sum / 2560).toBeLessThan(40);
		});
	});

	describe("a box query", () => {
		for (const flat of [false, true]) {
			it(`hands every item whose box meets it, and no other (${flat ? "flat items" : "3D items"})`, () => {
				const { tree, boxes, next } = filled(500, flat ? 5 : 6, flat);
				const out = [];
				for (let q = 0; q < 200; q++) {
					const box = randomBox(next, false);
					if (flat) {
						// a 2D query spans every depth
						box[2] = -Infinity;
						box[5] = Infinity;
					}
					const n = tree.query(...box, out, 0);
					const expected = [];
					for (let i = 0; i < boxes.length; i++) {
						if (boxesMeet(boxes[i], box)) {
							expected.push(i);
						}
					}
					expect(sorted(out, n)).toEqual(expected);
				}
			});
		}

		it("writes from the index it is given on", () => {
			const tree = new BVH();
			tree.insert("a", 0, 0, 0, 1, 1, 1);
			const out = ["x", "y"];
			expect(tree.query(0, 0, 0, 1, 1, 1, out, 2)).toBe(3);
			expect(out).toEqual(["x", "y", "a"]);
		});

		it("meets boxes that only touch it", () => {
			const tree = new BVH();
			tree.insert("a", 0, 0, 0, 10, 10, 10);
			const out = [];
			// on each side
			expect(tree.query(10, 10, 10, 20, 20, 20, out, 0)).toBe(1);
			expect(tree.query(-10, -10, -10, 0, 0, 0, out, 0)).toBe(1);
			expect(tree.query(10.0001, 0, 0, 20, 10, 10, out, 0)).toBe(0);
			expect(tree.query(-10, 0, 0, -0.0001, 10, 10, out, 0)).toBe(0);
		});
	});

	describe("a sphere query", () => {
		it("hands every item whose box the sphere reaches, and no other", () => {
			const { tree, boxes, next } = filled(500, 7);
			const out = [];
			for (let q = 0; q < 200; q++) {
				const cx = next() * 1000;
				const cy = next() * 1000;
				const cz = next() * 1000;
				const r = next() * 100;
				const n = tree.querySphere(cx, cy, cz, r, out, 0);
				const expected = [];
				for (let i = 0; i < boxes.length; i++) {
					const b = boxes[i];
					const dx = Math.max(b[0] - cx, 0, cx - b[3]);
					const dy = Math.max(b[1] - cy, 0, cy - b[4]);
					const dz = Math.max(b[2] - cz, 0, cz - b[5]);
					if (dx * dx + dy * dy + dz * dz <= r * r) {
						expected.push(i);
					}
				}
				expect(sorted(out, n)).toEqual(expected);
			}
		});
	});

	it("a sphere that only touches a box reaches it", () => {
		const tree = new BVH();
		tree.insert("a", 0, 0, 0, 10, 10, 10);
		const out = [];
		// 5 from the face at x = 10
		expect(tree.querySphere(15, 5, 5, 5, out, 0)).toBe(1);
		expect(tree.querySphere(15, 5, 5, 4.999, out, 0)).toBe(0);
		// 3, 4: 5 from the corner edge, along x and y
		expect(tree.querySphere(13, 14, 5, 5, out, 0)).toBe(1);
		expect(tree.querySphere(13, 14, 5, 4.999, out, 0)).toBe(0);
	});

	describe("a frustum query", () => {
		it("leaves out exactly the items wholly behind one of its planes", () => {
			const { tree, boxes, next } = filled(500, 8);
			const out = [];
			for (let q = 0; q < 100; q++) {
				// four planes of random direction through points in the world
				const planes = [];
				for (let p = 0; p < 4; p++) {
					let nx = next() * 2 - 1;
					let ny = next() * 2 - 1;
					let nz = next() * 2 - 1;
					const len = Math.hypot(nx, ny, nz);
					nx /= len;
					ny /= len;
					nz /= len;
					const px = 200 + next() * 600;
					const py = 200 + next() * 600;
					const pz = 200 + next() * 600;
					planes.push({ nx, ny, nz, d: -(nx * px + ny * py + nz * pz) });
				}
				const n = tree.queryFrustum(planes, out, 0);
				const expected = [];
				for (let i = 0; i < boxes.length; i++) {
					const b = boxes[i];
					// outside when all eight corners are behind one plane
					const outside = planes.some((p) => {
						for (let c = 0; c < 8; c++) {
							const x = c & 1 ? b[3] : b[0];
							const y = c & 2 ? b[4] : b[1];
							const z = c & 4 ? b[5] : b[2];
							if (p.nx * x + p.ny * y + p.nz * z + p.d >= 0) {
								return false;
							}
						}
						return true;
					});
					if (!outside) {
						expected.push(i);
					}
				}
				expect(sorted(out, n)).toEqual(expected);
			}
		});
	});

	describe("a ray query", () => {
		// whether the segment from + t * dir, t in [0, tMax], meets a box:
		// clipped against each pair of faces in turn
		function segmentMeets(b, from, dir, tMax) {
			let t0 = 0;
			let t1 = tMax;
			for (let k = 0; k < 3; k++) {
				if (dir[k] === 0) {
					if (from[k] < b[k] || from[k] > b[k + 3]) {
						return false;
					}
					continue;
				}
				let ta = (b[k] - from[k]) / dir[k];
				let tb = (b[k + 3] - from[k]) / dir[k];
				if (ta > tb) {
					[ta, tb] = [tb, ta];
				}
				t0 = Math.max(t0, ta);
				t1 = Math.min(t1, tb);
				if (t0 > t1) {
					return false;
				}
			}
			return true;
		}

		it("hands every item whose box the segment meets, and no other", () => {
			const { tree, boxes, next } = filled(500, 9);
			const out = [];
			for (let q = 0; q < 300; q++) {
				const from = [next() * 1000, next() * 1000, next() * 1000];
				const dir = [
					next() * 400 - 200,
					next() * 400 - 200,
					next() * 400 - 200,
				];
				// along an axis, now and then: a direction with zeros in it
				if (q % 3 === 0) {
					dir[q % 2] = 0;
				}
				if (q % 7 === 0) {
					dir[2] = 0;
				}
				const tMax = q % 4 === 0 ? 0.5 : 1;
				const n = tree.queryRay(...from, ...dir, tMax, out, 0);
				const expected = [];
				for (let i = 0; i < boxes.length; i++) {
					if (segmentMeets(boxes[i], from, dir, tMax)) {
						expected.push(i);
					}
				}
				expect(sorted(out, n)).toEqual(expected);
			}
		});

		it("finds the box a ray starts in, and one it stops short of is left out", () => {
			const tree = new BVH();
			tree.insert("inside", 0, 0, 0, 10, 10, 10);
			tree.insert("ahead", 20, 0, 0, 30, 10, 10);
			const out = [];
			let n = tree.queryRay(5, 5, 5, 10, 0, 0, 1, out, 0);
			expect(out.slice(0, n)).toEqual(["inside"]);
			// long enough to reach it
			n = tree.queryRay(5, 5, 5, 10, 0, 0, 1.5, out, 0);
			expect(out.slice(0, n).sort()).toEqual(["ahead", "inside"]);
		});
	});

	describe("a moved item", () => {
		it("is filed again only when it leaves its box, which its margin makes larger", () => {
			const tree = new BVH(4, 2);
			const leaf = tree.insert("a", 0, 0, 0, 10, 10, 0);
			expect(leafBox(tree, leaf)).toEqual([-4, -4, -4, 14, 14, 4]);
			// within the margin: kept as it is
			expect(tree.move(leaf, 3, 0, 0, 13, 10, 0)).toBe(false);
			expect(leafBox(tree, leaf)).toEqual([-4, -4, -4, 14, 14, 4]);
			// beyond it: filed with its new box, stretched ahead by twice its
			// move since it was last told (3)
			expect(tree.move(leaf, 6, 0, 0, 16, 10, 0)).toBe(true);
			expect(leafBox(tree, leaf)).toEqual([2, -4, -4, 26, 14, 4]);
			// back by 5, more than its margin: that is its margin then, and the
			// box is stretched behind
			expect(tree.move(leaf, 1, 0, 0, 11, 10, 0)).toBe(true);
			expect(leafBox(tree, leaf)).toEqual([-14, -5, -5, 16, 15, 5]);
			// along y and z too: inside, then out (7 down, 4 along z)
			expect(tree.move(leaf, 1, 3, 2, 11, 13, 2)).toBe(false);
			expect(tree.move(leaf, 1, 10, 6, 11, 20, 6)).toBe(true);
			expect(leafBox(tree, leaf)).toEqual([-6, 3, -1, 18, 41, 21]);
		});

		it("takes a margin of its own when given one", () => {
			const tree = new BVH(4, 2);
			const leaf = tree.insert("a", 0, 0, 0, 10, 10, 0, 1);
			expect(leafBox(tree, leaf)).toEqual([-1, -1, -1, 11, 11, 1]);
			// moved by less than the margin given
			expect(tree.move(leaf, 2, 0, 0, 12, 10, 0, 3)).toBe(true);
			expect(leafBox(tree, leaf)).toEqual([-1, -3, -3, 19, 13, 3]);
		});

		it("is filed again when it has slowed down inside a box far larger than it needs", () => {
			const tree = new BVH(4, 2);
			const leaf = tree.insert("a", 0, 0, 0, 10, 10, 0);
			// a fast move: its box is stretched far ahead, its margin its move
			expect(tree.move(leaf, 100, 0, 0, 110, 10, 0)).toBe(true);
			expect(leafBox(tree, leaf)).toEqual([0, -100, -100, 410, 110, 100]);
			// still inside, but slowed down: the box is shrunk to what it needs
			expect(tree.move(leaf, 101, 0, 0, 111, 10, 0)).toBe(true);
			expect(leafBox(tree, leaf)).toEqual([97, -4, -4, 117, 14, 4]);
			// and inside a box that is not too large, it is left alone
			expect(tree.move(leaf, 102, 0, 0, 112, 10, 0)).toBe(false);
		});

		it("is found where it went, and handed only when its own leaf's box meets the query", () => {
			const { tree, live, boxes, next } = filled(200, 10);
			const leafOf = new Map();
			const out = [];
			for (const [leaf, i] of live) {
				const box = randomBox(next, false);
				boxes[i] = box;
				tree.move(leaf, ...box);
				leafOf.set(i, leaf);
			}
			for (let q = 0; q < 100; q++) {
				const box = randomBox(next, false);
				const found = sorted(out, tree.query(...box, out, 0));
				// none of those it now meets is left out (its margin, as
				// large as its jump, may bring in others)
				for (let i = 0; i < boxes.length; i++) {
					if (boxesMeet(boxes[i], box)) {
						expect(found).toContain(i);
					}
				}
				for (const i of found) {
					expect(boxesMeet(leafBox(tree, leafOf.get(i)), box)).toBe(true);
				}
			}
		});
	});

	describe("a removed item", () => {
		it("is let go of: the tree keeps no reference to it", () => {
			const tree = new BVH();
			const a = { name: "a" };
			const b = { name: "b" };
			const c = { name: "c" };
			const leafA = tree.insert(a, 0, 0, 0, 1, 1, 1);
			tree.insert(b, 5, 0, 0, 6, 1, 1);
			tree.insert(c, 9, 0, 0, 10, 1, 1);
			tree.remove(leafA);
			expect(tree.items.includes(a)).toBe(false);
			expect(tree.items.includes(b)).toBe(true);
		});

		it("is not handed again, and the others still are", () => {
			const { tree, live, boxes } = filled(100, 12);
			const out = [];
			const gone = new Set();
			for (const [leaf, i] of live) {
				if (i % 2 === 0) {
					tree.remove(leaf);
					gone.add(i);
				}
			}
			const n = tree.query(-1, -1, -1, 2000, 2000, 2000, out, 0);
			const expected = [];
			for (let i = 0; i < boxes.length; i++) {
				if (!gone.has(i)) {
					expected.push(i);
				}
			}
			expect(sorted(out, n)).toEqual(expected);
		});
	});
});
