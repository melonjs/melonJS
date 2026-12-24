/**
 * `response.impulse`: how hard a hit was. It has to be the change of momentum
 * Rapier made of the hit, for a ball, a box that spins, a body of several
 * shapes, a car on its wheels and a level made of triangles.
 */
import {
	Application,
	type BodyDefinition,
	Box3d,
	boot,
	type CollisionResponse,
	math,
	Renderable,
	Sphere,
	TriangleMesh3d,
	Vector3d,
	video,
	World,
} from "melonjs";
import { beforeAll, describe, expect, it } from "vitest";
import { Rapier3dAdapter } from "../src/index";

const FAST = 400;

class Thing extends Renderable {
	hits: (number | undefined)[] = [];
	active: (number | undefined)[] = [];

	onCollisionStart(response: CollisionResponse) {
		this.hits.push(response.impulse);
	}

	onCollisionActive(response: CollisionResponse) {
		this.active.push(response.impulse);
	}
}

type Options = ConstructorParameters<typeof Rapier3dAdapter>[0];

const scene = (options: Options = {}) => {
	const adapter = new Rapier3dAdapter({
		gravity: { x: 0, y: 0, z: 0 },
		...options,
	});
	const world = new World(0, 0, 800, 600, adapter);
	const add = (
		{ x = 0, y = 0, z = 0 },
		def: Partial<BodyDefinition> = {},
	): Thing => {
		const thing = new Thing(x, y, 10, 10);
		thing.alwaysUpdate = true;
		thing.bodyDef = {
			type: "dynamic",
			shapes: [new Sphere(0, 0, 0, 20)],
			friction: 0,
			restitution: 0,
			...def,
		};
		world.addChild(thing, z);
		return thing;
	};
	const send = (thing: Thing, x: number, y = 0, z = 0) => {
		adapter.setVelocity(thing, new Vector3d(x, y, z));
	};
	// run until the first hit: the momentum it gave each of them
	const untilHit = (...things: Thing[]) => {
		for (let i = 0; i < 400; i++) {
			const before = things.map((thing) => {
				return adapter.getVelocity3d(thing, new Vector3d());
			});
			world.update(16);
			if (things[0].hits.length > 0) {
				return things.map((thing, k) => {
					const now = adapter.getVelocity3d(thing, new Vector3d());
					return now.distance(before[k]) * massOf(thing);
				});
			}
		}
		throw new Error("they never hit");
	};
	return { adapter, world, add, send, untilHit };
};

const massOf = (thing: Renderable) => {
	return (thing.body as Rapier3dAdapter.Body).mass();
};

const sum = (hits: (number | undefined)[]) => {
	return hits.reduce<number>((total, hit) => {
		return total + (hit ?? Number.NaN);
	}, 0);
};

const expectSame = (impulse: number, momentum: number, share = 0.02) => {
	expect(momentum).toBeGreaterThan(0);
	expect(Math.abs(impulse - momentum) / momentum).toBeLessThan(share);
};

