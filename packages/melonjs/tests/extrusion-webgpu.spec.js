/**
 * What a sprite with an `extrusion` draws, on WebGPU: see
 * `helpers/extrusion-checks.js`.
 */
import { video } from "../src/index.js";
import { extrusionChecks } from "./helpers/extrusion-checks.js";

extrusionChecks(video.WEBGPU, "WebGPU");
