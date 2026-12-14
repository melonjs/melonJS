import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
	Application,
	boot,
	Camera2d,
	Camera3d,
	Container,
	collision,
	Rect,
	Renderable,
	Sphere,
	video,
	World,
} from "../src/index.js";
import { resetWarnOnce } from "../src/lang/console.js";
import { AABB3d } from "../src/physics/broadphase/aabb3d.ts";
import Broadphase from "../src/physics/broadphase/broadphase.ts";

/**
 * The world's broadphase: a tree of the objects' boxes kept from frame to
 * frame (see `physics/broadphase/broadphase.ts`). It names, for an object, a
 * pointer or a shape, the objects that could meet it: never fewer than those
 * that do, and not many more. A leaf's box is the object's own made a little
 * larger (by a tenth of its smaller side, and a thousandth of its larger), so
 * what it names may come up to that short of the asking box, and no further.
 */

function random(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

/** what the detector asks: the objects whose box meets an object's bounds */
const candidatesOf = (bp, item) => {
	const b = item.getBounds();
	return bp._candidatesIn(b.left, b.top, b.left + b.width, b.top + b.height);
};

/** how much larger a leaf's box may be than its object, and a bit to spare */
const slack = (w, h) => {
	return 2 * (0.1 * Math.min(w, h) + 0.001 * Math.max(w, h)) + 1e-9;
};

/**
 * An object as the broadphase reads one: its bounds, where it is (along z
 * too), and how far its body reaches along depth when it has one.
 */
function makeItem({ x, y, z = 0, w = 10, h = 10, reach }, id = -1) {
	const item = {
		id,
		pos: { x, y, z },
		w,
		h,
		getBounds() {
			return {
				left: this.pos.x,
				top: this.pos.y,
				width: this.w,
				height: this.h,
			};
		},
		getAbsolutePosition() {
			return { x: this.pos.x, y: this.pos.y, z: this.pos.z };
		},
		isKinematic: false,
	};
	if (reach !== undefined) {
		item.body = {
			_depthReach() {
				return reach;
			},
		};
	}
	return item;
}

/** a world as the broadphase reads one: what it is drawn by, and its viewport */
function stubWorld(sortOn = "z", offsetX = 0, offsetY = 0) {
	return {
		sortOn,
		app: {
			viewport: {
				localToWorld(x, y, out) {
					out.x = x + offsetX;
					out.y = y + offsetY;
					return out;
				},
			},
		},
	};
}

/** whether two objects' boxes overlap in x and y, more than touching */
const overlaps2d = (a, b) => {
	const A = a.getBounds();
	const B = b.getBounds();
	return (
		A.left < B.left + B.width &&
		A.left + A.width > B.left &&
		A.top < B.top + B.height &&
		A.top + A.height > B.top
	);
};

/** whether an object's box, made larger by `grow` all round, meets another's */
const near2d = (a, b, grow) => {
	const A = a.getBounds();
	const B = b.getBounds();
	return !(
		A.left - grow > B.left + B.width ||
		A.left + A.width + grow < B.left ||
		A.top - grow > B.top + B.height ||
		A.top + A.height + grow < B.top
	);
};

/**
 * `count` objects of mixed sizes all over a world from -2000 to 2000, some
 * of them large, at a few z (what a 2D world draws them in front of)
 */
function scatter(count, seed) {
	const next = random(seed);
	const items = [];
	for (let i = 0; i < count; i++) {
		const big = next() < 0.1;
		items.push(
			makeItem(
				{
					x: -2000 + next() * 4000,
					y: -2000 + next() * 4000,
					z: Math.floor(next() * 5),
					w: big ? 100 + next() * 400 : 4 + next() * 40,
					h: big ? 100 + next() * 400 : 4 + next() * 40,
				},
				i,
			),
		);
	}
	return items;
}

/** a renderable anchored at its corner */
const renderable = (x, y, w, h) => {
	const r = new Renderable(x, y, w, h);
	r.anchorPoint.set(0, 0);
	r.isKinematic = false;
	return r;
};

let app;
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
	// release the WebGL context this file owns — browsers cap live
	// contexts, and a leak surfaces as UNRELATED specs failing
	app?.destroy();
});

