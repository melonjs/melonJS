import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, Renderable, state, video } from "../src/index.js";

/**
 * `state.step()` with more than one application on the page: each has its
 * own loop and world. `app.step()` steps the one it is called on;
 * `state.step()` the one the state manager runs, the last initialized.
 */

class Probe extends Renderable {
	constructor() {
		super(10, 10, 16, 16);
		this.alwaysUpdate = true;
		this.updates = 0;
		this.onUpdate = null;
	}

	update() {
		this.updates++;
		this.onUpdate?.();
		return false;
	}
}

describe("state.step() with two applications", () => {
	let first;
	let second;
	let probes;

	const make = async () => {
		const app = new Application(64, 64, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
		});
		await app.init();
		return app;
	};

	beforeAll(async () => {
		boot();
		first = await make();
		second = await make();
	});

	afterEach(() => {
		for (const probe of probes) {
			probe.ancestor?.removeChildNow(probe);
		}
		state.resume();
	});

	const withProbes = () => {
		probes = [new Probe(), new Probe()];
		first.world.addChild(probes[0]);
		second.world.addChild(probes[1]);
		return probes;
	};

	it("steps the application it is called on, and only that one", () => {
		const [a, b] = withProbes();
		state.pause();
		expect(first.step(2)).toBe(true);
		expect([a.updates, b.updates]).toEqual([2, 0]);
		expect(second.step(3)).toBe(true);
		expect([a.updates, b.updates]).toEqual([2, 3]);
	});

	it("steps the last application initialized, through state.step", () => {
		const [a, b] = withProbes();
		state.pause();
		expect(state.step(2)).toBe(true);
		expect([a.updates, b.updates]).toEqual([0, 2]);
	});

	it("refuses a step of one application from a frame of the other", () => {
		const [a, b] = withProbes();
		const results = [];
		b.onUpdate = () => {
			results.push(first.step());
		};
		state.pause();
		second.step(2);
		expect(results).toEqual([false, false]);
		expect([a.updates, b.updates]).toEqual([0, 2]);
	});
});
