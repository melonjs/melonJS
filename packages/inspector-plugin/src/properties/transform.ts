import type { Renderable } from "melonjs";
import { worldBoxOf } from "../geometry/bounds3d.ts";
import type { InspectorProperty } from "../types.ts";
import { formatDegrees, formatNumber, rounded } from "../util/format.ts";
import { asNumber, read } from "../util/read.ts";
import { field } from "./rows.ts";

/**
 * The Transform section: where a renderable is, and what its transform does
 * to it. A transform is a matrix, which says little to a reader: it is taken
 * apart here into what was done to make it, a turn, a scale, a skew, a move.
 */

/** what counts as nothing: a matrix is made of sums of rounded numbers */
const SMALL = 1e-6;

/** a transform taken apart: what `rotate()`, `scale()` and `translate()` made of it */
export interface TransformParts {
	/** whether it turns and scales in the screen's plane only */
	flat: boolean;
	/** the turn in the screen's plane, in radians; 0 for a transform that is not flat */
	rotation: number;
	/**
	 * The turn of a transform that is not flat: an angle about an axis, which
	 * says the same whatever order three angles would be read in.
	 */
	turn: { angle: number; axis: [number, number, number] } | null;
	/** the scale along each axis; negative along y for a mirrored flat one */
	scale: { x: number; y: number; z?: number };
	/** how far the axes are from square to each other, in radians: a shear */
	skew: number;
	/** the move the matrix itself holds, apart from the renderable's position */
	translation: { x: number; y: number; z: number };
	/** whether it changes nothing */
	identity: boolean;
}

// whether a transform turns and scales in the screen plane only
function isFlat(m: ArrayLike<number>): boolean {
	return (
		Math.abs(m[2]) < SMALL &&
		Math.abs(m[6]) < SMALL &&
		Math.abs(m[8]) < SMALL &&
		Math.abs(m[9]) < SMALL &&
		Math.abs(m[10] - 1) < SMALL
	);
}

/**
 * Take a transform apart.
 * @param m - the 16 values of the matrix, a column after the other, as
 * `Matrix3d#val` keeps them
 * @returns what it is made of
 */
export function decompose(m: ArrayLike<number>): TransformParts {
	const translation = { x: m[12], y: m[13], z: m[14] };
	const flat = isFlat(m);
	const identity = Array.from({ length: 16 }, (_, i) => m[i]).every(
		(value, i) => Math.abs(value - (i % 5 === 0 ? 1 : 0)) < SMALL,
	);
	if (flat) {
		// its two axes, as the screen sees them
		const ax = m[0];
		const ay = m[1];
		const bx = m[4];
		const by = m[5];
		const sx = Math.hypot(ax, ay);
		const cross = ax * by - ay * bx;
		const dot = ax * bx + ay * by;
		return {
			flat,
			rotation: Math.atan2(ay, ax),
			turn: null,
			// a mirror shows as a negative scale down the second axis
			scale: { x: sx, y: sx < SMALL ? Math.hypot(bx, by) : cross / sx },
			skew:
				Math.abs(cross) < SMALL && Math.abs(dot) < SMALL
					? 0
					: Math.atan2(dot, Math.abs(cross)),
			translation,
			identity,
		};
	}
	const sx = Math.hypot(m[0], m[1], m[2]);
	const sy = Math.hypot(m[4], m[5], m[6]);
	const sz = Math.hypot(m[8], m[9], m[10]);
	// the turn alone: each axis at its own length
	const r = (column: number, row: number, length: number): number =>
		length < SMALL ? (column === row ? 1 : 0) : m[column * 4 + row] / length;
	const r00 = r(0, 0, sx);
	const r11 = r(1, 1, sy);
	const r22 = r(2, 2, sz);
	const angle = Math.acos(Math.min(Math.max((r00 + r11 + r22 - 1) / 2, -1), 1));
	let axis: [number, number, number] = [
		r(1, 2, sy) - r(2, 1, sz),
		r(2, 0, sz) - r(0, 2, sx),
		r(0, 1, sx) - r(1, 0, sy),
	];
	let length = Math.hypot(...axis);
	if (length < SMALL) {
		// no turn, or half a turn: the axis is read off the diagonal
		axis = [
			Math.sqrt(Math.max((r00 + 1) / 2, 0)),
			Math.sqrt(Math.max((r11 + 1) / 2, 0)),
			Math.sqrt(Math.max((r22 + 1) / 2, 0)),
		];
		length = Math.hypot(...axis);
	}
	return {
		flat,
		rotation: 0,
		turn: {
			angle,
			axis:
				length < SMALL
					? [0, 0, 1]
					: [axis[0] / length, axis[1] / length, axis[2] / length],
		},
		scale: { x: sx, y: sy, z: sz },
		skew: 0,
		translation,
		identity,
	};
}

