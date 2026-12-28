import type { Matrix2d } from "../math/matrix2d.ts";
import { Vector2d, vector2dPool } from "../math/vector2d.ts";
import { Bounds, boundsPool } from "../physics/bounds.ts";
import { createPool } from "../system/pool.ts";
import { XYPoint } from "../utils/types.ts";
import { Polygon } from "./polygon.ts";

/**
 * an ellipse Object
 * @category Geometry
 */
export class Ellipse {
	/**
	 * the center coordinates of the ellipse
	 */
	pos: Vector2d;

	/**
	 * The bounding rectangle for this shape
	 * @ignore
	 * @internal
	 */
	_bounds: Bounds;

	/**
	 * Maximum radius of the ellipse
	 */
	radius: number;

	/**
	 * Pre-scaled radius vector for ellipse
	 */
	radiusV: Vector2d;

	/**
	 * Radius squared, for pythagorean theorem
	 */
	private radiusSq: Vector2d;

	/**
	 * x/y scaling ratio for ellipse
	 */
	ratio: Vector2d;

	/**
	 * the internal rotation angle of the ellipse in radians
	 * @ignore
	 * @internal
	 */
	private _angle: number;

	/**
	 * cached cosine of the current angle
	 * @ignore
	 * @internal
	 */
	private _cos: number;

	/**
	 * cached sine of the current angle
	 * @ignore
	 * @internal
	 */
	private _sin: number;

	/**
	 * cached polygon approximation, invalidated when shape changes
	 * @ignore
	 * @internal
	 */
	private _polygon: Polygon | null = null;

	/**
	 * the rotation angle of the ellipse in radians
	 */
	get angle() {
		return this._angle;
	}
	set angle(value) {
		this._angle = value;
		this._cos = Math.cos(value);
		this._sin = Math.sin(value);
		this._polygon = null;
		this.updateBounds();
	}

	/**
	 * the shape type (used internally)
	 */
	type = "Ellipse";

	/**
	 * Optional per-shape collision settings, honoured by {@link Body#addShape}
	 * and defaulted there. Declared rather than initialized: the body writes
	 * them when the shape joins it, so a class field here would emit an
	 * `undefined` own property on every shape ever built. See `addShape` for
	 * the table of defaults and what each one does.
	 * @see Body#addShape
	 */
	declare collisionType?: number;
	declare collisionMask?: number;
	/** `false` takes this shape out of collision without removing it */
	declare isActive?: boolean;
	/** `true` reports contacts but skips the position correction */
	declare isTrigger?: boolean;

	/**
	 * @param x - the center x coordinate of the ellipse
	 * @param y - the center y coordinate of the ellipse
	 * @param w - width (diameter) of the ellipse; a negative one counts by its length
	 * @param h - height (diameter) of the ellipse; a negative one counts by its length
	 */
	constructor(x: number, y: number, w: number, h: number) {
		this.pos = new Vector2d();
		this._bounds = new Bounds();
		this.radius = NaN;
		this.radiusV = new Vector2d();
		this.radiusSq = new Vector2d();
		this.ratio = vector2dPool.get();
		this._angle = 0;
		this._cos = 1;
		this._sin = 0;
		this.setShape(x, y, w, h);
	}

	/**
	 * set new value to the Ellipse shape
	 * @param x - the center x coordinate of the ellipse
	 * @param y - the center y coordinate of the ellipse
	 * @param w - width (diameter) of the ellipse; a negative one counts by its length
	 * @param h - height (diameter) of the ellipse; a negative one counts by its length
	 * @returns this instance for object chaining
	 */
	setShape(x: number, y: number, w: number, h: number) {
		// an ellipse is the same shape mirrored along its own axes, so a
		// negative size, as `scale(-1, 1)` gives, only counts by its length:
		// negative radii turned the bounds inside out, and nothing met them
		const hW = Math.abs(w) / 2;
		const hH = Math.abs(h) / 2;
		const radius = Math.max(hW, hH);

		this.pos.set(x, y);
		this.radius = radius;
		// one with no size, as a 0 x 0 ellipse object in Tiled, is a circle of
		// radius 0
		this.ratio.set(
			radius === 0 ? 1 : hW / radius,
			radius === 0 ? 1 : hH / radius,
		);
		this.radiusV.set(radius, radius).scaleV(this.ratio);
		this.radiusSq.set(
			this.radiusV.x * this.radiusV.x,
			this.radiusV.y * this.radiusV.y,
		);
		this._angle = 0;
		this._cos = 1;
		this._sin = 0;
		this._polygon = null;

		this.updateBounds();

		return this;
	}

