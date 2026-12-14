/**
 * `raycast3d` and bodies that reach along depth.
 *
 * The world's tree files an object by one point along depth, where its
 * renderable is, and prunes a ray by depth. A body is not a point: a floor is
 * hundreds of units deep. A ray that crossed the body, and not the cell its
 * point was filed in, was never offered it: cast straight down, it missed a
 * floor over half of its depth. Each node of the tree now knows how far what
 * it holds reaches along depth, and a ray is pruned with that.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	Body,
	Box3d,
	BuiltinAdapter,
	boot,
	Rect,
	Renderable,
	Sphere,
	TriangleMesh3d,
	Vector2d,
	video,
	World,
} from "../src/index.js";
import Broadphase from "../src/physics/broadphase/broadphase.ts";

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
	app?.destroy();
});

const random = (seed) => {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
};

const makeWorld = () => {
	const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 0) });
	const world = new World(0, 0, 800, 600, adapter);
	world.sortOn = "depth";
	return world;
};

/** a renderable anchored at its corner, with a body of the given shapes */
const add = (world, x, y, z, w, h, shapes) => {
	const r = new Renderable(x, y, w, h);
	r.anchorPoint.set(0, 0);
	r.isKinematic = false;
	if (shapes !== undefined) {
		r.body = new Body(r, shapes);
	}
	world.addChild(r, z);
	return r;
};

/**
 * Small boxes all through the scene, so that the tree divides all the way
 * down round what is tested, and none of them in the way of a test's rays:
 * `inTheWay(x, y, z)` says where a box may not be.
 */
const crowd = (world, inTheWay) => {
	const next = random(7);
	let made = 0;
	while (made < 1500) {
		const x = next() * 780;
		const y = 60 + next() * 480;
		const z = next() * 800 - 400;
		if (inTheWay(x, y, z)) {
			continue;
		}
		add(world, x, y, z, 6, 6, new Box3d(3, 3, 0, 6, 6, 6));
		made++;
	}
};

/** in the way of a ray straight down the screen at one of these x, at any depth */
const columns = (...xs) => {
	return (x) => {
		return xs.some((at) => {
			return Math.abs(x + 3 - at) < 12;
		});
	};
};

const DEPTHS = [-190, -150, -100, -50, -1, 0, 1, 50, 100, 150, 190];

