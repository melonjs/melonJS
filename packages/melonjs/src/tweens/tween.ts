import state, { isStepping, steppedFrame } from "../state/state.ts";
import {
	GAME_RESET,
	off,
	on,
	STATE_PAUSE,
	STATE_RESUME,
	STATE_STEP,
	TICK,
} from "../system/event.js";
import { createPool } from "../system/pool.ts";
import timer from "../system/timer.js";
import { Easing, EasingFunction } from "./easing.js";
import { Interpolation, InterpolationFunction } from "./interpolation.js";

/*
 * Tween.js - Licensed under the MIT license
 * https://github.com/tweenjs/tween.js
 */

/**
 * Called once when a tween starts, with `this` bound to the tweened object.
 * @see Tween#onStart
 */
export type OnStartCallback<T> = (this: T) => void;
/**
 * Called on every tween step with the eased progress in `[0, 1]`, and `this`
 * bound to the tweened object.
 * @see Tween#onUpdate
 */
export type OnUpdateCallback<T> = (this: T, value: number) => void;
/**
 * Called once when a tween finishes, with `this` bound to the tweened object.
 * @see Tween#onComplete
 */
export type OnCompleteCallback<T> = (this: T) => void;
/**
 * A delay or a repeat count given as a function: called with `this` bound to
 * the tweened object each time the value is needed, and returns it. A random
 * pause between repeats is `() => math.randomFloat(500, 2000)`.
 * @see Tween#delay
 * @see Tween#repeat
 * @see Tween#repeatDelay
 */
export type TweenValueCallback<T> = (this: T) => number;

/**
 * A tweening engine for smoothly interpolating object properties over time.
 * Based on <a href="https://github.com/sole/Tween.js">tween.js</a> with
 * optimised Robert Penner's equations.
 *
 * Tweens use an event-based lifecycle — on `start()` the tween subscribes to
 * the game loop events (`TICK`, `STATE_PAUSE`, `STATE_RESUME`, `STATE_STEP`,
 * `GAME_RESET`)
 * and automatically unsubscribes on completion or `stop()`.
 * They do not need to be added to a container.
 *
 * A tween keeps its own time: it moves on by the time between frames, waits
 * while the game is paused (one started during the pause too), unless
 * {@link Tween#updateWhenPaused} is set, and moves on by each frame of
 * {@link state.step}.
 * @example
 * // basic usage
 * new me.Tween(myObject.pos)
 *     .to({ x: 200, y: 200 }, { duration: 3000, easing: me.Tween.Easing.Bounce.Out })
 *     .onComplete(() => console.log("done!"))
 *     .start();
 * @example
 * // auto-start with options
 * new me.Tween(myObject.pos).to({ x: 200 }, {
 *     duration: 1000,
 *     easing: me.Tween.Easing.Quadratic.InOut,
 *     yoyo: true,
 *     repeat: Infinity,
 *     autoStart: true,
 * });
 * @category Tweens
 */
