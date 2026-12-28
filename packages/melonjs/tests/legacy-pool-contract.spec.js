import { beforeAll, describe, expect, it, vi } from "vitest";
import { getPool, pool } from "../src/index.js";

/**
 * All that the legacy pool does, for as long as it is there.
 */
class Recycled {
	constructor(...args) {
		this.args = args;
	}
	onResetEvent(...args) {
		this.resetWith = args;
	}
}
class Plain {
	constructor(...args) {
		this.args = args;
	}
}

let nextName = 0;
/** register a class under a name of its own */
const register = (Class, recycling) => {
	const name = `legacy-contract-${nextName++}`;
	pool.register(name, Class, recycling);
	return name;
};

describe("the legacy pool", () => {
	beforeAll(() => {
		// its deprecation notices have a spec of their own
		vi.spyOn(console, "groupCollapsed").mockImplementation(() => {});
		vi.spyOn(console, "warn").mockImplementation(() => {});
	});

	it("registers a class under its name, and under it with `me.`", () => {
		const name = register(Recycled, true);
		expect(pool.exists(name)).toBe(true);
		expect(pool.exists(`me.${name}`)).toBe(true);
		expect(pool.exists("legacy-contract-none")).toBe(false);

		pool.register("me.LegacyContract", Recycled);
		expect(pool.exists("me.LegacyContract")).toBe(true);
		expect(pool.exists("me.me.LegacyContract")).toBe(false);
		expect(pool.exists("LegacyContract")).toBe(false);
	});

	it("refuses to register nothing", () => {
		expect(() => {
			pool.register("legacy-contract-nothing", undefined);
		}).toThrow(
			"Cannot register object 'legacy-contract-nothing', invalid class",
		);
		expect(pool.exists("legacy-contract-nothing")).toBe(false);
	});

	it("refuses to pull what is not registered", () => {
		expect(() => {
			pool.pull("legacy-contract-none");
		}).toThrow("Cannot instantiate object of type 'legacy-contract-none'");
	});

	it("gives every argument to the constructor", () => {
		const name = register(Plain);
		const object = pool.pull(name, 1, "two", null, undefined, [5]);
		expect(object).toBeInstanceOf(Plain);
		expect(object.args).toEqual([1, "two", null, undefined, [5]]);
		// nothing is written on an object that is not recycled
		expect("className" in object).toBe(false);
	});

	it("gives every argument to `onResetEvent` when it recycles", () => {
		const name = register(Recycled, true);
		const object = pool.pull(name, 1, 2);
		expect(object.className).toBe(name);
		expect(object.resetWith).toBeUndefined();
		expect(pool.push(object)).toBe(true);
		const again = pool.pull(name, 3, "four");
		expect(again).toBe(object);
		expect(again.args).toEqual([1, 2]);
		expect(again.resetWith).toEqual([3, "four"]);
	});

	it("lends first what was given back last, then builds", () => {
		const name = register(Recycled, true);
		const [a, b] = [pool.pull(name), pool.pull(name)];
		pool.push(a);
		pool.push(b);
		expect(pool.pull(name)).toBe(b);
		expect(pool.pull(name)).toBe(a);
		expect([a, b]).not.toContain(pool.pull(name));
	});

	it("shares its objects between a name and the same with `me.`", () => {
		const name = register(Recycled, true);
		const object = pool.pull(name);
		pool.push(object);
		expect(pool.pull(`me.${name}`)).toBe(object);
	});

	it("knows what it can recycle", () => {
		const recycled = pool.pull(register(Recycled, true));
		expect(pool.poolable(recycled)).toBe(true);
		// registered without recycling
		const name = register(Recycled, false);
		expect(pool.poolable(pool.pull(name))).toBe(false);
		expect(
			pool.poolable(Object.assign(new Recycled(), { className: name })),
		).toBe(false);
		// no `onResetEvent`
		expect(pool.poolable(pool.pull(register(Plain, true)))).toBe(false);
		// a name nothing is registered under, and no name
		expect(
			pool.poolable(Object.assign(new Recycled(), { className: "none" })),
		).toBe(false);
		expect(pool.poolable(new Recycled())).toBe(false);
	});

	it("refuses with false, or by throwing when asked to", () => {
		const object = new Plain();
		expect(pool.push(object)).toBe(false);
		expect(pool.push(object, false)).toBe(false);
		expect(() => {
			pool.push(object, true);
		}).toThrow("me.pool: object [object Object] cannot be recycled");
		// the index that `forEach` gives is no such request
		expect(() => {
			[new Plain(), new Plain()].forEach(pool.push, pool);
		}).not.toThrow();
	});

	it("counts its idle objects and those of the typed pools", () => {
		const name = register(Recycled, true);
		const start = pool.getInstanceCount();
		const [a, b] = [pool.pull(name), pool.pull(name)];
		expect(pool.getInstanceCount()).toBe(start);
		pool.push(a);
		pool.push(b);
		expect(pool.getInstanceCount()).toBe(start + 2);
		pool.pull(name);
		expect(pool.getInstanceCount()).toBe(start + 1);

		const vectors = getPool("vector2d");
		const [u, v] = [vectors.get(), vectors.get()];
		const before = pool.getInstanceCount();
		vectors.release(u);
		vectors.release(v);
		expect(pool.getInstanceCount()).toBe(before + 2);
	});

	describe("purge", () => {
		it("drops the idle objects, and recycles on from there", () => {
			const name = register(Recycled, true);
			const [idle, out] = [pool.pull(name), pool.pull(name)];
			pool.push(idle);
			const before = pool.getInstanceCount();
			pool.purge();
			expect(pool.getInstanceCount()).toBeLessThan(before);
			expect(pool.exists(name)).toBe(true);
			expect(pool.pull(name)).not.toBe(idle);
			expect(pool.push(out)).toBe(true);
			expect(pool.pull(name)).toBe(out);
		});

		it("does not make a class recycled that was registered without it", () => {
			const name = register(Recycled, false);
			pool.purge();
			const object = pool.pull(name, 1);
			expect("className" in object).toBe(false);
			object.className = name;
			expect(pool.poolable(object)).toBe(false);
			expect(pool.push(object)).toBe(false);
			expect(pool.pull(name, 2)).not.toBe(object);
		});
	});
});
