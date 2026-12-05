/**
 * `raycast3d` against a `TriangleMesh3d` body, on the built-in physics: the
 * ray is answered by the mesh's triangles, where a sphere or a capsule
 * collides with it, and not by the box around them.
 *
 * Y is down in melonJS and +Z goes into the screen, so a floor faces up with
 * a normal of (0, -1, 0), and "under" a point is a larger y.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	Body,
	Box3d,
	BuiltinAdapter,
	boot,
	Container,
	Renderable,
	Sphere,
	TriangleMesh3d,
	Vector2d,
	video,
	World,
} from "../src/index.js";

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

/** a world sorted by depth, as under a `Camera3d` */
const makeWorld = (gravity = 0) => {
	const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, gravity) });
	const world = new World(0, 0, 800, 600, adapter);
	world.sortOn = "depth";
	return world;
};

/**
 * A renderable anchored at its corner, with a body of the given shapes: its
 * collision frame starts at its `pos`, so a shape's numbers are the world's
 * once `pos` is added. The renderable is given the size of what it carries,
 * since that is what the world's tree sorts it by.
 */
const add = (world, x, y, z, w, h, shapes, into = world) => {
	const r = new Renderable(x, y, w, h);
	r.anchorPoint.set(0, 0);
	r.isKinematic = false;
	r.body = new Body(r, shapes);
	into.addChild(r, z);
	return r;
};

/** a level floor, 200 across and 200 deep, facing up, its corner at the origin */
const floor = () => {
	return new TriangleMesh3d(
		[0, 0, -100, 200, 0, -100, 200, 0, 100, 0, 0, 100],
		[0, 1, 2, 0, 2, 3],
	);
};

/**
 * A ramp facing up: 200 across, 200 deep, and 100 lower at its right edge
 * than at its left. Its box is 200 x 100 x 200; under x, its surface is at
 * `y = x / 2`.
 */
const ramp = () => {
	return new TriangleMesh3d(
		[0, 0, -100, 200, 100, -100, 200, 100, 100, 0, 0, 100],
		[0, 1, 2, 0, 2, 3],
	);
};

const cast = (world, fx, fy, fz, tx, ty, tz) => {
	world.update(16);
	return world.adapter.raycast3d(
		{ x: fx, y: fy, z: fz },
		{ x: tx, y: ty, z: tz },
	);
};