describe("Rapier3dAdapter: how hard a hit was, in response.impulse", () => {
	beforeAll(async () => {
		await Rapier3dAdapter.load();
		boot();
		const app = new Application(800, 600, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	for (const restitution of [0, 0.5, 1]) {
		for (const density of [0.2, 1, 5]) {
			it(`is what a hit changes: restitution ${restitution}, density ${density}`, () => {
				const { add, send, untilHit } = scene();
				const a = add({}, { restitution });
				const b = add({ z: 100 }, { restitution, density });
				send(a, 0, 0, FAST);
				const [ofA, ofB] = untilHit(a, b);
				expect(a.hits).toHaveLength(1);
				// the same push for both, whatever they weigh
				expect(a.hits[0]).toBe(b.hits[0]);
				expectSame(sum(a.hits), ofA);
				expectSame(sum(b.hits), ofB);
			});
		}
	}

	it("is in the unit of applyImpulse, whatever a meter is", () => {
		for (const pixelsPerMeter of [10, 32, 100]) {
			const { adapter, world, add, send, untilHit } = scene({ pixelsPerMeter });
			const a = add({});
			const wall = add(
				{ x: 100 },
				{ type: "static", shapes: [new Box3d(0, 0, 0, 20, 200, 200)] },
			);
			send(a, FAST);
			untilHit(a);
			const [impulse = 0] = a.hits;
			world.removeChildNow(wall);
			// the same push again sends it off as fast as it came
			adapter.applyImpulse(a, new Vector3d(-impulse, 0, 0));
			expect(adapter.getVelocity3d(a, new Vector3d()).x).toBeCloseTo(-FAST, -1);
		}
	});

	it("is less for a glancing hit, and twice as much at twice the speed", () => {
		const hit = (speed: number, aside: number) => {
			const { add, send, untilHit } = scene();
			const a = add({ y: aside });
			const b = add({ x: 100 });
			send(a, speed);
			const [momentum] = untilHit(a, b);
			expectSame(sum(a.hits), momentum);
			return sum(a.hits);
		};
		expectSame(hit(2 * FAST, 0), 2 * hit(FAST, 0));
		expect(hit(FAST, 34)).toBeLessThan(0.7 * hit(FAST, 0));
	});

	it("holds for boxes that hit at any angle, spinning", () => {
		let state = 11;
		const between = (low: number, high: number) => {
			state = (state * 1664525 + 1013904223) % 4294967296;
			return low + (state / 4294967296) * (high - low);
		};
		const misses: number[] = [];
		for (let i = 0; i < 60; i++) {
			const { adapter, add, send, untilHit } = scene();
			const things = [
				add(
					{ y: between(-15, 15) },
					{ shapes: [new Box3d(0, 0, 0, 40, 30, 50)] },
				),
				add({ x: 150 }, { shapes: [new Box3d(0, 0, 0, 40, 30, 50)] }),
			];
			for (const thing of things) {
				adapter.setAngularVelocity(
					thing,
					new Vector3d(between(-4, 4), between(-4, 4), between(-4, 4)),
				);
			}
			send(things[0], FAST);
			const [momentum] = untilHit(...things);
			misses.push(Math.abs(sum(things[0].hits) - momentum) / momentum);
		}
		misses.sort((a, b) => {
			return a - b;
		});
		expect(misses[54]).toBeLessThan(0.03);
		expect(misses[59]).toBeLessThan(0.15);
	});

	it("adds up over the shapes of a body that hit at once", () => {
		const { add, send, untilHit } = scene();
		const a = add(
			{},
			{ shapes: [new Sphere(0, 0, -30, 15), new Sphere(0, 0, 30, 15)] },
		);
		add(
			{ x: 100 },
			{ type: "static", shapes: [new Box3d(0, 0, 0, 20, 200, 200)] },
		);
		send(a, FAST);
		const [momentum] = untilHit(a);
		// one for each shape, and each its share
		expect(a.hits).toHaveLength(2);
		expectSame(a.hits[0] ?? 0, a.hits[1] ?? 0);
		expectSame(sum(a.hits), momentum);
	});

	it("is what a level made of triangles takes", () => {
		const { add, send, untilHit } = scene();
		// a wall in two triangles: the ball lands on the edge between them
		const a = add({});
		add(
			{ x: 100 },
			{
				type: "static",
				shapes: [
					new TriangleMesh3d(
						new Float32Array([
							0, -100, -100, 0, 100, -100, 0, 100, 100, 0, -100, 100,
						]),
						new Uint16Array([0, 1, 2, 0, 2, 3]),
					),
				],
			},
		);
		send(a, FAST);
		const [momentum] = untilHit(a);
		expectSame(sum(a.hits), momentum);
		expectSame(momentum, massOf(a) * FAST);
	});

	it("tells a car on its wheels how hard it was rammed", () => {
		const rammed = (speed: number) => {
			const { adapter, world, add, send, untilHit } = scene({
				gravity: { x: 0, y: 500, z: 0 },
			});
			add(
				{ y: 20 },
				{ type: "static", shapes: [new Box3d(0, 0, 0, 5000, 40, 5000)] },
			);
			const car = add({ y: -25 }, { shapes: [new Box3d(0, 0, 0, 40, 10, 70)] });
			adapter.addVehicle(car, {
				wheels: [-20, 20].flatMap((x) => {
					return [-26, 26].map((z) => {
						return { x, y: 8, z, radius: 10 };
					});
				}),
			});
			for (let i = 0; i < 60; i++) {
				world.update(16);
			}
			// it stands on its wheels, which touch the floor without a hit
			expect(car.hits).toEqual([]);
			// clear of the floor
			const rock = add(
				{ x: 150, y: car.pos.y },
				{ shapes: [new Sphere(0, 0, 0, 8)], gravityScale: 0 },
			);
			send(rock, -speed);
			const [ofRock] = untilHit(rock, car);
			expect(car.hits).toHaveLength(1);
			expect(car.hits[0]).toBe(rock.hits[0]);
			expectSame(sum(rock.hits), ofRock, 0.05);
			return sum(car.hits);
		};
		expect(rammed(2 * FAST)).toBeGreaterThan(1.8 * rammed(FAST));
	});

	it("is the same with a frame cut in steps", () => {
		const hit = (subSteps: number) => {
			const { add, send, untilHit } = scene({ subSteps });
			const a = add({});
			const b = add({ x: 100 });
			send(a, FAST);
			untilHit(a, b);
			return sum(a.hits);
		};
		expectSame(hit(4), hit(1));
	});

	it("is 0 for a sensor, and not given for a contact that goes on", () => {
		const { world, add, send } = scene({ gravity: { x: 0, y: 500, z: 0 } });
		const ball = add({ y: -60 });
		const zone = add({ y: -30 }, { type: "static", isSensor: true });
		add(
			{ y: 20 },
			{ type: "static", shapes: [new Box3d(0, 0, 0, 400, 40, 400)] },
		);
		send(ball, 0, 100);
		for (let i = 0; i < 90; i++) {
			world.update(16);
		}
		expect(zone.hits).toEqual([0]);
		expect(ball.hits).toHaveLength(2);
		expect(ball.active.length).toBeGreaterThan(0);
		expect(
			ball.active.every((impulse) => {
				return impulse === undefined;
			}),
		).toBe(true);
		expect(math.clamp(ball.hits.at(-1) ?? 0, 0, 1)).toBe(1);
	});
});
