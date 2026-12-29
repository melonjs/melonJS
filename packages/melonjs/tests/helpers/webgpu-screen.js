/**
 * Give a stand-in for a `WebGPURenderer` the real screen target, drawn into
 * by default, and the renderer's own handling of passes around it: for the
 * specs that run some of the renderer's methods on a plain object, with no
 * GPU device.
 */
import { WebGPURenderer } from "../../src/index.js";
import WebGPUScreenTarget from "../../src/video/rendertarget/webgpuscreentarget.js";

const PASS_METHODS = ["endPass", "endPassOn", "ensurePass", "settleClear"];

/**
 * @param {object} stub - the stand-in; what it defines itself is kept
 * @returns {object} the same object
 */
export function withScreen(stub) {
	for (const name of PASS_METHODS) {
		stub[name] ??= WebGPURenderer.prototype[name];
	}
	stub.screenTarget = new WebGPUScreenTarget(stub);
	stub.currentRenderTarget ??= stub.screenTarget;
	return stub;
}
