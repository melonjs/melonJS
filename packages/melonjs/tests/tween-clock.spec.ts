import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Application, boot, state, Tween, timer, video } from "../src/index.js";
import { emit, has, off, on, STATE_STEP, TICK } from "../src/system/event.ts";
import { tweenPool } from "../src/tweens/tween.ts";

/**
 * A tween keeps its own time: its first frame only starts its clock,
 * each frame after moves it on by the time since the last, a pause stops
 * it, and a `STATE_STEP` (a frame of `state.step()`) moves it on by the
 * length it carries. Frames are sent here by hand, through `TICK`, with
 * the timestamps a frame of the game would carry.
 */
describe("a tween's own clock", () => {
	let now: number;
	let obj: { x: number; y: number };
	let tween: Tween;

	beforeAll(async () => {
		// a running state: without one, the state manager cannot be resumed
		boot();
		const app = new Application(64, 64, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
		});
		await app.init();
	});

	/**
	 * a frame of the game, after the last one
	 * @param ms - how long after
	 */
	const frame = (ms: number) => {
		now += ms;
		emit(TICK, now);
	};

	/**
	 * start a 0 to 100 tween on x, linear, and give it its first frame
	 * @param duration - its duration, in ms
	 * @returns the tween
	 */
	const running = (duration = 1000) => {
		tween.to({ x: 100 }, { duration }).start();
		emit(TICK, now);
		return tween;
	};

	beforeEach(() => {
		obj = { x: 0, y: 0 };
		tween = new Tween(obj);
		now = 1000;
	});

	afterEach(() => {
		tween.stop();
		state.resume();
	});

	it("starts on its first frame, and moves on by the time between frames", () => {
		tween.to({ x: 100 }, { duration: 1000 }).start();
		emit(TICK, now);
		expect(obj.x).toBe(0);
		frame(100);
		expect(obj.x).toBeCloseTo(10, 9);
		frame(250);
		expect(obj.x).toBeCloseTo(35, 9);
	});

	it("does not count a frame that goes back in time, and counts from it", () => {
		running();
		frame(100);
		frame(-50);
		expect(obj.x).toBeCloseTo(10, 9);
		frame(100);
		expect(obj.x).toBeCloseTo(20, 9);
	});

	it("does not count a frame of a second or more, nor catch up after it", () => {
		running(2000);
		frame(100);
		frame(1000);
		expect(obj.x).toBeCloseTo(5, 9);
		frame(100);
		expect(obj.x).toBeCloseTo(10, 9);
		// just under a second is a frame
		frame(999);
		expect(obj.x).toBeCloseTo(10 + 49.95, 9);
	});

	it("stands still through a pause, however long, and goes on from there", () => {
		running();
		frame(100);
		state.pause();
		frame(100);
		frame(900);
		expect(obj.x).toBeCloseTo(10, 9);
		state.resume();
		// the first frame after only sets where the clock goes on from
		frame(16);
		expect(obj.x).toBeCloseTo(10, 9);
		frame(100);
		expect(obj.x).toBeCloseTo(20, 9);
	});

	it("runs through a pause with updateWhenPaused, and loses no frame at resume", () => {
		tween.updateWhenPaused = true;
		running();
		frame(100);
		state.pause();
		frame(100);
		expect(obj.x).toBeCloseTo(20, 9);
		state.resume();
		frame(100);
		expect(obj.x).toBeCloseTo(30, 9);
	});

	it("started during a pause, waits for it to end", () => {
		state.pause();
		running();
		frame(100);
		expect(obj.x).toBe(0);
		expect(tween._isPaused).toBe(true);
		state.resume();
		frame(16);
		frame(100);
		expect(obj.x).toBeCloseTo(10, 9);
	});

	it("started during a pause with updateWhenPaused, runs", () => {
		state.pause();
		tween.updateWhenPaused = true;
		running();
		frame(100);
		expect(obj.x).toBeCloseTo(10, 9);
	});

	it("started again during a pause, waits", () => {
		running();
		frame(100);
		state.pause();
		tween.stop();
		obj.x = 0;
		running();
		frame(100);
		expect(obj.x).toBe(0);
	});

	it("stands still through a freeze, and goes on after it", async () => {
		running();
		frame(100);
		const frozen = state.freeze(20);
		frame(100);
		expect(obj.x).toBeCloseTo(10, 9);
		await frozen;
		expect(state.isPaused()).toBe(false);
		frame(16);
		frame(100);
		expect(obj.x).toBeCloseTo(20, 9);
	});

	it("keeps its cycles through a pause", () => {
		tween.to({ x: 100 }, { duration: 100, yoyo: true, repeat: 1 }).start();
		emit(TICK, now);
		frame(100);
		expect(obj.x).toBe(100);
		state.pause();
		frame(500);
		state.resume();
		frame(16);
		frame(50);
		expect(obj.x).toBeCloseTo(50, 9);
		frame(50);
		expect(obj.x).toBe(0);
		expect(tween._isRunning).toBe(false);
	});

	it("started at an earlier time, is partway through", () => {
		tween.to({ x: 100 }, { duration: 1000 }).start(timer.getTime() - 300);
		emit(TICK, now);
		frame(100);
		expect(obj.x).toBeCloseTo(40, 9);
	});

	it("started at a later time, waits for it", () => {
		const started: number[] = [];
		tween
			.to({ x: 100 }, { duration: 1000 })
			.onStart(() => {
				started.push(1);
			})
			.start(timer.getTime() + 300);
		emit(TICK, now);
		frame(100);
		frame(100);
		expect(started).toEqual([]);
		frame(100);
		expect(started).toEqual([1]);
		frame(100);
		expect(obj.x).toBeCloseTo(10, 9);
	});

	it("chains the next one on its clock, from where it ended", () => {
		const other = { x: 0 };
		const next = new Tween(other).to({ x: 100 }, { duration: 1000 });
		try {
			tween.to({ x: 100 }, { duration: 100 }).chain(next).start();
			emit(TICK, now);
			frame(100);
			expect(obj.x).toBe(100);
			// the next one's first frame, then one of 100 ms
			frame(16);
			frame(100);
			expect(other.x).toBeCloseTo(10, 9);
		} finally {
			next.stop();
		}
	});

	it("moves on by the length a STATE_STEP carries", () => {
		running();
		emit(STATE_STEP, 100);
		expect(obj.x).toBeCloseTo(10, 9);
	});

	it("takes a STATE_STEP that comes before any frame as its first", () => {
		tween.to({ x: 100 }, { duration: 1000 }).start();
		emit(STATE_STEP, 100);
		expect(obj.x).toBe(0);
		emit(STATE_STEP, 100);
		expect(obj.x).toBeCloseTo(10, 9);
	});

	it("moves on by all of a long STATE_STEP: a step is as long as asked", () => {
		running();
		emit(STATE_STEP, 5000);
		expect(obj.x).toBe(100);
		expect(tween._isRunning).toBe(false);
	});

	it("is not moved by a STATE_STEP once stopped by a listener earlier in it", () => {
		const stopIt = () => {
			tween.stop();
		};
		on(STATE_STEP, stopIt);
		try {
			running();
			emit(STATE_STEP, 100);
			expect(obj.x).toBe(0);
		} finally {
			off(STATE_STEP, stopIt);
		}
	});

	it("listens to STATE_STEP only while it runs", () => {
		const listening = () => {
			return has(STATE_STEP, tween._onStep, tween);
		};
		expect(listening()).toBe(false);
		running(100);
		expect(listening()).toBe(true);
		tween.stop();
		expect(listening()).toBe(false);
		running(100);
		frame(100);
		expect(tween._isRunning).toBe(false);
		expect(listening()).toBe(false);
	});

	it("from the pool, starts on a fresh clock, and waits during a pause", () => {
		const target = { x: 0 };
		const first = tweenPool.get(target);
		first.to({ x: 100 }, { duration: 1000 }).start();
		emit(TICK, now);
		frame(100);
		first.stop();
		tweenPool.release(first);
		state.pause();
		const again = tweenPool.get(target);
		try {
			target.x = 0;
			again.to({ x: 100 }, { duration: 1000 }).start();
			frame(100);
			expect(again._isPaused).toBe(true);
			expect(target.x).toBe(0);
			state.resume();
			frame(16);
			frame(100);
			expect(target.x).toBeCloseTo(10, 9);
		} finally {
			again.stop();
			tweenPool.release(again);
		}
	});
});
