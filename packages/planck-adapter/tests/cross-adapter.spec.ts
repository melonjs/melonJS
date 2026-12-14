/**
 * The same scenes, run on the built-in, matter, planck and Rapier adapters.
 *
 * Each case states what the `PhysicsAdapter` contract promises on every
 * backend, so a case that passes on one adapter and fails on another is a
 * bug in that adapter, not an expected difference. Lives in this package
 * because it is the one with every adapter available.
 *
 * - collision `depth` is the overlap in pixels (planck reported 0)
 * - a raycast finds a body made of several shapes (matter missed it)
 * - a body removed with `removeChildNow()` from a collision handler stops
 *   colliding (planck kept it as an invisible collider)
 * - the per-shape hooks get the same normal as the body hooks (matter's
 *   pointed the other way)
 * - `setFrictionAir()` at run time damps a body as the same `frictionAir`
 *   in its `bodyDef` does (planck left rotation undamped)
 * - a body with no `collisionMask` collides with every collision type
 *   (planck's default mask stopped at bit 15)
 * - a shape contact carries the SAT fields its type declares (the adapters
 *   left them out)
 * - a renderable with a body is not kinematic, so pointer events reach it,
 *   whether it was added to the world or registered with a direct
 *   `addBody()` (only the built-in cleared the flag)
 * - `getMaxVelocity()` reads no cap as no limit, and hands out a copy
 *   (matter and planck returned `{ 0, 0 }`, and the stored object)
 * - `load()` and `create()`, the static API every adapter shares: `create()`
 *   builds what the constructor builds, also for a subclass
 * - the shared contract: filtering, the event lifecycle, sensors,
 *   `isGrounded` (the built-in called a body never stepped grounded), the
 *   queries (the built-in and matter hit a body the ray starts inside), and a
 *   body removed mid-contact (matter never told its partner; every adapter
 *   told a body removed by its partner's handler about that contact)
 * - `world.setAdapter()` moves every body from any adapter to any other
 * - the world's broadphase, which pointer events search on every adapter,
 *   follows the bodies each adapter moves, and after a swap to another
 */

import { MatterAdapter } from "@melonjs/matter-adapter";
import { RapierAdapter } from "@melonjs/rapier2d-adapter";
import {
	Application,
	BuiltinAdapter,
	boot,
	Container,
	collision,
	Ellipse,
	input,
	type PhysicsAdapter,
	type PhysicsAdapterClass,
	Rect,
	Renderable,
	Vector2d,
	video,
	World,
} from "melonjs";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PlanckAdapter } from "../src/index";

type AnyAdapter =
	| BuiltinAdapter
	| MatterAdapter
	| PlanckAdapter
	| RapierAdapter;

interface Backend {
	name: string;
	/** a fresh adapter, at its own default gravity */
	make(): AnyAdapter;
	/** the adapter class, for the static API every adapter shares */
	klass: PhysicsAdapterClass<AnyAdapter>;
	/** constructor options, in this adapter's own form, that set a gravity */
	options: object;
	/** how many bodies the adapter's engine holds */
	bodyCount(adapter: PhysicsAdapter): number;
	/** velocities in pixels per second (planck, Rapier), else per 1/60 s step */
	perSecond: boolean;
	/** what `getMaxVelocity()` reads for a body given no cap */
	defaultMaxVelocity: number;
	/** whether a shape's own collisionType / collisionMask are honoured */
	perShapeFilters: boolean;
}

