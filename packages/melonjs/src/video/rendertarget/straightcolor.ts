/**
 * The colors of a GPU target as an `ImageData` holds them: a target's are
 * multiplied by their opacity, and an `ImageData`'s are not.
 *
 * What is brighter than white is clipped, not tone mapped: a curve chosen here
 * would not be the one the game has on screen.
 * @param out - where to write them, which can be `pixels`
 * @param pixels - the target's, 4 channels each
 * @param one - what a full channel is in `pixels`: 255 for bytes, 1 for floats
 * @returns `out`
 * @ignore
 * @internal
 */
export function straightColors(
	out: Uint8ClampedArray<ArrayBuffer>,
	pixels: ArrayLike<number>,
	one: number,
): Uint8ClampedArray<ArrayBuffer> {
	for (let i = 0; i < out.length; i += 4) {
		// lights added up can take it past 1
		const alpha = Math.min(pixels[i + 3], one);
		const scale = alpha > 0 ? 255 / alpha : 0;
		out[i] = pixels[i] * scale;
		out[i + 1] = pixels[i + 1] * scale;
		out[i + 2] = pixels[i + 2] * scale;
		out[i + 3] = (alpha / one) * 255;
	}
	return out;
}
