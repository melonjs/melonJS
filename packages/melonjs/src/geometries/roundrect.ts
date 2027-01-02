import { Vector2d } from "../math/vector2d.ts";
import { createPool } from "../system/pool.ts";
import { XYPoint } from "../utils/types.ts";
import { Polygon, PolygonVertices } from "./polygon.ts";

// https://developer.chrome.com/blog/canvas2d/#round-rect

const DEFAULT_RADIUS = 20;

// number of segments per rounded corner arc
const CORNER_SEGMENTS = 8;

// total vertex count for a rounded rectangle (4 corners × (segments + 1))
const ROUNDED_VERTEX_COUNT = 4 * (CORNER_SEGMENTS + 1);

// precomputed cos/sin for each corner arc step (shared across all instances)
const CORNER_COS: number[] = new Array(CORNER_SEGMENTS + 1);
const CORNER_SIN: number[] = new Array(CORNER_SEGMENTS + 1);
for (let i = 0; i <= CORNER_SEGMENTS; i++) {
	const angle = (i / CORNER_SEGMENTS) * (Math.PI / 2);
	CORNER_COS[i] = Math.cos(angle);
	CORNER_SIN[i] = Math.sin(angle);
}

/**
 * Whether a point is this far from the position, to either side of it.
 * @param point - a point of the outline
 * @param x - distance across
 * @param y - distance down
 * @param margin - the error to accept
 * @returns true if it is
 */
function isAt(point: Vector2d, x: number, y: number, margin: number) {
	return (
		Math.abs(Math.abs(point.x) - x) <= margin &&
		Math.abs(Math.abs(point.y) - y) <= margin
	);
}

/**
 * Update existing vertex positions to approximate a rounded rectangle,
 * or create new vertices if the array length doesn't match.
 * Vertices are in clockwise winding order.
 * @param points - existing points array (may be reused)
 * @param w - width
 * @param h - height
 * @param r - corner radius (already clamped)
 * @returns the points array (same reference if reused, or new)
 */
function updateRoundRectVertices(
	points: Vector2d[],
	w: number,
	h: number,
	r: number,
): Vector2d[] {
	if (r <= 0) {
		// plain rectangle — 4 vertices
		if (points.length === 4) {
			points[0].set(0, 0);
			points[1].set(w, 0);
			points[2].set(w, h);
			points[3].set(0, h);
			return points;
		}
		return [
			new Vector2d(0, 0),
			new Vector2d(w, 0),
			new Vector2d(w, h),
			new Vector2d(0, h),
		];
	}

	// reuse existing array if vertex count matches
	const canReuse = points.length === ROUNDED_VERTEX_COUNT;
	let idx = 0;

	function setOrPush(x: number, y: number) {
		if (canReuse) {
			points[idx].set(x, y);
		} else {
			points[idx] = new Vector2d(x, y);
		}
		idx++;
	}

	if (!canReuse) {
		points.length = ROUNDED_VERTEX_COUNT;
	}

	// top-right corner: angle -π/2 to 0
	// cos(-π/2 + t) = sin(t), sin(-π/2 + t) = -cos(t) where t = i/N * π/2
	for (let i = 0; i <= CORNER_SEGMENTS; i++) {
		setOrPush(w - r + r * CORNER_SIN[i], r - r * CORNER_COS[i]);
	}

	// bottom-right corner: angle 0 to π/2
	// cos(t) = cos(t), sin(t) = sin(t)
	for (let i = 0; i <= CORNER_SEGMENTS; i++) {
		setOrPush(w - r + r * CORNER_COS[i], h - r + r * CORNER_SIN[i]);
	}

	// bottom-left corner: angle π/2 to π
	// cos(π/2 + t) = -sin(t), sin(π/2 + t) = cos(t)
	for (let i = 0; i <= CORNER_SEGMENTS; i++) {
		setOrPush(r - r * CORNER_SIN[i], h - r + r * CORNER_COS[i]);
	}

	// top-left corner: angle π to 3π/2
	// cos(π + t) = -cos(t), sin(π + t) = -sin(t)
	for (let i = 0; i <= CORNER_SEGMENTS; i++) {
		setOrPush(r - r * CORNER_COS[i], r - r * CORNER_SIN[i]);
	}

	return points;
}

