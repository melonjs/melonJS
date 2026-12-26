/**
 * A `Trail` drawn with a texture, on WebGPU: see
 * `helpers/trail-texture-checks.js`.
 */
import { video } from "../src/index.js";
import { trailTextureChecks } from "./helpers/trail-texture-checks.js";

trailTextureChecks(video.WEBGPU, "WebGPU");
