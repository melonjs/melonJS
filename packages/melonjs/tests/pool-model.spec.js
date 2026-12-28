import { describe, expect, it } from "vitest";
import { createPool, releaseToOwningPool } from "../src/system/pool.ts";

/**
 * What a pool promises, whatever it keeps its objects in.
 */
const makePool = (log = []) => {
	let made = 0;
	const pool = createPool((value) => {
		const instance = { id: made++, value };
		return {
			instance,
			reset(next) {
				log.push(`reset ${instance.id}`);
				instance.value = next;
			},
			release() {
				log.push(`release ${instance.id}`);
			},
		};
	});
	return pool;
};

describe("a pool", () => {
	it("lends first what has been idle the longest", () => {
		const pool = makePool();
		const [a, b, c] = [1, 2, 3].map((value) => {
			return pool.get(value);
		});
		pool.release(b);
		pool.release(c);
		pool.release(a);
		expect([pool.get(4), pool.get(5), pool.get(6)]).toEqual([b, c, a]);
		expect([b.value, c.value, a.value]).toEqual([4, 5, 6]);
		expect(pool.get(7).id).toBe(3);
	});

	it("calls release, then reset, once each time around", () => {
		const log = [];
		const pool = makePool(log);
		const object = pool.get(1);
		expect(log).toEqual([]);
		pool.release(object);
		pool.get(2);
		pool.release(object);
		expect(log).toEqual(["release 0", "reset 0", "release 0"]);
	});

	it("refuses an object it already has, and is none the worse for it", () => {
		const pool = makePool();
		const object = pool.get(1);
		pool.release(object);
		expect(() => {
			pool.release(object);
		}).toThrow("Instance is already in pool.");
		expect([pool.size(), pool.used()]).toEqual([1, 0]);
		expect(pool.get(2)).toBe(object);
		pool.release(object);
		expect(pool.size()).toBe(1);
	});

	it("takes nothing it did not make, not even from another pool", () => {
		const [one, two] = [makePool(), makePool()];
		const object = one.get(1);
		two.release(object);
		two.release({ id: 0 });
		two.release(Object.freeze({}));
		expect([two.size(), two.used()]).toEqual([0, 0]);
		one.release(object);
		// idle at its own pool: still nothing to the other
		two.release(object);
		expect([one.size(), two.size()]).toEqual([1, 0]);
	});

	it("does not take one object for another that inherits from it", () => {
		const pool = makePool();
		const object = pool.get(1);
		pool.release(Object.create(object));
		expect([pool.size(), pool.used()]).toEqual([0, 1]);
		pool.release(object);
		expect(pool.get(2)).toBe(object);
	});

	it("gives an object back to the pool that made it", () => {
		const pool = makePool();
		const object = pool.get(1);
		expect(releaseToOwningPool(object)).toBe(true);
		expect(pool.size()).toBe(1);
		// already back: not to be destroyed, nor taken twice
		expect(releaseToOwningPool(object)).toBe(true);
		expect(pool.size()).toBe(1);
		// purged: no longer kept, and still not to be destroyed
		pool.purge();
		expect(releaseToOwningPool(object)).toBe(true);
		expect(pool.size()).toBe(0);
		expect(releaseToOwningPool({})).toBe(false);
	});

	it("does not lose an object whose release throws", () => {
		let fail = true;
		const instance = {};
		const pool = createPool(() => {
			return {
				instance,
				release() {
					if (fail) {
						throw new Error("not now");
					}
				},
			};
		});
		pool.get();
		expect(() => {
			pool.release(instance);
		}).toThrow("not now");
		expect([pool.size(), pool.used()]).toEqual([0, 1]);
		fail = false;
		pool.release(instance);
		expect([pool.size(), pool.used()]).toEqual([1, 0]);
	});

	it("can be used from the reset and release of its own objects", () => {
		const parts = makePool();
		const wholes = createPool(() => {
			const instance = { part: parts.get(0) };
			return {
				instance,
				reset() {
					instance.part = parts.get(0);
				},
				release() {
					parts.release(instance.part);
				},
			};
		});
		for (let i = 0; i < 10; i++) {
			const [a, b] = [wholes.get(), wholes.get()];
			expect(a.part).not.toBe(b.part);
			wholes.release(a);
			wholes.release(b);
		}
		expect([parts.size(), wholes.size()]).toEqual([2, 2]);
	});

	it("is a plain queue, through 20000 random gets, releases and purges", () => {
		let seed = 7;
		const rand = (n) => {
			seed = (seed * 1103515245 + 12345) & 0x7fffffff;
			return Math.floor((seed / 0x7fffffff) * n) % n;
		};
		const pool = makePool();
		let idle = [];
		const out = [];
		let made = 0;
		for (let step = 0; step < 20000; step++) {
			// it fills for a while, then empties, over and over
			const filling = Math.floor(step / 3000) % 2 === 0;
			const r = rand(100);
			if (r < (filling ? 40 : 60)) {
				const expected = idle.length > 0 ? idle.shift() : made++;
				const object = pool.get(step);
				expect(object.id).toBe(expected);
				expect(object.value).toBe(step);
				out.push(object);
			} else if (out.length > 0) {
				const [object] = out.splice(rand(out.length), 1);
				pool.release(object);
				idle.push(object.id);
			}
			if (rand(4000) === 0) {
				pool.purge();
				idle = [];
			}
			expect(pool.size()).toBe(idle.length);
			expect(pool.used()).toBe(out.length);
		}
		expect(made).toBeGreaterThan(100);
	});
});
