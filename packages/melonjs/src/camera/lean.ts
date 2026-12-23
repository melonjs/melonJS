import type { Matrix3d } from "../math/matrix3d.ts";
import type { Vector2d } from "../math/vector2d.ts";
import type { Eye } from "../renderable/extrusion.ts";

/**
 * The maths of a 2D view that leans back, `Camera2d#pitch`: the world tips
 * about the middle of the view, and is seen from an eye above it.
 */

/** how far the eye is from the middle of the view, in view heights */
const EYE_DISTANCE = 1;
/** never through the eye, nor past the horizon */
const NEAREST = 1e-3;

// How much farther each unit up the view is, as a share of the distance to
// its middle.
const leanPerUnit = (pitch: number, height: number) => {
	return Math.sin(pitch) / (height * EYE_DISTANCE);
};

/**
 * Lean the view a projection draws, about its middle.
 * @param projection - changed in place
 * @param pitch - how far it leans, in radians
 * @param width - the width of the view, in world units
 * @param height - its height
 * @param scratch - a matrix to work with
 * @ignore
 */
export function leanProjection(
	projection: Matrix3d,
	pitch: number,
	width: number,
	height: number,
	scratch: Matrix3d,
): void {
	const x = width / 2;
	const y = height / 2;
	const cos = Math.cos(pitch);
	const away = leanPerUnit(pitch, height);
	// so that the nearest of what is drawn keeps its depth in the range
	const depth = cos / (cos + Math.abs(away) * y);
	// [x, y, z, w] of what x, y, z and 1 become: `w` is what `x` and `y`
	// are divided by, more than 1 for what is farther than the middle
	projection.multiply(
		scratch.setTransform(
			1,
			0,
			0,
			0,
			-x * away,
			cos - y * away,
			0,
			-away,
			0,
			0,
			depth,
			0,
			x * y * away,
			y * (1 - cos) + y * y * away,
			0,
			1 + y * away,
		),
	);
}

/**
 * Where a point of the view, measured from its middle, is drawn once the
 * view leans; or the other way round.
 * @param v - the point, in world units, changed in place
 * @param pitch - how far the view leans, in radians
 * @param height - the height of the view, in world units
 * @param back - from where it is drawn to the point itself
 * @ignore
 */
export function leanPoint(
	v: Vector2d,
	pitch: number,
	height: number,
	back: boolean,
): void {
	const cos = Math.cos(pitch);
	const away = leanPerUnit(pitch, height);
	if (back) {
		const y = v.y / Math.max(cos + v.y * away, NEAREST);
		v.set(v.x * Math.max(1 - y * away, NEAREST), y);
	} else {
		const w = Math.max(1 - v.y * away, NEAREST);
		v.set(v.x / w, (v.y * cos) / w);
	}
}

/**
 * Where a view sees the ground from.
 * @param out - the eye to fill
 * @param pitch - how far the view leans, in radians
 * @param x - the middle of the view, in the axes the answer is wanted in
 * @param y - the same, down
 * @param height - the height of the view, in world units
 * @param down - which way is down the screen in those axes, one unit long
 * @returns `out`
 * @ignore
 */
export function placeEye(
	out: Eye,
	pitch: number,
	x: number,
	y: number,
	height: number,
	down: Vector2d,
): Eye {
	const away = height * EYE_DISTANCE;
	// behind the middle of the view, whichever way that is
	const behind = Math.sin(pitch) * away;
	out.x = x + down.x * behind;
	out.y = y + down.y * behind;
	out.near = 1 / (Math.cos(pitch) * away);
	return out;
}
