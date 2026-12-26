import { createPool } from "../system/pool.ts";
import { clamp, damp, lerp } from "./math.ts";
import { Vector2d } from "./vector2d.ts";

/**
 * Working room for {@link ObservableVector2d.slerp}, which has to arrive at
 * the whole answer before publishing any of it.
 * @ignore
 */
const _slerpScratch = new Vector2d();

/**
 * What a revoked ObservableVector2d holds instead of its Vector2d: a proxy revoked
 * here, so reading or writing the ObservableVector2d after {@link ObservableVector2d#revoke}
 * throws a `TypeError`, as it does on any revoked proxy. A live ObservableVector2d
 * keeps a plain Vector2d — no proxy on its hot path.
 * @ignore
 */
const _revoked = Proxy.revocable(new Vector2d(), {});
_revoked.revoke();

/**
 * Represents a point in a 2D coordinate vector that can be observed for changes.
 * @category Math
 */
export class ObservableVector2d {
	/**
	 * @ignore
	 * @internal
	 */
	_callback: (() => void) | undefined;
	/**
	 * @ignore
	 * @internal
	 */
	_vector2d: Vector2d;

	/**
	 * @ignore
	 * @internal
	 */
	callBackEnabled: boolean = true;

	/**
	 * Creates a new ObservableVector3d instance.
	 * @param x - The x-coordinate of the vector. Default is 0.
	 * @param y - The y-coordinate of the vector. Default is 0.
	 * @param callback - The callback function to be called when the point changes. Default is undefined.
	 */
	constructor(x: number = 0, y: number = 0, callback?: () => void) {
		this._vector2d = new Vector2d(x, y);

		if (callback) {
			this.setCallback(callback);
		}
	}

	/**
	 * Sets the x and y coordinates of the point.
	 * @param x - The new x-coordinate value.
	 * @param y - The new y-coordinate value.
	 * @returns Reference to this object for method chaining.
	 */
	set(x = 0, y = 0) {
		this.callBackEnabled = false;
		this._vector2d.x = x;
		this._vector2d.y = y;
		this._callback?.();
		this.callBackEnabled = true;
		return this;
	}

	/**
	 * Sets the x and y coordinates of the point without triggering the callback.
	 * @param x - The new x-coordinate value.
	 * @param y - The new y-coordinate value.
	 * @returns Reference to this object for method chaining.
	 */
	setMuted(x = 0, y = 0) {
		this.callBackEnabled = false;
		this._vector2d.x = x;
		this._vector2d.y = y;
		this.callBackEnabled = true;
		return this;
	}

	/**
	 * Gets the x-coordinate of the point.
	 */
	get x() {
		return this._vector2d.x;
	}

	/**
	 * Sets the x-coordinate of the point.
	 * @param value - The new x-coordinate value.
	 */
	set x(value: number) {
		this._vector2d.x = value;
		if (this.callBackEnabled) {
			this._callback?.();
		}
	}

	/**
	 * Gets the y-coordinate of the point.
	 */
	get y() {
		return this._vector2d.y;
	}

	/**
	 * Sets the y-coordinate of the point.
	 * @param value - The new y-coordinate value.
	 */
	set y(value: number) {
		this._vector2d.y = value;
		if (this.callBackEnabled) {
			this._callback?.();
		}
	}

	/**
	 * Sets the callback function to be called when the point changes.
	 * @param callback - The callback function, or `undefined` to remove it.
	 */
	setCallback(callback: (() => void) | undefined) {
		this._callback = callback;
	}

	/**
	 * set the Vector x and y properties to 0
	 * @returns Reference to this object for method chaining
	 */
	setZero() {
		return this.set(0, 0);
	}