describe("raycast3d and bodies that reach along depth", () => {
	it("these scenes are crowded, and a ray down a clear column is offered next to none of it", () => {
		const world = makeWorld();
		crowd(world, columns(300));
		world.update(16);
		const everything = world.broadphase.retrieve(
			{
				getBounds() {
					return { left: -1e4, top: -1e4, width: 2e4, height: 2e4 };
				},
			},
			undefined,
			[],
		);
		expect(everything.length).toBeGreaterThanOrEqual(1500);
		const offered = world.broadphase.queryRay(300, -10, 0, 0, 620, 0, 1, []);
		expect(offered.length).toBeLessThan(15);
	});

	it("a ray straight down finds a deep box floor anywhere over it", () => {
		const world = makeWorld();
		// 400 across, 20 thick, 400 deep, its middle at z = 0
		const floor = add(
			world,
			100,
			300,
			0,
			400,
			20,
			new Box3d(200, 10, 0, 400, 20, 400),
		);
		crowd(world, columns(300));
		world.update(16);
		for (const z of DEPTHS) {
			const hit = world.adapter.raycast3d(
				{ x: 300, y: 100, z },
				{ x: 300, y: 400, z },
			);
			expect(hit?.renderable, `at z = ${z}`).toBe(floor);
			expect(hit.point.y).toBeCloseTo(300, 6);
		}
		// and past its far and near edges, nothing
		for (const z of [-210, 210]) {
			expect(
				world.adapter.raycast3d({ x: 300, y: 100, z }, { x: 300, y: 400, z }),
			).toBeNull();
		}
	});

	it("and a deep mesh floor", () => {
		const world = makeWorld();
		const floor = add(
			world,
			100,
			300,
			0,
			400,
			10,
			new TriangleMesh3d(
				[0, 0, -200, 400, 0, -200, 400, 0, 200, 0, 0, 200],
				[0, 1, 2, 0, 2, 3],
			),
		);
		crowd(world, columns(300));
		world.update(16);
		for (const z of DEPTHS) {
			const hit = world.adapter.raycast3d(
				{ x: 300, y: 100, z },
				{ x: 300, y: 400, z },
			);
			expect(hit?.renderable, `at z = ${z}`).toBe(floor);
		}
	});

	it.each([
		{
			what: "a box",
			// 10 across, 100 high, 600 deep
			shape: () => {
				return new Box3d(5, 50, 0, 10, 100, 600);
			},
			at: 400,
		},
		{
			what: "a mesh",
			// one face, 100 high and 600 deep, turned toward the ray
			shape: () => {
				return new TriangleMesh3d(
					[5, 100, -300, 5, 0, -300, 5, 0, 300, 5, 100, 300],
					[0, 1, 2, 0, 2, 3],
				);
			},
			at: 405,
		},
	])(
		"a wall narrow on the screen and deep, $what, is found all along its depth",
		({ shape, at }) => {
			const world = makeWorld();
			// a small box on the screen, filed far down the tree
			const wall = add(world, 400, 200, 0, 10, 100, shape());
			crowd(world, (x, y) => {
				return Math.abs(y + 3 - 250) < 12;
			});
			world.update(16);
			for (const z of [-290, -200, -80, 0, 80, 200, 290]) {
				// level, across the wall
				const hit = world.adapter.raycast3d(
					{ x: 200, y: 250, z },
					{ x: 600, y: 250, z },
				);
				expect(hit?.renderable, `at z = ${z}`).toBe(wall);
				expect(hit.point.x).toBeCloseTo(at, 6);
			}
		},
	);

	it("a shape set off along depth is found where the shape is", () => {
		const world = makeWorld();
		const far = add(
			world,
			380,
			200,
			0,
			40,
			40,
			new Box3d(20, 20, 330, 40, 40, 40),
		);
		crowd(world, columns(400));
		world.update(16);
		const hit = world.adapter.raycast3d(
			{ x: 400, y: 100, z: 335 },
			{ x: 400, y: 400, z: 335 },
		);
		expect(hit?.renderable).toBe(far);
		expect(hit.point.y).toBeCloseTo(200, 6);
	});

	it("a ball set off along depth, and a body of a ball and a box", () => {
		const world = makeWorld();
		const ball = add(world, 380, 200, 0, 40, 40, new Sphere(20, 20, -250, 20));
		const both = add(world, 580, 200, 0, 40, 40, [
			new Sphere(20, 20, 0, 20),
			new Box3d(20, 20, 260, 40, 40, 40),
		]);
		crowd(world, columns(400, 600));
		world.update(16);
		expect(
			world.adapter.raycast3d(
				{ x: 400, y: 100, z: -250 },
				{ x: 400, y: 400, z: -250 },
			)?.renderable,
		).toBe(ball);
		expect(
			world.adapter.raycast3d(
				{ x: 600, y: 100, z: 265 },
				{ x: 600, y: 400, z: 265 },
			)?.renderable,
		).toBe(both);
	});

	it("what has no body, or a flat one, is met by the ball round its bounds, along depth too", () => {
		const world = makeWorld();
		// 80 x 60 on the screen: a ball of radius 50, round where the
		// renderable is (its corner, anchored as these are)
		const bare = add(world, 360, 170, 0, 80, 60);
		const flat = add(world, 560, 170, 0, 80, 60, new Rect(0, 0, 80, 60));
		crowd(world, columns(370, 570));
		world.update(16);
		for (const z of [-40, -20, 0, 20, 40]) {
			// 10 to the right of the ball's middle
			expect(
				world.adapter.raycast3d({ x: 370, y: 50, z }, { x: 370, y: 400, z })
					?.renderable,
				`bare, at z = ${z}`,
			).toBe(bare);
			expect(
				world.adapter.raycast3d({ x: 570, y: 50, z }, { x: 570, y: 400, z })
					?.renderable,
				`flat, at z = ${z}`,
			).toBe(flat);
		}
		// and clear of the ball, neither
		expect(
			world.adapter.raycast3d(
				{ x: 370, y: 50, z: 60 },
				{ x: 370, y: 400, z: 60 },
			),
		).toBeNull();
	});

	it("a body moved along depth is found where it is after the next step", () => {
		const world = makeWorld();
		const floor = add(
			world,
			100,
			300,
			0,
			400,
			20,
			new Box3d(200, 10, 0, 400, 20, 100),
		);
		crowd(world, columns(300));
		world.update(16);
		floor.pos.z = 300;
		world.update(16);
		expect(
			world.adapter.raycast3d(
				{ x: 300, y: 100, z: 340 },
				{ x: 300, y: 400, z: 340 },
			)?.renderable,
		).toBe(floor);
		expect(
			world.adapter.raycast3d(
				{ x: 300, y: 100, z: 0 },
				{ x: 300, y: 400, z: 0 },
			),
		).toBeNull();
	});

	describe("the tree itself", () => {
		const item = (x, y, z, w, h, reach) => {
			return {
				getBounds() {
					return { left: x, top: y, width: w, height: h };
				},
				getAbsolutePosition() {
					return { x, y, z };
				},
				body: {
					_depthReach() {
						return reach;
					},
				},
				isKinematic: false,
			};
		};
		// the broadphase of a world drawn in depth
		const tree = () => {
			return new Broadphase({ sortOn: "depth", app });
		};
		const fill = (t, next) => {
			const items = [];
			for (let i = 0; i < 200; i++) {
				items.push(
					item(
						next() * 760,
						next() * 560,
						next() * 700 - 350,
						8,
						8,
						next() < 0.2 ? 20 + next() * 150 : 4,
					),
				);
				t.insert(items[i]);
			}
			return items;
		};

		it("a ray is offered every item it could meet, however far it reaches along depth", () => {
			const next = random(11);
			const t = tree();
			const items = fill(t, next);
			for (let q = 0; q < 300; q++) {
				// straight down the screen, at a depth of its own
				const x = next() * 760;
				const z = next() * 700 - 350;
				const offered = new Set(t.queryRay(x, -10, z, 0, 620, 0, 1, []));
				for (const it of items) {
					const b = it.getBounds();
					const reach = it.body._depthReach();
					const pz = it.getAbsolutePosition().z;
					const inColumn = x >= b.left && x <= b.left + b.width;
					const inDepth = z >= pz - reach && z <= pz + reach;
					if (inColumn && inDepth) {
						expect(offered.has(it)).toBe(true);
					}
				}
			}
		});

		it("and still not the whole tree", () => {
			const next = random(12);
			const t = tree();
			const items = fill(t, next);
			let offered = 0;
			for (let q = 0; q < 100; q++) {
				offered += t.queryRay(
					next() * 760,
					-10,
					next() * 700 - 350,
					0,
					620,
					0,
					1,
					[],
				).length;
			}
			expect(offered / 100).toBeLessThan(items.length / 3);
		});

		it("a tree cleared and filled again forgets how far its old items reached", () => {
			const t = tree();
			fill(t, random(13));
			t.clear();
			// the same places, and nothing that reaches further than 4
			const next = random(13);
			const items = [];
			for (let i = 0; i < 200; i++) {
				items.push(
					item(next() * 760, next() * 560, next() * 700 - 350, 8, 8, 4),
				);
				t.insert(items[i]);
				next();
				next();
			}
			// (the ball round an 8 x 8 item, which is further than its 4, and
			// the margin of its box)
			const reach = Math.hypot(8, 8) / 2 + 1;
			const rays = random(15);
			for (let q = 0; q < 300; q++) {
				const x = rays() * 760;
				const z = rays() * 700 - 350;
				for (const it of t.queryRay(x, -10, z, 0, 620, 0, 1, [])) {
					expect(Math.abs(it.getAbsolutePosition().z - z)).toBeLessThan(reach);
				}
			}
		});

		it("an item that says nothing of its reach is taken as the ball round its bounds", () => {
			const t = tree();
			fill(t, random(14));
			const plain = {
				getBounds() {
					return { left: 100, top: 100, width: 6, height: 8 };
				},
				getAbsolutePosition() {
					return { x: 100, y: 100, z: 37 };
				},
				isKinematic: false,
			};
			t.insert(plain);
			// 5 is half the diagonal of 6 x 8
			expect(
				new Set(t.queryRay(103, -10, 41.9, 0, 620, 0, 1, [])).has(plain),
			).toBe(true);
		});
	});
});