export default class Tween {
	/**
	 * @ignore
	 * @internal
	 */
	_object: object;
	/**
	 * @ignore
	 * @internal
	 */
	_valuesStart: Record<string, unknown>;
	/**
	 * @ignore
	 * @internal
	 */
	_valuesEnd: Record<string, unknown>;
	/**
	 * the target values as given to `to()`, with any array (a path) copied:
	 * `start()` rebuilds {@link Tween#_valuesEnd} from these every time, so a
	 * restart, a chain coming back round or a finished yoyo leg cannot leave
	 * it holding a path that already carries an earlier start value
	 * @ignore
	 * @internal
	 */
	_valuesTo: Record<string, unknown>;
	/**
	 * @ignore
	 * @internal
	 */
	_valuesStartRepeat: Record<string, unknown>;
	/**
	 * @ignore
	 * @internal
	 */
	_duration: number;
	/**
	 * @ignore
	 * @internal
	 */
	_repeat: number;
	/**
	 * the repeat count given to {@link Tween#repeat} (or the `repeat` option):
	 * `_repeat` counts down as the cycles play, and `start()` restores it from
	 * this, so a finished tween started again repeats as configured. A
	 * function is read again at each `start()`.
	 * @ignore
	 * @internal
	 */
	_repeatCount: number | TweenValueCallback<object>;
	/**
	 * @ignore
	 * @internal
	 */
	_yoyo: boolean;
	/**
	 * @ignore
	 * @internal
	 */
	_reversed: boolean;
	/**
	 * @ignore
	 * @internal
	 */
	_delayTime: number | TweenValueCallback<object>;
	/**
	 * @ignore
	 * @internal
	 */
	_repeatDelayTime: number | TweenValueCallback<object> | undefined;
	/**
	 * @ignore
	 * @internal
	 */
	_startTime: number | null;
	/**
	 * @ignore
	 * @internal
	 */
	_easingFunction: EasingFunction;
	/**
	 * @ignore
	 * @internal
	 */
	_interpolationFunction: InterpolationFunction;
	/**
	 * @ignore
	 * @internal
	 */
	_chainedTweens: Array<Tween>;
	/**
	 * @ignore
	 * @internal
	 */
	_onStartCallback: OnStartCallback<object> | null;
	/**
	 * @ignore
	 * @internal
	 */
	_onStartCallbackFired: boolean;
	/**
	 * @ignore
	 * @internal
	 */
	_onUpdateCallback: OnUpdateCallback<object> | null;
	/**
	 * @ignore
	 * @internal
	 */
	_onCompleteCallback: OnCompleteCallback<object> | null;
	/**
	 * the tween's own clock, in ms: it moves on by the time between the
	 * frames it runs, and by the length of each stepped frame, and stands
	 * still while the tween is paused
	 * @ignore
	 * @internal
	 */
	_tweenTimeTracker: number;
	/**
	 * @ignore
	 * @internal
	 */
	_isRunning: boolean;
	/**
	 * @ignore
	 * @internal
	 */
	_isPaused: boolean;
	/**
	 * the timestamp of the last frame the tween ran: `NaN` until its first
	 * frame, which only starts its clock; `-Infinity` when the next tick
	 * only sets where the clock goes on from (after a pause, or a step)
	 * @ignore
	 * @internal
	 */
	_lastTick: number;
	/**
	 * the stepped frame the tween was started in (see `state.step`), whose
	 * `STATE_STEP` it does not count, as a frame of the running game does not
	 * reach a tween started during it; 0 outside a step
	 * @ignore
	 * @internal
	 */
	_startedInStep: number;
	/**
	 * counts the times the tween was started or stopped, for `update()` to see
	 * that one of its callbacks did
	 * @ignore
	 * @internal
	 */
	_runCount = 0;

	/**
	 * whether the tween should persist across state changes (not auto-stopped on game reset)
	 * @default false
	 */
	isPersistent: boolean;

	/**
	 * whether the tween should keep running when the game is paused
	 * @default false
	 */
	updateWhenPaused: boolean;

	/**
	 * @param object - the object whose properties will be tweened
	 */
	constructor(object: object) {
		this.setProperties(object);
	}

	/**
	 * @ignore
	 * @internal
	 */
	onResetEvent(object: object) {
		this.setProperties(object);
	}

	/**
	 * @ignore
	 * @internal
	 */
	setProperties(object: object) {
		// ensure any running tween is stopped before resetting (e.g., pool reuse)
		this._unsubscribe();

		this._object = object;
		this._valuesStart = {};
		this._valuesEnd = {};
		this._valuesTo = {};
		this._valuesStartRepeat = {};
		this._duration = 1000;
		this._repeat = 0;
		this._repeatCount = 0;
		this._yoyo = false;
		this._reversed = false;
		this._delayTime = 0;
		this._repeatDelayTime = undefined;
		this._startTime = null;
		this._easingFunction = Easing.Linear.None;
		this._interpolationFunction = Interpolation.Linear;
		this._chainedTweens = [];
		this._onStartCallback = null;
		this._onStartCallbackFired = false;
		this._onUpdateCallback = null;
		this._onCompleteCallback = null;
		this._tweenTimeTracker = globalThis.performance.now();
		this._isRunning = false;
		this._isPaused = false;
		this._lastTick = Number.NaN;
		this._startedInStep = 0;
		this.isPersistent = false;
		this.updateWhenPaused = false;
	}

