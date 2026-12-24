/**
 * What every 2D physics adapter has to say of `response.impulse`: the change
 * of momentum the physics engine itself then makes. Each adapter's
 * `tests/impact.spec.ts` runs these on its own engine.
 */
import { Ellipse, Rect, Renderable, Vector2d, World } from "melonjs";

const SIZE = 40;

/** a repeatable random number from 0 to 1 */
const seeded = (seed) => {
	let state = seed;
	return () => {
		state = (state * 1664525 + 1013904223) % 4294967296;
		return state / 4294967296;
	};
};

/**
 * @param {object} vitest - its `it` and `expect`
 * @param {object} engine - the adapter under test
 * @param {(options: any) => object} engine.create - makes one
 * @param {(body: any) => number} engine.massOf - a body's mass
 * @param {number} engine.fast - a fast speed, in the adapter's unit
 * @param {number} engine.spin - a fast spin, in the adapter's unit
 */
export function impactChecks({ it, expect }, { create, massOf, fast, spin }) {
	const start = (options = {}) => {
		const adapter = create({ gravity: { x: 0, y: 0 }, ...options });
		return { adapter, world: new World(0, 0, 2000, 2000, adapter) };
	};

	/** A thing with a body, that writes down each hit it is told of. */
	const add = ({ world }, x, y, def = {}) => {
		const thing = new Renderable(x, y, SIZE, SIZE);
		thing.anchorPoint.set(0, 0);
		thing.alwaysUpdate = true;
		thing.bodyDef = {
			type: "dynamic",
			shapes: [new Ellipse(SIZE / 2, SIZE / 2, SIZE, SIZE)],
			friction: 0,
			frictionAir: 0,
			restitution: 0,
			...def,
		};
		thing.hits = [];
		thing.onCollisionStart = (response) => {
			thing.hits.push(response.impulse);
		};
		thing.active = [];
		thing.onCollisionActive = (response) => {
			thing.active.push(response.impulse);
		};
		world.addChild(thing);
		return thing;
	};
	const box = () => {
		return [new Rect(0, 0, SIZE, SIZE)];
	};

	/** Run until the first hit: how much momentum each one gained in it. */
	const untilHit = ({ adapter, world }, things) => {
		for (let i = 0; i < 400; i++) {
			const before = things.map((thing) => {
				return adapter.getVelocity(thing, new Vector2d());
			});
			world.update(16);
			if (things[0].hits.length > 0) {
				return things.map((thing, k) => {
					const change = adapter
						.getVelocity(thing, new Vector2d())
						.distance(before[k]);
					return change * massOf(thing.body);
				});
			}
		}
		throw new Error("they never hit");
	};

	/** as close as an iterative solver gets */
	const expectSame = (impulse, momentum, share = 0.02) => {
		expect(Math.abs(impulse - momentum)).toBeLessThan(
			share * Math.max(momentum, 1e-9),
		);
	};

	for (const restitution of [0, 0.5, 1]) {
		for (const density of [0.2, 1, 5]) {
			it(`is what a hit changes: restitution ${restitution}, density ${density}`, () => {
				const run = start();
				const a = add(run, 100, 100, { restitution });
				const b = add(run, 200, 100, { restitution, density });
				run.adapter.setVelocity(a, new Vector2d(fast, 0));
				const [ofA, ofB] = untilHit(run, [a, b]);
				expect(a.hits).toHaveLength(1);
				expect(b.hits).toHaveLength(1);
				// the same push for both, whatever they weigh
				expect(a.hits[0]).toBe(b.hits[0]);
				expect(a.hits[0]).toBeGreaterThan(0);
				expectSame(a.hits[0], ofA);
				expectSame(b.hits[0], ofB);
			});
		}
	}

	it("counts the speed of both", () => {
		const hit = (speedOfB) => {
			const run = start();
			const a = add(run, 100, 100);
			const b = add(run, 250, 100);
			run.adapter.setVelocity(a, new Vector2d(fast, 0));
			run.adapter.setVelocity(b, new Vector2d(speedOfB, 0));
			untilHit(run, [a, b]);
			return a.hits[0];
		};
		const standing = hit(0);
		expectSame(hit(-fast), 2 * standing);
		expectSame(hit(fast / 2), standing / 2);
	});

	it("is what a wall takes, on a face with two contact points", () => {
		const run = start();
		const thing = add(run, 100, 100, { shapes: box() });
		const wall = add(run, 300, 0, {
			type: "static",
			shapes: [new Rect(0, 0, 50, 400)],
		});
		run.adapter.setVelocity(thing, new Vector2d(fast, 0));
		const [momentum] = untilHit(run, [thing]);
		expectSame(thing.hits[0], momentum);
		expect(wall.hits[0]).toBe(thing.hits[0]);
		// it stopped: all it had
		expectSame(thing.hits[0], massOf(thing.body) * fast);
	});

	it("is less for a glancing hit", () => {
		const hit = (aside) => {
			const run = start();
			const a = add(run, 100, 100 + aside);
			const b = add(run, 200, 100);
			run.adapter.setVelocity(a, new Vector2d(fast, 0));
			const [momentum] = untilHit(run, [a, b]);
			expectSame(a.hits[0], momentum);
			return a.hits[0];
		};
		const full = hit(0);
		expect(hit(20)).toBeLessThan(0.95 * full);
		expect(hit(34)).toBeLessThan(0.7 * full);
	});

	it("is less for a body that can spin out of the way", () => {
		const hit = (fixedRotation) => {
			const run = start();
			const a = add(run, 100, 100);
			const b = add(run, 200, 118, { shapes: box(), fixedRotation });
			run.adapter.setVelocity(a, new Vector2d(fast, 0));
			const [momentum] = untilHit(run, [a, b]);
			expectSame(a.hits[0], momentum);
			return a.hits[0];
		};
		expect(hit(false)).toBeLessThan(0.98 * hit(true));
	});

	it("holds for boxes that hit at any angle, spinning", () => {
		const random = seeded(7);
		const between = (low, high) => {
			return low + random() * (high - low);
		};
		const misses = [];
		for (let i = 0; i < 60; i++) {
			const run = start();
			const def = () => {
				return {
					shapes: box(),
					restitution: between(0, 0.8),
					density: between(0.3, 3),
				};
			};
			const a = add(run, 100, 100 + between(-20, 20), def());
			const b = add(run, 260, 100, def());
			for (const thing of [a, b]) {
				run.adapter.setAngle(thing, between(0, Math.PI));
				run.adapter.setAngularVelocity(thing, between(-spin, spin));
			}
			run.adapter.setVelocity(a, new Vector2d(fast, 0));
			run.adapter.setVelocity(b, new Vector2d(between(-fast, fast / 4), 0));
			const [momentum] = untilHit(run, [a, b]);
			misses.push(Math.abs(a.hits[0] - momentum) / momentum);
		}
		misses.sort((x, y) => {
			return x - y;
		});
		// most to the percent, and none far off
		expect(misses[Math.floor(misses.length * 0.9)]).toBeLessThan(0.03);
		expect(misses.at(-1)).toBeLessThan(0.15);
	});

	it("is the same with a frame cut in steps", () => {
		const hit = (subSteps) => {
			const run = start({ subSteps });
			const a = add(run, 100, 100);
			const b = add(run, 200, 100);
			run.adapter.setVelocity(a, new Vector2d(fast, 0));
			untilHit(run, [a, b]);
			return a.hits[0];
		};
		expectSame(hit(4), hit(1));
	});

	it("is 0 for a sensor, which nothing bounces off", () => {
		const run = start();
		const a = add(run, 100, 100);
		const b = add(run, 200, 100, { isSensor: true });
		run.adapter.setVelocity(a, new Vector2d(fast, 0));
		untilHit(run, [a, b]);
		expect(a.hits).toEqual([0]);
		expect(b.hits).toEqual([0]);
	});

	it("is of the hit alone: not of a contact that goes on", () => {
		const run = start({ gravity: { x: 0, y: 1 } });
		const thing = add(run, 100, 100, { shapes: box() });
		add(run, 0, 141, {
			type: "static",
			density: 1,
			shapes: [new Rect(0, 0, 400, 50)],
		});
		run.adapter.setVelocity(thing, new Vector2d(0, fast / 10));
		untilHit(run, [thing]);
		for (let i = 0; i < 10; i++) {
			run.world.update(16);
		}
		expect(thing.active.length).toBeGreaterThan(0);
		expect(
			thing.active.every((impulse) => {
				return impulse === undefined;
			}),
		).toBe(true);
	});

	it("is known when a hook takes the other one out", () => {
		const run = start();
		const a = add(run, 100, 100);
		const b = add(run, 200, 100);
		const seen = [];
		a.onCollisionStart = (response, other) => {
			seen.push(response.impulse);
			run.world.removeChildNow(other);
		};
		run.adapter.setVelocity(a, new Vector2d(fast, 0));
		for (let i = 0; i < 60; i++) {
			run.world.update(16);
		}
		expect(seen).toHaveLength(1);
		expect(seen[0]).toBeGreaterThan(0);
		expect(b.hits.length).toBeLessThanOrEqual(1);
	});
}
