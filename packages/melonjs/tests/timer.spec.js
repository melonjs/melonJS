import {
	afterAll,
	beforeAll,
	describe,
	expect,
	onTestFinished,
	test,
	vi,
} from "vitest";
import { Application, state, timer, video } from "../src/index.js";

describe("Timer", () => {
	let app;

	beforeAll(async () => {
		// Canvas: this suite only drives the timer; an unspecified renderer
		// resolved to WebGL and held a context for the whole session.
		app = new Application(100, 100, { renderer: video.CANVAS });
		await app.init();
	});

	afterAll(() => {
		// tear the application down rather than leaving its canvas,
		// listeners and timers live in the shared browser session for
		// the rest of the run
		app?.destroy();
	});

	describe("setTimeout", () => {
		test("calls the provided function when enough time have elapsed", async () => {
			const fn = vi.fn();
			const timerId = timer.setTimeout(fn, 200);
			onTestFinished(() => {
				timer.clearTimer(timerId);
			});
			expect(timer.timers).toHaveLength(1);

			expect(fn).not.toHaveBeenCalled();

			await vi.waitFor(
				() => {
					expect(fn).toHaveBeenCalled();
				},
				{ timeout: 8000 },
			);
			expect(timer.timers).toHaveLength(0);
		});

		test("calls function with args", async () => {
			const fn = vi.fn();
			const timerId = timer.setTimeout(fn, 200, false, 1, 2, 3);
			onTestFinished(() => {
				timer.clearTimer(timerId);
			});

			expect(fn).not.toHaveBeenCalled();

			await vi.waitFor(
				() => {
					expect(fn).toHaveBeenCalledWith(1, 2, 3);
				},
				{ timeout: 8000 },
			);
		});
	});

	describe("setInterval", () => {
		test("calls the provided function when enough time have elapsed", async () => {
			const fn = vi.fn();
			const timerId = timer.setInterval(fn, 100);
			onTestFinished(() => {
				timer.clearTimer(timerId);
			});

			expect(timer.timers).toHaveLength(1);

			expect(fn).not.toHaveBeenCalled();

			// Assert "fires repeatedly" (the setInterval contract) instead of
			// an exact call count — under CI load, `vi.waitFor`'s first poll
			// can land past the target N, and the equality condition never
			// becomes true again. Two calls is enough to prove it's an
			// interval and not a one-shot.
			await vi.waitFor(
				() => {
					expect(fn.mock.calls.length).toBeGreaterThanOrEqual(2);
				},
				// engine timers advance with the game loop, so this is bounded by
				// how promptly the browser schedules it. The default 1s budget is
				// enough on an idle machine and not enough on a loaded one — the
				// assertion is unchanged, only the patience.
				{ timeout: 8000 },
			);
		});

		test("calls function with args", async () => {
			const fn = vi.fn();
			const timerId = timer.setInterval(fn, 200, false, 1, 2, 3);
			onTestFinished(() => {
				timer.clearTimer(timerId);
			});

			expect(fn).not.toHaveBeenCalled();

			await vi.waitFor(
				() => {
					expect(fn).toHaveBeenCalledWith(1, 2, 3);
				},
				{ timeout: 8000 },
			);
		});
	});

	test("can clear timer", () => {
		const fn = vi.fn();
		const timerId = timer.setTimeout(fn, 100);
		expect(timer.timers).toHaveLength(1);

		timer.clearTimer(timerId);
		expect(timer.timers).toHaveLength(0);
	});

	test("can attempt to clear timer with any id", () => {
		timer.clearTimer("THIS_TIMER_ID_IS_NOT_REAL");
	});

	describe("updateTimers mutating the list it iterates", () => {
		/**
		 * `updateTimers()` walks `this.timers` with `for...of` while the
		 * non-repeating branch calls `clearTimer()`, which splices that same
		 * array synchronously. Splicing during a `for...of` shifts every later
		 * element down one, so the entry after a fired one-shot is skipped for
		 * that tick.
		 *
		 * Symptom is silent: two timers due on the same tick, only one fires,
		 * and the other is a frame late.
		 */

		/** drive one tick of `dt` ms through the timer directly */
		const tick = (dt) => {
			timer.delta = dt;
			timer.updateTimers();
		};

		test("a paused game holds its pauseable timers, even those behind", () => {
			const calls = { interval: 0, timeout: 0, unpaused: 0 };
			const ids = [
				// 16 ms frames: owed 8 calls a frame, given 1
				timer.setInterval(() => {
					calls.interval++;
				}, 2),
				timer.setInterval(
					() => {
						calls.unpaused++;
					},
					10,
					false,
				),
			];
			onTestFinished(() => {
				state.resume();
				for (const id of ids) {
					timer.clearTimer(id);
				}
			});
			tick(16);
			tick(16);
			expect(calls).toEqual({ interval: 2, timeout: 0, unpaused: 2 });

			state.pause();
			ids.push(
				timer.setTimeout(() => {
					calls.timeout++;
				}, 0),
			);
			tick(16);
			tick(16);
			expect(calls).toEqual({ interval: 2, timeout: 0, unpaused: 4 });

			state.resume();
			tick(16);
			expect(calls).toEqual({ interval: 3, timeout: 1, unpaused: 5 });
		});

		test("two one-shots due on the same tick both fire", () => {
			const order = [];
			const a = timer.setTimeout(() => {
				return order.push("a");
			}, 100);
			const b = timer.setTimeout(() => {
				return order.push("b");
			}, 100);
			onTestFinished(() => {
				timer.clearTimer(a);
				timer.clearTimer(b);
			});

			tick(150);
			expect(order).toEqual(["a", "b"]);
		});

		test("three one-shots due on the same tick all fire", () => {
			const order = [];
			const ids = [1, 2, 3].map((n) => {
				return timer.setTimeout(() => {
					return order.push(n);
				}, 100);
			});
			onTestFinished(() => {
				for (const id of ids) {
					timer.clearTimer(id);
				}
			});

			tick(150);
			expect(order).toEqual([1, 2, 3]);
		});

		test("a callback clearing another pending timer does not skip a third", () => {
			// user code mutating the list mid-iteration, the same class as the
			// internal splice
			const order = [];
			let victim;
			const first = timer.setTimeout(() => {
				order.push("first");
				timer.clearTimer(victim);
			}, 100);
			victim = timer.setTimeout(() => {
				return order.push("victim");
			}, 100);
			const third = timer.setTimeout(() => {
				return order.push("third");
			}, 100);
			onTestFinished(() => {
				timer.clearTimer(first);
				timer.clearTimer(third);
			});

			tick(150);
			// the victim is legitimately cancelled; the third must still run
			expect(order).toContain("first");
			expect(order).toContain("third");
			expect(order).not.toContain("victim");
		});

		test("clearTimeout and clearInterval cancel a timer due on the same tick", () => {
			const order = [];
			let timeout;
			let interval;
			const first = timer.setTimeout(() => {
				order.push("first");
				timer.clearTimeout(timeout);
				timer.clearInterval(interval);
			}, 100);
			timeout = timer.setTimeout(() => {
				return order.push("timeout");
			}, 100);
			interval = timer.setInterval(() => {
				return order.push("interval");
			}, 100);
			const last = timer.setTimeout(() => {
				return order.push("last");
			}, 100);
			onTestFinished(() => {
				for (const id of [first, timeout, interval, last]) {
					timer.clearTimer(id);
				}
			});

			tick(150);
			expect(order).toEqual(["first", "last"]);
		});

		test("an interval that clears itself stops, and the next timer still fires", () => {
			const order = [];
			const every = timer.setInterval(() => {
				order.push("every");
				timer.clearInterval(every);
			}, 100);
			const once = timer.setTimeout(() => {
				return order.push("once");
			}, 100);
			onTestFinished(() => {
				timer.clearTimer(every);
				timer.clearTimer(once);
			});

			tick(150);
			tick(150);
			expect(order).toEqual(["every", "once"]);
		});

		test("a repeating timer beside a one-shot is not skipped", () => {
			const order = [];
			const once = timer.setTimeout(() => {
				return order.push("once");
			}, 100);
			const every = timer.setInterval(() => {
				return order.push("every");
			}, 100);
			onTestFinished(() => {
				timer.clearTimer(once);
				timer.clearTimer(every);
			});

			tick(150);
			expect(order).toEqual(["once", "every"]);
		});
	});
	describe("pauseable", () => {
		// deterministic: drive updateTimers directly rather than waiting on
		// the run loop, same as the ordering block above
		const tick = (dt) => {
			timer.delta = dt;
			timer.updateTimers();
		};

		test("setTimeout honours pauseable: false while the engine is paused", () => {
			const fn = vi.fn();
			const id = timer.setTimeout(fn, 100, false);
			onTestFinished(() => {
				timer.clearTimer(id);
				state.resume();
			});

			expect(
				timer.timers.find((t) => {
					return t.timerId === id;
				}).pauseable,
			).toBe(false);

			state.pause();
			tick(150);
			expect(fn).toHaveBeenCalled();
		});

		test("setInterval honours pauseable: false while the engine is paused", () => {
			const fn = vi.fn();
			const id = timer.setInterval(fn, 100, false);
			onTestFinished(() => {
				timer.clearTimer(id);
				state.resume();
			});

			// the stored flag is the defect's fingerprint: `pauseable === true || true`
			// discarded the argument, so every interval was pauseable regardless
			expect(
				timer.timers.find((t) => {
					return t.timerId === id;
				}).pauseable,
			).toBe(false);

			state.pause();
			tick(150);
			expect(fn).toHaveBeenCalled();
		});

		test("both default to pauseable and stall while paused", () => {
			const once = vi.fn();
			const every = vi.fn();
			const a = timer.setTimeout(once, 100);
			const b = timer.setInterval(every, 100);
			onTestFinished(() => {
				timer.clearTimer(a);
				timer.clearTimer(b);
				state.resume();
			});

			state.pause();
			tick(150);
			expect(once).not.toHaveBeenCalled();
			expect(every).not.toHaveBeenCalled();

			state.resume();
			tick(150);
			expect(once).toHaveBeenCalled();
			expect(every).toHaveBeenCalled();
		});
	});
});
