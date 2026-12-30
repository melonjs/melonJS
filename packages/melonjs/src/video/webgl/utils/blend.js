import { blendStateFor } from "../../blendmodes.js";

/**
 * Translate the backend-neutral blend states (`video/blendmodes.js`) to
 * WebGL, where blending is state set on the context. The WebGPU counterpart,
 * where it is part of a pipeline, is `webgpu/pipeline/blend.js`.
 * @ignore
 * @internal
 */

/**
 * GL enum name of each blend operation, read off `gl` at call time.
 * @ignore
 * @internal
 */
const OPERATION_TO_GL_NAME = {
	add: "FUNC_ADD",
	subtract: "FUNC_SUBTRACT",
	"reverse-subtract": "FUNC_REVERSE_SUBTRACT",
	min: "MIN",
	max: "MAX",
};

/**
 * GL enum name of each blend factor, read off `gl` at call time.
 * @ignore
 * @internal
 */
const FACTOR_TO_GL_NAME = {
	zero: "ZERO",
	one: "ONE",
	src: "SRC_COLOR",
	"one-minus-src": "ONE_MINUS_SRC_COLOR",
	"src-alpha": "SRC_ALPHA",
	"one-minus-src-alpha": "ONE_MINUS_SRC_ALPHA",
	dst: "DST_COLOR",
	"one-minus-dst": "ONE_MINUS_DST_COLOR",
	"dst-alpha": "DST_ALPHA",
	"one-minus-dst-alpha": "ONE_MINUS_DST_ALPHA",
};

/**
 * Set the context to blend as a mode does. Blending is switched off for
 * `"none"`: the source replaces the destination, alpha included.
 *
 * This is the context alone: `renderer.setBlendMode` is what keeps track of
 * the current mode.
 * @param {WebGL2RenderingContext} gl - the rendering context
 * @param {string} mode - a blend mode
 * @param {boolean} premultipliedAlpha - whether sources are premultiplied
 * @ignore
 * @internal
 */
export function applyBlendState(gl, mode, premultipliedAlpha) {
	const color = blendStateFor(mode, premultipliedAlpha);
	if (color === undefined) {
		gl.disable(gl.BLEND);
		return;
	}
	const alpha = color.alpha ?? color;
	gl.enable(gl.BLEND);
	gl.blendEquationSeparate(
		gl[OPERATION_TO_GL_NAME[color.operation]],
		gl[OPERATION_TO_GL_NAME[alpha.operation]],
	);
	gl.blendFuncSeparate(
		gl[FACTOR_TO_GL_NAME[color.srcFactor]],
		gl[FACTOR_TO_GL_NAME[color.dstFactor]],
		gl[FACTOR_TO_GL_NAME[alpha.srcFactor]],
		gl[FACTOR_TO_GL_NAME[alpha.dstFactor]],
	);
}