	/**
	 * update the bounding box for this ellipse, taking rotation into account.
	 * Call it after changing `pos` directly; `setShape`, `translate`, `scale`
	 * and `rotate` already do.
	 * @returns this shape bounding box Rectangle object
	 */
	updateBounds() {
		// invalidate cached polygon
		this._polygon = null;

		const bounds = this.getBounds();
		const rx = this.radiusV.x;
		const ry = this.radiusV.y;

		if (this._angle !== 0) {
			const cos = this._cos;
			const sin = this._sin;
			const halfW = Math.sqrt(rx * rx * cos * cos + ry * ry * sin * sin);
			const halfH = Math.sqrt(rx * rx * sin * sin + ry * ry * cos * cos);
			bounds.setMinMax(
				this.pos.x - halfW,
				this.pos.y - halfH,
				this.pos.x + halfW,
				this.pos.y + halfH,
			);
		} else {
			bounds.setMinMax(
				this.pos.x - rx,
				this.pos.y - ry,
				this.pos.x + rx,
				this.pos.y + ry,
			);
		}

		return bounds;
	}

	/**
	 * Rotate this Ellipse (counter-clockwise) by the specified angle (in radians).
	 * @param angle - The angle to rotate (in radians)
	 * @param [v] - an optional point to rotate around
	 * @returns Reference to this object for method chaining
	 */
	rotate(angle: number, v?: Vector2d) {
		if (v) {
			this.pos.rotate(angle, v);
		}
		this.angle += angle;
		return this;
	}

	/**
	 * Scale this Ellipse by the specified scalar.
	 * The rotation is kept, and the factors apply along the ellipse's own
	 * axes: on a rotated ellipse `x` scales the radius that was `radiusV.x`
	 * before the rotation, wherever it now points. A negative factor mirrors
	 * along that axis: an ellipse is symmetric about its own axes, so only
	 * the size of the factor counts.
	 * @param x - the scale factor along the x-axis
	 * @param [y=x] - the scale factor along the y-axis
	 * @returns Reference to this object for method chaining
	 */
	scale(x: number, y = x) {
		const angle = this._angle;
		// `setShape` defines a new, unrotated shape; scaling must not undo a
		// `rotate()` (it did, so a rotated ellipse snapped back to its axes)
		this.setShape(
			this.pos.x,
			this.pos.y,
			this.radiusV.x * 2 * x,
			this.radiusV.y * 2 * y,
		);
		if (angle !== 0) {
			// the setter restores the trig cache and recomputes the bounds
			this.angle = angle;
		}
		return this;
	}

	/**
	 * Scale this Ellipse by the specified vector.
	 * @param v - Scaling vector.
	 * @returns Reference to this object for method chaining
	 */
	scaleV(v: Vector2d) {
		return this.scale(v.x, v.y);
	}

	/**
	 * apply the given transformation matrix to this ellipse, mirrored and skewed
	 * ones included: what a matrix makes of an ellipse is always an ellipse
	 * @param m - the transformation matrix
	 * @returns Reference to this object for method chaining
	 */
	transform(m: Matrix2d) {
		const a = m.val;

		// extract translation and apply to position
		this.pos.x += a[6];
		this.pos.y += a[7];

		// what the matrix makes of the two half axes: any point of the new
		// ellipse is `cos(t) * u + sin(t) * v`
		const cos = this._cos;
		const sin = this._sin;
		const rx = this.radiusV.x;
		const ry = this.radiusV.y;
		const ux = (a[0] * cos + a[3] * sin) * rx;
		const uy = (a[1] * cos + a[4] * sin) * rx;
		const vx = (a[3] * cos - a[0] * sin) * ry;
		const vy = (a[4] * cos - a[1] * sin) * ry;

		// `u` and `v` are the new half axes as long as they are at right angles
		// (the matrix holds 32-bit floats, hence the margin). A rotated ellipse
		// stretched one way, or a skew, leaves them at another angle: the half
		// axes are then the points nearest to them that reach the farthest and
		// the least far
		const uu = ux * ux + uy * uy;
		const vv = vx * vx + vy * vy;
		const dot = ux * vx + uy * vy;
		const t =
			dot * dot > 1e-12 * uu * vv ? Math.atan((2 * dot) / (uu - vv)) / 2 : 0;
		const ct = Math.cos(t);
		const st = Math.sin(t);
		const px = ux * ct + vx * st;
		const py = uy * ct + vy * st;
		const qx = vx * ct - ux * st;
		const qy = vy * ct - uy * st;

		this.radiusV.set(Math.hypot(px, py), Math.hypot(qx, qy));
		this.radius = Math.max(this.radiusV.x, this.radiusV.y);
		this.radiusSq.set(
			this.radiusV.x * this.radiusV.x,
			this.radiusV.y * this.radiusV.y,
		);

		// the setter updates the trig cache, polygon, and bounds
		this.angle = Math.atan2(py, px);

		return this;
	}