const BACKENDS: Backend[] = [
	{
		name: "builtin",
		make: () => {
			return new BuiltinAdapter();
		},
		klass: BuiltinAdapter,
		options: { gravity: new Vector2d(0, 0.5) },
		bodyCount: (adapter) => {
			return (adapter as BuiltinAdapter).bodies.size;
		},
		perSecond: false,
		// the built-in `Body` always has a cap
		defaultMaxVelocity: 490,
		perShapeFilters: true,
	},
	{
		name: "matter",
		make: () => {
			return new MatterAdapter();
		},
		klass: MatterAdapter,
		options: { gravity: { x: 0, y: 2 } },
		bodyCount: (adapter) => {
			const matter = adapter as MatterAdapter;
			return matter.matter.Composite.allBodies(matter.engine.world).length;
		},
		perSecond: false,
		defaultMaxVelocity: Infinity,
		perShapeFilters: false,
	},
	{
		name: "planck",
		make: () => {
			return new PlanckAdapter();
		},
		klass: PlanckAdapter,
		options: { gravity: { x: 0, y: 500 } },
		bodyCount: (adapter) => {
			return (adapter as PlanckAdapter).world.getBodyCount();
		},
		perSecond: true,
		defaultMaxVelocity: Infinity,
		perShapeFilters: true,
	},
	{
		name: "rapier",
		// Rapier is loaded in `beforeAll`, so the constructor can be used
		make: () => {
			return new RapierAdapter();
		},
		klass: RapierAdapter,
		options: { gravity: { x: 0, y: 500 } },
		bodyCount: (adapter) => {
			// a destroyed adapter has freed its Rapier world, bodies and all
			const bodies = (adapter as RapierAdapter).world.bodies as
				| { len(): number }
				| undefined;
			return bodies === undefined ? 0 : bodies.len();
		},
		perSecond: true,
		defaultMaxVelocity: Infinity,
		perShapeFilters: true,
	},
];

const FRAME_MS = 16;
const FLOOR_Y = 500;
const BOX = 32;

type Handlers = Renderable & {
	onCollisionStart?: (response: CollisionInfo, other: Renderable) => void;
	onCollisionActive?: (response: CollisionInfo, other: Renderable) => void;
	onCollisionEnd?: (response: CollisionInfo, other: Renderable) => void;
	onShapeCollisionStart?: (
		contact: ShapeContactInfo,
		other: Renderable,
	) => void;
};

interface CollisionInfo {
	normal: { x: number; y: number };
	depth: number;
}

interface ShapeContactInfo extends CollisionInfo {
	overlapN: { x: number; y: number };
	overlapV: { x: number; y: number };
	overlapZ: number;
	overlapNZ: number;
	normalZ: number;
}

// A renderable anchored at its top-left corner, so `pos` is the corner of
// its body, always updated so the built-in adapter integrates it.
const make = (
	x: number,
	y: number,
	w: number,
	h: number,
	def: Renderable["bodyDef"],
): Handlers => {
	const r = new Renderable(x, y, w, h) as Handlers;
	r.anchorPoint.set(0, 0);
	r.alwaysUpdate = true;
	r.bodyDef = def;
	return r;
};

const staticRect = (x: number, y: number, w: number, h: number): Handlers => {
	return make(x, y, w, h, { type: "static", shapes: [new Rect(0, 0, w, h)] });
};

const dynamicBox = (x: number, y: number): Handlers => {
	return make(x, y, BOX, BOX, {
		type: "dynamic",
		shapes: [new Rect(0, 0, BOX, BOX)],
		fixedRotation: true,
	});
};

// a frame, as the engine runs it (the built-in fills its broadphase here)
const run = (world: World, frames: number) => {
	for (let i = 0; i < frames; i++) {
		world.update(FRAME_MS);
	}
};

// the box rests on the floor: its bottom edge on the floor's top edge
const expectLanded = (box: Renderable) => {
	expect(box.pos.y + BOX).toBeGreaterThan(FLOOR_Y - 3);
	expect(box.pos.y + BOX).toBeLessThan(FLOOR_Y + 3);
};

// whether the world's broadphase names a renderable at a point
const names = (world: World, r: Renderable, x: number, y: number) => {
	return world.broadphase.retrieve(new Rect(x - 1, y - 1, 2, 2)).includes(r);
};

// the middle of a renderable, in the world
const middle = (r: Renderable) => {
	const b = r.getBounds();
	return { x: b.centerX, y: b.centerY };
};

// a press and a release at a point of the canvas (the world, unscrolled)
const press = (x: number, y: number) => {
	const canvas = app.renderer.getCanvas();
	const rect = canvas.getBoundingClientRect();
	for (const type of ["pointerdown", "pointerup"]) {
		canvas.dispatchEvent(
			new PointerEvent(type, {
				clientX: rect.left + (x * rect.width) / canvas.width,
				clientY: rect.top + (y * rect.height) / canvas.height,
				pointerId: 1,
				isPrimary: true,
				bubbles: true,
			}),
		);
	}
};

