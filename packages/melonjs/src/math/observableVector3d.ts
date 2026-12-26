import { createPool } from "../system/pool.ts";
import type { XYPoint } from "../utils/types.ts";
import { clamp, damp, lerp } from "./math.ts";
import { Vector2d } from "./vector2d";
import { Vector3d } from "./vector3d";

/**
 * Working room for {@link ObservableVector3d.slerp}, which has to arrive at
 * the whole answer before publishing any of it.
 * @ignore
 */
const _slerpScratch = new Vector3d();

/**
 * What a revoked ObservableVector3d holds instead of its Vector3d: a proxy revoked
 * here, so reading or writing the ObservableVector3d after {@link ObservableVector3d#revoke}
 * throws a `TypeError`, as it does on any revoked proxy. A live ObservableVector3d
 * keeps a plain Vector3d — no proxy on its hot path.
 * @ignore
 */
const _revoked = Proxy.revocable(new Vector3d(), {});
_revoked.revoke();

/**
 * Represents a point in a 3D coordinate vector that can be observed for changes.
 * @category Math
 */
export class ObservableVector3d {
	/**
	 * @ignore
	 * @internal
	 */
	_callback: (() => void) | undefined;
	/**
	 * @ignore
	 * @internal
	 */
	private _vector3d: Vector3d;

	/**
	 * @ignore
	 * @internal
	 */
	callBackEnabled: boolean = true;

	// The two members below exist for TypeScript only, and never at run time:
	// they are what the 2D vectors declare and this class does not have, so
	// that it is accepted where a `Vector2d` or an `ObservableVector2d` is
	// (and, inside the engine only, a `Vector3d`).
	/**
	 * @ignore
	 * @internal
	 */
	declare onResetEvent: never;

	/**
	 * @ignore
	 * @internal
	 */
	declare _vector2d: never;

	/**
	 * Creates a new ObservableVector3d instance.
	 * @param x - The x-coordinate of the vector. Default is 0.
	 * @param y - The y-coordinate of the vector. Default is 0.
	 * @param z - The z-coordinate of the vector. Default is 0.
	 * @param callback - The callback function to be called when the point changes. Default is undefined.
	 */
	constructor(
		x: number = 0,
		y: number = 0,
		z: number = 0,
		callback?: () => void,
	) {
		this._vector3d = new Vector3d(x, y, z);

		if (callback) {
			this.setCallback(callback);
		}
	}

	/**
	 * Sets the x and y coordinates of the point.
	 * @param x - The new x-coordinate value.
	 * @param y - The new y-coordinate value.
	 * @param z - The new z-coordinate value.
	 * @returns Reference to this object for method chaining.
	 */
	set(x = 0, y = 0, z = 0) {
		this.callBackEnabled = false;
		this._vector3d.x = x;
		this._vector3d.y = y;
		this._vector3d.z = z;
		this._callback?.();
		this.callBackEnabled = true;
		return this;
	}

	/**
	 * Sets the x and y coordinates of the point without triggering the callback.
	 * @param x - The new x-coordinate value.
	 * @param y - The new y-coordinate value.
	 * @param z -
	 * @returns Reference to this object for method chaining.
	 */
	setMuted(x = 0, y = 0, z = 0) {
		this.callBackEnabled = false;
		this._vector3d.x = x;
		this._vector3d.y = y;
		this._vector3d.z = z;
		this.callBackEnabled = true;
		return this;
	}

	/**
	 * Gets the x-coordinate of the point.
	 */
	get x() {
		return this._vector3d.x;
	}

	/**
	 * Sets the x-coordinate of the point.
	 * @param value - The new x-coordinate value.
	 */
	set x(value: number) {
		this._vector3d.x = value;
		if (this.callBackEnabled) {
			this._callback?.();
		}
	}

	/**
	 * Gets the y-coordinate of the point.
	 */
	get y() {
		return this._vector3d.y;
	}

	/**
	 * Sets the y-coordinate of the point.
	 * @param value - The new y-coordinate value.
	 */
	set y(value: number) {
		this._vector3d.y = value;
		if (this.callBackEnabled) {
			this._callback?.();
		}
	}

	get z() {
		return this._vector3d.z;
	}

	set z(value: number) {
		this._vector3d.z = value;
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
		return this.set(0, 0, 0);
	}

