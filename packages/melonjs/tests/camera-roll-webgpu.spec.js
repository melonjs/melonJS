/**
 * What a turned `Camera2d` draws, on WebGPU: see
 * `helpers/camera-roll-checks.js`.
 */
import { video } from "../src/index.js";
import { cameraRollChecks } from "./helpers/camera-roll-checks.js";

cameraRollChecks(video.WEBGPU, "WebGPU");