	/**
	 * @ignore
	 * @internal
	 */
	_resumeCallback() {
		this._isPaused = false;
		// the clock stood still through the pause: the next frame only sets
		// where it goes on from, rather than counting the pause as its length
		// (a tween that ran through the pause has its frames' time already)
		if (!this.updateWhenPaused) {
			this._lastTick = -Infinity;
		}
	}

	/**
	 * A frame of `state.step()`: the tween moves on by its length, paused or
	 * not, once (a tween that runs through the pause gets this frame from the
	 * step, not from the loop)
	 * @param dt - the frame's length, in ms
	 * @ignore
	 * @internal
	 */
	_onStep(dt: number) {
		// started during this very frame: a frame of the running game, whose
		// tick is under way when the tween subscribes, does not reach it
		if (
			!this._isRunning ||
			(this._startedInStep !== 0 && this._startedInStep === steppedFrame())
		) {
			return;
		}
		if (Number.isNaN(this._lastTick)) {
			// its first frame only starts its clock, as its first tick would;
			// a tick after only sets where it goes on from, as the step's
			// clock is not the frames'
			this._lastTick = -Infinity;
			return;
		}
		this.update(dt);
	}

	/**
	 * @ignore
	 * @internal
	 */
	_onTick(timestamp: number) {
		// Stopped during this tick, by a listener called before this one (the
		// game loop is one): the emitter walks a snapshot of its listeners, so
		// unsubscribing does not take a tween out of the tick in progress.
		if (!this._isRunning) {
			return;
		}
		if (!this._isPaused || this.updateWhenPaused) {
			// compute delta from the raw RAF timestamp
			const dt = timestamp - this._lastTick;
			this._lastTick = timestamp;
			if (dt > 0 && dt < 1000) {
				this.update(dt);
			}
		}
	}

	/**
	 * @ignore
	 * @internal
	 */
	_onPause() {
		this._isPaused = true;
	}

	/**
	 * @ignore
	 * @internal
	 */
	_onReset() {
		if (!this.isPersistent) {
			this.stop();
		}
	}

