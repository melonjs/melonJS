import { Matrix3d } from "../math/matrix3d.ts";
import type { ObservableVector3d } from "../math/observableVector3d.ts";
import { Vector3d } from "../math/vector3d.ts";
import type Container from "./container.js";
import type Renderable from "./renderable.js";

/**
 * Something with a place to look at: a renderable, anything carrying `pos`,
 * or the place itself. Without a `z` it is at depth 0.
 */
export type LookTarget =
	| Renderable
	| {
			x: number;
			y: number;
			z?: number;
			pos?: ObservableVector3d;
	  };

/**
 * Where the turn of a model is kept: its matrix, and the bridge between the
 * space of its file (Y up) and the engine's (Y down).
 */
export interface ModelTurn {
	/** the model's `currentTransform` */
	matrix: Matrix3d;
	/** -1 when the bridge flips Z along with Y (a right-handed file) */
	zSign: number;
	/** true when the bridge comes after the matrix, as in a `Mesh`; before, as in a `GLTFModel` */
	bridgeLast: boolean;
	/** 1 when the model's front is its file's +Z side, -1 when it is the -Z one */
	frontSign: number;
}

/** The side of its file a model was made to face. */
export type ModelFront = "+z" | "-z";

const shared: ModelTurn = {
	matrix: new Matrix3d(),
	zSign: 1,
	bridgeLast: true,
	frontSign: 1,
};

/**
 * Where a model's turn is kept, for the functions below.
 * @param matrix - see {@link ModelTurn}
 * @param rightHanded - whether the bridge flips Z along with Y
 * @param bridgeLast - see {@link ModelTurn}
 * @param front - the side of its file the model faces
 * @returns an object reused by the next call
 */
export const modelTurn = (
	matrix: Matrix3d,
	rightHanded: boolean,
	bridgeLast: boolean,
	front: ModelFront,
): ModelTurn => {
	shared.matrix = matrix;
	shared.zSign = rightHanded ? -1 : 1;
	shared.bridgeLast = bridgeLast;
	shared.frontSign = front === "-z" ? -1 : 1;
	return shared;
};

/** a length, or the sine of an angle, too small to give a direction */
const TINY = 1e-6;

// scratches, reused by every call
const frameMatrix = new Matrix3d();
const level = new Matrix3d();
const place = new Vector3d();
const front = new Vector3d();
const head = new Vector3d();
const right = new Vector3d();
const oldFront = new Vector3d();
const oldUp = new Vector3d();
const oldRight = new Vector3d();

/** up, in a world whose y points down */
const WORLD_UP = new Vector3d(0, -1, 0);

// The container whose space a renderable's `pos` is measured in, or undefined
// when that is the world's.
const frameOf = (renderable: Partial<Renderable>): Container | undefined => {
	const parent = renderable.ancestor as Container | undefined;
	return parent && !parent.root && !renderable.floating ? parent : undefined;
};

// What takes a place in the space of a container's children to the world, or to
// the screen under a floating container. A matrix reused by the next call.
const toWorld = (container: Container): Matrix3d => {
	frameMatrix.identity();
	for (let c: Container | undefined = container; c; c = frameOf(c)) {
		// each level goes before those already there
		frameMatrix.copy(c._childFrame(level).multiply(frameMatrix));
	}
	return frameMatrix;
};

/**
 * Where a target is, in the space the `pos` of `self` is measured in: the
 * containers around either of them may be moved, turned or scaled.
 * @param self - the renderable that looks
 * @param target - what it looks at
 * @returns a vector reused by the next call
 */
export const targetPlace = (self: Renderable, target: LookTarget): Vector3d => {
	const at = (target as { pos?: LookTarget }).pos ?? target;
	const { x, y, z } = at as { x: number; y: number; z?: number };
	place.set(x, y, z ?? 0);
	const from = frameOf(target as Partial<Renderable>);
	const to = frameOf(self);
	if (from !== to) {
		if (from) {
			toWorld(from).apply(place);
		}
		if (to) {
			toWorld(to).applyInverse(place);
		}
	}
	return place;
};

// One axis of the model, as it stands in the engine's space: 0 is its side, 1
// its head and 2 its front. Its length is the model's scale along it.
const readAxis = (turn: ModelTurn, axis: number, out: Vector3d): Vector3d => {
	const m = turn.matrix.val;
	const i = axis * 4;
	const toward = axis === 2 ? turn.frontSign : 1;
	if (turn.bridgeLast) {
		return out.set(
			toward * m[i],
			toward * -m[i + 1],
			toward * turn.zSign * m[i + 2],
		);
	}
	const sign = toward * (axis === 0 ? 1 : axis === 1 ? -1 : turn.zSign);
	return out.set(sign * m[i], sign * m[i + 1], sign * m[i + 2]);
};

