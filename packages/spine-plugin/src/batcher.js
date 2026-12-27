import WebGLSpineBatcher from "./WebGLSpineBatcher.js";
import WebGPUSpineBatcher from "./WebGPUSpineBatcher.js";

/**
 * additional import for TypeScript
 * @import { CanvasRenderer, WebGLRenderer, WebGPURenderer } from "melonjs";
 */

/**
 * The Spine batcher of a renderer, added to it, and its shader built, the
 * first time.
 * @param {CanvasRenderer|WebGLRenderer|WebGPURenderer} renderer - the renderer
 * @returns {WebGLSpineBatcher|WebGPUSpineBatcher|undefined} the batcher, or
 * `undefined` on Canvas, which has none
 * @ignore
 */
export function getSpineBatcher(renderer) {
	if (renderer.type === "CANVAS") {
		return undefined;
	}
	if (!renderer.batchers.has("spine")) {
		renderer.addBatcher(
			renderer.type === "WebGL2"
				? new WebGLSpineBatcher(renderer)
				: new WebGPUSpineBatcher(renderer),
			"spine",
		);
	}
	return renderer.batchers.get("spine");
}
