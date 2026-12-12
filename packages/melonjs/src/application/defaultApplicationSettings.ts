import { AUTO } from "../const";
import { ScaleMethods } from "./scaleMethods";
import { ApplicationSettings } from "./settings";

export const defaultApplicationSettings = {
	renderer: AUTO,
	scale: 1.0,
	scaleMethod: ScaleMethods.Manual,
	powerPreference: "default",
	transparent: false,
	antiAlias: false,
	hdr: false,
	hdrOutput: false,
	toneMapping: "none",
	toneMappingExposure: 1,
	toneMappingWhite: 0,
	prewarm: true,
	textureFilter: "auto",
	maxTextures: "auto",
	castGroundShadow: true,
	autoInstancing: true,
	consoleHeader: true,
	blendMode: "normal",
	physic: "builtin",
	gpuTilemap: true,
	failIfMajorPerformanceCaveat: true,
	highPrecisionShader: true,
	scaleRounding: "fractional",
	subPixel: false,
	syncToDisplay: false,
	verbose: false,
	backgroundColor: "#000000",
} satisfies Partial<ApplicationSettings>;
