import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Application, boot, collision, video, World } from "../src/index.js";
import { AABB3d } from "../src/physics/broadphase/aabb3d.ts";
import Octree from "../src/physics/broadphase/octree.ts";
import QuadTree from "../src/physics/broadphase/quadtree.ts";

/**
 * What a tree answers to "who could collide with this item": it may name
 * too many, never too few, and it should not name a whole half of the world
 * the item does not reach.
 */

// an item as a tree reads one: a box, and a depth for the Octree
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

function boxesMeet(a, b) {
	const ba = a.getBounds();
	const bb = b.getBounds();
	return !(
		ba.left + ba.width < bb.left ||
		ba.left > bb.left + bb.width ||
		ba.top + ba.height < bb.top ||
		ba.top > bb.top + bb.height
	);
}

function random(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

// `count` items of mixed sizes, some of them out of the world on every side
function scatter(count, seed) {
	const next = random(seed);
	const items = [];
	for (let i = 0; i < count; i++) {
		const big = next() < 0.1;
		const w = big ? 100 + next() * 300 : 4 + next() * 40;
		const h = big ? 100 + next() * 300 : 4 + next() * 40;
		items.push(
			makeItem(
				-100 + next() * 1000,
				-100 + next() * 800,
				w,
				h,
				-90 + next() * 180,
			),
		);
	}
	return items;
}

// four crowds, one in the middle of each quarter of an 800 x 600 world
function crowds() {
	const corners = {
		topLeft: [150, 100],
		topRight: [550, 100],
		bottomLeft: [150, 400],
		bottomRight: [550, 400],
	};
	const out = {};
	for (const [name, [cx, cy]] of Object.entries(corners)) {
		out[name] = [];
		for (let i = 0; i < 12; i++) {
			out[name].push(makeItem(cx + (i % 4) * 20, cy + (i >> 2) * 20, 10, 10));
		}
	}
	return out;
}

describe("Broadphase candidates", () => {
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

	const trees = {
		QuadTree: (of = world) => {
			return new QuadTree(of, world.getBounds().clone(), 4, 4, 0);
		},
		Octree: (of = world) => {
			const bounds = new AABB3d();
			bounds.setMinMax(0, 0, -100, 800, 600, 100);
			return new Octree(of, bounds, 4, 4, 0);
		},
	};

	it("a world reads `collision.maxDepth` and `maxChildren` when it is created", () => {
		const depth = collision.maxDepth;
		const children = collision.maxChildren;
		try {
			collision.maxDepth = 6;
			collision.maxChildren = 5;
			const deeper = new World(0, 0, 800, 600);
			expect(deeper.broadphase.max_levels).toBe(6);
			expect(deeper.broadphase.max_objects).toBe(5);
			// one already made keeps what it was made with
			expect(world.broadphase.max_levels).toBe(depth);

			// and the tree does divide that far: twenty items on one spot
			for (let i = 0; i < 20; i++) {
				deeper.broadphase.insert(makeItem(10, 10, 2, 2));
			}
			let levels = 0;
			for (let node = deeper.broadphase; node.nodes.length > 0; levels++) {
				node = node.nodes[1];
			}
			expect(levels).toBe(6);
		} finally {
			collision.maxDepth = depth;
			collision.maxChildren = children;
		}
	});

	it("a 3D world's tree divides at least 8 times, and further when asked", () => {
		const depth = collision.maxDepth;
		try {
			// the default suits a tree the size of its world, not one that
			// is 20,000 units a side
			const deep = new World(0, 0, 800, 600);
			deep.sortOn = "depth";
			expect(deep.broadphase).toBeInstanceOf(Octree);
			expect(deep.broadphase.max_levels).toBe(8);
			// a flat world is left as it is set
			expect(world.broadphase.max_levels).toBe(depth);

			// thirty items on one spot go eight levels down
			for (let i = 0; i < 30; i++) {
				deep.broadphase.insert(makeItem(10, 10, 2, 2, 5));
			}
			let levels = 0;
			let node = deep.broadphase;
			while (node.nodes.length > 0) {
				node = node.nodes.find((sub) => {
					return sub._subtreeCount > 0;
				});
				levels++;
			}
			expect(levels).toBe(8);

			collision.maxDepth = 10;
			const deeper = new World(0, 0, 800, 600);
			deeper.sortOn = "depth";
			expect(deeper.broadphase.max_levels).toBe(10);

			collision.maxDepth = 2;
			const shallow = new World(0, 0, 800, 600);
			shallow.sortOn = "depth";
			expect(shallow.broadphase.max_levels).toBe(8);
			expect(new World(0, 0, 800, 600).broadphase.max_levels).toBe(2);
		} finally {
			collision.maxDepth = depth;
		}
	});

	for (const [name, makeTree] of Object.entries(trees)) {
		describe(name, () => {
			let tree;

			beforeEach(() => {
				tree = makeTree();
			});

			it("names every item whose box meets the asking one", () => {
				for (const seed of [1, 2, 3, 4, 5]) {
					tree.clear();
					const items = scatter(300, seed);
					for (const item of items) {
						tree.insert(item);
					}
					for (const asking of items) {
						const named = new Set(tree.retrieve(asking));
						for (const other of items) {
							if (boxesMeet(asking, other)) {
								expect(named.has(other)).toBe(true);
							}
						}
					}
				}
			});

			it("names every item a box from outside the tree meets", () => {
				const items = scatter(300, 9);
				for (const item of items) {
					tree.insert(item);
				}
				const next = random(77);
				for (let q = 0; q < 200; q++) {
					// a box that was never inserted: thin, wide, tall, or on a
					// midline exactly
					const asking =
						q % 4 === 0
							? makeItem(400, next() * 600, 0, next() * 100)
							: makeItem(
									-50 + next() * 900,
									-50 + next() * 700,
									next() * 500,
									next() * 400,
								);
					const named = new Set(tree.retrieve(asking));
					for (const other of items) {
						if (boxesMeet(asking, other)) {
							expect(named.has(other)).toBe(true);
						}
					}
				}
			});

			it("an item over one midline is not offered the half it does not reach", () => {
				const all = crowds();
				for (const crowd of Object.values(all)) {
					for (const item of crowd) {
						tree.insert(item);
					}
				}
				// each asks from one half of the world, across the midline that
				// cuts that half in two: [the box, the crowds it reaches]
				const cases = [
					// the top half, across x = 400
					[makeItem(140, 90, 520, 60), ["topLeft", "topRight"]],
					// the bottom half, across x = 400
					[makeItem(140, 390, 520, 60), ["bottomLeft", "bottomRight"]],
					// the left half, across y = 300
					[makeItem(140, 90, 60, 380), ["topLeft", "bottomLeft"]],
					// the right half, across y = 300
					[makeItem(540, 90, 60, 380), ["topRight", "bottomRight"]],
				];
				for (const [asking, reached] of cases) {
					const named = new Set(tree.retrieve(asking));
					let met = 0;
					for (const [where, crowd] of Object.entries(all)) {
						for (const item of crowd) {
							if (reached.includes(where)) {
								if (boxesMeet(asking, item)) {
									met++;
									expect(named.has(item)).toBe(true);
								}
							} else {
								expect(named.has(item)).toBe(false);
							}
						}
					}
					// (the box does meet some of each crowd it reaches)
					expect(met).toBeGreaterThan(2);
				}
			});

			it("a floating item asks from where it is in the world", () => {
				// the viewport is 400 to the right and 300 down
				const moved = makeTree({
					app: {
						viewport: {
							localToWorld(x, y, out) {
								out.x = x + 400;
								out.y = y + 300;
								return out;
							},
						},
					},
				});
				const all = crowds();
				for (const crowd of Object.values(all)) {
					for (const item of crowd) {
						moved.insert(item);
					}
				}
				// on screen in the top left corner; in the world, in its bottom
				// right quarter
				const hud = makeItem(150, 100, 60, 60);
				hud.isFloating = true;
				const named = new Set(moved.retrieve(hud));
				for (const item of all.bottomRight) {
					expect(named.has(item)).toBe(true);
				}
				for (const item of all.topLeft) {
					expect(named.has(item)).toBe(false);
				}
			});

			it("an item over both midlines is offered all four quarters", () => {
				const all = crowds();
				for (const crowd of Object.values(all)) {
					for (const item of crowd) {
						tree.insert(item);
					}
				}
				const middle = makeItem(100, 50, 600, 500);
				const named = new Set(tree.retrieve(middle));
				for (const crowd of Object.values(all)) {
					for (const item of crowd) {
						expect(named.has(item)).toBe(true);
					}
				}
			});

			it("names its candidates in the order the tree holds them", () => {
				const items = scatter(120, 21);
				for (const item of items) {
					tree.insert(item);
				}
				// every node's own items first, then its subnodes in their order
				const walk = (node, out) => {
					for (const item of node.objects) {
						out.push(item);
					}
					for (const sub of node.nodes) {
						walk(sub, out);
					}
					return out;
				};
				const order = new Map(
					walk(tree, []).map((item, at) => {
						return [item, at];
					}),
				);
				for (const asking of items) {
					const at = tree.retrieve(asking).map((item) => {
						return order.get(item);
					});
					expect(at).toEqual(
						[...at].sort((a, b) => {
							return a - b;
						}),
					);
				}
			});

			it("the detector's count names the same candidates, in the same order", () => {
				const items = scatter(200, 31);
				for (const item of items) {
					tree.insert(item);
				}
				for (const asking of items) {
					const count = tree._candidates(asking);
					const counted = tree._retrieveScratch.slice(0, count);
					expect(counted).toEqual([...tree.retrieve(asking)]);
				}
			});

			it("the detector's array is not cut to size, and is let go of on clear", () => {
				const all = crowds();
				for (const crowd of Object.values(all)) {
					for (const item of crowd) {
						tree.insert(item);
					}
				}
				const many = tree._candidates(makeItem(100, 50, 600, 500));
				const scratch = tree._retrieveScratch;
				const few = tree._candidates(all.topLeft[0]);
				expect(few).toBeLessThan(many);
				// the same array, still as long as its longest answer
				expect(tree._retrieveScratch).toBe(scratch);
				expect(scratch.length).toBe(many);

				// asking through `retrieve` still gets an array of the right length
				expect(tree.retrieve(all.topLeft[0]).length).toBe(few);

				// and a cleared tree keeps none of the objects it named
				tree._candidates(makeItem(100, 50, 600, 500));
				tree.clear();
				expect(
					scratch.every((item) => {
						return item === undefined;
					}),
				).toBe(true);
			});

			it("a box that is not a number is offered everything", () => {
				const items = scatter(60, 5);
				for (const item of items) {
					tree.insert(item);
				}
				const named = tree.retrieve(makeItem(Number.NaN, Number.NaN, 10, 10));
				expect(named.length).toBe(items.length);
			});
		});
	}
});
