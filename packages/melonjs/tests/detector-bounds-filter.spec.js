/**
 * The quick test before the exact one, in `Detector#collisions`: two objects
 * whose boxes do not meet are not measured shape by shape.
 *
 * Each box used to be the renderable's bounds, which are in the world, joined
 * to its body's, which are in the body's own space: a box near the origin.
 * The two together reached from the object back to the world's origin, and
 * so did every other, so that away from the origin almost no pair was turned
 * back. The box is now the body's bounds where the narrowphase places them
 * (`pos + ancestor.getAbsolutePosition() - anchor`), joined to the
 * renderable's.
 *
 * What has to hold: a pair the exact test would report is never turned back.
 * So the same scene is stepped twice over, once as it is and once with the
 * quick test made to let every pair through, and the two must agree on every
 * position, every velocity and every contact told to a handler.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
	Application,
	Box3d,
	BuiltinAdapter,
	boot,
	Capsule3d,
	Container,
	Ellipse,
	Polygon,
	Rect,
	Renderable,
	Sphere,
	TriangleMesh3d,
	Vector2d,
	video,
	World,
} from "../src/index.js";
import Detector from "../src/physics/builtin/detector.js";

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

/** a seeded generator, so that two scenes can be made alike */
const random = (seed) => {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
};

/** one step of a world's physics, as `World#update` runs it */
const step = (world) => {
	world.broadphase.clear();
	world.broadphase.insertContainer(world);
	world.step(1000 / 60);
};

/** the same, with the quick test letting every pair through */
const stepUnfiltered = (world) => {
	const meet = vi.spyOn(Detector.prototype, "boxesMeet").mockReturnValue(true);
	try {
		step(world);
	} finally {
		meet.mockRestore();
	}
};

/** how many exact tests a call makes */
const exactTests = (world, call) => {
	const collides = vi.spyOn(world.adapter.detector, "collides");
	try {
		call();
		return collides.mock.calls.length;
	} finally {
		collides.mockRestore();
	}
};

/** a world of its own, wide enough for a scene anywhere in these tests */
const makeWorld = (gravity = 0) => {
	const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, gravity) });
	const world = new World(0, 0, 8000, 6000, adapter);
	// a floating body is sorted by where the application's camera shows it
	world.app = app;
	return world;
};

/** a body of one rectangle the size of its renderable, anchored at its corner */
const box = (world, x, y, w, h, type = "dynamic") => {
	const r = new Renderable(x, y, w, h);
	r.anchorPoint.set(0, 0);
	r.alwaysUpdate = true;
	r.bodyDef = { type, shapes: [new Rect(0, 0, w, h)], gravityScale: 0 };
	world.addChild(r);
	return r;
};