describe("raycast3d against a TriangleMesh3d body", () => {
	describe("where the surface is", () => {
		it("a level floor: the point on it, its normal, how far along", () => {
			const world = makeWorld();
			const level = add(world, 100, 300, 0, 200, 10, floor());
			const hit = cast(world, 150, 100, 20, 150, 500, 20);
			expect(hit).not.toBeNull();
			expect(hit.renderable).toBe(level);
			expect(hit.point.x).toBeCloseTo(150, 6);
			expect(hit.point.y).toBeCloseTo(300, 6);
			expect(hit.point.z).toBeCloseTo(20, 6);
			expect(hit.fraction).toBeCloseTo(0.5, 6);
			expect(hit.normal.x).toBeCloseTo(0, 6);
			expect(hit.normal.y).toBeCloseTo(-1, 6);
			expect(hit.normal.z).toBeCloseTo(0, 6);
		});

		it("a ramp: its surface under the ray, not the top of the box around it", () => {
			const world = makeWorld();
			add(world, 100, 300, 0, 200, 100, ramp());
			// 150 across the ramp: its surface is 75 under its high edge, where
			// the box around it starts at that edge
			const hit = cast(world, 250, 100, 0, 250, 600, 0);
			expect(hit).not.toBeNull();
			expect(hit.point.y).toBeCloseTo(375, 5);
			expect(hit.fraction).toBeCloseTo(275 / 500, 6);
			// facing up and back toward its high edge, one long
			const length = Math.hypot(1, 2);
			expect(hit.normal.x).toBeCloseTo(1 / length, 6);
			expect(hit.normal.y).toBeCloseTo(-2 / length, 6);
			expect(hit.normal.z).toBeCloseTo(0, 6);
			expect(Math.hypot(hit.normal.x, hit.normal.y, hit.normal.z)).toBeCloseTo(
				1,
				9,
			);
		});

		it("a ray across the ramp is met where it crosses the slope", () => {
			const world = makeWorld();
			add(world, 100, 300, 0, 200, 100, ramp());
			// level, 40 under the high edge, coming from the low side: the
			// slope is at that height 80 across
			const hit = cast(world, 500, 340, 0, 0, 340, 0);
			expect(hit).not.toBeNull();
			expect(hit.point.x).toBeCloseTo(180, 5);
			expect(hit.point.y).toBeCloseTo(340, 6);
		});

		it("a ray through the box around a ramp that misses its triangles goes on", () => {
			const world = makeWorld();
			add(world, 100, 300, 0, 200, 100, ramp());
			const behind = add(
				world,
				380,
				300,
				0,
				40,
				40,
				new Box3d(20, 20, 0, 40, 40, 40),
			);
			// level, 10 under the high edge, over the low end of the ramp: in
			// its box all the way, and 80 above its surface where it is lowest
			const through = cast(world, 290, 310, 0, 500, 310, 0);
			expect(through).not.toBeNull();
			expect(through.renderable).toBe(behind);

			// and with nothing behind, it meets nothing
			const alone = makeWorld();
			add(alone, 100, 300, 0, 200, 100, ramp());
			expect(cast(alone, 290, 310, 0, 500, 310, 0)).toBeNull();
		});

		it("a ray beside the mesh, or stopping short of it, meets nothing", () => {
			const world = makeWorld();
			add(world, 100, 300, 0, 200, 10, floor());
			expect(cast(world, 350, 100, 0, 350, 500, 0)).toBeNull();
			expect(cast(world, 150, 100, 150, 150, 500, 150)).toBeNull();
			expect(cast(world, 150, 100, 0, 150, 299, 0)).toBeNull();
			// and one that ends on it does
			const onIt = cast(world, 150, 100, 0, 150, 300, 0);
			expect(onIt).not.toBeNull();
			expect(onIt.fraction).toBeCloseTo(1, 9);
		});

		it("a ray that starts on the floor is met at once", () => {
			const world = makeWorld();
			add(world, 100, 300, 0, 200, 10, floor());
			const hit = cast(world, 150, 300, 0, 150, 500, 0);
			expect(hit).not.toBeNull();
			expect(hit.fraction).toBeCloseTo(0, 9);
		});
	});

	describe("which side of a triangle stops a ray", () => {
		it("from behind, a mesh lets a ray through as it lets a body through", () => {
			const world = makeWorld();
			add(world, 100, 300, 0, 200, 10, floor());
			// from under the floor, upward
			expect(cast(world, 150, 500, 0, 150, 100, 0)).toBeNull();
		});

		it("with `backFaceCollision`, it stops one from either side, facing it", () => {
			const world = makeWorld();
			const shape = floor();
			shape.backFaceCollision = true;
			add(world, 100, 300, 0, 200, 10, shape);
			const below = cast(world, 150, 500, 0, 150, 100, 0);
			expect(below).not.toBeNull();
			expect(below.point.y).toBeCloseTo(300, 6);
			// the side the ray came to
			expect(below.normal.y).toBeCloseTo(1, 6);
			const above = cast(world, 150, 100, 0, 150, 500, 0);
			expect(above.normal.y).toBeCloseTo(-1, 6);
		});

		it("a mirrored mesh has its front on the other side of its winding", () => {
			const world = makeWorld();
			const shape = floor();
			// (what `fromMesh` sets for a mesh flipped by a negative scale)
			shape._frontSign = -1;
			add(world, 100, 300, 0, 200, 10, shape);
			expect(cast(world, 150, 100, 0, 150, 500, 0)).toBeNull();
			const below = cast(world, 150, 500, 0, 150, 100, 0);
			expect(below).not.toBeNull();
			expect(below.normal.y).toBeCloseTo(1, 6);
		});
	});

	describe("where the mesh is", () => {
		it("a mesh set off from its renderable is met where the mesh is", () => {
			const world = makeWorld();
			const shape = floor();
			shape.pos.set(0, 50, 300);
			// (wide enough along depth for the tree to offer it: see below)
			add(world, 100, 300, 300, 200, 60, shape);
			const hit = cast(world, 150, 100, 620, 150, 500, 620);
			expect(hit).not.toBeNull();
			expect(hit.point.y).toBeCloseTo(350, 6);
			// and not where the renderable alone would put it
			expect(cast(world, 150, 100, 0, 150, 500, 0)).toBeNull();
		});

		it("an anchor moves the mesh with the drawn frame", () => {
			const world = makeWorld();
			const r = new Renderable(200, 305, 200, 10);
			r.anchorPoint.set(0.5, 0.5);
			r.isKinematic = false;
			r.body = new Body(r, floor());
			world.addChild(r, 0);
			// the frame is drawn from (100, 300): the floor is at its top
			const hit = cast(world, 150, 100, 0, 150, 500, 0);
			expect(hit).not.toBeNull();
			expect(hit.point.y).toBeCloseTo(300, 6);
			expect(cast(world, 320, 100, 0, 320, 500, 0)).toBeNull();
		});

		it("a mesh in a container that was moved is met where the container put it", () => {
			const world = makeWorld();
			// (without a size of its own: a renderable with no body is met by
			// a ball round its bounds, and this one would be in the ray's way)
			const group = new Container(0, 0, 0, 0);
			group.anchorPoint.set(0, 0);
			world.addChild(group, 0);
			add(world, 100, 300, 0, 200, 10, floor(), group);
			group.pos.set(40, -60, 0);
			const hit = cast(world, 190, 100, 0, 190, 500, 0);
			expect(hit).not.toBeNull();
			expect(hit.point.y).toBeCloseTo(240, 6);
		});
	});

	describe("among other things", () => {
		it("the nearest of a mesh and a box, whichever comes first", () => {
			const world = makeWorld();
			const level = add(world, 100, 300, 0, 200, 10, floor());
			const crate = add(
				world,
				130,
				200,
				0,
				40,
				40,
				new Box3d(20, 20, 0, 40, 40, 40),
			);
			// over the crate: it comes first
			expect(cast(world, 150, 100, 0, 150, 500, 0).renderable).toBe(crate);
			// beside it: the floor
			expect(cast(world, 250, 100, 0, 250, 500, 0).renderable).toBe(level);
		});

		it("a body of a mesh and a box is met by whichever the ray reaches first", () => {
			const world = makeWorld();
			// a floor, and a pillar standing on its right half
			add(world, 100, 300, 0, 200, 10, [
				floor(),
				new Box3d(150, -40, 0, 60, 80, 60),
			]);
			const onFloor = cast(world, 150, 100, 0, 150, 500, 0);
			expect(onFloor.point.y).toBeCloseTo(300, 6);
			expect(onFloor.normal.y).toBeCloseTo(-1, 6);
			const onPillar = cast(world, 250, 100, 0, 250, 500, 0);
			expect(onPillar.point.y).toBeCloseTo(220, 6);
		});

		it("two meshes in one body: the nearer one", () => {
			const world = makeWorld();
			const upper = floor();
			upper.pos.set(0, -80, 0);
			add(world, 100, 300, 0, 200, 90, [floor(), upper]);
			const hit = cast(world, 150, 100, 0, 150, 500, 0);
			expect(hit.point.y).toBeCloseTo(220, 6);
		});

		it("a mesh shape that is switched off is not met", () => {
			const world = makeWorld();
			const shape = floor();
			const upper = floor();
			upper.pos.set(0, -80, 0);
			upper.isActive = false;
			add(world, 100, 300, 0, 200, 90, [shape, upper]);
			const hit = cast(world, 150, 100, 0, 150, 500, 0);
			expect(hit.point.y).toBeCloseTo(300, 6);
		});
	});

	describe("a mesh of many triangles, which a ray goes through cell by cell", () => {
		/**
		 * The ramp of `ramp()`, cut into `n` × `n` squares: the same surface,
		 * in 2 × n² triangles.
		 */
		const fineRamp = (n) => {
			const v = [];
			const idx = [];
			for (let j = 0; j <= n; j++) {
				for (let i = 0; i <= n; i++) {
					const x = (200 * i) / n;
					v.push(x, x / 2, (200 * j) / n - 100);
				}
			}
			for (let j = 0; j < n; j++) {
				for (let i = 0; i < n; i++) {
					const a = j * (n + 1) + i;
					idx.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
				}
			}
			return new TriangleMesh3d(v, idx);
		};

		// a seeded generator, so that a failure can be run again
		let seed = 31;
		const rnd = () => {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			return seed / 4294967296;
		};
		const range = (a, b) => {
			return a + (b - a) * rnd();
		};

		/** the same rays at the ramp of two triangles and at the fine one */
		const sameAnswers = (prepare) => {
			seed = 31;
			const coarse = makeWorld();
			const fine = makeWorld();
			const two = ramp();
			const many = fineRamp(30);
			prepare(two);
			prepare(many);
			add(coarse, 100, 300, 0, 200, 100, two);
			add(fine, 100, 300, 0, 200, 100, many);
			let hits = 0;
			for (let r = 0; r < 400; r++) {
				// from anywhere around the ramp to anywhere around it
				const from = [range(0, 400), range(150, 550), range(-200, 200)];
				const to = [range(0, 400), range(150, 550), range(-200, 200)];
				const a = cast(coarse, ...from, ...to);
				const b = cast(fine, ...from, ...to);
				expect(b === null).toBe(a === null);
				if (a !== null) {
					hits++;
					expect(b.fraction).toBeCloseTo(a.fraction, 9);
					expect(b.point.x).toBeCloseTo(a.point.x, 6);
					expect(b.point.y).toBeCloseTo(a.point.y, 6);
					expect(b.point.z).toBeCloseTo(a.point.z, 6);
					expect(b.normal.x).toBeCloseTo(a.normal.x, 9);
					expect(b.normal.y).toBeCloseTo(a.normal.y, 9);
					expect(b.normal.z).toBeCloseTo(a.normal.z, 9);
				}
			}
			return hits;
		};

		it("is met where the same surface in two triangles is", () => {
			// from its front only: about half of the rays that cross it
			const hits = sameAnswers(() => {});
			expect(hits).toBeGreaterThan(20);
			expect(hits).toBeLessThan(200);
		});

		it("and from either side with `backFaceCollision`", () => {
			const front = sameAnswers(() => {});
			const both = sameAnswers((mesh) => {
				mesh.backFaceCollision = true;
			});
			expect(both).toBeGreaterThan(front);
		});

		it("and from its other side when the mesh is mirrored", () => {
			const hits = sameAnswers((mesh) => {
				mesh._frontSign = -1;
			});
			expect(hits).toBeGreaterThan(20);
		});

		it("given other vertices, it is met where they are", () => {
			const world = makeWorld();
			const shape = fineRamp(30);
			add(world, 100, 300, 0, 200, 200, shape);
			// straight down at x = 100: the ramp is 50 under its top there
			expect(cast(world, 200, 100, 0, 200, 600, 0).point.y).toBeCloseTo(350, 6);
			// the same ramp, 80 lower: another array, as a body needs too
			const lower = Array.from(shape.vertices);
			for (let i = 1; i < lower.length; i += 3) {
				lower[i] += 80;
			}
			shape.vertices = lower;
			expect(cast(world, 200, 100, 0, 200, 600, 0).point.y).toBeCloseTo(430, 6);
		});

		it("a ball dropped on it comes to rest on the surface the ray names", () => {
			const world = makeWorld(0.5);
			add(world, 100, 300, 0, 200, 100, fineRamp(30));
			const ball = new Renderable(190, 200, 20, 20);
			ball.anchorPoint.set(0, 0);
			ball.alwaysUpdate = true;
			ball.bodyDef = {
				shapes: [new Sphere(10, 10, 0, 10)],
				maxVelocity: { x: 0, y: 8 },
			};
			world.addChild(ball, 0);
			const seen = { landed: false };
			ball.onCollisionActive = () => {
				seen.landed = true;
			};
			for (let step = 0; step < 120; step++) {
				world.update(16);
				if (seen.landed) {
					break;
				}
			}
			expect(seen.landed).toBe(true);
			const cx = ball.pos.x + 10;
			const cy = ball.pos.y + 10;
			world.removeChildNow(ball);
			const ground = cast(world, cx, cy - 200, 0, cx, cy + 200, 0);
			expect(ground).not.toBeNull();
			// the ball's centre is its radius from the slope, along its normal:
			// straight down, that is the radius over how much of the normal is up
			const under = ground.point.y - cy;
			expect(under).toBeGreaterThan(9);
			expect(under).toBeLessThan(10 / -ground.normal.y + 1.5);
		});
	});

	describe("the ray and the collision agree", () => {
		it("a ball dropped on a ramp comes to rest on the surface the ray names", () => {
			const world = makeWorld(0.5);
			add(world, 100, 300, 0, 200, 100, ramp());
			const ball = new Renderable(190, 200, 20, 20);
			ball.anchorPoint.set(0, 0);
			ball.alwaysUpdate = true;
			ball.bodyDef = {
				shapes: [new Sphere(10, 10, 0, 10)],
				maxVelocity: { x: 0, y: 8 },
			};
			world.addChild(ball, 0);
			const seen = { landed: false };
			ball.onCollisionActive = () => {
				seen.landed = true;
			};
			for (let step = 0; step < 120; step++) {
				world.update(16);
				if (seen.landed) {
					break;
				}
			}
			expect(seen.landed).toBe(true);
			// straight down through the ball's centre, from above it
			const cx = ball.pos.x + 10;
			const cy = ball.pos.y + 10;
			const hit = world.adapter.raycast3d(
				{ x: cx, y: cy - 200, z: 0 },
				{ x: cx, y: cy + 200, z: 0 },
			);
			// (the ball is in the way of the ray, so it is taken out first)
			expect(hit).not.toBeNull();
			world.removeChildNow(ball);
			const ground = cast(world, cx, cy - 200, 0, cx, cy + 200, 0);
			expect(ground).not.toBeNull();
			// the ball's centre is its radius from the slope, along its normal:
			// straight down, that is the radius over how much of the normal is up
			const under = ground.point.y - cy;
			expect(under).toBeGreaterThan(9);
			expect(under).toBeLessThan(10 / -ground.normal.y + 1.5);
		});
	});
});
