/**
 * The `GradientMapEffect` and `DitherEffect` drawing checks on WebGPU, in a
 * spec file of its own: an application with a GPU device takes the place of
 * the shared WebGL renderer `palette-effects.spec.js` draws with.
 *
 * Skipped, visibly, where the browser has no WebGPU adapter.
 */
import { describe } from "vitest";
import { video } from "../src/index.js";
import { useGPUBackend } from "./helpers/backends.js";
import {
	ditherChecks,
	gradientMapChecks,
	SIZE,
} from "./helpers/palette-effect-checks.js";

describe("palette effects, on WebGPU", () => {
	const getRenderer = useGPUBackend(video.WEBGPU, SIZE);

	describe("GradientMapEffect", () => {
		gradientMapChecks(getRenderer);
	});

	describe("DitherEffect", () => {
		ditherChecks(getRenderer);
	});
});