describe("Broadphase", () => {
	describe("retrieve", () => {
		it("names every object whose box meets the asking one, and none far from it", () => {
			for (const seed of [1, 2, 3]) {
				const bp = new Broadphase(stubWorld());
				const items = scatter(300, seed);
				for (const item of items) {
					bp.insert(item);
				}
				for (const asking of items) {
					const named = new Set(bp.retrieve(asking));
					for (const other of items) {
						if (overlaps2d(asking, other)) {
							expect(named.has(other)).toBe(true);
						} else if (!near2d(asking, other, slack(other.w, other.h))) {
							expect(named.has(other)).toBe(false);
						}
					}
				}
			}
		});

		it("names every object a box it does not hold meets", () => {
			const bp = new Broadphase(stubWorld());
			const items = scatter(300, 9);
			for (const item of items) {
				bp.insert(item);
			}
			const next = random(77);
			for (let q = 0; q < 200; q++) {
				// thin, wide, tall, or anywhere
				const asking =
					q % 4 === 0
						? makeItem({ x: 0, y: -2000 + next() * 4000, w: 0, h: 300 })
						: makeItem({
								x: -2100 + next() * 4200,
								y: -2100 + next() * 4200,
								w: next() * 900,
								h: next() * 700,
							});
				const named = new Set(bp.retrieve(asking));
				for (const other of items) {
					if (overlaps2d(asking, other)) {
						expect(named.has(other)).toBe(true);
					} else if (!near2d(asking, other, slack(other.w, other.h))) {
						expect(named.has(other)).toBe(false);
					}
				}
			}
		});

		it("names objects to each other whatever z they are at", () => {
			// collision is decided in x and y: two bodies drawn one in front
			// of the other still collide
			const bp = new Broadphase(stubWorld());
			const back = makeItem({ x: 100, y: 100, z: -500 });
			const front = makeItem({ x: 105, y: 105, z: 900 });
			bp.insert(back);
			bp.insert(front);
			expect(bp.retrieve(back)).toContain(front);
			expect(bp.retrieve(front)).toContain(back);
		});

		it("finds an object far out, and does not name it near the middle", () => {
			const bp = new Broadphase(stubWorld());
			const far = makeItem({ x: 1e6, y: -1e6, w: 40, h: 40 });
			const home = makeItem({ x: 0, y: 0 });
			bp.insert(far);
			bp.insert(home);
			expect(bp.retrieve(makeItem({ x: 1e6 + 10, y: -1e6 + 10 }))).toEqual([
				far,
			]);
			expect(bp.retrieve(home)).toEqual([home]);
		});

		it("answers in an array of its own, the same each time, cut to the answer", () => {
			const bp = new Broadphase(stubWorld());
			const crowd = [];
			for (let i = 0; i < 12; i++) {
				const r = makeItem({ x: 10 + i * 4, y: 10 + i * 3, w: 8, h: 8 });
				bp.insert(r);
				crowd.push(r);
			}
			const alone = makeItem({ x: 700, y: 500, w: 8, h: 8 });
			bp.insert(alone);

			// the same query into an array of its own is what to expect
			const expectMany = bp.retrieve(crowd[0], undefined, []);
			const expectFew = bp.retrieve(alone, undefined, []);
			expect(expectMany.length).toBeGreaterThan(expectFew.length);
			expect(expectFew).toEqual([alone]);

			const first = bp.retrieve(crowd[0]);
			const many = [...first];
			const second = bp.retrieve(alone);
			// the same array, written over
			expect(second).toBe(first);
			expect(many).toEqual(expectMany);
			// cut to size: nothing of the longer answer is left past the end
			expect([...second]).toEqual(expectFew);
		});

		it("adds to an array it is given, after what is already there", () => {
			const bp = new Broadphase(stubWorld());
			const r1 = makeItem({ x: 10, y: 10, w: 20, h: 20 });
			bp.insert(r1);
			const mine = ["first", "second"];
			const result = bp.retrieve(r1, undefined, mine);
			expect(result).toBe(mine);
			expect(result).toEqual(["first", "second", r1]);
			// and that array is not the one it keeps
			expect(bp.retrieve(r1)).not.toBe(mine);
		});

		it("sorts its own answer with the function it is given", () => {
			const bp = new Broadphase(stubWorld());
			for (let i = 0; i < 20; i++) {
				const r = makeItem({ x: 10 + i, y: 10, w: 15, h: 15 }, i);
				r.order = (i * 7) % 20;
				bp.insert(r);
			}
			const results = bp.retrieve(
				makeItem({ x: 0, y: 0, w: 60, h: 60 }),
				(a, b) => {
					return a.order - b.order;
				},
			);
			expect(results.length).toBe(20);
			expect(
				results.map((r) => {
					return r.order;
				}),
			).toEqual(
				Array.from({ length: 20 }, (_, i) => {
					return i;
				}),
			);
		});

		it("files and asks for a floating object where it is in the world", () => {
			// the viewport is 400 to the right and 300 down
			const bp = new Broadphase(stubWorld("z", 400, 300));
			const topLeft = makeItem({ x: 150, y: 100, w: 20, h: 20 });
			const bottomRight = makeItem({ x: 550, y: 400, w: 20, h: 20 });
			bp.insert(topLeft);
			bp.insert(bottomRight);
			// on screen in the top left corner; in the world, in the bottom right
			const hud = makeItem({ x: 150, y: 100, w: 20, h: 20 });
			hud.isFloating = true;
			const named = bp.retrieve(hud);
			expect(named).toContain(bottomRight);
			expect(named).not.toContain(topLeft);
			// and a floating object is filed there too
			bp.insert(hud);
			expect(bp.retrieve(bottomRight)).toContain(hud);
			expect(bp.retrieve(topLeft)).not.toContain(hud);
		});

		it("names an object whose box only touches the asking one", () => {
			const bp = new Broadphase(stubWorld());
			const item = makeItem({ x: 0, y: 0, w: 10, h: 10 });
			bp.insert(item);
			const beside = makeItem({ x: 10, y: 0, w: 10, h: 10 });
			expect(bp.retrieve(beside, undefined, [])).toContain(item);
		});

		it("asked with an array of its caller's, leaves its own as it was", () => {
			const bp = new Broadphase(stubWorld());
			const items = scatter(50, 9);
			for (const item of items) {
				bp.insert(item);
			}
			bp.retrieve(items[0]);
			const before = [...bp._retrieveScratch];
			const mine = [];
			bp.retrieve(items[1], undefined, mine);
			expect(mine.length).toBeGreaterThan(0);
			expect([...bp._retrieveScratch]).toEqual(before);
		});

		it("files an object without a body by its bounds, wherever its anchor puts them", () => {
			// anchored at its centre: its bounds are 80..120, not 100..140
			const bp = new Broadphase(stubWorld());
			const r = new Renderable(100, 100, 40, 40);
			r.anchorPoint.set(0.5, 0.5);
			r.isKinematic = false;
			// (its position is not where its bounds are)
			expect(r.left).toBe(100);
			expect(r.getBounds().left).toBe(80);
			bp.insert(r);
			const inside = makeItem({ x: 82, y: 82, w: 4, h: 4 });
			const pastIt = makeItem({ x: 130, y: 130, w: 4, h: 4 });
			expect(bp.retrieve(inside, undefined, [])).toContain(r);
			expect(bp.retrieve(pastIt, undefined, [])).not.toContain(r);
		});

		it("the detector's count names the same objects, in the same order", () => {
			const bp = new Broadphase(stubWorld());
			const items = scatter(200, 31);
			for (const item of items) {
				bp.insert(item);
			}
			for (const asking of items) {
				const count = candidatesOf(bp, asking);
				const counted = bp._retrieveScratch.slice(0, count);
				expect(counted).toEqual([...bp.retrieve(asking)]);
			}
		});

		it("the detector's array is not cut to size", () => {
			const bp = new Broadphase(stubWorld());
			const items = scatter(200, 4);
			for (const item of items) {
				bp.insert(item);
			}
			const all = makeItem({ x: -2500, y: -2500, w: 5000, h: 5000 });
			const many = candidatesOf(bp, all);
			const scratch = bp._retrieveScratch;
			const few = candidatesOf(bp, items[0]);
			expect(few).toBeLessThan(many);
			// the same array, still as long as its longest answer
			expect(bp._retrieveScratch).toBe(scratch);
			expect(scratch.length).toBe(many);
			// asking through `retrieve` gets an array of the right length
			expect(bp.retrieve(items[0]).length).toBe(few);
		});

		it("a box that is not a number is offered everything", () => {
			const bp = new Broadphase(stubWorld());
			const items = scatter(60, 5);
			for (const item of items) {
				bp.insert(item);
			}
			const named = bp.retrieve(makeItem({ x: Number.NaN, y: Number.NaN }));
			expect(named.length).toBe(items.length);
		});

		it("holds an object whose bounds cannot be read, and names it to every search", () => {
			// a renderable destroyed and left in its container is one
			const bp = new Broadphase(stubWorld());
			const broken = {
				getBounds() {
					throw new Error("no bounds to read");
				},
				isKinematic: false,
			};
			const other = makeItem({ x: 500, y: 500 });
			expect(() => {
				bp.insertContainer({
					getChildren: () => {
						return [broken, other];
					},
				});
			}).not.toThrow();
			expect(bp.retrieve(makeItem({ x: 10, y: 10 }), undefined, [])).toContain(
				broken,
			);
			expect(bp.retrieve(other, undefined, [])).toContain(other);
		});

		it("says so in the console, once, when an object's bounds cannot be read", () => {
			resetWarnOnce();
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			try {
				const bp = new Broadphase(stubWorld());
				const broken = {
					getBounds() {
						throw new Error("no bounds to read");
					},
					isKinematic: false,
				};
				bp.insert(broken);
				bp.insert(broken);
				expect(warn).toHaveBeenCalledTimes(1);
				expect(String(warn.mock.calls[0][0])).toMatch(
					/bounds that cannot be read/,
				);
			} finally {
				warn.mockRestore();
			}
		});

		it("an object with a box that is not finite is named to everything, once", () => {
			const bp = new Broadphase(stubWorld());
			const items = scatter(40, 6);
			for (const item of items) {
				bp.insert(item);
			}
			const layer = makeItem({ x: 0, y: 0, w: Infinity, h: Infinity });
			const lost = makeItem({ x: Number.NaN, y: 0 });
			bp.insert(layer);
			bp.insert(lost);
			for (const asking of [items[0], items[1], makeItem({ x: 5e5, y: 5e5 })]) {
				const named = bp.retrieve(asking);
				expect(
					named.filter((r) => {
						return r === layer;
					}).length,
				).toBe(1);
				expect(
					named.filter((r) => {
						return r === lost;
					}).length,
				).toBe(1);
			}
			// once its box is a number again, it is filed where it is, once
			lost.pos.x = 1e5;
			bp.insert(lost);
			const there = bp.retrieve(makeItem({ x: 1e5, y: 0 }));
			expect(
				there.filter((r) => {
					return r === lost;
				}).length,
			).toBe(1);
			expect(bp.retrieve(items[0])).not.toContain(lost);
			// and the other way round: a filed object whose box is lost is
			// named everywhere, and only once where it was filed
			const goes = items[2];
			const filedAt = makeItem({
				x: goes.pos.x,
				y: goes.pos.y,
				w: goes.w,
				h: goes.h,
			});
			goes.pos.x = Number.NaN;
			bp.insert(goes);
			goes.pos.x = 1e5;
			for (const asking of [filedAt, makeItem({ x: -1e5, y: -1e5 })]) {
				expect(
					bp.retrieve(asking).filter((r) => {
						return r === goes;
					}).length,
				).toBe(1);
			}
			expect(bp.remove(layer)).toBe(true);
			expect(bp.retrieve(items[0])).not.toContain(layer);
		});
	});

	describe("filing", () => {
		it("an object filed again is moved: found where it went, not where it was, once", () => {
			const bp = new Broadphase(stubWorld());
			const items = scatter(200, 10);
			for (const item of items) {
				bp.insert(item);
			}
			const next = random(11);
			for (let round = 0; round < 3; round++) {
				for (const item of items) {
					// small steps and big jumps
					const jump = next() < 0.2 ? 1500 : 6;
					item.pos.x += (next() * 2 - 1) * jump;
					item.pos.y += (next() * 2 - 1) * jump;
					bp.insert(item);
				}
				for (const asking of items) {
					const named = bp.retrieve(asking);
					expect(named.length).toBe(new Set(named).size);
					for (const other of items) {
						if (overlaps2d(asking, other)) {
							expect(named).toContain(other);
						}
					}
				}
			}
			// A fast move leaves its box as wide as the move, for that step;
			// once it is at rest, it is found where it went and no longer
			// where it was
			const one = items[0];
			const was = makeItem({ x: one.pos.x, y: one.pos.y, w: one.w, h: one.h });
			one.pos.x += 3000;
			bp.insert(one);
			expect(bp.retrieve(one)).toContain(one);
			bp.insert(one);
			expect(bp.retrieve(was)).not.toContain(one);
			expect(bp.retrieve(one)).toContain(one);
		});

		it("takes an object out: true when it was in, false after", () => {
			const bp = new Broadphase(stubWorld());
			const a = makeItem({ x: 100, y: 100 });
			const b = makeItem({ x: 104, y: 104 });
			bp.insert(a);
			bp.insert(b);
			expect(bp.remove(a)).toBe(true);
			expect(bp.remove(a)).toBe(false);
			expect(bp.remove(a)).toBe(false);
			expect(bp.retrieve(b)).toEqual([b]);
			// never filed, or not even an object with bounds
			expect(bp.remove(makeItem({ x: 0, y: 0 }))).toBe(false);
			expect(bp.remove({ x: 0, y: 0 })).toBe(false);
			// and filed again, it is there once
			bp.insert(a);
			expect(
				bp.retrieve(b).filter((r) => {
					return r === a;
				}).length,
			).toBe(1);
		});

		it("takes out an object that moved since it was filed", () => {
			const bp = new Broadphase(stubWorld());
			const movable = makeItem({ x: 50, y: 50 });
			bp.insert(movable);
			bp.insert(makeItem({ x: 60, y: 60 }));
			bp.insert(makeItem({ x: 70, y: 70 }));
			movable.pos.x = 600;
			movable.pos.y = 500;
			expect(bp.remove(movable)).toBe(true);
			movable.pos.x = 50;
			movable.pos.y = 50;
			expect(bp.retrieve(movable)).not.toContain(movable);
		});

		it("is empty again after many objects come and go", () => {
			const bp = new Broadphase(stubWorld());
			const a = makeItem({ x: 50, y: 50 });
			const b = makeItem({ x: 550, y: 50 });
			const c = makeItem({ x: 50, y: 450 });
			for (let i = 0; i < 50; i++) {
				bp.insert(a);
				bp.insert(b);
				bp.insert(c);
				expect(bp.remove(a)).toBe(true);
				expect(bp.remove(b)).toBe(true);
				expect(bp.remove(c)).toBe(true);
			}
			expect(bp.tree.root).toBe(-1);
		});

		it("files the objects under a container that are not kinematic, all the way down", () => {
			const bp = new Broadphase(stubWorld());
			const outer = new Container(0, 0, 800, 600);
			outer.name = "outer";
			const inner = new Container(0, 0, 400, 300);
			inner.name = "inner";
			const r1 = renderable(10, 10, 20, 20);
			const r2 = renderable(500, 400, 20, 20);
			const kinematic = renderable(100, 100, 20, 20);
			kinematic.isKinematic = true;
			inner.addChild(r1);
			outer.addChild(inner);
			outer.addChild(r2);
			outer.addChild(kinematic);

			bp.insertContainer(outer);

			expect(bp.retrieve(r1)).toContain(r1);
			expect(bp.retrieve(r2)).toContain(r2);
			// the containers under it are filed too
			expect(bp.retrieve(inner)).toContain(inner);
			const everything = bp.retrieve(
				makeItem({ x: -10, y: -10, w: 900, h: 700 }),
			);
			expect(everything).not.toContain(kinematic);
			// but not the container it was asked to file
			expect(everything).not.toContain(outer);
		});

		it("does not file a container named rootContainer, but what is under it", () => {
			const bp = new Broadphase(stubWorld());
			const outer = new Container(0, 0, 800, 600);
			const root = new Container(0, 0, 800, 600);
			root.name = "rootContainer";
			const r1 = renderable(10, 10, 20, 20);
			root.addChild(r1);
			outer.addChild(root);
			bp.insertContainer(outer);
			const everything = bp.retrieve(
				makeItem({ x: -10, y: -10, w: 900, h: 700 }),
			);
			expect(everything).toContain(r1);
			expect(everything).not.toContain(root);
		});

		it("takes out everything under a container, one that became kinematic too", () => {
			const bp = new Broadphase(stubWorld());
			const outer = new Container(0, 0, 800, 600);
			outer.name = "outer";
			const inner = new Container(0, 0, 800, 600);
			inner.name = "inner";
			const leaf1 = renderable(10, 10, 20, 20);
			const leaf2 = renderable(500, 400, 20, 20);
			const turned = renderable(100, 100, 20, 20);
			inner.addChild(leaf1);
			inner.addChild(leaf2);
			outer.addChild(inner);
			outer.addChild(turned);
			const neighbour = renderable(12, 12, 20, 20);

			bp.insertContainer(outer);
			bp.insert(neighbour);
			expect(bp.retrieve(turned)).toContain(turned);
			turned.isKinematic = true;

			bp.removeContainer(outer);
			const everything = bp.retrieve(
				makeItem({ x: -10, y: -10, w: 900, h: 700 }),
			);
			expect(everything).toEqual([neighbour]);
		});

		it("forgets everything on clear, and files again afterwards", () => {
			const bp = new Broadphase(stubWorld());
			const r1 = makeItem({ x: 10, y: 10, w: 20, h: 20 });
			const layer = makeItem({ x: 0, y: 0, w: Infinity, h: 10 });
			bp.insert(r1);
			bp.insert(layer);
			bp.retrieve(r1);
			bp.clear();
			expect(bp.retrieve(r1)).toEqual([]);
			expect(bp.remove(r1)).toBe(false);
			// filed again, as anew
			const r2 = makeItem({ x: 50, y: 50, w: 20, h: 20 });
			bp.insert(r2);
			bp.insert(r1);
			expect(bp.retrieve(r2)).toEqual([r2]);
			expect(bp.retrieve(r1)).toEqual([r1]);
		});

		it("keeps none of the objects it named once cleared", () => {
			// what its own array last named would otherwise be kept alive
			const bp = new Broadphase(stubWorld());
			for (let i = 0; i < 10; i++) {
				bp.insert(makeItem({ x: i * 5, y: 0 }));
			}
			candidatesOf(bp, makeItem({ x: -10, y: -10, w: 100, h: 100 }));
			const scratch = bp._retrieveScratch;
			expect(scratch.length).toBe(10);
			bp.clear();
			expect(
				scratch.every((item) => {
					return item === undefined;
				}),
			).toBe(true);
		});
	});

	describe("kept up to date with a world", () => {
		const world = () => {
			const w = new World(0, 0, 800, 600);
			w.gravity.set(0, 0);
			return w;
		};
		const everything = (w) => {
			return w.broadphase.retrieve(
				makeItem({ x: -1e5, y: -1e5, w: 2e5, h: 2e5 }),
				undefined,
				[],
			);
		};

		it("files what came in, moves what moved, and takes out what went", () => {
			const w = world();
			const a = renderable(10, 10, 20, 20);
			const b = renderable(400, 300, 20, 20);
			w.addChild(a);
			w.addChild(b);
			w.broadphase.update(w);
			expect(everything(w)).toEqual(expect.arrayContaining([a, b]));

			// moved: found where it went; and once at rest (the box of a fast
			// move is as wide as the move, for that step), not where it was
			const was = makeItem({ x: 10, y: 10, w: 20, h: 20 });
			a.pos.set(700, 500, a.pos.z);
			w.broadphase.update(w);
			expect(w.broadphase.retrieve(a, undefined, [])).toContain(a);
			w.broadphase.update(w);
			expect(w.broadphase.retrieve(was, undefined, [])).not.toContain(a);
			expect(w.broadphase.retrieve(a, undefined, [])).toContain(a);

			// gone without telling it: taken out of the list directly
			w.getChildren().splice(w.getChildren().indexOf(b), 1);
			w.broadphase.update(w);
			expect(everything(w)).not.toContain(b);
			expect(everything(w)).toContain(a);

			// kinematic now: taken out at the next update
			a.isKinematic = true;
			w.broadphase.update(w);
			expect(everything(w)).not.toContain(a);
		});

		it("files again an object that went and came back, once, where it is", () => {
			const w = world();
			const a = renderable(10, 10, 20, 20);
			const b = renderable(400, 300, 20, 20);
			w.addChild(a);
			w.addChild(b);
			w.broadphase.update(w);
			// a goes, without telling it, and is taken out at the next update
			w.getChildren().splice(w.getChildren().indexOf(a), 1);
			w.broadphase.update(w);
			// another comes in meanwhile, and may be filed where a was
			const c = renderable(600, 100, 20, 20);
			w.addChild(c);
			w.broadphase.update(w);
			// and a comes back, somewhere else
			a.pos.set(200, 500, a.pos.z);
			w.getChildren().push(a);
			w.broadphase.update(w);
			for (const r of [a, b, c]) {
				const named = w.broadphase.retrieve(r, undefined, []);
				expect(named).toEqual([r]);
			}
			expect(everything(w).length).toBe(3);
		});

		it("takes out an object with a box that is not finite once it has gone", () => {
			const w = world();
			// (as large as a layer that covers everything)
			const layer = renderable(0, 0, Infinity, Infinity);
			const other = renderable(300, 300, 20, 20);
			w.addChild(layer);
			w.addChild(other);
			w.broadphase.update(w);
			expect(w.broadphase.retrieve(other, undefined, [])).toContain(layer);
			w.getChildren().splice(w.getChildren().indexOf(layer), 1);
			w.broadphase.update(w);
			expect(w.broadphase.retrieve(other, undefined, [])).not.toContain(layer);
		});

		it("keeps every object of a world larger than it first made room for, step after step", () => {
			const w = world();
			const next = random(3);
			const items = [];
			for (let i = 0; i < 300; i++) {
				const r = renderable(next() * 780, next() * 580, 10, 10);
				w.addChild(r);
				items.push(r);
			}
			for (let step = 0; step < 4; step++) {
				for (const r of items) {
					r.pos.x += next() * 4 - 2;
				}
				w.broadphase.update(w);
				const all = everything(w);
				expect(all.length).toBe(items.length);
				for (const r of items) {
					expect(w.broadphase.retrieve(r, undefined, [])).toContain(r);
				}
			}
		});

		it("is updated by the world's own step, and a removed child is let go at once", () => {
			const w = world();
			const a = renderable(10, 10, 20, 20);
			const b = renderable(15, 15, 20, 20);
			a.bodyDef = { type: "dynamic", shapes: [new Rect(0, 0, 20, 20)] };
			w.addChild(a);
			w.addChild(b);
			w.update(16);
			expect(w.broadphase.retrieve(a, undefined, [])).toContain(b);
			w.removeChildNow(b);
			expect(w.broadphase.retrieve(a, undefined, [])).not.toContain(b);
		});

		it("files a body by the box its shapes reach, beyond its renderable", () => {
			// a level is often a renderable of no size carrying a body that
			// spreads far from it: met where the body is, not at its corner
			const w = world();
			const level = renderable(100, 100, 0, 0);
			level.bodyDef = { type: "static", shapes: [new Rect(0, 0, 400, 50)] };
			w.addChild(level);
			w.broadphase.update(w);
			const onIt = makeItem({ x: 380, y: 120, w: 5, h: 5 });
			const beside = makeItem({ x: 380, y: 300, w: 5, h: 5 });
			expect(w.broadphase.retrieve(onIt, undefined, [])).toContain(level);
			expect(w.broadphase.retrieve(beside, undefined, [])).not.toContain(level);
			// and the detector, asking with a box, finds it there too, and not
			// with a box beside it in x, or in y
			const named = (x, y) => {
				const n = w.broadphase._candidatesIn(x, y, x + 5, y + 5);
				return w.broadphase._retrieveScratch.slice(0, n);
			};
			expect(named(380, 120)).toContain(level);
			expect(named(600, 120)).not.toContain(level);
			expect(named(380, 300)).not.toContain(level);
		});

		it("files a moving body as far as its velocity takes it in the step", () => {
			// it moves in the step before it is measured against the others
			const w = world();
			const a = renderable(100, 100, 20, 20);
			a.bodyDef = { type: "dynamic", shapes: [new Rect(0, 0, 20, 20)] };
			w.addChild(a);
			a.body.vel.set(60, -40);
			w.broadphase.update(w);
			// where it will be: 160..180 across, 60..80 down
			const ahead = makeItem({ x: 170, y: 65, w: 5, h: 5 });
			expect(w.broadphase.retrieve(ahead, undefined, [])).toContain(a);
			// and not the other way
			const behind = makeItem({ x: 30, y: 135, w: 5, h: 5 });
			expect(w.broadphase.retrieve(behind, undefined, [])).not.toContain(a);
		});

		it("lets go of what it last named when it is cleared", () => {
			const w = world();
			const a = renderable(10, 10, 20, 20);
			w.addChild(a);
			w.broadphase.update(w);
			expect(w.broadphase.retrieve(a)).toContain(a);
			w.broadphase.clear();
			expect(w.broadphase._retrieveScratch).toEqual([]);
		});

		it("lets go at the next update of what the detector's searches last named", () => {
			const w = world();
			const a = renderable(10, 10, 20, 20);
			const b = renderable(15, 15, 20, 20);
			for (const r of [a, b]) {
				r.alwaysUpdate = true;
				r.bodyDef = { type: "dynamic", shapes: [new Rect(0, 0, 20, 20)] };
				w.addChild(r);
			}
			w.update(16);
			expect(w.broadphase._retrieveScratch).toContain(b);
			w.removeChildNow(b);
			w.update(16);
			expect(w.broadphase._retrieveScratch).not.toContain(b);
		});

		it("names floating bodies to each other with the camera moved, as with it at the origin", () => {
			// filed where they are in the world, and asked from there too
			const w = app.world;
			const viewport = app.viewport;
			const x = viewport.pos.x;
			const y = viewport.pos.y;
			const make = (px, py) => {
				const r = renderable(px, py, 32, 32);
				r.floating = true;
				r.alwaysUpdate = true;
				r.bodyDef = {
					type: "dynamic",
					shapes: [new Rect(0, 0, 32, 32)],
					gravityScale: 0,
				};
				w.addChild(r);
				return r;
			};
			const a = make(100, 100);
			const b = make(110, 110);
			let met = 0;
			a.onCollisionStart = () => {
				met++;
			};
			try {
				viewport.pos.set(2000, 1500);
				for (let i = 0; i < 3; i++) {
					w.update(16);
				}
				expect(met).toBeGreaterThan(0);
			} finally {
				viewport.pos.set(x, y);
				w.removeChildNow(a);
				w.removeChildNow(b);
			}
		});

		it("collision.maxDepth and maxChildren change nothing it answers", () => {
			const depth = collision.maxDepth;
			const children = collision.maxChildren;
			const answers = () => {
				const w = world();
				const next = random(8);
				const items = [];
				for (let i = 0; i < 100; i++) {
					const r = renderable(next() * 780, next() * 580, 30, 30);
					w.addChild(r);
					items.push(r);
				}
				w.broadphase.update(w);
				return items.map((r) => {
					return w.broadphase.retrieve(r, undefined, []).length;
				});
			};
			try {
				const before = answers();
				collision.maxDepth = 12;
				collision.maxChildren = 1;
				expect(answers()).toEqual(before);
			} finally {
				collision.maxDepth = depth;
				collision.maxChildren = children;
			}
		});
	});

	describe("2D or drawn in depth", () => {
		it("files an object at its own z in 2D, and over the depth it reaches when drawn in depth", () => {
			const flat = new Broadphase(stubWorld("z"));
			const deep = new Broadphase(stubWorld("depth"));
			// 10 x 10 at z 5: in depth, the ball round it reaches 7.07 either way
			const item = makeItem({ x: 0, y: 0, z: 5 });
			flat.insert(item);
			deep.insert(item);
			const beyond = new AABB3d();
			beyond.setMinMax(0, 0, 10, 10, 10, 100);
			expect(flat.queryAABB(beyond, [])).toEqual([]);
			expect(deep.queryAABB(beyond, [])).toEqual([item]);
			const at = new AABB3d();
			at.setMinMax(0, 0, 4.5, 10, 10, 5.5);
			expect(flat.queryAABB(at, [])).toEqual([item]);
			// a 2D object is at its pos.z, not 0
			const zero = new AABB3d();
			zero.setMinMax(0, 0, -2, 10, 10, 2);
			expect(flat.queryAABB(zero, [])).toEqual([]);
		});

		it("files everything again when the world turns from 2D to depth, and back", () => {
			const w = new World(0, 0, 800, 600);
			const bp = w.broadphase;
			const bodies = w.bodies;
			const item = renderable(100, 100, 10, 10);
			w.addChild(item, 5);
			const beyond = new AABB3d();
			beyond.setMinMax(100, 100, 10, 110, 110, 100);
			for (let i = 0; i < 3; i++) {
				w.broadphase.update(w);
				expect(w.broadphase.queryAABB(beyond, [])).toEqual([]);
				// the same side again changes nothing
				w.sortOn = "y";
				expect(w.broadphase.retrieve(item, undefined, [])).toEqual([item]);
				w.sortOn = "depth";
				// emptied: filed again at the next update, over its depth
				expect(w.broadphase.retrieve(item, undefined, [])).toEqual([]);
				w.broadphase.update(w);
				expect(w.broadphase.queryAABB(beyond, [])).toEqual([item]);
				w.sortOn = "depth";
				expect(w.broadphase.queryAABB(beyond, [])).toEqual([item]);
				w.sortOn = "z";
				expect(w.broadphase.retrieve(item, undefined, [])).toEqual([]);
			}
			// the same broadphase throughout, and the bodies kept
			expect(w.broadphase).toBe(bp);
			expect(w.bodies).toBe(bodies);
			expect(() => {
				w.sortOn = "wat";
			}).toThrow();
			expect(Camera3d.defaultSortOn).toBe("depth");
			expect(Camera2d.defaultSortOn).toBe("z");
		});
	});

	describe("the searches in depth", () => {
		// 400 objects all over a world from -2000 to 2000 on every axis, some
		// with a body that reaches further along depth than their bounds
		const populate = (seed, zPick) => {
			const bp = new Broadphase(stubWorld("depth"));
			const next = random(seed);
			const items = [];
			for (let i = 0; i < 400; i++) {
				const item = makeItem(
					{
						x: Math.round((next() - 0.5) * 4000),
						y: Math.round((next() - 0.5) * 4000),
						z: zPick(next, i),
						w: 5 + Math.round(next() * 60),
						h: 5 + Math.round(next() * 60),
						reach: next() < 0.2 ? 50 + next() * 300 : undefined,
					},
					i,
				);
				items.push(item);
				bp.insert(item);
			}
			return { bp, items, next };
		};
		/** an object's box: its bounds, over the depth it reaches */
		const boxOf = (item) => {
			const b = item.getBounds();
			let reach = Math.hypot(b.width, b.height) / 2;
			const own = item.body?._depthReach();
			if (own !== undefined && own !== Infinity && own > reach) {
				reach = own;
			}
			return [
				b.left,
				b.top,
				item.pos.z - reach,
				b.left + b.width,
				b.top + b.height,
				item.pos.z + reach,
			];
		};
		const anywhere = (next) => {
			return Math.round((next() - 0.5) * 4000);
		};

		it("queryAABB names every object whose box meets it, and not most of the others", () => {
			const { bp, items, next } = populate(12345, anywhere);
			let named = 0;
			for (let q = 0; q < 100; q++) {
				const qx = (next() - 0.5) * 4000;
				const qy = (next() - 0.5) * 4000;
				const qz = (next() - 0.5) * 4000;
				const box = new AABB3d();
				box.setMinMax(qx, qy, qz, qx + 500, qy + 500, qz + 500);
				const got = new Set(bp.queryAABB(box, []));
				named += got.size;
				for (const item of items) {
					const b = boxOf(item);
					if (
						b[0] <= box.max.x &&
						b[3] >= box.min.x &&
						b[1] <= box.max.y &&
						b[4] >= box.min.y &&
						b[2] <= box.max.z &&
						b[5] >= box.min.z
					) {
						expect(got.has(item), `query #${q}: object ${item.id}`).toBe(true);
					}
				}
			}
			expect(named / 100).toBeLessThan(items.length / 10);
		});

		it("querySphere with no radius names what is at its centre, and nothing else", () => {
			const bp = new Broadphase(stubWorld("depth"));
			const item = makeItem({ x: 100, y: 100, z: 0, w: 20, h: 20 });
			bp.insert(item);
			expect(bp.querySphere(110, 110, 0, 0, [])).toContain(item);
			expect(bp.querySphere(300, 300, 0, 0, [])).not.toContain(item);
			expect(bp.querySphere(new Sphere(110, 110, 0, 0), [])).toContain(item);
		});

		it("querySphere names every object whose box the sphere reaches, either way it is asked", () => {
			const { bp, items, next } = populate(555, anywhere);
			let named = 0;
			for (let q = 0; q < 100; q++) {
				const cx = (next() - 0.5) * 4000;
				const cy = (next() - 0.5) * 4000;
				const cz = (next() - 0.5) * 4000;
				const r = 200 + next() * 600;
				const loose = bp.querySphere(cx, cy, cz, r, []);
				const packaged = bp.querySphere(new Sphere(cx, cy, cz, r), []);
				expect(packaged).toEqual(loose);
				const got = new Set(loose);
				named += got.size;
				for (const item of items) {
					const b = boxOf(item);
					const dx = Math.max(b[0] - cx, 0, cx - b[3]);
					const dy = Math.max(b[1] - cy, 0, cy - b[4]);
					const dz = Math.max(b[2] - cz, 0, cz - b[5]);
					if (dx * dx + dy * dy + dz * dz <= r * r) {
						expect(got.has(item), `sphere #${q}: object ${item.id}`).toBe(true);
					}
				}
			}
			expect(named / 100).toBeLessThan(items.length / 5);
		});

		it("queryFrustum names every object not wholly outside it", () => {
			const { bp, items } = populate(77, anywhere);
			// the box from 0 to 1500 on every axis, as six planes
			const boxFrustum = [
				{ nx: 1, ny: 0, nz: 0, d: 0 },
				{ nx: -1, ny: 0, nz: 0, d: 1500 },
				{ nx: 0, ny: 1, nz: 0, d: 0 },
				{ nx: 0, ny: -1, nz: 0, d: 1500 },
				{ nx: 0, ny: 0, nz: 1, d: 0 },
				{ nx: 0, ny: 0, nz: -1, d: 1500 },
			];
			const got = new Set(bp.queryFrustum(boxFrustum, []));
			let inside = 0;
			for (const item of items) {
				const b = boxOf(item);
				const out =
					b[3] < 0 ||
					b[0] > 1500 ||
					b[4] < 0 ||
					b[1] > 1500 ||
					b[5] < 0 ||
					b[2] > 1500;
				if (!out) {
					inside++;
					expect(got.has(item), `object ${item.id}`).toBe(true);
				}
			}
			expect(inside).toBeGreaterThan(5);
			expect(got.size).toBeLessThan(items.length / 3);
			// no plane at all: everything
			expect(bp.queryFrustum([], []).length).toBe(items.length);
		});

		it("queryRay names every object whose box the segment crosses, and not most of the others", () => {
			const { bp, items, next } = populate(4242, anywhere);
			const crosses = (b, f, d, tMax) => {
				let t0 = 0;
				let t1 = tMax;
				for (let k = 0; k < 3; k++) {
					if (d[k] === 0) {
						if (f[k] < b[k] || f[k] > b[k + 3]) {
							return false;
						}
						continue;
					}
					let ta = (b[k] - f[k]) / d[k];
					let tb = (b[k + 3] - f[k]) / d[k];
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
			};
			let named = 0;
			for (let q = 0; q < 150; q++) {
				const f = [anywhere(next), anywhere(next), anywhere(next)];
				const d = [anywhere(next), anywhere(next), anywhere(next)];
				// along an axis, now and then
				if (q % 3 === 0) {
					d[q % 2] = 0;
				}
				const tMax = q % 4 === 0 ? 0.5 : 1;
				const got = new Set(bp.queryRay(...f, ...d, tMax, []));
				named += got.size;
				for (const item of items) {
					if (crosses(boxOf(item), f, d, tMax)) {
						expect(got.has(item), `ray #${q}: object ${item.id}`).toBe(true);
					}
				}
			}
			expect(named / 150).toBeLessThan(items.length / 5);
		});

		it("names objects that share one z plane to each other, in x and y", () => {
			// the 2.5D pattern: gameplay on one plane, 2D collision decides
			const { bp, items } = populate(4243, () => {
				return 0;
			});
			for (const probe of items) {
				const got = new Set(bp.retrieve(probe, undefined, []));
				for (const other of items) {
					if (overlaps2d(probe, other)) {
						expect(got.has(other)).toBe(true);
					}
				}
			}
		});

		it("names no object twice", () => {
			const { bp, items } = populate(8080, anywhere);
			const box = new AABB3d();
			box.setMinMax(-1000, -1000, -1000, 1000, 1000, 1000);
			for (const got of [
				bp.queryAABB(box, []),
				bp.querySphere(0, 0, 0, 1500, []),
				// through the middle of the first object, along x
				bp.queryRay(
					-2500,
					items[0].pos.y + 2,
					items[0].pos.z,
					5000,
					0,
					0,
					1,
					[],
				),
				bp.queryFrustum([], []),
				bp.retrieve(
					makeItem({ x: -1000, y: -1000, w: 2000, h: 2000 }),
					undefined,
					[],
				),
			]) {
				expect(got.length).toBeGreaterThan(0);
				expect(got.length).toBe(new Set(got).size);
			}
		});

		it("adds to an array it is given, or answers in its own, cut to the answer", () => {
			const bp = new Broadphase(stubWorld("depth"));
			const a = makeItem({ x: 0, y: 0, z: 0 });
			const b = makeItem({ x: 1000, y: 1000, z: 1000 });
			bp.insert(a);
			bp.insert(b);
			const all = new AABB3d();
			all.setMinMax(-100, -100, -100, 1100, 1100, 1100);
			const near = new AABB3d();
			near.setMinMax(-5, -5, -5, 5, 5, 5);
			for (const ask of [
				(out) => {
					return bp.queryAABB(near, out);
				},
				(out) => {
					return bp.querySphere(0, 0, 0, 5, out);
				},
				(out) => {
					return bp.querySphere(new Sphere(0, 0, 0, 5), out);
				},
				(out) => {
					return bp.queryRay(-20, 5, 0, 40, 0, 0, 1, out);
				},
				(out) => {
					return bp.queryFrustum([{ nx: -1, ny: 0, nz: 0, d: 100 }], out);
				},
			]) {
				const mine = ["first"];
				expect(ask(mine)).toBe(mine);
				expect(mine).toEqual(["first", a]);
				// its own array, cut to a shorter answer than the last
				const many = bp.queryAABB(all);
				expect(many.length).toBe(2);
				const few = ask();
				expect(few).toBe(many);
				expect([...few]).toEqual([a]);
			}
		});

		it("an object with a box that is not finite is named by every search", () => {
			const bp = new Broadphase(stubWorld("depth"));
			const layer = makeItem({ x: 0, y: 0, w: Infinity, h: Infinity });
			const here = makeItem({ x: 0, y: 0 });
			bp.insert(layer);
			bp.insert(here);
			const far = new AABB3d();
			far.setMinMax(5e5, 5e5, 5e5, 5e5 + 1, 5e5 + 1, 5e5 + 1);
			expect(bp.queryAABB(far, [])).toEqual([layer]);
			expect(bp.querySphere(5e5, 5e5, 5e5, 1, [])).toEqual([layer]);
			expect(bp.queryRay(5e5, 5e5, 5e5, 1, 0, 0, 1, [])).toEqual([layer]);
			expect(bp.queryFrustum([{ nx: 1, ny: 0, nz: 0, d: -5e5 }], [])).toEqual([
				layer,
			]);
		});

		it("a ray is offered an object as far along depth as its body reaches, and no further", () => {
			const bp = new Broadphase(stubWorld("depth"));
			// 8 x 8 at z 0: the ball round it reaches 5.66; its body 150
			const reaching = makeItem({
				x: 100,
				y: 100,
				z: 0,
				w: 8,
				h: 8,
				reach: 150,
			});
			// a body that says nothing of its end along depth (a flat one)
			const flat = makeItem({
				x: 200,
				y: 100,
				z: 0,
				w: 8,
				h: 8,
				reach: Infinity,
			});
			// and no body at all
			const plain = makeItem({ x: 300, y: 100, z: 0, w: 6, h: 8 });
			bp.insert(reaching);
			bp.insert(flat);
			bp.insert(plain);
			const down = (x, z) => {
				return new Set(bp.queryRay(x, -10, z, 0, 620, 0, 1, []));
			};
			expect(down(104, 140).has(reaching)).toBe(true);
			expect(down(104, 400).has(reaching)).toBe(false);
			// the ball round its bounds
			expect(down(204, 5).has(flat)).toBe(true);
			expect(down(204, 40).has(flat)).toBe(false);
			// 5: half the diagonal of 6 x 8
			expect(down(303, 4.9).has(plain)).toBe(true);
			expect(down(303, 40).has(plain)).toBe(false);
		});
	});
});

describe("BuiltinAdapter.raycast3d", () => {
	it("returns null when sortOn is 2D", () => {
		const world = new World(0, 0, 800, 600);
		expect(world.sortOn).toBe("z");
		const hit = world.adapter.raycast3d(
			{ x: 0, y: 0, z: 0 },
			{ x: 1, y: 1, z: 1 },
		);
		expect(hit).toBeNull();
	});

	it("returns null when no candidates intersect the ray", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const hit = world.adapter.raycast3d(
			{ x: 0, y: 0, z: 0 },
			{ x: 1, y: 1, z: 1 },
		);
		expect(hit).toBeNull();
	});

	it("hits a renderable whose bounding sphere the ray crosses", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		// centred at (100, 100, 100) with bounds 40×40 → circumradius
		// √(40²+40²)/2 ≈ 28.28. `addChild(child, z)` sets pos.z atomically.
		const target = new Renderable(100, 100, 40, 40);
		target.anchorPoint.set(0.5, 0.5);
		target.isKinematic = false;
		world.addChild(target, 100);
		world.update(16);
		const hit = world.adapter.raycast3d(
			{ x: 100, y: 100, z: 0 },
			{ x: 100, y: 100, z: 200 },
		);
		expect(hit).not.toBeNull();
		expect(hit.renderable).toBe(target);
		expect(hit.fraction).toBeGreaterThan(0);
		expect(hit.fraction).toBeLessThan(1);
		expect(hit.point.z).toBeGreaterThan(0);
		expect(hit.point.z).toBeLessThan(100);
		// back toward the ray origin (−z)
		expect(hit.normal.z).toBeLessThan(0);
	});

	it("returns the nearest of multiple candidates", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const near = new Renderable(100, 100, 40, 40);
		near.anchorPoint.set(0.5, 0.5);
		near.isKinematic = false;
		const far = new Renderable(100, 100, 40, 40);
		far.anchorPoint.set(0.5, 0.5);
		far.isKinematic = false;
		world.addChild(near, 50);
		world.addChild(far, 200);
		world.update(16);
		const hit = world.adapter.raycast3d(
			{ x: 100, y: 100, z: 0 },
			{ x: 100, y: 100, z: 300 },
		);
		expect(hit).not.toBeNull();
		expect(hit.renderable).toBe(near);
	});

	it("ray starting inside a sphere returns fraction 0", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const target = new Renderable(100, 100, 200, 200);
		target.anchorPoint.set(0.5, 0.5);
		target.isKinematic = false;
		world.addChild(target, 100);
		world.update(16);
		const hit = world.adapter.raycast3d(
			{ x: 100, y: 100, z: 99 },
			{ x: 100, y: 100, z: 101 },
		);
		expect(hit).not.toBeNull();
		expect(hit.renderable).toBe(target);
		expect(hit.fraction).toBe(0);
	});

	it("ray that misses (parallel-offset) returns null", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const target = new Renderable(0, 0, 40, 40);
		target.anchorPoint.set(0.5, 0.5);
		target.isKinematic = false;
		world.addChild(target, 100);
		world.update(16);
		const hit = world.adapter.raycast3d(
			{ x: 100, y: 0, z: 0 },
			{ x: 100, y: 0, z: 200 },
		);
		expect(hit).toBeNull();
	});

	it("sphere entirely behind the ray origin returns null", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const target = new Renderable(0, 0, 40, 40);
		target.anchorPoint.set(0.5, 0.5);
		target.isKinematic = false;
		world.addChild(target, -100);
		world.update(16);
		const hit = world.adapter.raycast3d(
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: 0, z: 200 },
		);
		expect(hit).toBeNull();
	});

	it("finds a renderable far beyond ±10,000 on every axis", () => {
		// the octree's root was a fixed ±10,000 box: what lay beyond it was
		// found by a walk of its own; the tree has no root box to leave
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const target = new Renderable(50000, -40000, 40, 40);
		target.anchorPoint.set(0.5, 0.5);
		target.isKinematic = false;
		world.addChild(target, 30000);
		world.update(16);
		const hit = world.adapter.raycast3d(
			{ x: 50000, y: -40000, z: 29000 },
			{ x: 50000, y: -40000, z: 31000 },
		);
		expect(hit?.renderable).toBe(target);
	});
});