// the application the file runs in: its world takes the pointer events
let app: Application;

beforeAll(async () => {
	// Rapier's WebAssembly, compiled once for the whole file
	await RapierAdapter.load();
	boot();
	app = new Application(800, 600, {
		parent: "screen",
		scale: "auto",
		renderer: video.CANVAS,
	});
	await app.init();
});

describe.each(BACKENDS)("$name adapter", (backend) => {
	it("load() resolves, and create() builds what the constructor builds", async () => {
		const { klass, options } = backend;
		await expect(klass.load()).resolves.toBeUndefined();
		const created = await klass.create(options);
		const constructed = new klass(options);
		expect(created).toBeInstanceOf(klass);
		expect(created.physicLabel).toBe(constructed.physicLabel);
		// the options reached the constructor
		expect(created.gravity.y).toBeCloseTo(constructed.gravity.y, 6);
		expect(created.gravity.y).not.toBeCloseTo(backend.make().gravity.y, 6);
		// and the adapter runs a scene
		const world = new World(0, 0, 800, 600, created);
		world.addChild(staticRect(0, FLOOR_Y, 800, 64));
		const box = dynamicBox(384, 300);
		world.addChild(box);
		run(world, 240);
		expectLanded(box);
	});

	it("create() called on a subclass builds the subclass", async () => {
		const Base: PhysicsAdapterClass = backend.klass;
		class Custom extends Base {}
		const created = await Custom.create();
		expect(created).toBeInstanceOf(Custom);
	});

	it("reports how deep two bodies overlap, in pixels", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		world.addChild(staticRect(0, FLOOR_Y, 800, 64));
		// born 8px into the floor
		const box = dynamicBox(384, FLOOR_Y - BOX + 8);
		const depths: number[] = [];
		box.onCollisionStart = (response) => {
			depths.push(response.depth);
		};
		world.addChild(box);
		run(world, 1);
		expect(depths.length).toBe(1);
		expect(depths[0]).toBeGreaterThan(6);
		expect(depths[0]).toBeLessThan(12);
	});

	it("raycasts onto a body made of several shapes", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		const twin = make(300, 300, 80, 20, {
			type: "static",
			shapes: [new Rect(0, 0, 20, 20), new Rect(60, 0, 20, 20)],
		});
		world.addChild(twin);
		run(world, 1);
		const hit = world.adapter.raycast?.(
			new Vector2d(0, 310),
			new Vector2d(800, 310),
		);
		expect(hit?.renderable).toBe(twin);
		expect(hit?.point.x).toBeCloseTo(300, 0);
	});

	it("a body removed from a collision handler stops colliding", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		world.addChild(staticRect(0, FLOOR_Y, 800, 64));
		const ledge = staticRect(300, 300, 200, 20);
		world.addChild(ledge);
		const box = dynamicBox(384, 200);
		box.onCollisionStart = (_response, other) => {
			if (other === ledge) {
				world.removeChildNow(ledge);
			}
		};
		world.addChild(box);
		run(world, 240);
		// fell through where the ledge was, onto the floor
		expectLanded(box);
		expect(backend.bodyCount(world.adapter)).toBe(2);
	});

	it("the shape hooks get the same normal as the body hooks", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		world.addChild(staticRect(0, FLOOR_Y, 800, 64));
		const box = dynamicBox(384, 400);
		const bodyNormals: { x: number; y: number }[] = [];
		const shapeNormals: { x: number; y: number }[] = [];
		box.onCollisionStart = (response) => {
			bodyNormals.push({ ...response.normal });
		};
		box.onShapeCollisionStart = (contact) => {
			shapeNormals.push({ ...contact.normal });
		};
		world.addChild(box);
		run(world, 240);
		expect(bodyNormals.length).toBe(1);
		expect(shapeNormals.length).toBe(1);
		// the box must move up to leave the floor, from both hooks
		expect(bodyNormals[0].y).toBeLessThan(-0.7);
		expect(shapeNormals[0].x).toBeCloseTo(bodyNormals[0].x, 2);
		expect(shapeNormals[0].y).toBeCloseTo(bodyNormals[0].y, 2);
	});

	it("a shape contact carries the SAT fields its type declares", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		world.addChild(staticRect(0, FLOOR_Y, 800, 64));
		// born 8px into the floor, so the contact has a depth to scale by
		const box = dynamicBox(384, FLOOR_Y - BOX + 8);
		const contacts: ShapeContactInfo[] = [];
		box.onShapeCollisionStart = (c) => {
			// the contact is pooled: copy what is checked below
			contacts.push({
				normal: { ...c.normal },
				depth: c.depth,
				overlapN: { ...c.overlapN },
				overlapV: { ...c.overlapV },
				overlapZ: c.overlapZ,
				overlapNZ: c.overlapNZ,
				normalZ: c.normalZ,
			});
		};
		world.addChild(box);
		run(world, 1);
		expect(contacts.length).toBe(1);
		const c = contacts[0];
		expect(c.depth).toBeGreaterThan(6);
		// the builtin's convention: overlapN opposes normal, overlapV is
		// overlapN scaled by the depth, and a planar pair has no Z
		expect(c.overlapN.x).toBeCloseTo(-c.normal.x, 5);
		expect(c.overlapN.y).toBeCloseTo(-c.normal.y, 5);
		expect(c.overlapV.x).toBeCloseTo(c.overlapN.x * c.depth, 3);
		expect(c.overlapV.y).toBeCloseTo(c.overlapN.y * c.depth, 3);
		expect(Math.abs(c.overlapZ)).toBe(0);
		expect(Math.abs(c.overlapNZ)).toBe(0);
		expect(Math.abs(c.normalZ)).toBe(0);
	});

	it("a renderable with a body is not kinematic, so pointer events reach it", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		const box = dynamicBox(384, 100);
		expect(box.isKinematic).toBe(true);
		world.addChild(box);
		expect(box.isKinematic).toBe(false);
	});

	it("a direct addBody() clears isKinematic, as the built-in Body does", () => {
		const adapter = backend.make();
		new World(0, 0, 800, 600, adapter);
		// registered by the adapter alone, outside any container
		const r = new Renderable(0, 0, BOX, BOX);
		expect(r.isKinematic).toBe(true);
		adapter.addBody(r, { type: "dynamic", shapes: [new Rect(0, 0, BOX, BOX)] });
		expect(r.isKinematic).toBe(false);
	});

	it("getMaxVelocity() reads no cap as no limit, and hands out a copy", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		const box = dynamicBox(384, 100);
		world.addChild(box);
		const adapter = world.adapter;
		const read = () => {
			const cap = adapter.getMaxVelocity?.(box);
			expect(cap).toBeDefined();
			return cap as { x: number; y: number };
		};
		// no cap reads as no limit; the built-in `Body` always has one
		expect(read().x).toBe(backend.defaultMaxVelocity);
		expect(read().y).toBe(backend.defaultMaxVelocity);
		adapter.setMaxVelocity(box, { x: 5, y: 7 });
		const cap = read();
		expect(cap.x).toBe(5);
		expect(cap.y).toBe(7);
		cap.x = 99;
		expect(read().x).toBe(5);
	});

	it("a body with no collisionMask collides with every collision type", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		// no collisionType, no collisionMask: each adapter's defaults
		world.addChild(staticRect(0, FLOOR_Y, 800, 64));
		const box = dynamicBox(384, 400);
		// a user type past bit 15, as a game with many types defines
		box.bodyDef = {
			...box.bodyDef,
			collisionType: collision.types.USER << 9,
		};
		world.addChild(box);
		run(world, 240);
		expectLanded(box);
	});

	it("setFrictionAir() damps a body as the same bodyDef frictionAir does", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		const free = (x: number, frictionAir?: number) => {
			return make(x, 100, BOX, BOX, {
				type: "dynamic",
				shapes: [new Rect(0, 0, BOX, BOX)],
				fixedRotation: false,
				gravityScale: 0,
				frictionAir,
			});
		};
		const declared = free(100, 0.05);
		const assigned = free(500);
		world.addChild(declared);
		world.addChild(assigned);
		const adapter = world.adapter;
		adapter.setFrictionAir(assigned, 0.05);
		for (const r of [declared, assigned]) {
			adapter.setVelocity(r, new Vector2d(2, 0));
			adapter.setAngularVelocity?.(r, 0.1);
		}
		run(world, 30);
		const v1 = adapter.getVelocity(declared);
		const v2 = adapter.getVelocity(assigned);
		expect(v2.x).toBeCloseTo(v1.x, 4);
		expect(v2.y).toBeCloseTo(v1.y, 4);
		expect(adapter.getAngularVelocity?.(assigned)).toBeCloseTo(
			adapter.getAngularVelocity?.(declared) ?? Number.NaN,
			4,
		);
	});
});

