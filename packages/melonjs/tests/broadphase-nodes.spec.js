import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Application, Bounds, boot, video, World } from "../src/index.js";
import { AABB3d } from "../src/physics/broadphase/aabb3d.ts";
import Octree from "../src/physics/broadphase/octree.ts";
import QuadTree from "../src/physics/broadphase/quadtree.ts";

/**
 * The nodes of a tree are taken from a pool and given back when the tree is
 * cleared, at every step. Whatever a node was in its last life, it must come
 * back as the right part of the node above it, with a box of its own.
 */

function makeItem(x, y, w, h, z = 0) {
	return {
		getBounds() {
			return { left: x, top: y, width: w, height: h };
		},
		getAbsolutePosition() {
			return { x, y, z };
		},
		isKinematic: false,
	};
}

function random(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

// small items all over a box, enough of them to divide the tree to the bottom
function fill(tree, seed, x, y, w, h, z0 = 0, depth = 0) {
	const next = random(seed);
	for (let i = 0; i < 400; i++) {
		tree.insert(
			makeItem(
				x + next() * (w - 4),
				y + next() * (h - 4),
				2 + next() * 2,
				2 + next() * 2,
				z0 + next() * depth,
			),
		);
	}
}

// the part of its parent a subnode covers, from its place among the subnodes
// (see `split` in each tree)
function partOf(parent, index, deep) {
	const local = index & 3;
	const right = local === 0 || local === 3;
	const bottom = local === 2 || local === 3;
	const b = parent.bounds;
	const part = {
		left: right ? b.left + b.width / 2 : b.left,
		top: bottom ? b.top + b.height / 2 : b.top,
		width: b.width / 2,
		height: b.height / 2,
	};
	if (deep) {
		part.front = index >= 4 ? b.front + b.depth / 2 : b.front;
		part.depth = b.depth / 2;
	}
	return part;
}

// checks every node under `tree`, and adds each node's box to `boxes`
function check(tree, deep, boxes) {
	let nodes = 0;
	const visit = (node) => {
		nodes++;
		expect(boxes.has(node.bounds)).toBe(false);
		boxes.add(node.bounds);
		expect(
			node.nodes.length === 0 || node.nodes.length === (deep ? 8 : 4),
		).toBe(true);
		node.nodes.forEach((sub, index) => {
			const part = partOf(node, index, deep);
			const b = sub.bounds;
			expect({
				left: b.left,
				top: b.top,
				width: b.width,
				height: b.height,
				...(deep ? { front: b.front, depth: b.depth } : {}),
			}).toEqual(part);
			expect(sub.level).toBe(node.level + 1);
			expect(sub.max_objects).toBe(node.max_objects);
			expect(sub.max_levels).toBe(node.max_levels);
			visit(sub);
		});
	};
	visit(tree);
	return nodes;
}

// every node under `tree`, the root left out
function subnodes(tree) {
	const out = [];
	const visit = (node) => {
		for (const sub of node.nodes) {
			out.push(sub);
			visit(sub);
		}
	};
	visit(tree);
	return out;
}

// what both trees must do with the boxes of their nodes
function boxesAreKept(makeTree, fillTree, deep) {
	it("a node given back keeps its box for its next life", () => {
		const a = makeTree();
		fillTree(a, 1);
		const before = new Set(
			subnodes(a).map((node) => {
				return node.bounds;
			}),
		);
		expect(before.size).toBeGreaterThan(80);
		// the same tree, built again from the same items: as many nodes
		a.clear();
		fillTree(a, 1);
		const after = subnodes(a);
		expect(after.length).toBe(before.size);
		for (const node of after) {
			expect(before.has(node.bounds)).toBe(true);
		}
		check(a, deep, new Set());
	});

	it("a node whose `bounds` was pointed elsewhere goes back to a box of its own", () => {
		const a = makeTree();
		fillTree(a, 1);
		const foreign = {
			left: 1,
			top: 2,
			front: 3,
			width: 4,
			height: 5,
			depth: 6,
		};
		for (const node of subnodes(a)) {
			node.bounds = foreign;
		}
		a.clear();
		fillTree(a, 2);
		for (const node of subnodes(a)) {
			expect(node.bounds).not.toBe(foreign);
		}
		check(a, deep, new Set());
		expect(foreign).toEqual({
			left: 1,
			top: 2,
			front: 3,
			width: 4,
			height: 5,
			depth: 6,
		});
	});
}

describe("Broadphase nodes, taken from the pool and given back", () => {
	let app;
	let world;

	beforeAll(async () => {
		boot();
		app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	afterAll(() => {
		app?.destroy();
	});

	beforeEach(() => {
		world = new World(0, 0, 800, 600);
	});

	describe("QuadTree", () => {
		const tree = (x, y, w, h, children = 4, levels = 4) => {
			const bounds = new Bounds();
			bounds.setMinMax(x, y, x + w, y + h);
			return new QuadTree(world, bounds, children, levels, 0);
		};

		it("every subnode is its quarter of the node above", () => {
			const a = tree(0, 0, 800, 600);
			fill(a, 1, 0, 0, 800, 600);
			expect(check(a, false, new Set())).toBeGreaterThan(80);
		});

		it("a tree built again from nodes another one gave back is right too", () => {
			const a = tree(0, 0, 800, 600);
			fill(a, 1, 0, 0, 800, 600);
			a.clear();

			// another place, another size, other limits: nothing of `a` fits
			const b = tree(-333, 70.5, 1001, 299, 3, 5);
			fill(b, 2, -333, 70.5, 1001, 299);
			expect(check(b, false, new Set())).toBeGreaterThan(80);
		});

		it("two trees alive at once share no box", () => {
			const a = tree(0, 0, 800, 600);
			const b = tree(-333, 70.5, 1001, 299, 3, 5);
			const boxes = new Set();
			// several rounds: each tree is rebuilt from what both gave back
			for (let round = 0; round < 4; round++) {
				a.clear();
				fill(a, 10 + round, 0, 0, 800, 600);
				b.clear();
				fill(b, 20 + round, -333, 70.5, 1001, 299);
				boxes.clear();
				check(a, false, boxes);
				check(b, false, boxes);
			}
		});

		boxesAreKept(
			() => {
				return tree(0, 0, 800, 600);
			},
			(t, seed) => {
				fill(t, seed, 0, 0, 800, 600);
			},
			false,
		);

		it("the root moved by `clear(bounds)`, its subnodes follow", () => {
			const a = tree(0, 0, 800, 600);
			fill(a, 1, 0, 0, 800, 600);
			const moved = new Bounds();
			moved.setMinMax(100, 200, 3300, 2600);
			a.clear(moved);
			fill(a, 3, 100, 200, 3200, 2400);
			expect(a.bounds.left).toBe(100);
			expect(a.bounds.width).toBe(3200);
			expect(check(a, false, new Set())).toBeGreaterThan(80);
		});

		it("a node pruned by `remove` comes back right as well", () => {
			const a = tree(0, 0, 800, 600);
			const items = [];
			const next = random(4);
			for (let i = 0; i < 200; i++) {
				items.push(makeItem(next() * 790, next() * 590, 3, 3));
				a.insert(items[i]);
			}
			for (const item of items) {
				a.remove(item);
			}
			const b = tree(50, 50, 640, 480);
			fill(b, 5, 50, 50, 640, 480);
			fill(a, 6, 0, 0, 800, 600);
			const boxes = new Set();
			check(a, false, boxes);
			check(b, false, boxes);
		});
	});

	describe("Octree", () => {
		const tree = (x, y, z, w, h, d, children = 4, levels = 4) => {
			const bounds = new AABB3d();
			bounds.setMinMax(x, y, z, x + w, y + h, z + d);
			return new Octree(world, bounds, children, levels, 0);
		};

		it("every subnode is its eighth of the node above", () => {
			const a = tree(0, 0, -100, 800, 600, 200);
			fill(a, 1, 0, 0, 800, 600, -100, 200);
			expect(check(a, true, new Set())).toBeGreaterThan(80);
		});

		it("a tree built again from nodes another one gave back is right too", () => {
			const a = tree(0, 0, -100, 800, 600, 200);
			fill(a, 1, 0, 0, 800, 600, -100, 200);
			a.clear();

			const b = tree(-333, 70.5, 40, 1001, 299, 77, 3, 5);
			fill(b, 2, -333, 70.5, 1001, 299, 40, 77);
			expect(check(b, true, new Set())).toBeGreaterThan(80);
		});

		it("two trees alive at once share no box", () => {
			const a = tree(0, 0, -100, 800, 600, 200);
			const b = tree(-333, 70.5, 40, 1001, 299, 77, 3, 5);
			const boxes = new Set();
			for (let round = 0; round < 4; round++) {
				a.clear();
				fill(a, 10 + round, 0, 0, 800, 600, -100, 200);
				b.clear();
				fill(b, 20 + round, -333, 70.5, 1001, 299, 40, 77);
				boxes.clear();
				check(a, true, boxes);
				check(b, true, boxes);
			}
		});

		boxesAreKept(
			() => {
				return tree(0, 0, -100, 800, 600, 200);
			},
			(t, seed) => {
				fill(t, seed, 0, 0, 800, 600, -100, 200);
			},
			true,
		);

		it("the root moved by `clear(bounds)`, its subnodes follow", () => {
			const a = tree(0, 0, -100, 800, 600, 200);
			fill(a, 1, 0, 0, 800, 600, -100, 200);
			const moved = new AABB3d();
			moved.setMinMax(100, 200, -50, 3300, 2600, 950);
			a.clear(moved);
			fill(a, 3, 100, 200, 3200, 2400, -50, 1000);
			expect(a.bounds.left).toBe(100);
			expect(a.bounds.width).toBe(3200);
			expect(check(a, true, new Set())).toBeGreaterThan(80);
		});
	});
});