	/**
	 * set the Vector x and y properties using the passed vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	setV(v: Vector2d | Vector3d | ObservableVector3d) {
		return this.set(v.x, v.y, "z" in v ? v.z : undefined);
	}

	/**
	 * Add the passed vector to this vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	add(v: Vector2d | Vector3d | ObservableVector3d) {
		return this.set(this.x + v.x, this.y + v.y, this.z + ("z" in v ? v.z : 0));
	}

	/**
	 * Subtract the passed vector from this vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	sub(v: Vector2d | Vector3d | ObservableVector3d) {
		return this.set(this.x - v.x, this.y - v.y, this.z - ("z" in v ? v.z : 0));
	}

	/**
	 * Multiply this vector values by the given scalar, per axis. `y`
	 * defaults to `x` but `z` defaults to 1, so `scale(n)` scales x and y
	 * only and leaves z, a renderable's depth (its draw order), as it was.
	 * To scale all three, pass all three, `scale(n, n, n)`, or divide with
	 * {@link ObservableVector3d#div}.
	 * @param x x component
	 * @param [y] y component, `x` when left out
	 * @param [z] z component, 1 (unchanged) when left out
	 * @returns Reference to this object for method chaining
	 */
	scale(x: number, y = x, z = 1) {
		return this.set(this.x * x, this.y * y, this.z * z);
	}

	/**
	 * Multiply this vector values by the passed vector
	 * @param v other vector. A 2D one leaves `z` as it is
	 * @returns Reference to this object for method chaining
	 */
	scaleV(v: Vector2d | Vector3d | ObservableVector3d) {
		return this.scale(v.x, v.y, "z" in v ? v.z : 1);
	}

	/**
	 * Convert this vector into isometric coordinate space
	 * @returns Reference to this object for method chaining
	 */
	toIso() {
		return this.set(this.x - this.y, (this.x + this.y) * 0.5, this.z);
	}

	/**
	 * Convert this vector into 2d coordinate space
	 * @returns Reference to this object for method chaining
	 */
	to2d() {
		return this.set(this.y + this.x / 2, this.y - this.x / 2, this.z);
	}

	/**
	 * Divide this vector values by the passed value
	 * @param n - the value to divide the vector by
	 * @returns Reference to this object for method chaining
	 */
	div(n: number) {
		return this.set(this.x / n, this.y / n, this.z / n);
	}

	/**
	 * Update this vector values to absolute values
	 * @returns Reference to this object for method chaining
	 */
	abs() {
		return this.set(
			this.x < 0 ? -this.x : this.x,
			this.y < 0 ? -this.y : this.y,
			this.z < 0 ? -this.z : this.z,
		);
	}

	/**
	 * Clamp the vector value within the specified value range
	 * @param low lower bound
	 * @param high upper bound
	 * @returns new Vector3d
	 */
	clamp(low: number, high: number) {
		return this._vector3d.clamp(low, high);
	}

	/**
	 * Clamp this vector value within the specified value range
	 * @param low lower bound
	 * @param high upper bound
	 * @returns Reference to this object for method chaining
	 */
	clampSelf(low: number, high: number) {
		return this.set(
			clamp(this.x, low, high),
			clamp(this.y, low, high),
			clamp(this.z, low, high),
		);
	}

	/**
	 * Update this vector with the minimum value between this and the passed vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	minV(v: Vector2d | Vector3d | ObservableVector3d) {
		const _vz = "z" in v ? v.z : 0;
		return this.set(
			this.x < v.x ? this.x : v.x,
			this.y < v.y ? this.y : v.y,
			this.z < _vz ? this.z : _vz,
		);
	}

	/**
	 * Update this vector with the maximum value between this and the passed vector
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	maxV(v: Vector2d | Vector3d | ObservableVector3d) {
		const _vz = "z" in v ? v.z : 0;
		return this.set(
			this.x > v.x ? this.x : v.x,
			this.y > v.y ? this.y : v.y,
			this.z > _vz ? this.z : _vz,
		);
	}

	/**
	 * Floor the vector values
	 * @returns new Vector3d
	 */
	floor() {
		return this._vector3d.floor();
	}