// the same `bodyDef` and hooks, the same behaviour, on every backend
describe.each(BACKENDS)("$name adapter: the shared contract", (backend) => {
	let world: World;
	beforeEach(() => {
		world = new World(0, 0, 800, 600, backend.make());
	});
	const add = <T extends Renderable>(r: T): T => {
		world.addChild(r);
		return r;
	};
	// more body settings, before the renderable is added
	const withDef = <T extends Renderable>(r: T, extra: object): T => {
		r.bodyDef = { ...r.bodyDef, ...extra };
		return r;
	};
	// a velocity given in px/s, in the adapter's own unit
	const speed = (pxPerSecond: number) => {
		return backend.perSecond ? pxPerSecond : pxPerSecond / 60;
	};
	const { PLAYER_OBJECT, ENEMY_OBJECT, WORLD_SHAPE } = collision.types;

	it("collision types and masks filter, on all 32 bits", () => {
		const HIGH = collision.types.USER << 12;
		// each case in a world of its own
		const fallsThrough = (floor: object, faller: object) => {
			world = new World(0, 0, 800, 600, backend.make());
			add(withDef(staticRect(0, 300, 800, 20), floor));
			const b = add(withDef(dynamicBox(384, 200), faller));
			run(world, 90);
			return b.pos.y > 320;
		};
		const player = { collisionType: PLAYER_OBJECT };
		expect(
			fallsThrough(
				{ collisionType: WORLD_SHAPE },
				{ ...player, collisionMask: ENEMY_OBJECT },
			),
		).toBe(true);
		expect(
			fallsThrough(
				{ collisionType: WORLD_SHAPE },
				{ ...player, collisionMask: WORLD_SHAPE },
			),
		).toBe(false);
		// a user type from bit 16 up
		expect(fallsThrough({}, { collisionType: HIGH })).toBe(false);
		expect(
			fallsThrough({ collisionMask: PLAYER_OBJECT }, { collisionType: HIGH }),
		).toBe(true);
		// a mask of such a type only
		expect(
			fallsThrough({ collisionType: HIGH }, { ...player, collisionMask: HIGH }),
		).toBe(false);
		expect(
			fallsThrough(
				{ collisionType: WORLD_SHAPE },
				{ ...player, collisionMask: HIGH },
			),
		).toBe(true);
	});

	it("collisionType and collisionMask read back what was written", () => {
		const b = add(dynamicBox(100, 100));
		world.adapter.setCollisionType(b, ENEMY_OBJECT);
		world.adapter.setCollisionMask(b, WORLD_SHAPE);
		expect(b.body.collisionType).toBe(ENEMY_OBJECT);
		expect(b.body.collisionMask).toBe(WORLD_SHAPE);
		b.body.collisionType = PLAYER_OBJECT;
		expect(b.body.collisionType).toBe(PLAYER_OBJECT);
	});

	it("start once, active while touching, end once; the landing normal points up", () => {
		add(staticRect(0, FLOOR_Y, 800, 64));
		const b = add(dynamicBox(384, 400));
		const log: string[] = [];
		let normalY = 0;
		b.onCollisionStart = (r) => {
			log.push("start");
			normalY = r.normal.y;
		};
		b.onCollisionActive = () => {
			if (log.at(-1) !== "active") log.push("active");
		};
		b.onCollisionEnd = () => {
			log.push("end");
		};
		run(world, 120);
		world.adapter.setVelocity(b, new Vector2d(0, -speed(600)));
		run(world, 10);
		expect(log).toEqual(["start", "active", "end"]);
		expect(normalY).toBeLessThan(-0.7);
	});

	it("a partner hears the end when the other body is removed", () => {
		const floor = add(staticRect(0, FLOOR_Y, 800, 64));
		const b = add(dynamicBox(384, 400));
		let ended = 0;
		b.onCollisionEnd = () => {
			ended++;
		};
		run(world, 120);
		world.removeChildNow(floor);
		run(world, 5);
		expect(ended).toBe(1);
	});

	it("a body removed by its partner's handler hears nothing more", () => {
		add(staticRect(0, FLOOR_Y, 800, 64));
		const ledge = add(staticRect(300, 300, 200, 20));
		const b = add(dynamicBox(384, 200));
		const removed = new Set<Renderable>();
		const late: string[] = [];
		// whichever side is told first removes the other, which must then
		// not be told about a contact it is no longer part of
		const meet = (self: Renderable, other: Renderable) => {
			if (removed.has(self)) {
				late.push(self === b ? "box" : "ledge");
			} else if (!removed.has(other)) {
				removed.add(other);
				world.removeChildNow(other);
			}
		};
		b.onCollisionStart = (_r, other) => {
			if (other === ledge) meet(b, ledge);
		};
		ledge.onCollisionStart = (_r, other) => {
			if (other === b) meet(ledge, b);
		};
		run(world, 90);
		expect(removed.size).toBe(1);
		expect(late).toEqual([]);
	});

	it("a sensor reports the contact and pushes nothing", () => {
		const zone = add(
			withDef(staticRect(300, 300, 200, 100), { isSensor: true }),
		);
		const b = add(dynamicBox(384, 100));
		let started = 0;
		b.onCollisionStart = () => {
			started++;
		};
		run(world, 150);
		expect(started).toBeGreaterThan(0);
		expect(b.pos.y).toBeGreaterThan(zone.pos.y + 100);
	});

	it("isGrounded: on a floor, not in the air, not against a wall", () => {
		add(staticRect(0, FLOOR_Y, 800, 64));
		add(staticRect(600, 0, 20, FLOOR_Y));
		const b = add(dynamicBox(200, 300));
		expect(world.adapter.isGrounded?.(b)).toBe(false);
		run(world, 120);
		expect(world.adapter.isGrounded?.(b)).toBe(true);
		const side = add(withDef(dynamicBox(560, 100), { gravityScale: 0 }));
		world.adapter.setVelocity(side, new Vector2d(speed(300), 0));
		run(world, 10);
		expect(world.adapter.isGrounded?.(side)).toBe(false);
	});

	it("raycast finds the first body, its surface, normal and fraction", () => {
		const target = add(staticRect(400, 280, 40, 40));
		run(world, 1);
		const hit = world.adapter.raycast?.(
			new Vector2d(100, 300),
			new Vector2d(700, 300),
		);
		expect(hit?.renderable).toBe(target);
		expect(hit?.point.x).toBeCloseTo(400, 0);
		expect(hit?.normal.x).toBeCloseTo(-1, 2);
		expect(hit?.fraction).toBeCloseTo(0.5, 2);
	});

	it("raycast skips a body the ray starts inside, a box or a circle", () => {
		add(staticRect(80, 280, 40, 40));
		add(
			make(80, 380, 40, 40, {
				type: "static",
				shapes: [new Ellipse(20, 20, 40, 40)],
			}),
		);
		const target = add(staticRect(400, 280, 40, 140));
		run(world, 1);
		// one ray from the box's centre, one from the circle's
		for (const y of [300, 400]) {
			const hit = world.adapter.raycast?.(
				new Vector2d(100, y),
				new Vector2d(700, y),
			);
			expect(hit?.renderable).toBe(target);
		}
	});

	it("queryAABB returns each overlapping body once", () => {
		const a = add(
			make(100, 100, 40, 40, {
				type: "static",
				shapes: [new Rect(0, 0, 20, 40), new Rect(20, 0, 20, 40)],
			}),
		);
		add(staticRect(600, 100, 40, 40));
		run(world, 1);
		expect(world.adapter.queryAABB(new Rect(90, 90, 100, 100))).toEqual([a]);
	});

	it("setStatic stops a body, and lets it go again", () => {
		const b = add(dynamicBox(100, 100));
		world.adapter.setStatic(b, true);
		run(world, 30);
		expect(b.pos.y).toBeCloseTo(100, 3);
		world.adapter.setStatic(b, false);
		run(world, 30);
		expect(b.pos.y).toBeGreaterThan(110);
	});

	it("updateShape changes the shape and keeps the velocity", () => {
		const b = add(withDef(dynamicBox(100, 100), { gravityScale: 0 }));
		world.adapter.setVelocity(b, new Vector2d(speed(90), 0));
		world.adapter.updateShape?.(b, [new Rect(0, 0, 32, 64)]);
		expect(world.adapter.getVelocity(b).x).toBeCloseTo(speed(90), 3);
		let top = Number.POSITIVE_INFINITY;
		let bottom = Number.NEGATIVE_INFINITY;
		for (const shape of world.adapter.getBodyShapes(b)) {
			const bounds = shape.getBounds();
			top = Math.min(top, bounds.top);
			bottom = Math.max(bottom, bounds.bottom);
		}
		expect(bottom - top).toBeCloseTo(64, 0);
	});
});

