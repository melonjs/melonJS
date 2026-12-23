/**
 * What a turned `Camera2d` draws, on WebGL: see
 * `helpers/camera-roll-checks.js`.
 */
import { video } from "../src/index.js";
import { cameraRollChecks } from "./helpers/camera-roll-checks.js";

cameraRollChecks(video.WEBGL, "WebGL");