	/**
	 * Subscribe to the game loop events
	 * @ignore
	 * @internal
	 */
	_subscribe() {
		if (!this._isRunning) {
			this._isRunning = true;
			// started while the game is paused (a stepped frame included): it
			// waits for the game, as a tween running when the pause came does
			this._isPaused = state.isPaused() || isStepping();
			this._startedInStep = steppedFrame();
			// eslint-disable-next-line @typescript-eslint/unbound-method
			on(TICK, this._onTick, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			on(STATE_PAUSE, this._onPause, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			on(STATE_RESUME, this._resumeCallback, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			on(STATE_STEP, this._onStep, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			on(GAME_RESET, this._onReset, this);
		}
	}

	/**
	 * Unsubscribe from the game loop events
	 * @ignore
	 * @internal
	 */
	_unsubscribe() {
		this._runCount++;
		if (this._isRunning) {
			this._isRunning = false;
			this._isPaused = false;
			// eslint-disable-next-line @typescript-eslint/unbound-method
			off(TICK, this._onTick, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			off(STATE_PAUSE, this._onPause, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			off(STATE_RESUME, this._resumeCallback, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			off(STATE_STEP, this._onStep, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			off(GAME_RESET, this._onReset, this);
		}
	}

	/**
	 * Define the target property values and tween options.
	 * @param properties - target property values to tween to (e.g. `{ x: 200, y: 100 }`). A string is relative to the value the tween starts from (e.g. `{ x: "+50" }`)
	 * @param [options] - tween configuration
	 * @param [options.duration] - tween duration in milliseconds
	 * @param [options.easing] - easing function (e.g. `Tween.Easing.Quadratic.InOut`)
	 * @param [options.delay] - delay before starting, in milliseconds, or a function returning it, read at each start (see {@link Tween#delay})
	 * @param [options.yoyo] - bounce back to original values when finished (use with `repeat`)
	 * @param [options.repeat] - number of times to repeat (use `Infinity` for endless loops), or a function returning it, read at each start (see {@link Tween#repeat})
	 * @param [options.repeatDelay] - delay in milliseconds before each repeat cycle, or a function returning it, read before each cycle (see {@link Tween#repeatDelay})
	 * @param [options.interpolation] - interpolation function for array values
	 * @param [options.autoStart] - start the tween immediately without calling `start()`
	 * @returns this instance for object chaining
	 */
	to(
		properties: Record<string, unknown>,
		options?: {
			duration?: number | undefined;
			easing?: EasingFunction | undefined;
			yoyo?: boolean | undefined;
			repeat?: number | TweenValueCallback<object> | undefined;
			delay?: number | TweenValueCallback<object> | undefined;
			repeatDelay?: number | TweenValueCallback<object> | undefined;
			interpolation?: InterpolationFunction | undefined;
			autoStart?: boolean | undefined;
		},
	) {
		// Keep the caller's values apart from the working copy `start()` and
		// `update()` rewrite: a path gets the start value put in front of it
		// and a yoyo leg flips it, and doing that to `properties` itself
		// lengthened the path on every restart and reached into the caller's
		// object (reusing one `{ x: [...] }` for two tweens corrupted the
		// second).
		this._valuesTo = {};
		for (const property in properties) {
			const value = properties[property];
			this._valuesTo[property] = Array.isArray(value) ? value.slice() : value;
		}
		this._valuesEnd = { ...this._valuesTo };

		if (typeof options !== "undefined") {
			if (options.duration !== undefined) {
				this._duration = options.duration;
			}
			if (options.yoyo !== undefined) {
				this.yoyo(options.yoyo);
			}
			if (options.easing !== undefined) {
				this.easing(options.easing);
			}
			if (options.repeat !== undefined) {
				this.repeat(options.repeat);
			}
			if (options.delay !== undefined) {
				this.delay(options.delay);
			}
			if (options.repeatDelay !== undefined) {
				this.repeatDelay(options.repeatDelay);
			}
			if (options.interpolation !== undefined) {
				this.interpolation(options.interpolation);
			}
			if (options.autoStart === true) {
				this.start();
			}
		}

		return this;
	}

	/**
	 * Start the tween. Subscribes to game loop events and begins interpolation.
	 * @param [time] - the game time it starts at (defaults to now): an
	 * earlier time starts it partway through, a later one waits for it; its
	 * delay counts from there
	 * @returns this instance for object chaining
	 */
	start(time = timer.getTime()) {
		// stop any running tween before restarting (prevents listener leaks)
		this._unsubscribe();

		this._onStartCallbackFired = false;

		// the tween's clock starts at the game time, and moves on from there
		// by its frames; `time` sets where the tween starts on it
		this._tweenTimeTracker = timer.getTime();

		// subscribe to game loop events; the first frame only sets where the
		// clock counts from: a frame's length is only ever taken between two
		// frames, never against another clock (the timer is reset to the
		// page's on a state change, which a frame's own clock need not be)
		this._lastTick = Number.NaN;
		this._subscribe();

		this._startTime = time + this._valueOf(this._delayTime);
		this._reversed = false;
		// `update()` counts `_repeat` down to 0, so without this a finished
		// repeating (or yoyo) tween started again ran a single cycle
		this._repeat = this._valueOf(this._repeatCount);
		// re-read below for every target; cleared so a property an earlier
		// `to()` named does not linger and get swapped back in by a yoyo
		this._valuesStart = {};
		this._valuesStartRepeat = {};

		// Rebuilt from the values given to `to()` every time, never from the
		// working copy: that one already carries the previous start value at
		// the front of each path (which used to be prepended again, so every
		// restart ran a longer path), and a yoyo leg leaves it flipped.
		for (const property in this._valuesTo) {
			const endValue = this._valuesTo[property];
			// check if an Array was provided as property value
			if (Array.isArray(endValue)) {
				if (endValue.length === 0) {
					// nothing to tween through; leave the property alone
					delete this._valuesEnd[property];
					continue;
				}

				// a fresh copy of the path with the start value at the front
				this._valuesEnd[property] = [
					(this._object as Record<string, unknown>)[property],
					...endValue,
				];
			} else {
				this._valuesEnd[property] = endValue;
			}

			this._valuesStart[property] = (this._object as Record<string, unknown>)[
				property
			];

			if (!Array.isArray(this._valuesStart[property])) {
				(this._valuesStart[property] as number) *= 1.0; // Ensures we're using numbers, not strings
			}

			this._valuesStartRepeat[property] = this._valuesStart[property] || 0;
		}

		return this;
	}
	/**
	 * Stop the tween. Unsubscribes from all game loop events.
	 * @returns this instance for object chaining
	 */
	stop() {
		this._unsubscribe();
		return this;
	}

	/**
	 * Delay the start of the tween. A function is called with `this` bound to
	 * the tweened object at each `start()`, so a tween started again, or
	 * chained back round, waits a new delay. Without a
	 * {@link Tween#repeatDelay}, each repeat waits this delay too, read again
	 * for each one.
	 * @param amount - delay in milliseconds, or a function returning it
	 * @returns this instance for object chaining
	 * @example
	 * // coins fading in one after another: each coin carries its own
	 * // `column`, and the delay is read from the tweened coin
	 * new Tween(coin).to({ alpha: 1 }, {
	 *     duration: 300,
	 *     delay: function () { return this.column * 80; },
	 * });
	 */
	delay(amount: number | TweenValueCallback<object>) {
		this._delayTime = amount;
		return this;
	}

	/**
	 * Repeat the tween. The count applies to every `start()`: a tween that has
	 * finished and is started again (or is chained back round) plays its
	 * repeats again.
	 * A function is called with `this` bound to the tweened object at each
	 * `start()`, and when this is called on a tween already running, which
	 * then plays that many more repeats.
	 * @param times - amount of times the tween should be repeated, after the
	 * first run (`Infinity` for an endless loop), or a function returning it
	 * @returns this instance for object chaining
	 * @example
	 * // a lamp that flickers 2 to 5 more times, a new count at each start
	 * new Tween(lamp).to({ alpha: 0.2 }, {
	 *     duration: 60,
	 *     yoyo: true,
	 *     repeat: () => math.random(2, 6),
	 * });
	 */
	repeat(times: number | TweenValueCallback<object>) {
		this._repeatCount = times;
		// a running tween plays the new count from now on; one not started
		// yet reads it in `start()`, so a function is not called twice
		if (this._isRunning || typeof times !== "function") {
			this._repeat = this._valueOf(times);
		}
		return this;
	}

	/**
	 * Set a delay before each repeat. A function is called with `this` bound
	 * to the tweened object before every cycle, so each pause can differ.
	 * @param amount - delay in milliseconds before each repeat cycle, or a
	 * function returning it
	 * @returns this instance for object chaining
	 * @example
	 * // an idle blink, with a random pause between blinks
	 * new Tween(eyelid.scale).to({ y: 0.1 }, {
	 *     duration: 80,
	 *     yoyo: true,
	 *     repeat: Infinity,
	 *     repeatDelay: () => math.randomFloat(1500, 4000),
	 * }).start();
	 */
	repeatDelay(amount: number | TweenValueCallback<object>) {
		this._repeatDelayTime = amount;
		return this;
	}

	/**
	 * a delay or a repeat count as a number: a function is called now, with
	 * `this` bound to the tweened object
	 * @ignore
	 * @internal
	 */
	_valueOf(value: number | TweenValueCallback<object>) {
		return typeof value === "function" ? value.call(this._object) : value;
	}

	/**
	 * Allows the tween to bounce back to their original value when finished.
	 * To be used together with repeat to create endless loops.
	 * @param yoyo flag
	 * @returns this instance for object chaining
	 */
	yoyo(yoyo: boolean) {
		this._yoyo = yoyo;
		return this;
	}

	/**
	 * set the easing function
	 * @param easing - easing function
	 * @returns this instance for object chaining
	 */
	easing(easing: EasingFunction) {
		this._easingFunction = easing;
		return this;
	}

	/**
	 * set the interpolation function
	 * @param interpolation - interpolation function
	 * @returns this instance for object chaining
	 */
	interpolation(interpolation: InterpolationFunction) {
		this._interpolationFunction = interpolation;
		return this;
	}

	/**
	 * chain the tween
	 * @param tweens - Tween(s) to be chained
	 * @returns this instance for object chaining
	 */
	chain(...tweens: Tween[]) {
		this._chainedTweens = tweens;
		return this;
	}

	/**
	 * onStart callback
	 * @param onStartCallback - callback
	 * @returns this instance for object chaining
	 */
	onStart(onStartCallback: OnStartCallback<object>) {
		this._onStartCallback = onStartCallback;
		return this;
	}

	/**
	 * onUpdate callback
	 * @param onUpdateCallback - callback
	 * @returns this instance for object chaining
	 */
	onUpdate(onUpdateCallback: OnUpdateCallback<object>) {
		this._onUpdateCallback = onUpdateCallback;
		return this;
	}

	/**
	 * onComplete callback
	 * @param onCompleteCallback - callback
	 * @returns this instance for object chaining
	 */
	onComplete(onCompleteCallback: OnCompleteCallback<object>) {
		this._onCompleteCallback = onCompleteCallback;
		return this;
	}

	/**
	 * @ignore
	 * @internal
	 */
	update(dt: number) {
		// the original Tween implementation expects a timestamp, not a delta:
		// the tween's own clock, moved on by the frame's length
		this._tweenTimeTracker += dt;
		const run = this._runCount;
		const time = this._tweenTimeTracker;

		if (this._startTime === null || time < this._startTime) {
			return true;
		}

		if (!this._onStartCallbackFired) {
			if (this._onStartCallback !== null) {
				this._onStartCallback.call(this._object);
			}

			this._onStartCallbackFired = true;

			// stopped before it moved anything
			if (this._runCount !== run && !this._isRunning) {
				return false;
			}
		}

		let elapsed =
			this._duration > 0 ? (time - this._startTime) / this._duration : 1;
		elapsed = elapsed > 1 ? 1 : elapsed;

		const value = this._easingFunction(elapsed);

		for (const property in this._valuesEnd) {
			const start = this._valuesStart[property] || 0;
			let end = this._valuesEnd[property];

			if (Array.isArray(end)) {
				// @ts-expect-error todo
				this._object[property] = this._interpolationFunction(end, value);
			} else {
				// Parses relative end values with start as base (e.g.: +10, -3)
				if (typeof end === "string") {
					const parsed = parseFloat(end);
					if (isNaN(parsed)) {
						continue; // skip non-numeric string properties
					}
					// @ts-expect-error todo
					// eslint-disable-next-line @typescript-eslint/restrict-plus-operands
					end = start + parsed;
				}

				// protect against non numeric properties.
				if (typeof end === "number") {
					// @ts-expect-error todo
					// eslint-disable-next-line @typescript-eslint/restrict-plus-operands
					let next = start + (end - start) * value;
					// The end value itself once the easing reaches 1: the sum
					// above is not always `end` in floating point, and a fade
					// from 1 to 0.1 stopped at 0.09999999999999998.
					if (value === 1) {
						next = end;
					}
					// @ts-expect-error todo
					this._object[property] = next;
				}
			}
		}

		if (this._onUpdateCallback !== null) {
			this._onUpdateCallback.call(this._object, value);
		}

		// stopped or started again from its callback: this run neither completes
		// nor repeats
		if (this._runCount !== run) {
			return this._isRunning;
		}

		if (elapsed === 1) {
			if (this._repeat > 0) {
				if (isFinite(this._repeat)) {
					this._repeat--;
				}

				// reassign starting values, restart by making startTime = now
				for (const property in this._valuesStartRepeat) {
					const end = this._valuesEnd[property];
					if (this._yoyo && Array.isArray(end)) {
						// A path plays back the way it came. Swapping it with
						// the start value, as for a number, put the array in
						// `_valuesStart` and a number in `_valuesEnd`, and the
						// return leg computed NaN. `update()` reads a path from
						// `_valuesEnd` alone, so reversing it is the whole swap.
						this._valuesEnd[property] = end.slice().reverse();
						continue;
					}
					const from = this._valuesStartRepeat[property] as number;
					let reached = end;
					if (typeof end === "string") {
						const parsed = parseFloat(end);
						if (isNaN(parsed)) {
							continue; // skipped by the update above too
						}
						// a relative value ("+10") counts from where its cycle
						// began, and the next cycle goes on from there
						reached = from + parsed;
						this._valuesStartRepeat[property] = reached;
					}
					if (this._yoyo) {
						// swap the two numbers: with the relative string itself as
						// the start value, `update()` joined it to the sum, and
						// "+10" + 5 is "+105"
						this._valuesStartRepeat[property] = reached;
						this._valuesEnd[property] = from;
					}
					this._valuesStart[property] = this._valuesStartRepeat[property];
				}
				if (this._yoyo) {
					this._reversed = !this._reversed;
				}

				this._startTime =
					time + this._valueOf(this._repeatDelayTime ?? this._delayTime);

				return true;
			} else {
				// unsubscribe from events on completion
				this._unsubscribe();

				if (this._onCompleteCallback !== null) {
					this._onCompleteCallback.call(this._object);
				}

				for (
					let i = 0, numChainedTweens = this._chainedTweens.length;
					i < numChainedTweens;
					i++
				) {
					// on its own clock, from now: `time` is this one's
					this._chainedTweens[i].start();
				}

				return false;
			}
		}
		return true;
	}

	/**
	 * Available easing functions, accessed via `Tween.Easing`.
	 *
	 * Eleven families, each providing `In`, `Out` and `InOut`. `In` applies the
	 * curve at the start, `Out` at the end, and `InOut` at both. `Out` is what
	 * most UI wants: the value arrives decisively rather than creeping in.
	 *
	 * | family | shape | reach for it when |
	 * | --- | --- | --- |
	 * | `Linear.None` | no curve at all | the value IS the progress, e.g. a loading bar |
	 * | `Quadratic` `Cubic` `Quartic` `Quintic` | progressively sharper power curves | general motion; higher powers start slower and finish harder |
	 * | `Sinusoidal` | gentlest of all | a drift or a breath that should not call attention |
	 * | `Exponential` | extreme, near-instant at one end | something that snaps |
	 * | `Circular` | hard, like the quarter of a circle | a mechanical slide |
	 * | `Back` | **overshoots past the target and settles back** | impact: a stamp, a button press, anything that should land rather than arrive |
	 * | `Elastic` | overshoots repeatedly, oscillating | springy, cartoon motion |
	 * | `Bounce` | lands and bounces, settling | something falling onto a surface |
	 *
	 * `Back` and `Elastic` overshoot, so the value LEAVES the range between
	 * your start and end: clamp anything that cannot take it, an opacity or a
	 * colour channel in particular. Note the direction of the overshoot follows
	 * the direction of travel, so a value tweened DOWN to its target overshoots
	 * below it.
	 * @see https://easings.net/ for a visual reference of every curve
	 * @example
	 * me.Tween.Easing.Quadratic.InOut
	 * me.Tween.Easing.Bounce.Out
	 * me.Tween.Easing.Elastic.In
	 * @example
	 * // a stamp: scale falls to 1 and springs through it
	 * const driver = { scale: 5 };
	 * new me.Tween(driver)
	 *     .to({ scale: 1 }, { duration: 420 })
	 *     .easing(me.Tween.Easing.Back.Out)
	 *     .onUpdate(() => {
	 *         label.currentTransform.identity();
	 *         label.scale(driver.scale);
	 *     })
	 *     .start();
	 */
	static get Easing() {
		return Easing;
	}

	/**
	 * Available interpolation functions for tweening array values.
	 * @see {@link Interpolation}
	 * @example
	 * me.Tween.Interpolation.Linear
	 * me.Tween.Interpolation.Bezier
	 * me.Tween.Interpolation.CatmullRom
	 */
	static get Interpolation() {
		return Interpolation;
	}
}

export const tweenPool = createPool((obj: object) => {
	const tween = new Tween(obj);

	return {
		instance: tween,
		reset(obj: object) {
			tween.setProperties(obj);
		},
	};
});