describe("BuiltinAdapter.querySphere", () => {
	it("returns empty under a 2D camera (sortOn !== 'depth')", () => {
		const world = new World(0, 0, 800, 600);
		const candidates = world.adapter.querySphere({ x: 0, y: 0, z: 0 }, 100);
		expect(candidates).toEqual([]);
	});

	it("returns renderables whose centre is within the sphere", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const inside = new Renderable(100, 100, 20, 20);
		inside.anchorPoint.set(0.5, 0.5);
		inside.isKinematic = false;
		const outside = new Renderable(500, 500, 20, 20);
		outside.anchorPoint.set(0.5, 0.5);
		outside.isKinematic = false;
		world.addChild(inside, 50);
		world.addChild(outside, 50);
		world.update(16);
		const inSphere = world.adapter.querySphere({ x: 100, y: 100, z: 50 }, 30);
		expect(inSphere).toContain(inside);
		expect(inSphere).not.toContain(outside);
	});

	it("excludes a renderable whose centre is one unit past the sphere boundary", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const near = new Renderable(100, 100, 20, 20);
		near.anchorPoint.set(0.5, 0.5);
		near.isKinematic = false;
		world.addChild(near, 100);
		world.update(16);
		// centre at (100, 100, 100); sphere at (100, 100, 50): r 49 → outside
		const justOutside = world.adapter.querySphere(
			{ x: 100, y: 100, z: 50 },
			49,
		);
		expect(justOutside).not.toContain(near);
		const justInside = world.adapter.querySphere({ x: 100, y: 100, z: 50 }, 51);
		expect(justInside).toContain(near);
	});

	it("returns a fresh array each call (no shared-scratch surprise)", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const r1 = world.adapter.querySphere({ x: 0, y: 0, z: 0 }, 100);
		const r2 = world.adapter.querySphere({ x: 0, y: 0, z: 0 }, 100);
		expect(r1).not.toBe(r2);
	});

	it("accepts a Sphere geometry object — same result as the loose form", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const inside = new Renderable(100, 100, 20, 20);
		inside.anchorPoint.set(0.5, 0.5);
		inside.isKinematic = false;
		const outside = new Renderable(500, 500, 20, 20);
		outside.anchorPoint.set(0.5, 0.5);
		outside.isKinematic = false;
		world.addChild(inside, 50);
		world.addChild(outside, 50);
		world.update(16);
		const sphere = new Sphere(100, 100, 50, 30);
		const viaSphere = world.adapter.querySphere(sphere);
		const viaFloats = world.adapter.querySphere({ x: 100, y: 100, z: 50 }, 30);
		expect(viaSphere).toContain(inside);
		expect(viaSphere).not.toContain(outside);
		expect(viaSphere.length).toEqual(viaFloats.length);
	});

	it("Sphere overload mutated mid-frame reflects new pose on next query", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const target = new Renderable(0, 0, 20, 20);
		target.anchorPoint.set(0.5, 0.5);
		target.isKinematic = false;
		world.addChild(target, 100);
		world.update(16);
		const probe = new Sphere(500, 500, 50, 10);
		expect(world.adapter.querySphere(probe)).not.toContain(target);
		probe.setShape(0, 0, 100, 30);
		expect(world.adapter.querySphere(probe)).toContain(target);
	});
});

