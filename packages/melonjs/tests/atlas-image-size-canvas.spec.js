/**
 * A frame of an atlas whose image has another size than its file gives, on
 * Canvas: see `helpers/atlas-image-size-checks.js`.
 */
import { video } from "../src/index.js";
import { atlasImageSizeChecks } from "./helpers/atlas-image-size-checks.js";

atlasImageSizeChecks(video.CANVAS, "CANVAS");
