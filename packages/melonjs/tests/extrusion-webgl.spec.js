/**
 * What a sprite with an `extrusion` draws, on WebGL: see
 * `helpers/extrusion-checks.js`.
 */
import { video } from "../src/index.js";
import { extrusionChecks } from "./helpers/extrusion-checks.js";

extrusionChecks(video.WEBGL, "WebGL");