	/**
	 * set the Vector x and y properties using the passed vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	setV(v: Vector2d | ObservableVector2d) {
		return this.set(v.x, v.y);
	}

	/**
	 * Add the passed vector to this vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	add(v: Vector2d | ObservableVector2d) {
		return this.set(this.x + v.x, this.y + v.y);
	}

	/**
	 * Subtract the passed vector from this vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	sub(v: Vector2d | ObservableVector2d) {
		return this.set(this.x - v.x, this.y - v.y);
	}

	/**
	 * Multiply this vector values by the given scalar
	 * @param x x scale value
	 * @param [y] y scale value, if not passed, it uses the x value
	 * @returns Reference to this object for method chaining
	 */
	scale(x: number, y = x) {
		return this.set(this.x * x, this.y * y);
	}

	/**
	 * Convert this vector into isometric coordinate space
	 * @returns Reference to this object for method chaining
	 */
	toIso() {
		return this.set(this.x - this.y, (this.x + this.y) * 0.5);
	}

	/**
	 * Convert this vector into 2d coordinate space
	 * @returns Reference to this object for method chaining
	 */
	to2d() {
		return this.set(this.y + this.x / 2, this.y - this.x / 2);
	}

	/**
	 * Multiply this vector values by the passed vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	scaleV(v: Vector2d | ObservableVector2d) {
		return this.set(this.x * v.x, this.y * v.y);
	}

	/**
	 * Divide this vector values by the passed value
	 * @param n - the value to divide the vector by
	 * @returns Reference to this object for method chaining
	 */
	div(n: number) {
		return this.set(this.x / n, this.y / n);
	}

	/**
	 * Update this vector values to absolute values
	 * @returns Reference to this object for method chaining
	 */
	abs() {
		return this.set(
			this.x < 0 ? -this.x : this.x,
			this.y < 0 ? -this.y : this.y,
		);
	}

	/**
	 * Clamp the vector value within the specified value range
	 * @param low minimum component value
	 * @param high maximum component value
	 * @returns new me.Vector2d
	 */
	clamp(low: number, high: number) {
		return this._vector2d.clamp(low, high);
	}

	/**
	 * Clamp this vector value within the specified value range
	 * @param low minimum component value
	 * @param high maximum component value
	 * @returns Reference to this object for method chaining
	 */
	clampSelf(low: number, high: number) {
		return this.set(clamp(this.x, low, high), clamp(this.y, low, high));
	}

	/**
	 * Update this vector with the minimum value between this and the passed vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	minV(v: Vector2d | ObservableVector2d) {
		return this.set(this.x < v.x ? this.x : v.x, this.y < v.y ? this.y : v.y);
	}

	/**
	 * Update this vector with the maximum value between this and the passed vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	maxV(v: Vector2d | ObservableVector2d) {
		return this.set(this.x > v.x ? this.x : v.x, this.y > v.y ? this.y : v.y);
	}

	/**
	 * Floor the vector values
	 * @returns new Vector2d
	 */
	floor() {
		return this._vector2d.floor();
	}

	/**
	 * Floor this vector values
	 * @returns Reference to this object for method chaining
	 */
	floorSelf() {
		return this.set(Math.floor(this.x), Math.floor(this.y));
	}

	/**
	 * Ceil the vector values
	 * @returns new Vector2d
	 */
	ceil() {
		return this._vector2d.ceil();
	}

	/**
	 * Ceil this vector values
	 * @returns Reference to this object for method chaining
	 */
	ceilSelf() {
		return this.set(Math.ceil(this.x), Math.ceil(this.y));
	}

	/**
	 * Negate the vector values
	 * @returns new Vector2d
	 */
	negate() {
		return this._vector2d.negate();
	}

	/**
	 * Negate this vector values
	 * A component that is 0 stays 0: it never becomes `-0`.
	 * @returns Reference to this object for method chaining
	 */
	negateSelf() {
		// `0 - x`, not `-x`: a zero stays 0, where `-0` is a negative zero
		return this.set(0 - this.x, 0 - this.y);
	}

