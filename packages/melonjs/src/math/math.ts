/**
 * a collection of math utility functions
 * @namespace math
 */

/**
 * constant to convert from degrees to radians
 */
export const DEG_TO_RAD = Math.PI / 180.0;

/**
 * constant to convert from radians to degrees
 */
export const RAD_TO_DEG = 180.0 / Math.PI;

/**
 * constant equals to 2 times pi
 */
export const TAU = Math.PI * 2;

/**
 * constant equals to half pi
 */
export const ETA = Math.PI * 0.5;

/**
 * the difference between 1 and the smallest floating point number greater than 1
 */
export const EPSILON = 0.000001;

/**
 * returns true if the given value is a power of two
 * @param val number to test
 * @returns true if number is a power of two
 */
export function isPowerOfTwo(val: number) {
	if (!Number.isInteger(val) || val <= 0) {
		return false;
	}
	const exponent = Math.log2(val);
	return Number.isInteger(exponent) && val === 2 ** exponent;
}

/**
 * returns true if the given value is a power of four
 * (1, 4, 16, 64, …). Like {@link isPowerOfTwo}, only a positive integer can
 * be one: a fraction, a negative number, `NaN` or `Infinity` is not.
 * @param val number to test
 * @returns true if number is a power of four
 */
export function isPowerOfFour(val: number) {
	// not bitwise: `&` truncates to a 32-bit integer, which let fractions
	// through (4.5 read as 4) and read 2^33 as 0, a "power of four"
	return isPowerOfTwo(val) && Math.log2(val) % 2 === 0;
}

/**
 * returns the smallest power of two at or above the given value: 1 for a
 * value of 1 or less
 * @param val any number
 * @returns next power of two relative to the given number
 * @example
 * math.nextPowerOfTwo(1000); // 1024
 * math.nextPowerOfTwo(4.5);  // 8
 */
export function nextPowerOfTwo(val: number) {
	// not bitwise: `|` truncates to a 32-bit integer, which read 4.5 as 4
	// and gave 0 past 2^31
	if (!(val > 1)) {
		return 1;
	}
	const p = 2 ** Math.ceil(Math.log2(val));
	// `log2` can round a value just above a power of two down onto it
	return p < val ? p * 2 : p;
}

/**
 * Converts an angle in degrees to an angle in radians
 * @param angle - angle in degrees
 * @returns corresponding angle in radians
 * @example
 * // convert a specific angle
 * math.degToRad(60); // return 1.0471...
 */
export function degToRad(angle: number) {
	return angle * DEG_TO_RAD;
}

/**
 * Converts an angle in radians to an angle in degrees.
 * @param radians - angle in radians
 * @returns corresponding angle in degrees
 * @example
 * // convert a specific angle
 * math.radToDeg(1.0471975511965976); // return 60
 */
export function radToDeg(radians: number) {
	return radians * RAD_TO_DEG;
}

/**
 * clamp the given value
 * @param val - the value to clamp
 * @param low - lower limit
 * @param high - higher limit
 * @returns clamped value
 */
export function clamp(val: number, low: number, high: number) {
	return val < low ? low : val > high ? high : val;
}

/**
 * Bring a value back into a range by going round it, as a clock goes from 12
 * to 1: `high` is the same place as `low`, and is returned as `low`.
 *
 * Unlike the `%` operator, a value below the range comes back from its top.
 * @param val - the value to bring back
 * @param low - lower limit, included
 * @param high - higher limit, excluded
 * @returns the value in the range, or `low` if the range has no length
 * @since 20.24.0
 * @example
 * // the points of a closed path: one past the last is the first again
 * const next = path[math.wrap(index + 1, 0, path.length)];
 * const previous = path[math.wrap(index - 1, 0, path.length)];
 * @example
 * // an angle between -PI and PI
 * const angle = math.wrap(target - heading, -Math.PI, Math.PI);
 */
export function wrap(val: number, low: number, high: number) {
	const length = high - low;
	if (length <= 0) {
		return low;
	}
	const wrapped = val - length * Math.floor((val - low) / length);
	// rounding can leave a value next to a limit just outside the range
	return wrapped < low || wrapped >= high ? low : wrapped;
}

/**
 * return a random integer between min (included) and max (excluded)
 * @param min - minimum value.
 * @param max - maximum value.
 * @returns random value
 * @example
 * // Print a random number; one of 5, 6, 7, 8, 9
 * console.log(math.random(5, 10));
 */