const AXES = ["X", "Y", "Z"];

/**
 * A turn in space, in words: "90° about Y" for a turn about an axis of the
 * world, the axis itself otherwise.
 * @param turn - the angle, in radians, and the axis it is about
 * @param turn.angle - the angle
 * @param turn.axis - the axis, of length 1
 * @returns the turn, on one line
 */
export function describeTurn(turn: {
	angle: number;
	axis: [number, number, number];
}): string {
	if (Math.abs(turn.angle) < SMALL) {
		return "0°";
	}
	const along = turn.axis.findIndex(
		(part) => Math.abs(Math.abs(part) - 1) < 1e-4,
	);
	if (along !== -1) {
		// about an axis of the world: the sign goes to the angle
		return `${formatDegrees(turn.angle * Math.sign(turn.axis[along]))} about ${AXES[along]}`;
	}
	return `${formatDegrees(turn.angle)} about ${turn.axis.map((part) => rounded(part, 2)).join(", ")}`;
}

const partsOf = (target: Renderable): TransformParts =>
	decompose(target.currentTransform.val);

const near = (a: number, b: number): boolean => Math.abs(a - b) < SMALL;

/** the rows of the Transform section, in order */
export const TRANSFORM: InspectorProperty[] = [
	field("Position", "pos"),
	{
		label: "World position",
		// where it ends up once every container it is in has moved it: left
		// out when that is its own position
		get: (target) => {
			const world = target.getAbsolutePosition();
			if (
				near(world.x, target.pos.x) &&
				near(world.y, target.pos.y) &&
				near(world.z, asNumber(read(target.pos, "z")) ?? 0)
			) {
				return undefined;
			}
			// a copy: the engine hands out the same vector at each call
			return { x: world.x, y: world.y, z: world.z };
		},
	},
	{
		label: "Size",
		get: (target) =>
			Number.isFinite(target.width) && Number.isFinite(target.height)
				? { x: target.width, y: target.height }
				: "unbounded",
	},
	field("Anchor", "anchorPoint"),
	{
		label: "Rotation",
		get: (target) => {
			const parts = partsOf(target);
			return parts.turn === null
				? formatDegrees(parts.rotation)
				: describeTurn(parts.turn);
		},
	},
	{ label: "Scale", get: (target) => partsOf(target).scale },
	{
		label: "Skew",
		get: (target) => {
			const { skew } = partsOf(target);
			return Math.abs(skew) < 1e-4 ? undefined : formatDegrees(skew);
		},
	},
	{
		label: "Flipped",
		get: (target) => {
			const x = read(target, "isFlippedX") === true;
			const y = read(target, "isFlippedY") === true;
			if (!x && !y) {
				return undefined;
			}
			return x && y ? "across and down" : x ? "across (X)" : "down (Y)";
		},
	},
	{
		label: "Moved by transform",
		// a `translate()` on the transform, which `Position` does not show
		get: (target) => {
			const { translation, flat } = partsOf(target);
			if (
				near(translation.x, 0) &&
				near(translation.y, 0) &&
				near(translation.z, 0)
			) {
				return undefined;
			}
			return flat && near(translation.z, 0)
				? { x: translation.x, y: translation.y }
				: translation;
		},
	},
	{
		label: "Matrix",
		// as it is, for when the rows above are not enough: the six values of a
		// flat one (a, b, c, d, tx, ty), or all sixteen, a column after the other
		get: (target) => {
			const m = target.currentTransform.val;
			const parts = partsOf(target);
			if (parts.identity) {
				return undefined;
			}
			const values = parts.flat
				? [m[0], m[1], m[4], m[5], m[12], m[13]]
				: Array.from({ length: 16 }, (_, i) => m[i]);
			return values.map((value) => rounded(value, 3)).join(", ");
		},
	},
	{
		label: "Bounds",
		get: (target) => {
			const bounds = target.getBounds();
			return bounds.isFinite() ? bounds : "unbounded";
		},
	},
	{
		label: "3D box",
		// what a mesh takes in the world, from one corner to the other
		get: (target) => {
			if (typeof read(target, "getBounds3d") !== "function") {
				return undefined;
			}
			const box = worldBoxOf(target);
			return box === null
				? undefined
				: `${[box.minX, box.minY, box.minZ].map(formatNumber).join(", ")}  →  ${[box.maxX, box.maxY, box.maxZ].map(formatNumber).join(", ")}`;
		},
	},
];
