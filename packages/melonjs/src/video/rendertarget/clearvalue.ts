import { Color, colorPool } from "../../math/color.ts";

/**
 * What a GPU clear writes for a color. A clear is not blended, and a target
 * holds its colors multiplied by their alpha: a half transparent one written
 * as it is would come out at full strength.
 * @param [color] - the color, transparent when left out
 * @param [opaque=false] - write it as it is, with an alpha of 1
 * @returns the color to write, as `[r, g, b, a]`
 * @ignore
 */
export function clearValueOf(
	color?: Color | string,
	opaque: boolean = false,
): [number, number, number, number] {
	if (typeof color === "undefined") {
		return [0, 0, 0, 0];
	}
	if (typeof color === "string") {
		const parsed = colorPool.get();
		const value = clearValueOf(parsed.parseCSS(color), opaque);
		colorPool.release(parsed);
		return value;
	}
	const [r, g, b, a] = color.toArray();
	return opaque ? [r, g, b, 1] : [r * a, g * a, b * a, a];
}