// where a shape's own collision settings are honoured
describe.each(
	BACKENDS.filter((b) => {
		return b.perShapeFilters;
	}),
)("$name adapter: per-shape collision settings", (backend) => {
	it("body.collisionType reads the first shape's own type", () => {
		const world = new World(0, 0, 800, 600, backend.make());
		const first = new Rect(0, 0, 32, 32);
		const second = new Rect(32, 0, 32, 32);
		Object.assign(first, { collisionType: collision.types.ENEMY_OBJECT });
		Object.assign(second, { collisionType: collision.types.WORLD_SHAPE });
		const r = make(100, 100, 64, 32, {
			type: "static",
			shapes: [first, second],
		});
		world.addChild(r);
		expect(r.body.collisionType).toBe(collision.types.ENEMY_OBJECT);
	});
});

// The world's broadphase is the engine's own (the built-in physics collides
// through it), and pointer events search it on every adapter: while one is
// registered, the world keeps it up to date whichever adapter moves the
// bodies, each filed by its renderable's bounds.
describe.each(BACKENDS)("$name adapter: the world's broadphase", (backend) => {
	let world: World;
	let box: Handlers;
	const listener = () => {};
	beforeEach(() => {
		world = new World(0, 0, 800, 600, backend.make());
		world.addChild(staticRect(0, FLOOR_Y, 800, 64));
		box = dynamicBox(384, 100);
		world.addChild(box);
		input.registerPointerEvent("pointerdown", box, listener);
	});
	afterEach(() => {
		input.releasePointerEvent("pointerdown", box, listener);
	});

	it("names a falling body where it lands, and no longer where it was", () => {
		run(world, 1);
		const start = middle(box);
		expect(names(world, box, start.x, start.y)).toBe(true);
		run(world, 240);
		expectLanded(box);
		const end = middle(box);
		expect(names(world, box, end.x, end.y)).toBe(true);
		expect(names(world, box, start.x, start.y)).toBe(false);
	});

	it("no longer names a body taken out of the world", () => {
		run(world, 1);
		const { x, y } = middle(box);
		world.removeChildNow(box);
		expect(names(world, box, x, y)).toBe(false);
		run(world, 1);
		expect(names(world, box, x, y)).toBe(false);
	});

	it("brings a press to a body where it landed, and not where it was", () => {
		// in the application's own world, which pointer events go to
		const game = app.world;
		game.setAdapter(backend.make());
		const floor = staticRect(0, FLOOR_Y, 800, 64);
		const falling = dynamicBox(384, 100);
		game.addChild(floor);
		game.addChild(falling);
		let presses = 0;
		const onPress = () => {
			presses++;
		};
		input.registerPointerEvent("pointerdown", falling, onPress);
		try {
			run(game, 1);
			const start = middle(falling);
			run(game, 240);
			expectLanded(falling);
			const end = middle(falling);
			press(end.x, end.y);
			expect(presses).toBe(1);
			press(start.x, start.y);
			expect(presses).toBe(1);
		} finally {
			input.releasePointerEvent("pointerdown", falling, onPress);
			game.removeChildNow(falling);
			game.removeChildNow(floor);
			game.setAdapter(new BuiltinAdapter());
		}
	});
});