export function random(min: number, max: number) {
	// `Math.trunc`, not `~~`: `~~` wraps past 2^31, so a range as wide as
	// `random(0, 2 ** 32)` gave numbers outside it, half of them negative
	return Math.trunc(Math.random() * (max - min)) + min;
}

/**
 * return a random float between min, max (exclusive)
 * @param min - minimum value.
 * @param max - maximum value.
 * @returns random value
 * @example
 * // Print a random number; one of 5, 6, 7, 8, 9
 * console.log(math.randomFloat(5, 10) );
 */
export function randomFloat(min: number, max: number) {
	return Math.random() * (max - min) + min;
}

/**
 * return a weighted random between min, max (exclusive)
 * @param min - minimum value.
 * @param max - maximum value.
 * @returns random value
 * @example
 * // Print a random number; one of 5, 6, 7, 8, 9
 * console.log(math.weightedRandom(5, 10) );
 */
export function weightedRandom(min: number, max: number) {
	// `Math.trunc`, not `~~`, as in `random()`
	return Math.trunc(Math.pow(Math.random(), 2) * (max - min)) + min;
}

/**
 * round a value to the specified number of digit.
 * Rounds to the nearest value, and a tie the way `Math.round` does, toward
 * positive infinity: `round(2.5)` is 3 and `round(-2.5)` is -2.
 * @param num - value to be rounded.
 * @param [dec] - number of decimal digit to be rounded to.
 * @returns rounded value
 * @example
 * // round a specific value to 2 digits
 * math.round(10.33333, 2); // return 10.33
 * math.round(-2.7); // return -3
 */
export function round(num: number, dec = 0) {
	const powres = Math.pow(10, dec);
	// not `~~(0.5 + n)`: `~~` truncates toward zero, so a negative value
	// rounded the wrong way (-2.7 gave -2), and it wraps past 2^31.
	// `+ 0` turns the -0 `Math.round` gives for -0.5 ≤ n < 0 into 0, as before
	return Math.round(num * powres) / powres + 0;
}

/**
 * check if the given value is close to the expected one
 * @param expected - value to be compared with.
 * @param actual - actual value to compare
 * @param [precision] - float precision for the comparison
 * @returns if close to
 * @example
 * // test if the given value is close to 10
 * if (math.toBeCloseTo(10, value)) {
 *     // do something
 * }
 */
export function toBeCloseTo(expected: number, actual: number, precision = 2) {
	return Math.abs(expected - actual) < Math.pow(10, -precision) / 2;
}

/**
 * Calculates the power of a number.
 * @param n - The number to be raised to the power of 2.
 * @returns The result of raising the number to the power of 2.
 */
export function pow(n: number) {
	return Math.pow(n, 2);
}

/**
 * Linear interpolation between two scalar values.
 * `t = 0` returns `a`, `t = 1` returns `b`. Values of `t` outside
 * `[0, 1]` extrapolate — the result is NOT clamped.
 *
 * **Don't use this for smooth follow at a fixed alpha per frame.**
 * `x = lerp(x, target, 0.1)` per frame converges 2× faster at 60 fps
 * than at 30 fps — the visual feel changes with the frame rate. Use
 * {@link damp} instead for frame-rate-independent smoothing.
 * @param a - the value at `t = 0`
 * @param b - the value at `t = 1`
 * @param t - the interpolation parameter (typically `0..1`, but not clamped)
 * @returns `a + (b - a) * t`
 * @example
 * math.lerp(0, 10, 0.5);  // 5
 * math.lerp(0, 10, 1.5);  // 15 (extrapolation past `b`)
 */
