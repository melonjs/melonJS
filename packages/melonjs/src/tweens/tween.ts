import {
	GAME_AFTER_UPDATE,
	GAME_RESET,
	off,
	on,
	STATE_PAUSE,
	STATE_RESUME,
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
 * A tweening engine for smoothly interpolating object properties over time.
 * Based on <a href="https://github.com/sole/Tween.js">tween.js</a> with
 * optimised Robert Penner's equations.
 *
 * Tweens use an event-based lifecycle — on `start()` the tween subscribes to
 * the game loop events (`TICK`, `GAME_AFTER_UPDATE`, `STATE_PAUSE`,
 * `STATE_RESUME`, `GAME_RESET`)
 * and automatically unsubscribes on completion or `stop()`.
 * They do not need to be added to a container.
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
	 * this, so a finished tween started again repeats as configured
	 * @ignore
	 * @internal
	 */
	_repeatCount: number;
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
	_delayTime: number;
	/**
	 * @ignore
	 * @internal
	 */
	_repeatDelayTime: number | undefined;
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
	 * @ignore
	 * @internal
	 */
	_tweenTimeTracker: number;
	/**
	 * @ignore
	 * @internal
	 */
	_lastUpdate: number;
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
	 * @ignore
	 * @internal
	 */
	_lastTick: number;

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
		// track the last update timestamp from the game loop
		this._lastUpdate = globalThis.performance.now();
		this._tweenTimeTracker = this._lastUpdate;
		this._isRunning = false;
		this._isPaused = false;
		this._lastTick = globalThis.performance.now();
		this.isPersistent = false;
		this.updateWhenPaused = false;
	}

	/**
	 * @ignore
	 * @internal
	 */
	_resumeCallback(elapsed: number) {
		this._isPaused = false;
		if (this._startTime !== null && !this.updateWhenPaused) {
			this._startTime += elapsed;
		}
	}

	/**
	 * @ignore
	 * @internal
	 */
	_onAfterUpdate(lastUpdate: number) {
		this._lastUpdate = lastUpdate;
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
			// eslint-disable-next-line @typescript-eslint/unbound-method
			on(TICK, this._onTick, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			on(STATE_PAUSE, this._onPause, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			on(STATE_RESUME, this._resumeCallback, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			on(GAME_AFTER_UPDATE, this._onAfterUpdate, this);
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
			off(GAME_AFTER_UPDATE, this._onAfterUpdate, this);
			// eslint-disable-next-line @typescript-eslint/unbound-method
			off(GAME_RESET, this._onReset, this);
		}
	}

	/**
	 * Define the target property values and tween options.
	 * @param properties - target property values to tween to (e.g. `{ x: 200, y: 100 }`)
	 * @param [options] - tween configuration
	 * @param [options.duration] - tween duration in milliseconds
	 * @param [options.easing] - easing function (e.g. `Tween.Easing.Quadratic.InOut`)
	 * @param [options.delay] - delay before starting, in milliseconds
	 * @param [options.yoyo] - bounce back to original values when finished (use with `repeat`)
	 * @param [options.repeat] - number of times to repeat (use `Infinity` for endless loops)
	 * @param [options.repeatDelay] - delay in milliseconds before each repeat cycle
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
			repeat?: number | undefined;
			delay?: number | undefined;
			repeatDelay?: number | undefined;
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
	 * @param [time] - the start time (defaults to current game time)
	 * @returns this instance for object chaining
	 */
	start(time = timer.getTime()) {
		// stop any running tween before restarting (prevents listener leaks)
		this._unsubscribe();

		this._onStartCallbackFired = false;

		// sync internal time tracker to the provided start time
		this._tweenTimeTracker = time;
		this._lastUpdate = time;

		// subscribe to game loop events
		this._lastTick = globalThis.performance.now();
		this._subscribe();

		this._startTime = time + this._delayTime;
		this._reversed = false;
		// `update()` counts `_repeat` down to 0, so without this a finished
		// repeating (or yoyo) tween started again ran a single cycle
		this._repeat = this._repeatCount;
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
	 * delay the tween
	 * @param amount - delay amount expressed in milliseconds
	 * @returns this instance for object chaining
	 */
	delay(amount: number) {
		this._delayTime = amount;
		return this;
	}

	/**
	 * Repeat the tween. The count applies to every `start()`: a tween that has
	 * finished and is started again (or is chained back round) plays its
	 * repeats again.
	 * @param times - amount of times the tween should be repeated, after the
	 * first run (`Infinity` for an endless loop)
	 * @returns this instance for object chaining
	 */
	repeat(times: number) {
		this._repeat = times;
		this._repeatCount = times;
		return this;
	}

	/**
	 * Set a delay before each repeat.
	 * @param amount - delay in milliseconds before each repeat cycle
	 * @returns this instance for object chaining
	 */
	repeatDelay(amount: number) {
		this._repeatDelayTime = amount;
		return this;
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
		// the original Tween implementation expect
		// a timestamp and not a time delta
		this._tweenTimeTracker =
			this._lastUpdate > this._tweenTimeTracker
				? this._lastUpdate
				: this._tweenTimeTracker + dt;
		const time = this._tweenTimeTracker;

		if (this._startTime === null || time < this._startTime) {
			return true;
		}

		if (!this._onStartCallbackFired) {
			if (this._onStartCallback !== null) {
				this._onStartCallback.call(this._object);
			}

			this._onStartCallbackFired = true;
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

		if (elapsed === 1) {
			if (this._repeat > 0) {
				if (isFinite(this._repeat)) {
					this._repeat--;
				}

				// reassign starting values, restart by making startTime = now
				for (const property in this._valuesStartRepeat) {
					if (typeof this._valuesEnd[property] === "string") {
						this._valuesStartRepeat[property] =
							// @ts-expect-error todo
							// eslint-disable-next-line @typescript-eslint/restrict-plus-operands
							this._valuesStartRepeat[property] +
							// @ts-ignore
							parseFloat(this._valuesEnd[property]);
					}

					if (this._yoyo) {
						const end = this._valuesEnd[property];
						if (Array.isArray(end)) {
							// A path plays back the way it came. Swapping it with
							// the start value, as for a number, put the array in
							// `_valuesStart` and a number in `_valuesEnd`, and the
							// return leg computed NaN. `update()` reads a path from
							// `_valuesEnd` alone, so reversing it is the whole swap.
							this._valuesEnd[property] = end.slice().reverse();
							continue;
						}
						const tmp = this._valuesStartRepeat[property];
						this._valuesStartRepeat[property] = end;
						this._valuesEnd[property] = tmp;
					}
					this._valuesStart[property] = this._valuesStartRepeat[property];
				}

				if (this._yoyo) {
					this._reversed = !this._reversed;
				}

				this._startTime = time + (this._repeatDelayTime ?? this._delayTime);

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
					this._chainedTweens[i].start(time);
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