describe("Camera3d.queryVisible", () => {
	it("returns empty in a 2D world (sortOn !== 'depth')", () => {
		const world = new World(0, 0, 800, 600);
		const cam = new Camera3d(0, 0, 800, 600);
		cam.frustum.update();
		const visible = cam.queryVisible(world);
		expect(visible).toEqual([]);
	});

	it("returns items in the frustum, and not those behind it", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const cam = new Camera3d(0, 0, 800, 600);
		cam.pos.set(0, 0, 0);
		cam._rebuildFrustumPlanes();
		const inFrustum = new Renderable(0, 0, 20, 20);
		inFrustum.anchorPoint.set(0.5, 0.5);
		inFrustum.isKinematic = false;
		world.addChild(inFrustum, 50);
		// behind the camera, which looks along +z
		const behind = new Renderable(0, 0, 20, 20);
		behind.anchorPoint.set(0.5, 0.5);
		behind.isKinematic = false;
		world.addChild(behind, -500);
		world.update(16);
		const visible = cam.queryVisible(world);
		expect(visible).toContain(inFrustum);
		expect(visible).not.toContain(behind);
	});

	it("safe under re-entrancy with caller-supplied out array", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const cam = new Camera3d(0, 0, 800, 600);
		cam._rebuildFrustumPlanes();
		const mine = [];
		const result = cam.queryVisible(world, mine);
		expect(result).toBe(mine);
	});
});