export function lerp(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

/**
 * How far to turn from one angle to another, the shorter way round: from 350°
 * to 10° it is 20°, and -20° the other way.
 *
 * Both angles can be any number of turns away.
 * @param from - the angle to turn from, in radians
 * @param to - the angle to turn to, in radians
 * @returns the turn, in radians, between -PI and PI: below 0, it goes back.
 * Of two angles that face away from each other, it is -PI when `from` is below
 * `to`, and PI when it is above
 * @since 20.24.0
 * @example
 * // which way to steer toward a point: negative to the left, positive to the right
 * const aim = Math.atan2(target.y - car.pos.y, target.x - car.pos.x);
 * const steering = math.clamp(math.angleDifference(heading, aim), -1, 1);
 * @example
 * // is it in front, less than 45° away on either side?
 * const seen = Math.abs(math.angleDifference(heading, aim)) < math.ETA / 2;
 */
export function angleDifference(from: number, to: number): number {
	const turn = (to - from) % TAU;
	// the same turn, brought between -PI and PI
	return ((2 * turn) % TAU) - turn;
}

/**
 * Bring a value closer to another by a fixed step, and never past it: what
 * {@link Vector2d#moveTowards} does with a position. For something that goes
 * at a constant pace, where {@link damp} slows down as it gets there.
 * @param from - the value now
 * @param to - the value it goes to
 * @param step - how far it goes, at most. A negative step takes it away from `to`
 * @returns the value one step closer, or `to` once it is that near
 * @since 20.24.0
 * @example
 * // steer by 3 a second, and straighten up as fast
 * const step = (3 * dt) / 1000;
 * this.steering = math.moveTowards(this.steering, input.getAxis("left", "right"), step);
 */
export function moveTowards(from: number, to: number, step: number): number {
	const left = to - from;
	return Math.abs(left) <= step ? to : from + Math.sign(left) * step;
}

/**
 * Linear interpolation between two angles, the shorter way round: from 350° to
 * 10° it goes through 0°, not back through 180°.
 *
 * Both angles can be any number of turns away. The result is measured from
 * `from`, so it can leave the -PI to PI range; turning something with it needs
 * no wrapping.
 *
 * As {@link lerp}, not for a fixed share of the way per frame: take the share
 * from {@link damp}, as below, to turn at the same pace at any frame rate.
 * @param from - the angle at `weight = 0`, in radians
 * @param to - the angle at `weight = 1`, in radians, give or take whole turns
 * @param weight - how much of the way to turn (typically `0..1`, but not clamped)
 * @returns the angle in between, in radians
 * @example
 * math.lerpAngle(math.degToRad(350), math.degToRad(10), 0.5);  // 2 * PI: 360°
 * @example
 * // turn a model smoothly toward the way it walks
 * const share = math.damp(0, 1, 14, dt / 1000);
 * hero.yaw = math.lerpAngle(hero.yaw, Math.atan2(moveX, moveZ), share);
 */
export function lerpAngle(from: number, to: number, weight: number): number {
	return from + angleDifference(from, to) * weight;
}

/**
 * Frame-rate-independent exponential damping toward a target.
 *
 * After total elapsed time `t_total` (in seconds), the result
 * satisfies
 * `result = current + (target - current) * (1 - exp(-lambda * t_total))`
 * regardless of how `t_total` was split across `dt` calls — the standard
 * frame-rate-independent exponential `damp` formulation.
 *
 * `lambda` is the decay rate in `1/seconds` — higher = snappier
 * convergence. A rule of thumb: `lambda = 5` reaches ≈ 99% of the
 * target in one second; `lambda = 10` reaches ≈ 99% in ~0.5 s.
 *
 * Use this — NOT `lerp(current, target, alpha)` per frame — whenever
 * the smoothing should feel the same regardless of frame rate
 * (camera follow, value tracking, input smoothing).
 * @param current - the current value (carries forward across frames)
 * @param target - the value to approach
 * @param lambda - decay rate in 1/seconds. Higher = snappier.
 * @param dt - delta time in **seconds** (note: melonJS engine `dt` is in ms; divide by 1000)
 * @returns the new value, one step closer to `target`
 * @example
 * // frame-rate independent smooth follow:
 * cameraX = math.damp(cameraX, target.x, 5, dt / 1000);
 */
export function damp(
	current: number,
	target: number,
	lambda: number,
	dt: number,
): number {
	return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Linearly interpolate a value from an array at the given position.
 * The array is treated as evenly spaced samples along the 0–1 range.
 * @param values - array of values to interpolate between
 * @param position - position along the array (0.0–1.0). Values above 1.0 clamp to the last element. Values below 0.0 extrapolate before the first element.
 * @returns interpolated value
 * @example
 * // interpolate halfway through a curve
 * math.lerpArray([0, 10, 20], 0.5); // returns 10
 * math.lerpArray([1, 0], 0.75);     // returns 0.25
 */
export function lerpArray(values: number[], position: number) {
	const last = values.length - 1;
	if (last <= 0) return values[0];
	const pos = position * last;
	if (pos >= last) return values[last];
	// below 0, extrapolate along the first segment; pos is under last here, so ~~ cannot overflow
	const idx = pos > 0 ? ~~pos : 0;
	const frac = pos - idx;
	return values[idx] + (values[idx + 1] - values[idx]) * frac;
}
