import { describe, expect, it } from "vitest";
import { Tween } from "../src/index.js";

describe("a tween stopped from its own onUpdate", () => {
	it("does not complete or start its chained tweens", () => {
		const obj = { x: 0 };
		let completed = false;
		let chainedStarted = false;
		const next = new Tween(obj).to({ x: 0 }, { duration: 10 });
		next.start = () => {
			chainedStarted = true;
		};
		const tween = new Tween(obj)
			.to({ x: 100 }, { duration: 10 })
			.chain(next)
			.onUpdate(() => {
				tween.stop();
			})
			.onComplete(() => {
				completed = true;
			})
			.start();

		tween.update(20);

		expect(completed).toBe(false);
		expect(chainedStarted).toBe(false);
	});

	it("does not set up another cycle of a repeating tween", () => {
		const obj = { x: 0 };
		let updates = 0;
		const tween = new Tween(obj)
			.to({ x: 100 }, { duration: 10, repeat: 3 })
			.onUpdate(() => {
				updates++;
				tween.stop();
			})
			.start();
		tween.update(20);
		// left where it was stopped, and started again from there with all its
		// repeats
		expect(obj.x).toBe(100);
		expect(tween._isRunning).toBe(false);
		expect(tween._repeat).toBe(3);
		expect(updates).toBe(1);
	});

	it("goes on when it is started again from its onUpdate", () => {
		const obj = { x: 0 };
		let completed = 0;
		let restarted = false;
		const tween = new Tween(obj)
			.to({ x: 100 }, { duration: 10 })
			.onUpdate((value) => {
				if (value === 1 && !restarted) {
					restarted = true;
					obj.x = 0;
					tween.start();
				}
			})
			.onComplete(() => {
				completed++;
			})
			.start();
		tween.update(20);
		expect(completed).toBe(0);
		expect(obj.x).toBe(0);
		expect(tween._isRunning).toBe(true);
		tween.update(5);
		expect(obj.x).toBeCloseTo(50, 5);
		tween.update(5);
		expect(obj.x).toBe(100);
		expect(completed).toBe(1);
	});
});

describe("a tween stopped from its onStart", () => {
	it("leaves the object as it is", () => {
		const obj = { x: 0 };
		let updates = 0;
		const tween = new Tween(obj)
			.to({ x: 100 }, { duration: 10 })
			.onStart(() => {
				tween.stop();
			})
			.onUpdate(() => {
				updates++;
			})
			.start();
		tween.update(5);
		expect(obj.x).toBe(0);
		expect(updates).toBe(0);
	});
});