	/**
	 * Copy the x,y values of the passed vector to this one
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	copy(v: Vector2d | ObservableVector2d) {
		return this.set(v.x, v.y);
	}

	/**
	 * Checks if this vector is equal to another vector or a pair of coordinates.
	 * @param args - Either two numbers representing x and y coordinates or a single Vector2d object.
	 * @returns True if the coordinates are equal, false otherwise.
	 * @example
	 * let v1 = new Vector2d(3, 4);
	 * let v2 = new Vector2d(3, 4);
	 * v1.equals(v2); // returns true
	 * @example
	 * let v = new Vector2d(3, 4);
	 * v.equals(3, 4); // returns true
	 */
	equals(
		...args: [number, number] | [Vector2d] | [ObservableVector2d]
	): boolean {
		if (args.length === 2) {
			return this.x === args[0] && this.y === args[1];
		}
		return this.x === args[0].x && this.y === args[0].y;
	}

	/**
	 * normalize this vector (scale the vector so that its magnitude is 1)
	 * @returns Reference to this object for method chaining
	 */
	normalize() {
		return this.div(this.length() || 1);
	}

	/**
	 * change this vector to be perpendicular to what it was before.<br>
	 * (Effectively rotates it 90 degrees in a clockwise direction)
	 * @returns Reference to this object for method chaining
	 */
	perp() {
		return this.set(this.y, -this.x);
	}

	/**
	 * Rotate this vector (counter-clockwise) by the specified angle (in radians).
	 * @param angle - The angle to rotate (in radians)
	 * @param [v] - an optional point to rotate around
	 * @returns Reference to this object for method chaining
	 */
	rotate(angle: number, v?: Vector2d | ObservableVector2d) {
		let cx = 0;
		let cy = 0;

		if (v) {
			cx = v.x;
			cy = v.y;
		}

		const x = this.x - cx;
		const y = this.y - cy;

		const c = Math.cos(angle);
		const s = Math.sin(angle);

		return this.set(x * c - y * s + cx, x * s + y * c + cy);
	}

	/**
	 * return the dot product of this vector and the passed one
	 * @param v other vector
	 * @returns The dot product.
	 */
	dot(v: Vector2d | ObservableVector2d) {
		return this._vector2d.dot(v as Vector2d);
	}

	/**
	 * return the cross product of this vector and the passed one
	 * @param v other vector
	 * @returns The cross product.
	 */
	cross(v: Vector2d | ObservableVector2d) {
		return this._vector2d.cross(v as Vector2d);
	}

	/**
	 * return the square length of this vector
	 * @returns The length^2 of this vector.
	 */
	length2() {
		return this._vector2d.length2();
	}

	/**
	 * return the length (magnitude) of this vector
	 * @returns the length of this vector
	 */
	length() {
		return this._vector2d.length();
	}

	/**
	 * Linearly interpolate between this vector and the given one.
	 * Frame-rate dependent at a fixed alpha — for smooth tracking
	 * use {@link ObservableVector2d.damp} instead.
	 * @param v - other vector
	 * @param alpha - distance along the line (alpha = 0 → this vector, alpha = 1 → `v`)
	 * @returns Reference to this object for method chaining
	 */
	lerp(v: Vector2d | ObservableVector2d, alpha: number) {
		this.set(lerp(this.x, v.x, alpha), lerp(this.y, v.y, alpha));
		return this;
	}

	/**
	 * Spherically interpolate between this vector and the given one.
	 *
	 * Turns along the arc between the two DIRECTIONS at a constant angular
	 * rate rather than straight across the chord, taking the shorter way
	 * round. See {@link Vector2d.slerp} for what that is good for and how
	 * the opposite-directions case resolves.
	 * @param v - the vector to interpolate toward
	 * @param alpha - 0 leaves this vector alone, 1 reaches `v`
	 * @returns Reference to this object for method chaining
	 */
	slerp(v: Vector2d | ObservableVector2d, alpha: number) {
		// Through a scratch, for the same reason `damp` computes before it
		// sets: writing x and y onto the wrapped vector would skip the
		// callback, and two `set` calls would fire it twice.
		_slerpScratch.set(this.x, this.y);
		_slerpScratch.slerp(v as Vector2d, alpha);
		this.set(_slerpScratch.x, _slerpScratch.y);
		return this;
	}