/**
 * The 2.5D pattern: a Camera3d for the look, gameplay on one Z plane, where
 * 2D collision decides.
 */
describe("2.5D pattern (Camera3d + same-Z gameplay)", () => {
	it("two gameplay entities sharing Z are named to each other (SAT-ready)", () => {
		const bp = new Broadphase(stubWorld("depth"));
		const player = makeItem({ x: 100, y: 100, z: 0, w: 32, h: 32 });
		const enemy = makeItem({ x: 110, y: 110, z: 0, w: 32, h: 32 });
		bp.insert(player);
		bp.insert(enemy);
		bp.insert(makeItem({ x: 600, y: 50, z: 0 }));
		bp.insert(makeItem({ x: 50, y: 500, z: 0 }));
		const out = [];
		bp.retrieve(player, undefined, out);
		expect(out).toContain(enemy);
	});

	it("a renderable at z=0 added to the world surfaces in a same-Z Rect query (adapter glue)", () => {
		const world = new World(0, 0, 800, 600);
		world.sortOn = "depth";
		const player = new Renderable(100, 100, 32, 32);
		player.isKinematic = false;
		world.addChild(player, 0);
		for (let i = 0; i < 8; i++) {
			const r = new Renderable(120 + i * 40, 100, 32, 32);
			r.isKinematic = false;
			world.addChild(r, 0);
		}
		world.update(16);
		const rect = new Rect(100, 100, 50, 50);
		const out = [];
		world.broadphase.retrieve(rect, undefined, out);
		expect(out).toContain(player);
	});
});