// Write back what `readAxis` reads: the bridge undoes itself.
const writeAxis = (turn: ModelTurn, axis: number, v: Vector3d) => {
	const m = turn.matrix.val;
	const i = axis * 4;
	const toward = axis === 2 ? turn.frontSign : 1;
	if (turn.bridgeLast) {
		m[i] = toward * v.x;
		m[i + 1] = toward * -v.y;
		m[i + 2] = toward * turn.zSign * v.z;
		return;
	}
	const sign = toward * (axis === 0 ? 1 : axis === 1 ? -1 : turn.zSign);
	m[i] = sign * v.x;
	m[i + 1] = sign * v.y;
	m[i + 2] = sign * v.z;
};

/**
 * Which way a model faces on the ground, as `Camera3d#yaw`: 0 along +z, a
 * quarter turn along +x.
 * @param turn - the model's turn
 * @returns the angle, from -PI to PI
 */
export const readYaw = (turn: ModelTurn): number => {
	readAxis(turn, 2, front);
	if (Math.hypot(front.x, front.z) <= front.length() * TINY) {
		// facing straight down, its head is where its front would be once
		// level; straight up, its head is behind
		const up = front.y < 0;
		readAxis(turn, 1, front);
		if (up) {
			front.div(-1);
		}
	}
	// `+ 0` turns a -0 into 0: the half turn is PI, never -PI
	return Math.atan2(front.x + 0, front.z);
};

/**
 * Turn a model about the vertical until its yaw is `yaw`, keeping its tilt and
 * its scale.
 * @param turn - the model's turn, changed in place
 * @param yaw - the angle, in radians
 * @returns whether it turned
 */
export const writeYaw = (turn: ModelTurn, yaw: number): boolean => {
	const angle = yaw - readYaw(turn);
	if (angle === 0 || !Number.isFinite(angle)) {
		return false;
	}
	const sin = Math.sin(angle);
	const cos = Math.cos(angle);
	for (let axis = 0; axis < 3; axis++) {
		readAxis(turn, axis, front);
		front.set(
			front.x * cos + front.z * sin,
			front.y,
			front.z * cos - front.x * sin,
		);
		writeAxis(turn, axis, front);
	}
	return true;
};

// The part of `v` square to `axis`, made of length 1, into `out`. False when
// there is none: `v` is along `axis`.
const squareTo = (v: Vector3d, axis: Vector3d, out: Vector3d): boolean => {
	const along = v.dot(axis);
	out.set(v.x - axis.x * along, v.y - axis.y * along, v.z - axis.z * along);
	const length = out.length();
	out.div(length || 1);
	return length > TINY * v.length();
};

/**
 * Point a model's front along a direction, its head as near to `up` as that
 * allows, keeping its scale.
 * @param turn - the model's turn, changed in place
 * @param direction - the way to face, in the engine's space
 * @param [up] - the way its head points: the world's up by default
 * @returns whether it turned: a direction with no length turns nothing
 */
export const aimAlong = (
	turn: ModelTurn,
	direction: Vector3d,
	up: Vector3d = WORLD_UP,
): boolean => {
	const length = direction.length();
	if (!(length > TINY) || !Number.isFinite(length)) {
		return false;
	}
	readAxis(turn, 0, oldRight);
	readAxis(turn, 1, oldUp);
	readAxis(turn, 2, oldFront);
	const scaleX = oldRight.length();
	const scaleY = oldUp.length();
	const scaleZ = oldFront.length();

	front.copy(direction).div(length);
	// facing along `up`, nothing says where its head goes: it stays where it
	// is, or, for a head that was that way up too, tips over from the front
	if (!squareTo(up, front, head) && !squareTo(oldUp, front, head)) {
		squareTo(oldFront, front, head);
		if (up.dot(front) > 0) {
			head.div(-1);
		}
	}
	// its right side, on the left of a mirror image (a left-handed file, or a
	// negative scale)
	right.copy(head).cross(front);
	if (oldRight.cross(oldUp).dot(oldFront) < 0) {
		right.div(-1);
	}
	writeAxis(turn, 0, right.scale(scaleX, scaleX, scaleX));
	writeAxis(turn, 1, head.scale(scaleY, scaleY, scaleY));
	writeAxis(turn, 2, front.scale(scaleZ, scaleZ, scaleZ));
	return true;
};
