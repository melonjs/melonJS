import { blendStateFor } from "../../blendmodes.js";

/**
 * Translate a backend-neutral blend state (`video/blendmodes.js`) to WebGPU,
 * where blending is part of a pipeline. The WebGL counterpart, where it is
 * state set on the context, is `webgl/utils/blend.js`.
 * @param {string} mode - a blend mode
 * @param {boolean} premultipliedAlpha - whether sources are premultiplied
 * @returns {GPUBlendState|undefined} the blend state, or `undefined` for
 * `"none"`: the source replaces the destination, alpha included
 * @ignore
 * @internal
 */
export function createBlendState(mode, premultipliedAlpha) {
	const state = blendStateFor(mode, premultipliedAlpha);
	if (state === undefined) {
		return undefined;
	}
	const { alpha, ...color } = state;
	return { color, alpha: alpha ?? color };
}
