/**
 * A frame of an atlas whose image has another size than its file gives, on
 * WebGL: see `helpers/atlas-image-size-checks.js`.
 */
import { video } from "../src/index.js";
import { atlasImageSizeChecks } from "./helpers/atlas-image-size-checks.js";

atlasImageSizeChecks(video.WEBGL, "WebGL");