/** every ordered pair of backends */
const PAIRS = BACKENDS.flatMap((from) => {
	// every pair, a swap to another instance of the same adapter included
	return BACKENDS.map((to) => {
		return { from, to, name: `${from.name} to ${to.name}` };
	});
});

describe.each(PAIRS)("world.setAdapter(): $name", ({ from, to }) => {
	/** a floor, and a falling box one level down, as in a group */
	const scene = () => {
		const source = from.make();
		const target = to.make();
		const world = new World(0, 0, 800, 600, source);
		world.addChild(staticRect(0, FLOOR_Y, 800, 64));
		const box = dynamicBox(384, 300);
		const group = new Container(0, 0, 800, 600);
		group.addChild(box);
		world.addChild(group);
		return { world, box, source, target };
	};

	it("moves every body over, and the game carries on", () => {
		const { world, box, source, target } = scene();
		let starts = 0;
		box.onCollisionStart = () => {
			starts++;
		};
		run(world, 5);
		const y = box.pos.y;
		expect(y).toBeGreaterThan(300);
		expect(from.bodyCount(source)).toBe(2);

		world.setAdapter(target);
		expect(world.adapter).toBe(target);
		expect(world.physic).toBe(target.physicLabel);
		// the source is emptied, the target holds both bodies, where they were
		expect(from.bodyCount(source)).toBe(0);
		expect(to.bodyCount(target)).toBe(2);
		expect(box.pos.y).toBeCloseTo(y, 3);
		// and at rest: nothing carries over from the old simulation
		const v = world.adapter.getVelocity(box);
		expect(Math.hypot(v.x, v.y)).toBeLessThan(1e-6);

		run(world, 240);
		expectLanded(box);
		// the landing is reported by the new adapter, to the same renderable
		expect(starts).toBe(1);
	});

	it("the world's broadphase follows the box across the swap", () => {
		const { world, box, target } = scene();
		// (a pointer event keeps it up to date on every adapter)
		const listener = () => {};
		input.registerPointerEvent("pointerdown", box, listener);
		try {
			run(world, 1);
			const start = middle(box);
			run(world, 4);
			world.setAdapter(target);
			run(world, 240);
			expectLanded(box);
			const end = middle(box);
			expect(names(world, box, end.x, end.y)).toBe(true);
			expect(names(world, box, start.x, start.y)).toBe(false);
		} finally {
			input.releasePointerEvent("pointerdown", box, listener);
		}
	});

	it("an adapter swapped out works again when swapped back in", () => {
		const { world, box, source, target } = scene();
		world.setAdapter(target);
		world.setAdapter(source);
		expect(world.adapter).toBe(source);
		expect(from.bodyCount(source)).toBe(2);
		expect(to.bodyCount(target)).toBe(0);
		run(world, 240);
		expectLanded(box);
	});

	it("a swap from a collision handler happens once the step ends", () => {
		const { world, box, source, target } = scene();
		// the adapter active in each call: the source's step, then the
		// target's first, which finds the box already touching the floor
		const seen: unknown[] = [];
		box.onCollisionStart = () => {
			world.setAdapter(target);
			seen.push(world.adapter);
		};
		run(world, 240);
		expect(seen[0]).toBe(source);
		expect(world.adapter).toBe(target);
		// nothing left behind in the source
		expect(from.bodyCount(source)).toBe(0);
		expect(to.bodyCount(target)).toBe(2);
		expectLanded(box);
	});
});
