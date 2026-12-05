/**
 * `raycast3d(from, to, options)`: what a ray may meet.
 *
 * A ray meets the nearest thing in its way, the object it is cast from
 * included. `collisionMask` keeps it to bodies of the given collision types,
 * as a body's own `collisionMask` does for what it collides with, and
 * `exclude` leaves renderables out by name: the two ways to ask "what is the
 * floor under this character", which the character itself is in the way of.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	Body,
	Box3d,
	BuiltinAdapter,
	boot,
	Capsule3d,
	collision,
	Renderable,
	Sphere,
	TriangleMesh3d,
	Vector2d,
	video,
	World,
} from "../src/index.js";

const T = collision.types;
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

const makeWorld = () => {
	const adapter = new BuiltinAdapter({ gravity: new Vector2d(0, 0) });
	const world = new World(0, 0, 800, 600, adapter);
	world.sortOn = "depth";
	return world;
};

/** a renderable anchored at its corner, with a body of the given shape and type */
const add = (world, x, y, z, w, h, shape, type) => {
	const r = new Renderable(x, y, w, h);
	r.anchorPoint.set(0, 0);
	r.isKinematic = false;
	if (shape !== undefined) {
		r.body = new Body(r, shape);
		r.body.collisionType = type;
	}
	world.addChild(r, z);
	return r;
};

/**
 * A character over a coin over a floor, one above the other, and a sign with
 * no body between the last two: straight down from the character's middle, a
 * ray meets them in that order.
 */
const stack = () => {
	const world = makeWorld();
	const hero = add(
		world,
		280,
		100,
		0,
		40,
		80,
		new Capsule3d(20, 40, 0, 20, 80),
		T.PLAYER_OBJECT,
	);
	const coin = add(
		world,
		290,
		200,
		0,
		20,
		20,
		new Sphere(10, 10, 0, 10),
		T.COLLECTABLE_OBJECT,
	);
	const sign = add(world, 280, 250, 0, 40, 20);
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
		T.WORLD_SHAPE,
	);
	const crate = add(
		world,
		280,
		400,
		0,
		40,
		40,
		new Box3d(20, 20, 0, 40, 40, 40),
		T.WORLD_SHAPE,
	);
	world.update(16);
	const down = (options) => {
		return world.adapter.raycast3d(
			{ x: 300, y: 140, z: 0 },
			{ x: 300, y: 600, z: 0 },
			options,
		);
	};
	return { world, hero, coin, sign, floor, crate, down };
};

describe("raycast3d: what a ray may meet", () => {
	it("with no options, the nearest thing in its way: the object it starts in", () => {
		const { hero, down } = stack();
		const hit = down();
		expect(hit.renderable).toBe(hero);
		expect(hit.fraction).toBe(0);
		// and the same with options that say nothing
		expect(down({}).renderable).toBe(hero);
		expect(down(undefined).renderable).toBe(hero);
	});

	describe("collisionMask", () => {
		it("the floor under a character: only what is of the level", () => {
			const { floor, down } = stack();
			const hit = down({ collisionMask: T.WORLD_SHAPE });
			expect(hit.renderable).toBe(floor);
			expect(hit.point.y).toBeCloseTo(300, 6);
			expect(hit.normal.y).toBeCloseTo(-1, 6);
		});

		it("several types at once: the nearest of them", () => {
			const { coin, down } = stack();
			const hit = down({
				collisionMask: T.WORLD_SHAPE | T.COLLECTABLE_OBJECT,
			});
			expect(hit.renderable).toBe(coin);
			expect(hit.point.y).toBeCloseTo(200, 6);
		});

		it("what has no body has no type: it is not met", () => {
			const { sign, floor, world } = stack();
			// from under the coin: the sign is the first thing in the way
			const from = { x: 300, y: 230, z: 0 };
			const to = { x: 300, y: 600, z: 0 };
			expect(world.adapter.raycast3d(from, to).renderable).toBe(sign);
			// with a mask, of every type there is, the ray goes through it
			const masked = world.adapter.raycast3d(from, to, {
				collisionMask: T.ALL_OBJECT,
			});
			expect(masked.renderable).toBe(floor);
		});

		it("a mask of nothing meets nothing, and one nothing here has, nothing", () => {
			const { down } = stack();
			expect(down({ collisionMask: T.NO_OBJECT })).toBeNull();
			expect(down({ collisionMask: T.PROJECTILE_OBJECT })).toBeNull();
		});

		it("a body whose type is changed is met by its new one", () => {
			const { floor, crate, down } = stack();
			floor.body.collisionType = T.ENEMY_OBJECT;
			expect(down({ collisionMask: T.WORLD_SHAPE }).renderable).toBe(crate);
			expect(down({ collisionMask: T.ENEMY_OBJECT }).renderable).toBe(floor);
		});
	});

	describe("exclude", () => {
		it("one renderable left out: the next thing in the way", () => {
			const { hero, coin, down } = stack();
			expect(down({ exclude: hero }).renderable).toBe(coin);
		});

		it("several left out", () => {
			const { hero, coin, sign, floor, crate, down } = stack();
			expect(down({ exclude: [hero, coin] }).renderable).toBe(sign);
			expect(down({ exclude: [hero, coin, sign] }).renderable).toBe(floor);
			expect(down({ exclude: [hero, coin, sign, floor] }).renderable).toBe(
				crate,
			);
			expect(down({ exclude: [hero, coin, sign, floor, crate] })).toBeNull();
		});

		it("a list of none leaves nothing out", () => {
			const { hero, down } = stack();
			expect(down({ exclude: [] }).renderable).toBe(hero);
		});

		it("the list is not kept, nor changed", () => {
			const { hero, coin, down } = stack();
			const list = [hero];
			down({ exclude: list });
			expect(list).toEqual([hero]);
			// (another ray, with nothing left out, meets the hero again)
			expect(down().renderable).toBe(hero);
			list.push(coin);
			expect(down({ exclude: list }).renderable).not.toBe(coin);
		});
	});

	it("both together: of the allowed types, less what is left out", () => {
		const { floor, crate, down } = stack();
		const hit = down({ collisionMask: T.WORLD_SHAPE, exclude: floor });
		expect(hit.renderable).toBe(crate);
		expect(hit.point.y).toBeCloseTo(400, 6);
	});

	it("a hit is the same with a filter as without, for what is met either way", () => {
		const { hero, coin, sign, down } = stack();
		const plain = down({ exclude: [hero, coin, sign] });
		const masked = down({ collisionMask: T.WORLD_SHAPE });
		expect(masked.renderable).toBe(plain.renderable);
		expect(masked.fraction).toBe(plain.fraction);
		expect(masked.point.y).toBe(plain.point.y);
		expect(masked.normal.y).toBe(plain.normal.y);
	});
});