/**
 * a rectangle object with rounded corners
 * @category Geometry
 */
export class RoundRect extends Polygon {
	/**
	 * Corner radius.
	 * @ignore
	 * @internal
	 */
	_radius: number;

	/**
	 * stored width
	 * @ignore
	 * @internal
	 */
	_width: number;

	/**
	 * stored height
	 * @ignore
	 * @internal
	 */
	_height: number;

	/**
	 * the shape type (used internally)
	 */
	override type = "RoundRect";

	/**
	 * @param x - position of the rounded rectangle
	 * @param y - position of the rounded rectangle
	 * @param width - the rectangle width
	 * @param height - the rectangle height
	 * @param [radius=20] - the radius of the rounded corner
	 */
	constructor(
		x: number,
		y: number,
		width: number,
		height: number,
		radius = DEFAULT_RADIUS,
	) {
		// initialize with rectangle vertices; radius setter will rebuild if needed
		super(x, y, [
			new Vector2d(0, 0),
			new Vector2d(width, 0),
			new Vector2d(width, height),
			new Vector2d(0, height),
		]);
		this.type = "RoundRect";
		this._width = width;
		this._height = height;
		this.radius = radius;
	}

	/**
	 * width of the RoundRect
	 */
	get width() {
		return this._width;
	}
	set width(value) {
		this._width = value;
		// re-clamp radius and rebuild vertices
		this.radius = this._radius;
	}

	/**
	 * height of the RoundRect
	 */
	get height() {
		return this._height;
	}
	set height(value) {
		this._height = value;
		// re-clamp radius and rebuild vertices
		this.radius = this._radius;
	}

	/**
	 * left coordinate of the RoundRect
	 */
	get left() {
		return this.pos.x;
	}

	/**
	 * right coordinate of the RoundRect
	 */
	get right() {
		return this.pos.x + this._width;
	}

	/**
	 * top coordinate of the RoundRect
	 */
	get top() {
		return this.pos.y;
	}

	/**
	 * bottom coordinate of the RoundRect
	 */
	get bottom() {
		return this.pos.y + this._height;
	}

	/**
	 * absolute center of this RoundRect on the horizontal axis
	 */
	get centerX() {
		return this.pos.x + this._width / 2;
	}

	/**
	 * absolute center of this RoundRect on the vertical axis
	 */
	get centerY() {
		return this.pos.y + this._height / 2;
	}

	/**
	 * the radius of the rounded corner
	 * @default 20
	 */
	get radius() {
		return this._radius;
	}
	set radius(value) {
		// clamp to non-negative and to half the shorter side
		value = Math.max(0, value);
		if (this._width < 2 * value) {
			value = this._width / 2;
		}
		if (this._height < 2 * value) {
			value = this._height / 2;
		}
		this._radius = value;
		this._updateVertices();
	}

	/**
	 * Rebuild polygon vertices to approximate the rounded corners.
	 * Reuses existing Vector2d instances when the vertex count matches.
	 * @ignore
	 * @internal
	 */
	_updateVertices() {
		const updated = updateRoundRectVertices(
			this.points,
			this._width,
			this._height,
			this._radius,
		);
		if (updated !== this.points) {
			// vertex count changed — need full setVertices
			this.setVertices(
				updated as [Vector2d, Vector2d, Vector2d, ...Vector2d[]],
			);
		} else {
			// same array, just recalc edges/normals/bounds
			this.recalc();
			this.updateBounds();
		}
	}

	/**
	 * Set new dimensions for the rounded rectangle.
	 * @param width - The new width.
	 * @param height - The new height.
	 */
	setSize(width: number, height: number) {
		this._width = width;
		this._height = height;
		// re-clamp radius and rebuild vertices
		this.radius = this._radius;
		return this;
	}

