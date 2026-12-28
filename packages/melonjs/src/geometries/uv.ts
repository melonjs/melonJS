import type { Vector2d } from "../math/vector2d.ts";
import type { XYPoint } from "../utils/types.ts";

/**
 * Helpers for texture coordinates (UVs): where a point of a surface is in its
 * texture, from (0, 0) at the image's top-left corner to (1, 1) at the
 * opposite one.
 */

/**
 * Copy a UV setting into a vector its owner keeps: one number for both axes,
 * `[u, v]`, or anything with `x` and `y` (a `Vector2d`).
 * @param value - the setting
 * @param out - the owner's vector
 * @param name - the setting's name, for the error
 * @returns `out`
 * @ignore
 * @internal
 */
export function readUV(
	value: number | ArrayLike<number> | XYPoint | null | undefined,
	out: Vector2d,
	name: string,
): Vector2d {
	let u: number | undefined;
	let v: number | undefined;
	if (typeof value === "number") {
		u = v = value;
	} else if (Array.isArray(value) || ArrayBuffer.isView(value)) {
		[u, v] = value as unknown as number[];
	} else {
		({ x: u, y: v } = (value ?? {}) as Partial<XYPoint>);
	}
	// a NaN here would reach the shader and blank the whole mesh, far from
	// the line that set it
	if (!Number.isFinite(u) || !Number.isFinite(v)) {
		throw new TypeError(
			`Mesh: ${name} takes a number, [u, v] or a Vector2d of finite numbers`,
		);
	}
	return out.set(u as number, v as number);
}

/**
 * The part of an image a frame covers, in UVs.
 * @param frame - the frame, in pixels: its corner, and the size of its art
 * upright
 * @param frame.offset - its corner
 * @param frame.width - its width, upright
 * @param frame.height - its height, upright
 * @param frame.angle - anything but 0 when it is packed turned on its side:
 * it then covers its height across, and its width down
 * @param imageWidth - the width of the image
 * @param imageHeight - the height of the image
 * @returns `[left, top, right, bottom]`
 * @ignore
 * @internal
 */
export function frameToUVs(
	frame: { offset: XYPoint; width: number; height: number; angle?: number },
	imageWidth: number,
	imageHeight: number,
): Float32Array {
	const { x, y } = frame.offset;
	const turned = isTurned(frame);
	const across = turned ? frame.height : frame.width;
	const down = turned ? frame.width : frame.height;
	return new Float32Array([
		x / imageWidth,
		y / imageHeight,
		(x + across) / imageWidth,
		(y + down) / imageHeight,
	]);
}

/**
 * Whether a frame is packed turned on its side in its image, as atlas tools do
 * to fit more of them.
 * @param frame - the frame
 * @param frame.angle - its rotation in the image
 * @returns true if it is
 * @ignore
 * @internal
 */
export function isTurned(frame: { angle?: number }): boolean {
	return (frame.angle ?? 0) !== 0;
}

/**
 * Lay a frame over a quad: the UVs of its four corners, the frame upright
 * whichever way it is packed.
 * @param uvs - the part of the image it covers, `[left, top, right, bottom]`
 * @param turned - whether it is packed turned on its side
 * @param out - the UVs of the quad, whose corners go round from the bottom
 * left: bottom right, top right, top left
 * @returns `out`
 * @ignore
 * @internal
 */
export function writeQuadUVs(
	uvs: ArrayLike<number>,
	turned: boolean,
	out: Float32Array,
): Float32Array {
	const [left, top, right, bottom] = uvs as unknown as number[];
	if (turned) {
		// packed 90° clockwise: the quad's left edge is the frame's top one
		out.set([left, top, left, bottom, right, bottom, right, top]);
	} else {
		out.set([left, bottom, right, bottom, right, top, left, top]);
	}
	return out;
}
