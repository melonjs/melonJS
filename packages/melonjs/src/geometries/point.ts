import { createPool } from "../system/pool";

/**
 * represents a point in a 2d space
 */
export class Point {
	/**
	 * the position of the point on the horizontal axis
	 * @default 0
	 */
	x: number;

	/**
	 * the position of the point on the vertical axis
	 * @default 0
	 */
	y: number;

	/**
	 * the shape type (used internally)
	 * @default "Point"
	 */
	type: "Point";

	constructor(x?: number, y?: number) {
		this.x = x ?? 0;
		this.y = y ?? 0;
		this.type = "Point";
	}

	/**
	 * set the Point x and y properties to the given values
	 * @param x horizontal coordinate
	 * @param y vertical coordinate
	 * @returns Reference to this object for method chaining
	 */
	set(x = 0, y = 0) {
		this.x = x;
		this.y = y;
		return this;
	}

	/**
	 * return true if this point is equal to the given point
	 * @param x horizontal coordinate
	 * @param [y] vertical coordinate
	 * @param args
	 * @returns
	 */
	equals(x: number, y: number): boolean;
	equals(point: Point): boolean;
	equals(xOrPoint: number | Point, y?: number) {
		if (typeof xOrPoint === "object") {
			return this.x === xOrPoint.x && this.y === xOrPoint.y;
		}
		return this.x === xOrPoint && this.y === y;
	}

	/**
	 * clone this Point. The copy comes from
	 * `getPool("point")`: `release()` it there once done with it, and a later
	 * clone uses it again
	 * @returns new Point
	 */
	clone() {
		return pointPool.get(this.x, this.y);
	}
}

/**
 * Whether two points are the same one, give or take a rounding error.
 * @param a - a point
 * @param a.x - its horizontal coordinate
 * @param a.y - its vertical coordinate
 * @param b - another one
 * @param b.x - its horizontal coordinate
 * @param b.y - its vertical coordinate
 * @returns true if they are
 * @ignore
 * @internal
 */
export function isSamePoint(
	a: { x: number; y: number },
	b: { x: number; y: number },
) {
	const dx = a.x - b.x;
	const dy = a.y - b.y;
	return dx * dx + dy * dy <= 1e-6;
}

export const pointPool = createPool<
	Point,
	[x?: number | undefined, y?: number | undefined]
>((x, y) => {
	const instance = new Point(x, y);

	return {
		instance: instance,
		reset(x = 0, y = 0) {
			instance.x = x;
			instance.y = y;
		},
	};
});