describe("the quick test before the exact one", () => {
	describe("turns back what cannot touch, wherever it is", () => {
		it.each([
			{ where: "at the origin", ox: 0, oy: 0 },
			{ where: "far from it", ox: 4000, oy: 3000 },
			{ where: "on the other side of it", ox: -4000, oy: -3000 },
		])("two bodies apart, $where: no exact test", ({ ox, oy }) => {
			const world = makeWorld();
			box(world, ox, oy, 32, 32);
			box(world, ox + 300, oy + 10, 32, 32);
			expect(
				exactTests(world, () => {
					step(world);
				}),
			).toBe(0);
		});

		it("forty bodies in a row, far from the origin: none is measured against another", () => {
			const world = makeWorld();
			for (let i = 0; i < 40; i++) {
				box(world, 4000 + i * 50, 3000 + (i % 4) * 40, 32, 32);
			}
			expect(
				exactTests(world, () => {
					step(world);
				}),
			).toBe(0);
		});

		it.each([
			{ where: "at the origin", ox: 0, oy: 0 },
			{ where: "far from it", ox: 4000, oy: 3000 },
			{ where: "on the other side of it", ox: -4000, oy: -3000 },
		])(
			"two bodies that overlap, $where: measured, and moved apart as ever",
			({ ox, oy }) => {
				const world = makeWorld();
				const a = box(world, ox, oy, 32, 32);
				const b = box(world, ox + 24, oy + 4, 32, 32, "static");
				const heard = [];
				a.onCollisionActive = (response) => {
					heard.push([response.normal.x, response.normal.y, response.depth]);
				};
				const tests = exactTests(world, () => {
					step(world);
				});
				expect(tests).toBe(1);
				// 8 into it along x: out the way it is shallowest
				expect(heard).toEqual([[-1, 0, 8]]);
				expect(a.pos.x).toBe(ox - 8);
				expect(a.pos.y).toBe(oy);
				expect(b.pos.x).toBe(ox + 24);
			},
		);
	});

	describe("holds a body where the exact test reads it", () => {
		it("a shape set off from its renderable is found where the shape is", () => {
			const world = makeWorld();
			// a renderable of 32 at (4000, 3000), its one shape 200 to the right
			const a = new Renderable(4000, 3000, 32, 32);
			a.anchorPoint.set(0, 0);
			a.alwaysUpdate = true;
			a.bodyDef = {
				type: "dynamic",
				shapes: [new Rect(200, 0, 32, 32)],
				gravityScale: 0,
			};
			world.addChild(a);
			// one body where the shape is, another where the renderable is
			const atShape = box(world, 4224, 3000, 32, 32, "static");
			const atRenderable = box(world, 4024, 3040, 32, 32, "static");
			const met = [];
			a.onCollisionActive = (_response, other) => {
				met.push(other);
			};
			step(world);
			expect(met).toEqual([atShape]);
			expect(met).not.toContain(atRenderable);
		});

		it("an anchor moves the shapes with the drawn frame, and the box with them", () => {
			const world = makeWorld();
			// centred on (4000, 3000): its shape is drawn, and collides, from
			// (3950, 2950) to (4050, 3050)
			const a = new Renderable(4000, 3000, 100, 100);
			a.anchorPoint.set(0.5, 0.5);
			a.alwaysUpdate = true;
			a.bodyDef = {
				type: "dynamic",
				shapes: [new Rect(0, 0, 100, 100)],
				gravityScale: 0,
			};
			world.addChild(a);
			const corner = box(world, 3930, 2930, 30, 30, "static");
			const met = [];
			a.onCollisionActive = (_response, other) => {
				met.push(other);
			};
			step(world);
			expect(met).toEqual([corner]);
		});

		it("a child of a container that is moved is measured where the container put it", () => {
			const world = makeWorld();
			const group = new Container(3000, 2000, 100, 100);
			group.anchorPoint.set(0, 0);
			world.addChild(group);
			const child = new Renderable(1000, 1000, 32, 32);
			child.anchorPoint.set(0, 0);
			child.alwaysUpdate = true;
			child.bodyDef = {
				type: "dynamic",
				shapes: [new Rect(0, 0, 32, 32)],
				gravityScale: 0,
			};
			group.addChild(child);
			const there = box(world, 4024, 3000, 32, 32, "static");
			const met = [];
			child.onCollisionActive = (_response, other) => {
				met.push(other);
			};
			step(world);
			expect(met).toEqual([there]);
			// moved away with its container: apart, and no exact test
			group.pos.set(3500, 2000);
			expect(
				exactTests(world, () => {
					step(world);
				}),
			).toBe(0);
		});
	});

	describe("never turns back a pair the exact test would report", () => {
		const SHAPES = ["rect", "polygon", "ellipse", "turned"];

		/** one shape of a kind, set off from its body by up to 40 */
		const shape = (next) => {
			const kind = SHAPES[Math.floor(next() * SHAPES.length)];
			const ox = Math.round(next() * 80 - 40);
			const oy = Math.round(next() * 80 - 40);
			const w = 10 + Math.round(next() * 50);
			const h = 10 + Math.round(next() * 50);
			if (kind === "rect") {
				return new Rect(ox, oy, w, h);
			}
			if (kind === "ellipse") {
				return new Ellipse(ox, oy, w, h);
			}
			const polygon = new Polygon(ox, oy, [
				new Vector2d(0, 0),
				new Vector2d(w, 0),
				new Vector2d(w + 8, h / 2),
				new Vector2d(w, h),
				new Vector2d(0, h),
			]);
			if (kind === "turned") {
				polygon.rotate(next() * Math.PI * 2);
			}
			return polygon;
		};

		/**
		 * A scene of 36 bodies in a field 500 × 400 around a point: one,
		 * two or three shapes each, static or moving, anchored anywhere,
		 * scaled or flipped, floating or not, some of them the children of a
		 * container that is itself moved every step.
		 */
		const scene = (seed, ox, oy) => {
			const next = random(seed);
			const world = makeWorld(seed % 3 === 0 ? 0.3 : 0);
			const group = new Container(Math.round(ox * 0.25), -150, 100, 100);
			group.anchorPoint.set(0, 0);
			world.addChild(group);
			const bodies = [];
			const heard = [];
			for (let i = 0; i < 36; i++) {
				const inGroup = next() < 0.25;
				const x = ox + Math.round(next() * 500) - (inGroup ? group.pos.x : 0);
				const y = oy + Math.round(next() * 400) - (inGroup ? group.pos.y : 0);
				const r = new Renderable(
					x,
					y,
					20 + Math.round(next() * 60),
					20 + Math.round(next() * 60),
				);
				// its anchor: a corner, the centre (the default), or anywhere
				const anchor = next();
				if (anchor < 0.3) {
					r.anchorPoint.set(0, 0);
				} else if (anchor > 0.6) {
					r.anchorPoint.set(next(), next());
				}
				r.alwaysUpdate = true;
				const shapes = [shape(next)];
				while (shapes.length < 3 && next() < 0.3) {
					shapes.push(shape(next));
				}
				const moving = next() < 0.7;
				r.bodyDef = {
					type: moving ? "dynamic" : "static",
					shapes,
					gravityScale: next() < 0.5 ? 0 : 1,
				};
				const look = next();
				if (look < 0.15) {
					r.scale(2, 0.5);
				} else if (look < 0.3) {
					r.flipX(true);
				}
				if (next() < 0.15) {
					r.floating = true;
				}
				(inGroup ? group : world).addChild(r);
				if (next() < 0.2) {
					// turned as a whole, after it was made
					r.body.rotate(next() * Math.PI);
				}
				const speed = moving
					? { x: next() * 6 - 3, y: next() * 6 - 3 }
					: { x: 0, y: 0 };
				r.onCollisionActive = (response, other) => {
					heard.push([
						i,
						bodies.indexOf(other),
						response.normal.x,
						response.normal.y,
						response.depth,
						response.overlapV.x,
						response.overlapV.y,
					]);
				};
				bodies.push(r);
				r.speed = speed;
			}
			return { world, group, bodies, heard };
		};

		/** push every moving body along its way, and the container along its own */
		const drive = ({ group, bodies }, turn) => {
			group.pos.x += turn % 20 < 10 ? 2 : -2;
			for (const r of bodies) {
				if (r.body.isStatic === false) {
					r.body.vel.x = r.speed.x;
					if (r.body.gravityScale === 0) {
						r.body.vel.y = r.speed.y;
					}
				}
			}
		};

		const state = ({ bodies }) => {
			return bodies.map((r) => {
				return [r.pos.x, r.pos.y, r.body.vel.x, r.body.vel.y];
			});
		};

		it.each([
			{ where: "at the origin", ox: 0, oy: 0 },
			{ where: "around (4000, 3000)", ox: 4000, oy: 3000 },
			{ where: "around (-3000, 2500)", ox: -3000, oy: 2500 },
			{ where: "across the origin", ox: -250, oy: -200 },
		])(
			"thirty scenes of mixed bodies $where: the same with it as without",
			({ ox, oy }) => {
				let tested = 0;
				let untested = 0;
				let contacts = 0;
				for (let seed = 1; seed <= 30; seed++) {
					const filtered = scene(seed * 7919, ox, oy);
					const open = scene(seed * 7919, ox, oy);
					for (let turn = 0; turn < 40; turn++) {
						drive(filtered, turn);
						drive(open, turn);
						tested += exactTests(filtered.world, () => {
							step(filtered.world);
						});
						untested += exactTests(open.world, () => {
							stepUnfiltered(open.world);
						});
						// every body where the other scene has it, to the last
						// digit, and every handler told the same
						expect(state(filtered)).toEqual(state(open));
						expect(filtered.heard).toEqual(open.heard);
					}
					contacts += filtered.heard.length;
				}
				// the scenes do collide, and the quick test does turn pairs back:
				// a few in a hundred, now that the broadphase hands a body only
				// what meets its box, but some (it is not the same as none)
				expect(contacts).toBeGreaterThan(1000);
				expect(tested).toBeLessThan(untested);
			},
		);

		/** a scene of bodies with depth on a mesh floor, some of them fast */
		const deep = (seed, ox, oy, spread = 100, fast = 3) => {
			const next = random(seed);
			const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 0.5) });
			const world = new World(0, 0, 8000, 6000, adapter);
			world.sortOn = "depth";
			const level = new Renderable(0, 0, 10, 10);
			level.applyAnchorTransform = false;
			level.bodyDef = {
				type: "static",
				shapes: [
					new TriangleMesh3d(
						[-300, 0, -300, 300, 0, -300, 300, 0, 300, -300, 0, 300],
						[0, 1, 2, 0, 2, 3],
					),
				],
			};
			world.addChild(level, 0);
			level.pos.set(ox + 250, oy + 400, 0);
			const bodies = [];
			const heard = [];
			for (let i = 0; i < 24; i++) {
				const r = new Renderable(0, 0, 10, 10);
				r.applyAnchorTransform = next() < 0.5 ? false : undefined;
				r.alwaysUpdate = true;
				const kind = next();
				const size = 8 + Math.round(next() * 16);
				const offset = Math.round(next() * 30 - 15);
				r.bodyDef = {
					type: next() < 0.8 ? "dynamic" : "static",
					shapes: [
						kind < 0.4
							? new Sphere(offset, 0, 0, size)
							: kind < 0.7
								? new Capsule3d(0, offset, 0, size, size * 4)
								: new Box3d(offset, 0, 0, size * 2, size * 2, size * 2),
					],
					// some fall far faster than they are thick
					maxVelocity: { x: 6, y: next() < 0.3 ? 90 : 12 },
				};
				world.addChild(r, 0);
				r.pos.set(
					ox + Math.round(next() * 500),
					oy + Math.round(next() * 300),
					Math.round(next() * 2 * spread - spread),
				);
				r.speed = { x: next() * 6 - 3, z: (next() * 2 - 1) * fast };
				r.onCollisionActive = (response, other) => {
					heard.push([
						i,
						bodies.indexOf(other),
						response.normal.x,
						response.normal.y,
						response.normalZ,
						response.depth,
						response.grounded,
					]);
				};
				bodies.push(r);
			}
			return { world, bodies, heard };
		};

		it.each([
			{ where: "at the origin", ox: 0, oy: 0 },
			{ where: "around (4000, 3000)", ox: 4000, oy: 3000 },
		])(
			"twenty scenes of bodies with depth on a level $where: the same with it as without",
			({ ox, oy }) => {
				let grounded = 0;
				for (let seed = 1; seed <= 20; seed++) {
					const filtered = deep(seed * 104729, ox, oy);
					const open = deep(seed * 104729, ox, oy);
					for (let turn = 0; turn < 60; turn++) {
						for (const scene of [filtered, open]) {
							for (const r of scene.bodies) {
								if (r.body.isStatic === false) {
									r.body.vel.x = r.speed.x;
									r.body.velZ = r.speed.z;
								}
							}
						}
						step(filtered.world);
						stepUnfiltered(open.world);
						expect(
							filtered.bodies.map((r) => {
								return [r.pos.x, r.pos.y, r.pos.z, r.body.vel.y];
							}),
						).toEqual(
							open.bodies.map((r) => {
								return [r.pos.x, r.pos.y, r.pos.z, r.body.vel.y];
							}),
						);
						expect(filtered.heard).toEqual(open.heard);
					}
					grounded += filtered.heard.filter((contact) => {
						return contact[6] === true;
					}).length;
				}
				// bodies did land on the level, the fast ones included
				expect(grounded).toBeGreaterThan(500);
			},
		);

		it.each([
			{ how: "far apart along depth", spread: 500, fast: 3 },
			{ how: "far apart and fast along depth", spread: 500, fast: 60 },
			{ how: "close and fast along depth", spread: 100, fast: 60 },
		])(
			"twenty scenes of bodies $how: the same with it as without",
			({ spread, fast }) => {
				let contacts = 0;
				for (let seed = 1; seed <= 20; seed++) {
					const filtered = deep(seed * 7919, 4000, 3000, spread, fast);
					const open = deep(seed * 7919, 4000, 3000, spread, fast);
					for (let turn = 0; turn < 60; turn++) {
						for (const scene of [filtered, open]) {
							for (const r of scene.bodies) {
								if (r.body.isStatic === false) {
									r.body.vel.x = r.speed.x;
									// back and forth, so the bodies keep meeting
									r.body.velZ = r.speed.z * (turn % 20 < 10 ? 1 : -1);
								}
							}
						}
						step(filtered.world);
						stepUnfiltered(open.world);
						expect(
							filtered.bodies.map((r) => {
								return [r.pos.x, r.pos.y, r.pos.z, r.body.vel.y, r.body.velZ];
							}),
						).toEqual(
							open.bodies.map((r) => {
								return [r.pos.x, r.pos.y, r.pos.z, r.body.vel.y, r.body.velZ];
							}),
						);
						expect(filtered.heard).toEqual(open.heard);
					}
					contacts += filtered.heard.length;
				}
				expect(contacts).toBeGreaterThan(500);
			},
		);
	});

	describe("along depth", () => {
		/** a world sorted by depth: the bodies in it are told apart along z too */
		const makeWorld3d = () => {
			const world = makeWorld();
			world.sortOn = "depth";
			return world;
		};

		/** a body of the given shapes, its renderable at a point */
		const solid = (world, x, y, z, shapes, type = "dynamic") => {
			const r = new Renderable(0, 0, 10, 10);
			r.applyAnchorTransform = false;
			r.alwaysUpdate = true;
			r.bodyDef = { type, shapes: [].concat(shapes), gravityScale: 0 };
			world.addChild(r, 0);
			r.pos.set(x, y, z);
			return r;
		};

		// each centred on its renderable, and 20 deep: from -10 to 10
		const shapes = {
			Sphere: () => {
				return new Sphere(0, 0, 0, 10);
			},
			Capsule3d: () => {
				return new Capsule3d(0, 0, 0, 10, 40);
			},
			Box3d: () => {
				return new Box3d(0, 0, 0, 20, 20, 20);
			},
			// a wall across depth, 2 thick
			TriangleMesh3d: () => {
				return new TriangleMesh3d(
					[-10, -10, -10, 10, -10, -10, 10, 10, 10, -10, 10, 10],
					[0, 1, 2, 0, 2, 3],
				);
			},
		};
		const names = Object.keys(shapes);
		const pairs = names.flatMap((a) => {
			return names.map((b) => {
				return { a, b };
			});
		});

		it.each(pairs)(
			"a $a behind a $b, clear of it: no exact test",
			({ a, b }) => {
				const world = makeWorld3d();
				// one over the other on the screen, 21 apart along depth
				solid(world, 4000, 3000, 0, shapes[a]());
				solid(world, 4000, 3000, 21, shapes[b]());
				expect(
					exactTests(world, () => {
						step(world);
					}),
				).toBe(0);
			},
		);

		it.each(pairs)(
			"a $a behind a $b, into it by a hair: measured",
			({ a, b }) => {
				const world = makeWorld3d();
				solid(world, 4000, 3000, 0, shapes[a]());
				solid(world, 4000, 3000, 19.999, shapes[b]());
				expect(
					exactTests(world, () => {
						step(world);
					}),
				).toBeGreaterThan(0);
			},
		);

		it("a shape set off along depth is where the shape is, not its renderable", () => {
			const world = makeWorld3d();
			// the renderables 300 apart, the second one's ball brought back
			solid(world, 4000, 3000, 0, new Sphere(0, 0, 0, 10));
			const far = solid(world, 4000, 3000, 300, new Sphere(0, 0, -285, 10));
			const heard = [];
			far.onCollisionActive = () => {
				heard.push(true);
			};
			step(world);
			expect(heard.length).toBeGreaterThan(0);

			// and the other way: side by side, the ball sent away
			const apart = makeWorld3d();
			solid(apart, 4000, 3000, 0, new Sphere(0, 0, 0, 10));
			solid(apart, 4000, 3000, 5, new Sphere(0, 0, 300, 10));
			expect(
				exactTests(apart, () => {
					step(apart);
				}),
			).toBe(0);
		});

		it("a child of a container moved along depth is measured where it is", () => {
			const world = makeWorld3d();
			solid(world, 4000, 3000, 0, new Sphere(0, 0, 0, 10));
			const group = new Container(0, 0, 100, 100);
			group.anchorPoint.set(0, 0);
			world.addChild(group, 0);
			const child = new Renderable(0, 0, 10, 10);
			child.applyAnchorTransform = false;
			child.alwaysUpdate = true;
			child.bodyDef = { shapes: [new Sphere(0, 0, 0, 10)], gravityScale: 0 };
			group.addChild(child, 0);
			child.pos.set(4000, 3000, 300);
			// 300 behind, until its container brings it back
			group.pos.z = -285;
			const heard = [];
			child.onCollisionActive = () => {
				heard.push(true);
			};
			step(world);
			expect(heard.length).toBeGreaterThan(0);
		});

		it("a flat shape has no end along depth: it is measured however far", () => {
			const world = makeWorld3d();
			solid(world, 4000, 3000, 0, new Box3d(0, 0, 0, 20, 20, 20));
			const flat = solid(world, 4000, 3000, 900, new Rect(-10, -10, 20, 20));
			const heard = [];
			flat.onCollisionActive = () => {
				heard.push(true);
			};
			step(world);
			expect(heard.length).toBeGreaterThan(0);
		});

		it("a body with a flat shape among its solid ones has no end either", () => {
			const world = makeWorld3d();
			solid(world, 4000, 3000, 0, new Box3d(0, 0, 0, 20, 20, 20));
			// its ball is out of the way, its flat shape over the box
			const mixed = solid(world, 4000, 3000, 900, [
				new Sphere(200, 0, 0, 10),
				new Rect(-10, -10, 20, 20),
			]);
			const heard = [];
			mixed.onCollisionActive = () => {
				heard.push(true);
			};
			step(world);
			expect(heard.length).toBeGreaterThan(0);
		});

		it("a mesh is where its triangles are along depth, not where its renderable is", () => {
			// a wall 300 behind its renderable
			const wall = () => {
				return new TriangleMesh3d(
					[-50, -50, 300, -50, 50, 300, 50, 50, 300, 50, -50, 300],
					[0, 1, 2, 0, 2, 3],
				);
			};
			const near = makeWorld3d();
			solid(near, 4000, 3000, 0, wall(), "static");
			solid(near, 4000, 3000, 0, new Sphere(0, 0, 0, 10));
			expect(
				exactTests(near, () => {
					step(near);
				}),
			).toBe(0);

			const at = makeWorld3d();
			solid(at, 4000, 3000, 0, wall(), "static");
			solid(at, 4000, 3000, 295, new Sphere(0, 0, 0, 10));
			expect(
				exactTests(at, () => {
					step(at);
				}),
			).toBeGreaterThan(0);
		});

		it.each([
			{ first: "the wall that pushes it" },
			{ first: "the wall it is pushed into" },
		])(
			"a ball pushed along depth by one wall into another meets both in the step ($first added first)",
			({ first }) => {
				const scene = () => {
					const world = makeWorld3d();
					const heard = [];
					// behind the ball and 8 into it; and 2 clear of it in front
					const walls = [
						() => {
							return solid(
								world,
								4000,
								3000,
								-12,
								new Box3d(0, 0, 0, 100, 100, 20),
								"static",
							);
						},
						() => {
							return solid(
								world,
								4000,
								3000,
								21,
								new Box3d(0, 0, 0, 100, 100, 18),
								"static",
							);
						},
					];
					if (first === "the wall it is pushed into") {
						walls.reverse();
					}
					const made = walls.map((make) => {
						return make();
					});
					const ball = solid(world, 4000, 3000, 0, new Sphere(0, 0, 0, 10));
					ball.onCollisionActive = (response, other) => {
						heard.push([made.indexOf(other), response.normalZ, response.depth]);
					};
					return { world, ball, heard };
				};
				const filtered = scene();
				const open = scene();
				step(filtered.world);
				stepUnfiltered(open.world);
				expect(filtered.heard).toEqual(open.heard);
				expect(filtered.ball.pos.z).toBe(open.ball.pos.z);
				expect(filtered.heard.length).toBeGreaterThan(0);
			},
		);

		describe("a body changed by a handler in the middle of a step is measured again", () => {
			/**
			 * Three bodies in a row along depth: the first touches the second,
			 * and its handler changes the second, which the third, 200
			 * further, is then asked about. The second is a sensor, so the
			 * contact itself moves nothing.
			 */
			const scene = (change) => {
				const world = makeWorld3d();
				const first = solid(world, 4000, 3000, 0, new Sphere(0, 0, 0, 10));
				// (made before the second: bodies are stepped in the order they
				// were made, and the second, stepped in between, would be moved
				// by the velocity it is given and measured again for that)
				const third = solid(world, 4000, 3000, 215, new Sphere(0, 0, 0, 10));
				const group = new Container(0, 0, 100, 100);
				group.anchorPoint.set(0, 0);
				world.addChild(group, 0);
				const second = new Renderable(0, 0, 10, 10);
				second.applyAnchorTransform = false;
				second.alwaysUpdate = true;
				second.bodyDef = {
					shapes: [new Box3d(0, 0, 0, 20, 20, 20)],
					gravityScale: 0,
					isSensor: true,
				};
				group.addChild(second, 0);
				second.pos.set(4000, 3000, 15);
				let changed = false;
				first.onCollisionActive = (response, other) => {
					if (other === second && !changed) {
						changed = true;
						change(second, group);
					}
				};
				return { world, second, third };
			};

			// what the third body, being stepped, was measured against
			const measuredByThird = ({ world, second, third }) => {
				const collides = vi.spyOn(world.adapter.detector, "collides");
				try {
					step(world);
					return collides.mock.calls.filter(([a, b]) => {
						return a === third.body && b === second.body;
					}).length;
				} finally {
					collides.mockRestore();
				}
			};

			it("left alone, it is not measured against the third", () => {
				expect(measuredByThird(scene(() => {}))).toBe(0);
			});

			it.each([
				{
					what: "thrown along depth",
					change: (second) => {
						second.body.velZ = 300;
					},
				},
				{
					what: "thrown sideways",
					change: (second) => {
						second.body.vel.x = 300;
					},
				},
				{
					what: "thrown down",
					change: (second) => {
						second.body.vel.y = 300;
					},
				},
				{
					what: "moved along depth",
					change: (second) => {
						second.pos.z += 200;
					},
				},
				{
					what: "moved along depth with its container",
					change: (second, group) => {
						group.pos.z += 200;
					},
				},
				{
					what: "made flat",
					change: (second) => {
						second.body.removeShapeAt(0);
						second.body.addShape(new Rect(-10, -10, 20, 20));
					},
				},
			])("$what: measured against the third", ({ change }) => {
				expect(measuredByThird(scene(change))).toBeGreaterThan(0);
			});
		});

		it("a ball thrown along depth through a wall in one step is stopped by it", () => {
			const scene = () => {
				const world = makeWorld3d();
				// a wall across depth, facing the ball
				const wall = solid(
					world,
					4000,
					3000,
					0,
					new TriangleMesh3d(
						[-100, -100, 0, -100, 100, 0, 100, 100, 0, 100, -100, 0],
						[0, 1, 2, 0, 2, 3],
					),
					"static",
				);
				wall.body.shapes[0].backFaceCollision = true;
				const ball = solid(world, 4000, 3000, -150, new Sphere(0, 0, 0, 10));
				ball.bodyDef.maxVelocity = { x: 400, y: 400 };
				const heard = [];
				ball.onCollisionActive = (response) => {
					heard.push([response.normalZ, response.depth]);
				};
				return { world, ball, heard };
			};
			const filtered = scene();
			const open = scene();
			for (let turn = 0; turn < 3; turn++) {
				for (const s of [filtered, open]) {
					// from 150 before the wall to 150 after it
					s.ball.body.velZ = 300;
				}
				step(filtered.world);
				stepUnfiltered(open.world);
				expect(filtered.ball.pos.z).toBe(open.ball.pos.z);
				expect(filtered.heard).toEqual(open.heard);
			}
			expect(filtered.heard.length).toBeGreaterThan(0);
			// still on its side of the wall
			expect(filtered.ball.pos.z).toBeLessThan(0);
		});
	});
});
