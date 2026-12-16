import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Tween } from "../src/index.js";
import { emit, off, on, TICK } from "../src/system/event.ts";
import { Easing } from "../src/tweens/easing.js";
import { Interpolation } from "../src/tweens/interpolation.js";

describe("Tween", () => {
	let obj: { x: number; y: number };
	let tween: Tween;

	beforeEach(() => {
		obj = { x: 0, y: 0 };
		tween = new Tween(obj);
	});

	afterEach(() => {
		// ensure event listeners are cleaned up between tests
		tween.stop();
	});

	// --- construction ---

	describe("constructor", () => {
		it("creates a tween with default properties", () => {
			expect(tween).toBeDefined();
			expect(tween._object).toBe(obj);
			expect(tween._duration).toEqual(1000);
			expect(tween._repeat).toEqual(0);
			expect(tween._yoyo).toBe(false);
			expect(tween._delayTime).toEqual(0);
			expect(tween._isRunning).toBe(false);
			expect(tween._isPaused).toBe(false);
			expect(tween.isPersistent).toBe(false);
			expect(tween.updateWhenPaused).toBe(false);
		});
	});

	// --- to() ---

	describe("to()", () => {
		it("sets target values", () => {
			tween.to({ x: 100, y: 200 });
			expect(tween._valuesEnd).toEqual({ x: 100, y: 200 });
		});

		it("sets duration from options", () => {
			tween.to({ x: 100 }, { duration: 2000 });
			expect(tween._duration).toEqual(2000);
		});

		it("sets easing from options", () => {
			tween.to({ x: 100 }, { easing: Easing.Quadratic.In });
			expect(tween._easingFunction).toBe(Easing.Quadratic.In);
		});

		it("sets delay from options", () => {
			tween.to({ x: 100 }, { delay: 500 });
			expect(tween._delayTime).toEqual(500);
		});

		it("sets repeat from options", () => {
			tween.to({ x: 100 }, { repeat: 3 });
			expect(tween._repeat).toEqual(3);
		});

		it("sets yoyo from options", () => {
			tween.to({ x: 100 }, { yoyo: true });
			expect(tween._yoyo).toBe(true);
		});

		it("sets interpolation from options", () => {
			tween.to(
				{ x: [0, 50, 100] },
				{ interpolation: Interpolation.CatmullRom },
			);
			expect(tween._interpolationFunction).toBe(Interpolation.CatmullRom);
		});

		it("returns this for chaining", () => {
			expect(tween.to({ x: 100 })).toBe(tween);
		});
	});

	// --- start / stop ---

	describe("start() / stop()", () => {
		it("start sets _isRunning to true", () => {
			tween.to({ x: 100 });
			tween.start();
			expect(tween._isRunning).toBe(true);
		});

		it("stop sets _isRunning to false", () => {
			tween.to({ x: 100 });
			tween.start();
			tween.stop();
			expect(tween._isRunning).toBe(false);
		});

		it("start initializes _valuesStart from the object", () => {
			obj.x = 50;
			tween.to({ x: 200 });
			tween.start();
			expect(tween._valuesStart.x).toEqual(50);
		});

		it("start returns this for chaining", () => {
			tween.to({ x: 100 });
			expect(tween.start()).toBe(tween);
		});

		it("stop returns this for chaining", () => {
			tween.to({ x: 100 });
			tween.start();
			expect(tween.stop()).toBe(tween);
		});

		it("double start does not double-subscribe", () => {
			tween.to({ x: 100 });
			tween.start();
			tween.start();
			expect(tween._isRunning).toBe(true);
			tween.stop();
			expect(tween._isRunning).toBe(false);
		});

		it("stop without start is safe", () => {
			expect(() => {
				tween.stop();
			}).not.toThrow();
		});

		// The game loop is itself a TICK listener, and the emitter calls a
		// snapshot of its listeners. A tween stopped from inside a game update
		// (replaced by a new one, say) was still called for that same tick: it
		// stepped once more, and fired onComplete if that step reached the end.
		describe("stopped from a listener earlier in the same tick", () => {
			let calls: { updates: number; completes: number };
			const stopIt = () => {
				tween.stop();
			};

			beforeEach(() => {
				calls = { updates: 0, completes: 0 };
				// registered before the tween subscribes, as the game loop is
				on(TICK, stopIt);
			});

			afterEach(() => {
				off(TICK, stopIt);
			});

			const startTween = (duration: number) => {
				tween
					.to({ x: 100 }, { duration })
					.onUpdate(() => {
						calls.updates++;
					})
					.onComplete(() => {
						calls.completes++;
					})
					.start();
			};

			it("does not step again", () => {
				startTween(1000);
				// a tween counts its first frame from the one before it
				tween._lastTick = 0;
				emit(TICK, 16);
				expect(calls.updates).toBe(0);
				expect(obj.x).toBe(0);
			});

			it("does not complete", () => {
				startTween(100);
				tween._lastTick = 0;
				// a tick past the end: the step it must not take would finish it
				emit(TICK, 150);
				expect(calls.completes).toBe(0);
				expect(obj.x).toBe(0);
			});
		});
	});

	// --- update ---

	describe("update()", () => {
		it("interpolates values over time", () => {
			tween.to({ x: 100 }, { duration: 1000 });
			tween.start();

			tween.update(500);
			expect(obj.x).toBeGreaterThan(0);

			tween.update(500);
			expect(obj.x).toBe(100);
		});

		it("ends exactly on the target values with an overshooting easing", () => {
			obj.y = 30;
			tween.to({ x: 100, y: 0 }, { duration: 1000, easing: Easing.Back.In });
			tween.start();
			tween.update(1000);
			expect(obj.x).toBe(100);
			expect(obj.y).toBe(0);
		});

		// `start + (end - start) * 1` is not always `end` in floating point
		it.for([
			[12.3, 45.6],
			[1, 0.1],
			[-0.4, 0.15],
		])(
			"ends exactly on its target value with the default easing, from %s to %s",
			([from, to]) => {
				obj.x = from;
				tween.to({ x: to }, { duration: 1000 });
				tween.start();
				tween.update(1000);
				expect(obj.x).toBe(to);
			},
		);

		it("a yoyo comes back exactly to where it started", () => {
			obj.x = 45.6;
			tween.to({ x: 12.3 }, { duration: 100, repeat: 1, yoyo: true });
			tween.start();
			tween.update(100);
			expect(obj.x).toBe(12.3);
			tween.update(100);
			expect(obj.x).toBe(45.6);
		});

		it("fires onStart callback once", () => {
			let callCount = 0;
			tween.to({ x: 100 }, { duration: 1000 }).onStart(() => {
				callCount++;
			});
			tween.start();

			tween.update(100);
			tween.update(100);
			tween.update(100);
			expect(callCount).toEqual(1);
		});

		it("fires onUpdate callback each frame", () => {
			let callCount = 0;
			tween.to({ x: 100 }, { duration: 1000 }).onUpdate(() => {
				callCount++;
			});
			tween.start();

			tween.update(100);
			tween.update(100);
			tween.update(100);
			expect(callCount).toEqual(3);
		});

		it("fires onComplete callback when finished", () => {
			let completed = false;
			tween.to({ x: 100 }, { duration: 100 }).onComplete(() => {
				completed = true;
			});
			tween.start();

			tween.update(100);
			expect(completed).toBe(true);
		});

		it("returns false when complete", () => {
			tween.to({ x: 100 }, { duration: 100 });
			tween.start();

			const result = tween.update(100);
			expect(result).toBe(false);
		});

		it("returns true while in progress", () => {
			tween.to({ x: 100 }, { duration: 1000 });
			tween.start();

			const result = tween.update(500);
			expect(result).toBe(true);
		});

		it("unsubscribes on completion", () => {
			tween.to({ x: 100 }, { duration: 100 });
			tween.start();

			tween.update(100);
			expect(tween._isRunning).toBe(false);
		});
	});

	// --- delay ---

	describe("delay()", () => {
		it("delays the start of interpolation", () => {
			tween.to({ x: 100 }, { duration: 1000, delay: 500 });
			tween.start();

			// during delay, value should not change
			tween.update(16);
			const xDuringDelay = obj.x;

			// after enough updates to pass delay + some duration
			for (let i = 0; i < 100; i++) {
				tween.update(16);
			}
			expect(obj.x).toBeGreaterThan(xDuringDelay);
		});

		it("returns this for chaining", () => {
			expect(tween.delay(100)).toBe(tween);
		});
	});

	// --- repeat ---

	describe("repeat()", () => {
		it("repeats the tween", () => {
			let completeCount = 0;
			tween.to({ x: 100 }, { duration: 100, repeat: 2 }).onComplete(() => {
				completeCount++;
			});
			tween.start();

			// first pass
			tween.update(100);
			expect(obj.x).toBe(100);
			expect(completeCount).toEqual(0); // not complete yet, still repeating

			// second pass
			tween.update(100);
			expect(completeCount).toEqual(0);

			// third pass (final)
			tween.update(100);
			expect(completeCount).toEqual(1);
		});

		it("returns this for chaining", () => {
			expect(tween.repeat(3)).toBe(tween);
		});
	});

	// --- repeatDelay ---

	describe("repeatDelay()", () => {
		it("delays before each repeat cycle", () => {
			let completeCount = 0;
			tween
				.to({ x: 100 }, { duration: 100, repeat: 1, repeatDelay: 50 })
				.onComplete(() => {
					completeCount++;
				});
			tween.start();

			// first pass completes at t=100
			tween.update(100);
			expect(obj.x).toBe(100);
			expect(completeCount).toEqual(0);

			// during repeat delay, not yet complete
			tween.update(25);
			expect(completeCount).toEqual(0);

			// after delay (50ms) + second pass (100ms) = 150ms more
			tween.update(125);
			expect(obj.x).toBe(100);
			expect(completeCount).toEqual(1);
		});

		it("repeatDelay: 0 should not use delay value", () => {
			tween.to(
				{ x: 100 },
				{ duration: 100, repeat: 1, delay: 50, repeatDelay: 0 },
			);
			tween.start();

			// initial delay of 50ms
			tween.update(50);
			expect(obj.x).toBe(0);

			// first pass
			tween.update(100);
			expect(obj.x).toBe(100);

			// repeat should start immediately (repeatDelay: 0, not delay: 50)
			tween.update(100);
			expect(obj.x).toBe(100);
		});

		it("returns this for chaining", () => {
			expect(tween.repeatDelay(100)).toBe(tween);
		});
	});

	// --- delay, repeat and repeatDelay as functions ---

	describe("delay, repeat and repeatDelay as functions", () => {
		it("reads a delay function at each start, with the tweened object as `this`", () => {
			const seen: unknown[] = [];
			const delays = [50, 100];
			tween.to(
				{ x: 100 },
				{
					duration: 100,
					delay: function (this: object) {
						seen.push(this);
						return delays[seen.length - 1];
					},
				},
			);
			tween.start();
			expect(seen).toEqual([obj]);
			// a 50 ms delay: half way through at 100 ms
			tween.update(100);
			expect(obj.x).toBe(50);

			// started again: the function is read again, 100 ms this time
			obj.x = 0;
			tween.start();
			expect(seen).toEqual([obj, obj]);
			tween.update(150);
			expect(obj.x).toBe(50);
		});

		it("reads a repeat function at each start, and not before", () => {
			let calls = 0;
			let completed = 0;
			tween
				.to(
					{ x: 100 },
					{
						duration: 100,
						repeat: () => {
							calls++;
							return calls === 1 ? 2 : 0;
						},
					},
				)
				.onComplete(() => {
					completed++;
				});
			// configured, not started: nothing read yet
			expect(calls).toBe(0);

			// first start: 2 repeats, so three cycles
			tween.start();
			tween.update(100);
			tween.update(100);
			expect(completed).toBe(0);
			tween.update(100);
			expect(completed).toBe(1);

			// started again: no repeat this time
			tween.start();
			tween.update(100);
			expect(completed).toBe(2);
			expect(calls).toBe(2);
		});

		it("reads a repeatDelay function before each cycle", () => {
			const delays = [50, 150];
			let calls = 0;
			tween.to(
				{ x: 100 },
				{
					duration: 100,
					repeat: 2,
					repeatDelay: () => {
						return delays[calls++];
					},
				},
			);
			tween.start();
			// first cycle ends at 100, the second starts after 50 ms
			tween.update(100);
			tween.update(100);
			expect(obj.x).toBe(50);
			// the second ends at 250, the third waits 150 ms this time
			tween.update(50);
			tween.update(100);
			expect(obj.x).toBe(100);
			tween.update(100);
			expect(obj.x).toBe(50);
			expect(calls).toBe(2);
		});

		it("without a repeatDelay, reads a delay function again for each repeat", () => {
			let calls = 0;
			tween.to(
				{ x: 100 },
				{
					duration: 100,
					repeat: 1,
					delay: () => {
						calls++;
						return calls * 10;
					},
				},
			);
			tween.start();
			// starts at 10, ends at 110, then waits 20 ms
			tween.update(110);
			expect(calls).toBe(2);
			tween.update(70);
			expect(obj.x).toBe(50);
		});

		it("reads a repeat function at once on a running tween", () => {
			let completed = 0;
			tween.to({ x: 100 }, { duration: 100 }).onComplete(() => {
				completed++;
			});
			tween.start();
			tween.update(50);
			let calls = 0;
			tween.repeat(() => {
				calls++;
				return 1;
			});
			expect(calls).toBe(1);
			// one more cycle to play
			tween.update(50);
			expect(completed).toBe(0);
			tween.update(100);
			expect(completed).toBe(1);
		});
	});

	// --- yoyo ---

	describe("yoyo()", () => {
		it("reverses direction on repeat", () => {
			tween.to({ x: 100 }, { duration: 100, repeat: 1, yoyo: true });
			tween.start();

			// forward pass
			tween.update(100);
			expect(obj.x).toBe(100);

			// yoyo back
			tween.update(100);
			expect(obj.x).toBe(0);
		});

		it("returns this for chaining", () => {
			expect(tween.yoyo(true)).toBe(tween);
		});
	});

	// --- easing ---

	describe("easing()", () => {
		it("applies the easing function", () => {
			// Quadratic.In produces slower start than Linear
			const linearObj = { x: 0 };
			const quadObj = { x: 0 };

			const linearTween = new Tween(linearObj).to(
				{ x: 100 },
				{ duration: 1000, easing: Easing.Linear.None },
			);
			const quadTween = new Tween(quadObj).to(
				{ x: 100 },
				{ duration: 1000, easing: Easing.Quadratic.In },
			);

			linearTween.start();
			quadTween.start();

			// run both for the same number of frames
			for (let i = 0; i < 20; i++) {
				linearTween.update(16);
				quadTween.update(16);
			}

			// Quadratic.In should be behind Linear at the midpoint
			expect(quadObj.x).toBeLessThan(linearObj.x);
			expect(quadObj.x).toBeGreaterThan(0);

			linearTween.stop();
			quadTween.stop();
		});

		it("returns this for chaining", () => {
			expect(tween.easing(Easing.Linear.None)).toBe(tween);
		});
	});

	// --- chain ---

	describe("chain()", () => {
		it("starts chained tweens on completion", () => {
			const obj2 = { x: 0 };
			const chained = new Tween(obj2).to({ x: 100 }, { duration: 100 });

			tween.to({ x: 100 }, { duration: 100 }).chain(chained);
			tween.start();

			tween.update(100);
			// chained tween should have started
			expect(chained._isRunning).toBe(true);
			chained.stop();
		});

		it("returns this for chaining", () => {
			expect(tween.chain(new Tween({}))).toBe(tween);
		});
	});

	// --- callbacks ---

	describe("callbacks", () => {
		it("onStart returns this for chaining", () => {
			expect(tween.onStart(() => {})).toBe(tween);
		});

		it("onUpdate returns this for chaining", () => {
			expect(tween.onUpdate(() => {})).toBe(tween);
		});

		it("onComplete returns this for chaining", () => {
			expect(tween.onComplete(() => {})).toBe(tween);
		});

		it("onUpdate receives the easing value", () => {
			let receivedValue = -1;
			tween.to({ x: 100 }, { duration: 1000 }).onUpdate(function (value) {
				receivedValue = value;
			});
			tween.start();

			tween.update(500);
			expect(receivedValue).toBeGreaterThan(0);
			expect(receivedValue).toBeLessThanOrEqual(1);
		});
	});

	// --- setProperties / reset ---

	describe("setProperties()", () => {
		it("resets all tween state", () => {
			tween.to({ x: 100 }, { duration: 2000, delay: 500 });
			tween.start();
			tween.update(100);

			const newObj = { x: 0, y: 0 };
			tween.setProperties(newObj);

			expect(tween._object).toBe(newObj);
			expect(tween._duration).toEqual(1000); // default
			expect(tween._delayTime).toEqual(0);
			expect(tween._isRunning).toBe(false);
			expect(tween._onStartCallback).toBeNull();
			expect(tween._onUpdateCallback).toBeNull();
			expect(tween._onCompleteCallback).toBeNull();
		});

		it("drops a delay, repeat or repeatDelay function, for a pooled tween's next use", () => {
			tween.to(
				{ x: 100 },
				{
					delay: () => {
						return 50;
					},
					repeat: () => {
						return 2;
					},
					repeatDelay: () => {
						return 20;
					},
				},
			);
			tween.setProperties({ x: 0 });
			expect(tween._delayTime).toBe(0);
			expect(tween._repeatCount).toBe(0);
			expect(tween._repeatDelayTime).toBeUndefined();
		});

		it("unsubscribes a running tween", () => {
			tween.to({ x: 100 });
			tween.start();
			expect(tween._isRunning).toBe(true);

			tween.setProperties({ x: 0 });
			expect(tween._isRunning).toBe(false);
		});
	});

	// --- isPersistent ---

	describe("isPersistent", () => {
		it("defaults to false", () => {
			expect(tween.isPersistent).toBe(false);
		});

		it("can be set to true", () => {
			tween.isPersistent = true;
			expect(tween.isPersistent).toBe(true);
		});
	});

	// --- updateWhenPaused ---

	describe("updateWhenPaused", () => {
		it("defaults to false", () => {
			expect(tween.updateWhenPaused).toBe(false);
		});

		it("can be set to true", () => {
			tween.updateWhenPaused = true;
			expect(tween.updateWhenPaused).toBe(true);
		});
	});

	// --- static accessors ---

	describe("static Easing / Interpolation", () => {
		it("Tween.Easing is accessible", () => {
			expect(Tween.Easing).toBeDefined();
			expect(Tween.Easing.Linear.None).toBeTypeOf("function");
			expect(Tween.Easing.Bounce.Out).toBeTypeOf("function");
		});

		it("Tween.Interpolation is accessible", () => {
			expect(Tween.Interpolation).toBeDefined();
			expect(Tween.Interpolation.Linear).toBeTypeOf("function");
			expect(Tween.Interpolation.CatmullRom).toBeTypeOf("function");
		});
	});

	// --- interpolation with arrays ---

	describe("array interpolation", () => {
		it("interpolates through array values", () => {
			tween.to({ x: [50, 100] }, { duration: 1000 });
			tween.start();

			// after a few frames, should be between start and end
			for (let i = 0; i < 10; i++) {
				tween.update(16);
			}
			expect(obj.x).toBeGreaterThan(0);

			// run to completion
			for (let i = 0; i < 100; i++) {
				tween.update(16);
			}
			expect(obj.x).toBe(100);
		});
	});

	// --- relative values ---

	describe("relative string values", () => {
		it("supports relative +/- string values", () => {
			obj.x = 50;
			tween.to({ x: "+100" }, { duration: 100 });
			tween.start();

			tween.update(100);
			expect(obj.x).toBe(150);
		});
	});

	// --- edge cases ---

	describe("edge cases", () => {
		it("restart after completion works", () => {
			tween.to({ x: 100 }, { duration: 100 });
			tween.start();
			tween.update(100);
			expect(tween._isRunning).toBe(false);
			expect(obj.x).toBe(100);

			// reset object and restart
			obj.x = 0;
			tween.to({ x: 200 }, { duration: 100 });
			tween.start();
			expect(tween._isRunning).toBe(true);

			tween.update(100);
			expect(obj.x).toBe(200);
		});

		it("duration of 0 does not divide by zero", () => {
			// duration 0 should not cause Infinity/NaN in elapsed calculation
			tween.to({ x: 100 }, { duration: 0 });
			tween.start();

			// should not throw or produce NaN
			expect(() => {
				tween.update(16);
			}).not.toThrow();
			expect(isNaN(obj.x)).toBe(false);
		});

		it("empty properties to({}) completes after duration", () => {
			let completed = false;
			tween.to({}, { duration: 100 }).onComplete(() => {
				completed = true;
			});
			tween.start();

			tween.update(100);
			expect(completed).toBe(true);
			// object unchanged
			expect(obj.x).toEqual(0);
			expect(obj.y).toEqual(0);
		});

		it("infinite repeat never completes", () => {
			let completeCount = 0;
			tween
				.to({ x: 100 }, { duration: 100, repeat: Infinity })
				.onComplete(() => {
					completeCount++;
				});
			tween.start();

			// run many cycles
			for (let i = 0; i < 100; i++) {
				tween.update(100);
			}
			expect(completeCount).toEqual(0);
			expect(tween._isRunning).toBe(true);
		});

		it("onComplete callback can start a new tween", () => {
			const obj2 = { x: 0 };
			let secondStarted = false;
			const tweensToCleanup: Tween[] = [];

			tween.to({ x: 100 }, { duration: 100 }).onComplete(() => {
				const t2 = new Tween(obj2).to({ x: 50 }, { duration: 100 });
				t2.start();
				secondStarted = t2._isRunning;
				tweensToCleanup.push(t2);
			});
			tween.start();

			tween.update(100);
			expect(secondStarted).toBe(true);
			tweensToCleanup.forEach((t) => {
				t.stop();
			});
		});

		it("multiple tweens on same object both run", () => {
			const tweenX = new Tween(obj).to({ x: 100 }, { duration: 100 });
			const tweenY = new Tween(obj).to({ y: 200 }, { duration: 100 });

			tweenX.start();
			tweenY.start();

			tweenX.update(100);
			tweenY.update(100);

			expect(obj.x).toBe(100);
			expect(obj.y).toBe(200);
		});

		it("stop during onUpdate callback is safe", () => {
			let updateCount = 0;
			tween.to({ x: 100 }, { duration: 1000 }).onUpdate(() => {
				updateCount++;
				if (updateCount >= 2) {
					tween.stop();
				}
			});
			tween.start();

			tween.update(100);
			tween.update(100);
			expect(tween._isRunning).toBe(false);
		});

		it("start with negative delay is treated as no delay", () => {
			tween.to({ x: 100 }, { duration: 100 });
			tween.delay(-500);
			tween.start();

			tween.update(100);
			// should have completed (negative delay doesn't block)
			expect(obj.x).toBeGreaterThan(0);
		});

		it("tweening a non-numeric property is ignored", () => {
			const strObj = { name: "hello", x: 0 } as Record<string, unknown>;
			const t = new Tween(strObj).to(
				{ name: "world", x: 100 },
				{ duration: 100 },
			);
			t.start();

			expect(() => {
				t.update(100);
			}).not.toThrow();
			// numeric property should be tweened
			expect(strObj.x).toBe(100);
			// string property should be unchanged (not corrupted to NaN)
			expect(strObj.name).toEqual("hello");
		});

		it("very large dt does not break the tween", () => {
			tween.to({ x: 100 }, { duration: 1000 });
			tween.start();

			// simulate a huge frame skip
			tween.update(999999);
			expect(obj.x).toBe(100);
			expect(tween._isRunning).toBe(false);
		});

		it("update with dt=0 does not crash", () => {
			tween.to({ x: 100 }, { duration: 1000 });
			tween.start();

			expect(() => {
				tween.update(0);
				tween.update(0);
				tween.update(0);
			}).not.toThrow();
		});

		it("yoyo without repeat behaves like no yoyo", () => {
			tween.to({ x: 100 }, { duration: 100, yoyo: true });
			tween.start();

			tween.update(100);
			// completes normally (yoyo only matters with repeat)
			expect(obj.x).toBe(100);
			expect(tween._isRunning).toBe(false);
		});

		it("chained tween on a stopped parent never starts", () => {
			const obj2 = { x: 0 };
			const chained = new Tween(obj2).to({ x: 100 }, { duration: 100 });

			tween.to({ x: 100 }, { duration: 1000 }).chain(chained);
			tween.start();
			tween.stop();

			// parent was stopped, chained should not have started
			expect(chained._isRunning).toBe(false);
		});
	});
});