	/**
	 * translate the circle/ellipse by the specified offset
	 * @param x -  x coordinate or a vector point to translate by
	 * @param [y] - y offset
	 * @returns this ellipse
	 * @example
	 * ellipse.translate(10, 10);
	 * // or
	 * ellipse.translate(myVector2d);
	 */
	translate(x: number, y: number): Ellipse;
	translate(vector: XYPoint): Ellipse;
	translate(xOrVector: XYPoint | number, y?: number) {
		let _x: number;
		let _y: number;

		// any {x, y} point: Vector2d, Vector3d, Point, or observable vectors
		if (typeof xOrVector === "object") {
			_x = xOrVector.x;
			_y = xOrVector.y;
		} else {
			_x = xOrVector;
			_y = y!;
		}

		this.pos.x += _x;
		this.pos.y += _y;
		this.updateBounds();

		return this;
	}

	/**
	 * check if this circle/ellipse contains the specified point
	 * @param x -  x coordinate or a vector point to check
	 * @param [y] -  y coordinate
	 * @param args
	 * @returns true if contains
	 * @example
	 * if (circle.contains(10, 10)) {
	 *   // do something
	 * }
	 * // or
	 * if (circle.contains(myVector2d)) {
	 *  // do something
	 * }
	 */
	contains(x: number, y: number): boolean;
	contains(vector: XYPoint): boolean;
	contains(xOrVector: XYPoint | number, y?: number) {
		let _x: number;
		let _y: number;

		// any {x, y} point: Vector2d, Vector3d, Point, or observable vectors
		if (typeof xOrVector === "object") {
			[_x, _y] = [xOrVector.x, xOrVector.y];
		} else {
			_x = xOrVector;
			_y = y!;
		}

		// Make position relative to object center point.
		_x -= this.pos.x;
		_y -= this.pos.y;

		// Un-rotate the point if the ellipse is rotated
		// cos(-θ) = cos(θ), sin(-θ) = -sin(θ)
		if (this._angle !== 0) {
			const cos = this._cos;
			const sin = -this._sin;
			const rx = _x * cos - _y * sin;
			const ry = _x * sin + _y * cos;
			_x = rx;
			_y = ry;
		}

		// Pythagorean theorem.
		return (_x * _x) / this.radiusSq.x + (_y * _y) / this.radiusSq.y <= 1.0;
	}

	/**
	 * returns the bounding box for this shape, the smallest Rectangle object completely containing this shape.
	 * @returns this shape bounding box Rectangle object
	 */
	getBounds() {
		if (typeof this._bounds === "undefined") {
			this._bounds = boundsPool.get();
		}
		return this._bounds;
	}

	/**
	 * Returns a polygon approximation of this ellipse.
	 * The polygon is cached and only recomputed when the ellipse shape changes,
	 * or when it is asked for with another number of segments.
	 * @param [segments=16] - the number of segments to use for the approximation
	 * @returns a Polygon representing this ellipse
	 */
	toPolygon(segments = 16) {
		if (this._polygon !== null && this._polygon.points.length === segments) {
			return this._polygon;
		}

		const points: Vector2d[] = [];
		const cos = this._cos;
		const sin = this._sin;
		const rx = this.radiusV.x;
		const ry = this.radiusV.y;
		const step = (2 * Math.PI) / segments;

		for (let i = 0; i < segments; i++) {
			const angle = i * step;
			const px = rx * Math.cos(angle);
			const py = ry * Math.sin(angle);
			points.push(new Vector2d(px * cos - py * sin, px * sin + py * cos));
		}

		this._polygon = new Polygon(
			this.pos.x,
			this.pos.y,
			points as [Vector2d, Vector2d, Vector2d, ...Vector2d[]],
		);
		return this._polygon;
	}

	/**
	 * clone this Ellipse. The copy comes from
	 * `getPool("ellipse")`: `release()` it there once done with it, and a later
	 * clone uses it again
	 * @returns new Ellipse
	 */
	clone() {
		const clone = ellipsePool.get(
			this.pos.x,
			this.pos.y,
			this.radiusV.x * 2,
			this.radiusV.y * 2,
		);
		clone._angle = this._angle;
		clone._cos = this._cos;
		clone._sin = this._sin;
		clone.updateBounds();
		return clone;
	}
}

export const ellipsePool = createPool<
	Ellipse,
	[x: number, y: number, width: number, height: number]
>((x, y, width, height) => {
	const instance = new Ellipse(x, y, width, height);

	return {
		instance,
		reset(x, y, width, height) {
			instance.setShape(x, y, width, height);
		},
	};
});