	/**
	 * Floor this vector values
	 * @returns Reference to this object for method chaining
	 */
	floorSelf() {
		return this.set(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z));
	}

	/**
	 * Ceil the vector values
	 * @returns new Vector3d
	 */
	ceil() {
		return this._vector3d.ceil();
	}

	/**
	 * Ceil this vector values
	 * @returns Reference to this object for method chaining
	 */
	ceilSelf() {
		return this.set(Math.ceil(this.x), Math.ceil(this.y), Math.ceil(this.z));
	}

	/**
	 * Negate the vector values
	 * @returns new Vector3d
	 */
	negate() {
		return this._vector3d.negate();
	}

	/**
	 * Negate this vector values
	 * A component that is 0 stays 0: it never becomes `-0`.
	 * @returns Reference to this object for method chaining
	 */
	negateSelf() {
		// `0 - x`, not `-x`: a zero stays 0, where `-0` is a negative zero
		return this.set(0 - this.x, 0 - this.y, 0 - this.z);
	}

	/**
	 * Copy the components of the given vector into this one
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	copy(v: Vector2d | Vector3d | ObservableVector3d) {
		return this.set(v.x, v.y, "z" in v ? v.z : 0);
	}

	/**
	 * return true if this vector is equal to the given values or vector
	 * @param args other vector or vector components
	 * @returns true if both vectors are equal
	 */
	equals(
		...args:
			| [number]
			| [Vector2d | XYPoint]
			| [Vector3d]
			| [ObservableVector3d]
			| [number, number]
			| [number, number, number]
	): boolean {
		let _x: number;
		let _y: number;
		let _z: number;

		if (args.length === 1) {
			const arg = args[0];
			if (typeof arg === "object") {
				[_x, _y, _z] = [arg.x, arg.y, "z" in arg ? arg.z : this.z];
			} else {
				_x = arg;
				_y = this.y;
				_z = this.z;
			}
		} else if (args.length === 2) {
			[_x, _y, _z] = [args[0], args[1], this.z];
		} else {
			[_x, _y, _z] = args;
		}

		return this.x === _x && this.y === _y && this.z === _z;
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
	 * (Effectively rotates it 90 degrees in a clockwise direction around the z axis)
	 * @returns Reference to this object for method chaining
	 */
	perp() {
		return this.set(this.y, -this.x, this.z);
	}

	/**
	 * Rotate this vector (counter-clockwise) by the specified angle (in radians) around the z axis
	 * @param angle - The angle to rotate (in radians)
	 * @param [v] - an optional point to rotate around
	 * @returns Reference to this object for method chaining
	 */
	rotate(angle: number, v?: XYPoint | Vector3d) {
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

		return this.set(x * c - y * s + cx, x * s + y * c + cy, this.z);
	}

	/**
	 * return the dot product of this vector and the passed one
	 * @param v other vector
	 * @returns The dot product.
	 */
	dot(v: Vector2d | Vector3d | ObservableVector3d): number {
		return this._vector3d.dot(v);
	}

	/**
	 * calculate the cross product of this vector and the passed one
	 * @param v other vector
	 * @returns Reference to this object for method chaining
	 */
	cross(v: Vector3d | ObservableVector3d): this;
	/**
	 * Never callable: it stands for the 2D `cross`, which returns a number,
	 * so that a 3D vector is accepted where a 2D one is asked for.
	 * @ignore
	 */
	cross(v: never): never;
	cross(v: Vector3d | ObservableVector3d) {
		const ax = this.x;
		const ay = this.y;
		const az = this.z;
		const bx = v.x;
		const by = v.y;
		const bz = v.z;

		this.set(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);

		return this;
	}

	/**
	 * return the square length of this vector
	 * @returns The length^2 of this vector.
	 */
	length2(): number {
		return this._vector3d.length2();
	}

	/**
	 * return the length (magnitude) of this vector
	 * @returns the length of this vector
	 */
	length() {
		return this._vector3d.length();
	}

	/**
	 * Linearly interpolate between this vector and the given one.
	 * Frame-rate dependent at a fixed alpha — for smooth tracking
	 * use {@link ObservableVector3d.damp} instead.
	 * @param v - other vector
	 * @param alpha - distance along the line (alpha = 0 → this vector, alpha = 1 → `v`)
	 * @returns Reference to this object for method chaining
	 */
	lerp(v: Vector3d | ObservableVector3d, alpha: number) {
		this.set(
			lerp(this.x, v.x, alpha),
			lerp(this.y, v.y, alpha),
			lerp(this.z, v.z, alpha),
		);
		return this;
	}

	/**
	 * Spherically interpolate between this vector and the given one: the
	 * path runs along the great circle between the two directions rather
	 * than straight across the chord. See {@link Vector3d.slerp} for what
	 * it is for and how the degenerate cases are handled.
	 *
	 * Delegates to the wrapped vector and publishes the result through
	 * {@link ObservableVector3d.set}, so the change callback fires exactly
	 * once however far the vector turned.
	 * @param v - the vector to interpolate toward
	 * @param alpha - 0 leaves this vector alone, 1 reaches `v`
	 * @returns Reference to this object for method chaining
	 */
	slerp(v: Vector3d | ObservableVector3d, alpha: number) {
		// Through a scratch, for the same reason `damp` computes before it
		// sets: writing x, y and z onto the wrapped vector would skip the
		// callback, and three `set` calls would fire it three times.
		_slerpScratch.set(this.x, this.y, this.z);
		_slerpScratch.slerp(v, alpha);
		this.set(_slerpScratch.x, _slerpScratch.y, _slerpScratch.z);
		return this;
	}

	/**
	 * Frame-rate independent exponential damping toward `target`.
	 * Per-component wrapper around {@link damp} that triggers the
	 * change-callback exactly once via the underlying {@link set}.
	 * @param target - vector to approach (Vector2d treats `z` as 0)
	 * @param lambda - decay rate in `1/seconds` (higher = snappier)
	 * @param dt - delta time in **seconds**
	 * @returns Reference to this object for method chaining
	 */
	damp(
		target: Vector2d | Vector3d | ObservableVector3d,
		lambda: number,
		dt: number,
	) {
		this.set(
			damp(this.x, target.x, lambda, dt),
			damp(this.y, target.y, lambda, dt),
			damp(this.z, "z" in target ? target.z : 0, lambda, dt),
		);
		return this;
	}

	/**
	 * interpolate the position of this vector on the x and y axis towards the given one by the given maximum step.
	 * @param target other vector
	 * @param step - the maximum step per iteration (Negative values will push the vector away from the target)
	 * @returns Reference to this object for method chaining
	 */
	moveTowards(target: Vector2d | Vector3d | ObservableVector3d, step: number) {
		const dx = target.x - this.x;
		const dy = target.y - this.y;

		const distance = Math.sqrt(dx * dx + dy * dy);

		// within one step (and not fleeing): land exactly on the target (x/y
		// only, this is a 2D interpolation) — and always mutate/return `this`
		// (via set(), so observers fire), never the caller's target
		if (distance === 0 || (step >= 0 && distance <= step)) {
			this.set(target.x, target.y, this.z);
			return this;
		}

		const angle = Math.atan2(dy, dx);
		this.set(
			this.x + Math.cos(angle) * step,
			this.y + Math.sin(angle) * step,
			this.z,
		);
		return this;
	}

	/**
	 * return the distance between this vector and the passed one
	 * @param v other vector
	 * @returns distance
	 */
	distance(v: Vector2d | Vector3d | ObservableVector3d): number {
		return this._vector3d.distance(v);
	}

	/**
	 * return the angle between this vector and the passed one
	 * @param v other vector
	 * @returns angle in radians
	 */
	angle(v: Vector2d | Vector3d | ObservableVector3d): number {
		return this._vector3d.angle(v);
	}

	/**
	 * project this vector on to another vector.
	 * @param v - The vector to project onto.
	 * @returns Reference to this object for method chaining
	 */
	project(v: Vector2d | Vector3d | ObservableVector3d) {
		const ratio = this.dot(v) / v.length2();
		return this.scale(ratio, ratio, ratio);
	}

	/**
	 * Project this vector onto a vector of unit length.<br>
	 * This is slightly more efficient than `project` when dealing with unit vectors.
	 * @param v - The unit vector to project onto.
	 * @returns Reference to this object for method chaining
	 */
	projectN(v: Vector2d | Vector3d | ObservableVector3d) {
		// no division: `v` is unit, so `v.length2()` is 1. That divide was
		// here, which made this an exact copy of `project` and the method
		// pointless; the 2D classes never had it.
		const ratio = this.dot(v);
		return this.scale(ratio, ratio, ratio);
	}

	/**
	 * return a clone copy of this vector
	 * @param [cb] callback function to override the clone values
	 * @returns new Vector3d
	 */
	clone(cb?: () => void) {
		return observableVector3dPool.get(this.x, this.y, this.z, cb);
	}

	/**
	 * convert the object to a string representation
	 * @returns stringified representation
	 */
	toString() {
		return this._vector3d.toString();
	}

	/**
	 * Revokes this instance: reading or writing it afterwards throws a `TypeError`.
	 */
	revoke() {
		this._vector3d = _revoked.proxy;
	}
}

export const observableVector3dPool = createPool<
	ObservableVector3d,
	[
		x?: number | undefined,
		y?: number | undefined,
		z?: number | undefined,
		callback?: () => void,
	]
>((x, y, z, cb) => {
	const vector = new ObservableVector3d(x, y, z, cb);

	return {
		instance: vector,
		reset(x = 0, y = 0, z = 0, cb?: () => void): void {
			vector.setMuted(x, y, z);
			// unconditionally: a recycled vector still carries the callback
			// of whoever released it, so a `clone()` without one would
			// otherwise notify that previous owner on every write
			vector.setCallback(cb);
		},
	};
});