	/**
	 * resize the rounded rectangle
	 * @param w - new width
	 * @param h - new height
	 * @returns this rounded rectangle
	 */
	resize(w: number, h: number) {
		return this.setSize(w, h);
	}

	/**
	 * Whether the outline still is the box its size describes, mirrored or not:
	 * `rotate()`, `toIso()` and a skew turn the points and leave the size as it
	 * was. The ends of the four sides tell.
	 * @ignore
	 * @internal
	 */
	_isUpright() {
		const w = this._width;
		const h = this._height;
		const r = this._radius;
		if (this.points.length < (r > 0 ? ROUNDED_VERTEX_COUNT : 4)) {
			// `setVertices()` gave it another outline
			return false;
		}
		// where the top, the right, the bottom and the left side end
		const top = this.points[r > 0 ? 0 : 1];
		const right = this.points[r > 0 ? CORNER_SEGMENTS + 1 : 2];
		const bottom = this.points[r > 0 ? 2 * (CORNER_SEGMENTS + 1) : 3];
		const left = this.points[r > 0 ? 3 * (CORNER_SEGMENTS + 1) : 0];
		const margin = 1e-6 * Math.max(w, h);
		return (
			isAt(top, w - r, 0, margin) &&
			isAt(right, w, h - r, margin) &&
			isAt(bottom, r, h, margin) &&
			isAt(left, 0, r, margin)
		);
	}

	/**
	 * Whether only the points tell where the outline is: `rotate()`, `toIso()`, a
	 * skew and a mirror move them, and leave the position and the size.
	 * @ignore
	 * @internal
	 */
	_isReshaped() {
		if (!this._isUpright()) {
			return true;
		}
		// where the right side ends: on the other side once mirrored
		const right = this.points[this._radius > 0 ? CORNER_SEGMENTS + 1 : 2];
		return right.x < 0 || right.y < 0;
	}

	/**
	 * scale this rounded rectangle, its corners with it. A negative factor
	 * mirrors it, and its size stays positive.
	 * @param x - scale factor of the width
	 * @param [y=x] - scale factor of the height. The corners stay round: when it
	 * is not the same as `x`, their radius follows the smaller of the two. Once
	 * rotated, only the outline is stretched: its `width` and `height` are those
	 * from before the rotation, and follow when both factors are the same
	 * @returns this rounded rectangle
	 */
	override scale(x: number, y = x) {
		const scaleX = Math.abs(x);
		const scaleY = Math.abs(y);
		const upright = this._isUpright();
		super.scale(x, y);
		if (upright || scaleX === scaleY) {
			this._width *= scaleX;
			this._height *= scaleY;
			this._radius *= Math.min(scaleX, scaleY);
		}
		if (upright && scaleX !== scaleY) {
			// stretched one way, the corners are not round anymore: make them
			// again, on the side the outline is on
			const { min, max } = this.getBounds();
			const mirroredX = min.x + max.x < 2 * this.pos.x;
			const mirroredY = min.y + max.y < 2 * this.pos.y;
			this._updateVertices();
			if (mirroredX || mirroredY) {
				super.scale(mirroredX ? -1 : 1, mirroredY ? -1 : 1);
			}
		}
		return this;
	}

	/**
	 * copy the position, size and radius of the given rounded rectangle into this
	 * one, turned the same way
	 * @param rrect - source rounded rectangle
	 * @returns this rounded rectangle
	 */
	copy(rrect: RoundRect) {
		this.pos.set(rrect.pos.x, rrect.pos.y);
		if (rrect._isReshaped()) {
			this._width = rrect._width;
			this._height = rrect._height;
			this._radius = rrect._radius;
			this.setVertices(
				rrect.points.map((point) => {
					return new Vector2d(point.x, point.y);
				}) as PolygonVertices,
			);
		} else {
			this.setSize(rrect.width, rrect.height);
			this.radius = rrect.radius;
		}
		return this;
	}

