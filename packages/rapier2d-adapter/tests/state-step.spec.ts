/**
 * `state.step()` on the Rapier adapter: a paused world stands still, a
 * stepped frame moves it by one frame of Rapier's own simulation, and the
 * frames a step runs land a body where as many frames of the running game do.
 *
 * The adapter stops for a pause by asking `state.isPaused()`, which reads
 * false while a stepped frame runs: nothing in the adapter knows of steps.
 */

import {
	Application,
	boot,
	event,
	Rect,
	Renderable,
	state,
	timer,
	video,
} from "melonjs";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { RapierAdapter } from "../src/index";

const FRAME = 1000 / 60;

const realFrames = async (n: number) => {
	for (let i = 0; i < n; i++) {
		await new Promise<void>((resolve) => {
			requestAnimationFrame(() => {
				resolve();
			});
		});
	}
};

describe("state.step() on the Rapier adapter", () => {
	let app: Application;
	const added: Renderable[] = [];

	beforeAll(async () => {
		boot();
		app = new Application(320, 240, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
			physic: await RapierAdapter.create(),
		});
		await app.init();
		await realFrames(2);
	});

	afterEach(() => {
		for (const r of added.splice(0)) {
			if (app.world.hasChild(r)) {
				app.world.removeChildNow(r);
			}
		}
		state.resume();
	});

	/** a dynamic body, falling under the default gravity */
	const crate = (): Renderable => {
		const r = new Renderable(100, 20, 16, 16);
		r.anchorPoint.set(0, 0);
		r.alwaysUpdate = true;
		r.bodyDef = { type: "dynamic", shapes: [new Rect(0, 0, 16, 16)] };
		app.world.addChild(r);
		added.push(r);
		return r;
	};

	/**
	 * frames of the running loop, by hand, through its own `TICK`
	 * @param n - how many
	 */
	const runningFrames = (n: number) => {
		app.accumulator = 0;
		let time = timer.getTime();
		for (let i = 0; i < n; i++) {
			// a hair over a frame: two large timestamps can be a hair short
			time += FRAME + 0.001;
			// the loop skips an update after one that really took longer than a
			// frame, which a busy machine can make of any of these
			app.lastUpdateDelta = 0;
			event.emit(event.TICK, time);
		}
	};

	it("is the adapter's world", () => {
		expect(app.world.adapter).toBeInstanceOf(RapierAdapter);
	});

	it("stands still while paused, and moves on each stepped frame", async () => {
		const r = crate();
		state.pause();
		const y = r.pos.y;
		await realFrames(5);
		expect(r.pos.y).toBe(y);
		expect(state.step(1)).toBe(true);
		const one = r.pos.y;
		expect(one).toBeGreaterThan(y);
		state.step(1);
		expect(r.pos.y).toBeGreaterThan(one);
		expect(state.isPaused()).toBe(true);
	});

	it("lands a body where frames of the running game do", () => {
		const fall = (run: () => void) => {
			const r = crate();
			run();
			const where = [r.pos.x, r.pos.y];
			app.world.removeChildNow(r);
			return where;
		};
		const running = fall(() => {
			runningFrames(20);
		});
		const stepped = fall(() => {
			state.pause();
			state.step(20);
			state.resume();
		});
		expect(stepped).toEqual(running);
		expect(running[1]).toBeGreaterThan(20);
	});

	it("goes on after resume() by one frame, not by the pause", async () => {
		const r = crate();
		state.pause();
		state.step(10);
		await realFrames(3);
		const before = r.pos.y;
		const fallen = before - 20;
		state.resume();
		runningFrames(1);
		// one frame more of the fall: more than nothing, far less than the
		// ten it took to get here
		const moved = r.pos.y - before;
		expect(moved).toBeGreaterThan(0);
		expect(moved).toBeLessThan(fallen);
	});
});
