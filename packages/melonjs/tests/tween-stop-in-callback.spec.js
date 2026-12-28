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
});