	/**
	 * Returns true if the rounded rectangle contains the given point
	 * @param x - x coordinate or a vector point
	 * @param [y] - y coordinate
	 * @returns True if the rounded rectangle contains the given point
	 */
	override contains(x: number, y: number): boolean;
	override contains(vector: XYPoint): boolean;
	override contains(xOrVector: XYPoint | number, y?: number) {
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

		if (this._isReshaped()) {
			return super.contains(_x, _y);
		}

		// check whether point is outside the bounding box
		if (
			_x < this.left ||
			_x >= this.right ||
			_y < this.top ||
			_y >= this.bottom
		) {
			return false;
		}

		// check whether point is within the bounding box minus radius
		if (
			(_x >= this.left + this.radius && _x <= this.right - this.radius) ||
			(_y >= this.top + this.radius && _y <= this.bottom - this.radius)
		) {
			return true;
		}

		// check whether point is in one of the rounded corner areas
		let tx;
		let ty;
		const radiusX = Math.max(0, Math.min(this.radius, this._width / 2));
		const radiusY = Math.max(0, Math.min(this.radius, this._height / 2));

		if (_x < this.left + radiusX && _y < this.top + radiusY) {
			tx = _x - this.left - radiusX;
			ty = _y - this.top - radiusY;
		} else if (_x > this.right - radiusX && _y < this.top + radiusY) {
			tx = _x - this.right + radiusX;
			ty = _y - this.top - radiusY;
		} else if (_x > this.right - radiusX && _y > this.bottom - radiusY) {
			tx = _x - this.right + radiusX;
			ty = _y - this.bottom + radiusY;
		} else if (_x < this.left + radiusX && _y > this.bottom - radiusY) {
			tx = _x - this.left - radiusX;
			ty = _y - this.bottom + radiusY;
		} else {
			return false;
		}

		// Pythagorean theorem
		return tx * tx + ty * ty <= radiusX * radiusY;
	}

	/**
	 * Returns true if the rounded rectangle contains the given rectangle
	 * @param rectangle - rectangle to test
	 * @param rectangle.left - left coordinate
	 * @param rectangle.right - right coordinate
	 * @param rectangle.top - top coordinate
	 * @param rectangle.bottom - bottom coordinate
	 * @returns true if contained
	 */
	containsRectangle(rectangle: {
		left: number;
		right: number;
		top: number;
		bottom: number;
	}) {
		return (
			rectangle.left >= this.left &&
			rectangle.right <= this.right &&
			rectangle.top >= this.top &&
			rectangle.bottom <= this.bottom
		);
	}

	/**
	 * check if this RoundRect is identical to the specified one
	 * @param rrect - Other rounded rectangle.
	 * @returns true if equals
	 */
	equals(rrect: RoundRect) {
		return (
			this.left === rrect.left &&
			this.right === rrect.right &&
			this.top === rrect.top &&
			this.bottom === rrect.bottom &&
			this.radius === rrect.radius
		);
	}

	/**
	 * clone this RoundRect. The copy comes from
	 * `getPool("roundedRectangle")`: `release()` it there once done with it, and a later
	 * clone uses it again
	 * @returns new RoundRect
	 */
	override clone() {
		const clone = roundedRectanglePool.get(
			this.pos.x,
			this.pos.y,
			this._width,
			this._height,
			this._radius,
		);
		return this._isReshaped() ? clone.copy(this) : clone;
	}
}

export const roundedRectanglePool = createPool<
	RoundRect,
	[
		x: number,
		y: number,
		width: number,
		height: number,
		radius?: number | undefined,
	]
>((x, y, width, height, radius) => {
	const roundedRectangle = new RoundRect(x, y, width, height, radius);
	return {
		instance: roundedRectangle,
		reset(x, y, width, height, radius = DEFAULT_RADIUS) {
			roundedRectangle.pos.set(x, y);
			roundedRectangle.setSize(width, height);
			roundedRectangle.radius = radius;
		},
	};
});