	/**
	 * Frame-rate independent exponential damping toward `target`.
	 * Per-component wrapper around {@link damp} that triggers the
	 * change-callback exactly once via the underlying {@link set}.
	 * @param target - vector to approach
	 * @param lambda - decay rate in `1/seconds` (higher = snappier)
	 * @param dt - delta time in **seconds**
	 * @returns Reference to this object for method chaining
	 */
	damp(target: Vector2d | ObservableVector2d, lambda: number, dt: number) {
		this.set(
			damp(this.x, target.x, lambda, dt),
			damp(this.y, target.y, lambda, dt),
		);
		return this;
	}

	/**
	 * interpolate the position of this vector towards the given one by the given maximum step.
	 * @param target vector to rotate towards
	 * @param step - the maximum step per iteration (Negative values will push the vector away from the target)
	 * @returns Reference to this object for method chaining
	 */
	moveTowards(target: Vector2d | ObservableVector2d, step: number) {
		const distance = this.distance(target);

		// within one step (and not fleeing): land exactly on the target —
		// and always mutate/return `this` (via set(), so observers fire),
		// never the caller's target
		if (distance === 0 || (step >= 0 && distance <= step)) {
			this.set(target.x, target.y);
			return this;
		}

		const angle = Math.atan2(target.y - this.y, target.x - this.x);
		this.set(this.x + Math.cos(angle) * step, this.y + Math.sin(angle) * step);

		return this;
	}

	/**
	 * Calculates the Euclidean distance between this vector and another vector.
	 * @param v - The vector to which the distance is calculated.
	 * @returns The Euclidean distance between this vector and the given vector.
	 * @example
	 * let v1 = new Vector2d(3, 4);
	 * let v2 = new Vector2d(6, 8);
	 * v1.distance(v2); // returns 5
	 */
	distance(v: Vector2d | ObservableVector2d) {
		return this._vector2d.distance(v as Vector2d);
	}

	/**
	 * return the angle between this vector and the passed one
	 * @param v other vector
	 * @returns angle in radians
	 */
	angle(v: Vector2d | ObservableVector2d) {
		return this._vector2d.angle(v as Vector2d);
	}

	/**
	 * project this vector on to another vector.
	 * @param v - The vector to project onto.
	 * @returns Reference to this object for method chaining
	 */
	project(v: Vector2d | ObservableVector2d) {
		return this.scale(this.dot(v) / v.length2());
	}

	/**
	 * Project this vector onto a vector of unit length.<br>
	 * This is slightly more efficient than `project` when dealing with unit vectors.
	 * @param v - The unit vector to project onto.
	 * @returns Reference to this object for method chaining
	 */
	projectN(v: Vector2d | ObservableVector2d) {
		return this.scale(this.dot(v));
	}

	/**
	 * return a clone copy of this vector
	 * @param [cb] callback function to override the clone values
	 * @returns new Vector2d
	 */
	clone(cb?: () => void) {
		return observableVector2dPool.get(this.x, this.y, cb);
	}

	/**
	 * convert the object to a string representation
	 * @returns stringified representation of this vector
	 */
	toString() {
		return this._vector2d.toString();
	}

	/**
	 * Revokes this instance: reading or writing it afterwards throws a `TypeError`.
	 */
	revoke() {
		this._vector2d = _revoked.proxy;
	}
}

export const observableVector2dPool = createPool<
	ObservableVector2d,
	[x?: number | undefined, y?: number | undefined, callback?: () => void]
>((x, y, cb) => {
	const vector = new ObservableVector2d(x, y, cb);

	return {
		instance: vector,
		reset(x = 0, y = 0, cb?: () => void): void {
			vector.setMuted(x, y);
			// unconditionally: a recycled vector still carries the callback
			// of whoever released it, so a `clone()` without one would
			// otherwise notify that previous owner on every write
			vector.setCallback(cb);
		},
	};
});
