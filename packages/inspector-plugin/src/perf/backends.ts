import { type Application, audio, Camera3d, device, loader } from "melonjs";

/** a renderer the engine can be asked to start on, by the page's address */
export type RendererName = "webgpu" | "webgl" | "canvas";

/** the renderers, in the order the status bar's menu lists them */
export const RENDERERS: readonly { name: RendererName; label: string }[] = [
	{ name: "webgpu", label: "WebGPU" },
	{ name: "webgl", label: "WebGL 2" },
	{ name: "canvas", label: "Canvas" },
];

/** a renderer as the status bar's menu offers it */
export interface RendererChoice {
	name: RendererName;
	/** how it is written: "WebGL 2" */
	label: string;
	/** whether it draws the game now */
	current: boolean;
	/** why the page cannot be loaded on it here, or `null` when it can */
	unavailable: Unavailable | null;
}

/** why a renderer cannot be had: in a word for the menu, and in full */
export interface Unavailable {
	/** "not supported", "no 3D" */
	short: string;
	/** the sentence the pointer resting on it shows */
	reason: string;
}

// a browser that does not give a renderer
const UNSUPPORTED = (label: string): Unavailable => ({
	short: "not supported",
	reason: `This browser does not support ${label}`,
});

/** what the game's sounds are played through, as the engine says */
export type AudioBackend = "webaudio" | "html5" | "none";

/** how each is written for someone reading it */
export const AUDIO_LABELS: Record<AudioBackend, string> = {
	webaudio: "Web Audio",
	html5: "HTML5 Audio",
	none: "No audio",
};

// the address flags the engine reads at start; `#webgl2` is `#webgl` too
const FLAGS = new Set(["webgpu", "webgl", "webgl2", "canvas"]);

/**
 * Which renderer draws the game, by the type it gives itself.
 * @param app - the game
 * @returns its name, or `null` for a renderer of the game's own making
 */
export function rendererOf(app: Application): RendererName | null {
	switch (app.renderer.type) {
		case "WebGPU":
			return "webgpu";
		case "WebGL2":
			return "webgl";
		case "CANVAS":
			return "canvas";
		default:
			return null;
	}
}

/**
 * The renderer as it is written for someone reading it: "WebGL 2", or the
 * type of one the game made itself.
 * @param app - the game
 * @returns its name
 */
export function rendererLabel(app: Application): string {
	const name = rendererOf(app);
	return (
		RENDERERS.find((renderer) => renderer.name === name)?.label ??
		app.renderer.type
	);
}

// whether a WebGPU adapter can be had here, asked once: the browser can
// have `navigator.gpu` and still give none, and a page asked to start on
// WebGPU without one shows nothing
let webgpu: Promise<boolean> | undefined;
function hasWebGPU(): Promise<boolean> {
	webgpu ??= (async () => {
		const gpu = (globalThis.navigator as { gpu?: GPU } | undefined)?.gpu;
		if (gpu === undefined) {
			return false;
		}
		try {
			return (await gpu.requestAdapter()) !== null;
		} catch {
			return false;
		}
	})();
	return webgpu;
}

/**
 * Why the game cannot be started on a renderer here, or `null` when it can:
 * a browser without it, or a 3D camera, which Canvas does not draw.
 * @param name - the renderer
 * @param app - the game
 * @returns why, or `null`
 */
export async function cannotUse(
	name: RendererName,
	app: Application,
): Promise<Unavailable | null> {
	if (name === rendererOf(app)) {
		return null;
	}
	switch (name) {
		case "webgpu":
			return (await hasWebGPU()) ? null : UNSUPPORTED("WebGPU");
		case "webgl":
			return device.isWebGLSupported() ? null : UNSUPPORTED("WebGL 2");
		case "canvas":
			return app.viewport instanceof Camera3d
				? {
						short: "no 3D",
						reason:
							"Canvas does not draw a 3D camera: this game needs WebGL 2 or WebGPU",
					}
				: null;
	}
}

/**
 * The page's address fragment with the renderer flag the engine reads at
 * start set to another, or taken out. The other flags are kept, and a route
 * before them (`#/level?webgl`) too.
 * @param hash - the fragment as it is, `#` and all, or an empty string
 * @param renderer - the renderer to start on, or `null` for the game's own choice
 * @returns the fragment to load the page with, or an empty string for none
 */
export function addressFor(
	hash: string,
	renderer: RendererName | null,
): string {
	const body = hash.replace(/^#/, "");
	// a route comes first, up to the first flag
	const routeEnd = body.startsWith("/") ? body.search(/[?&]/) : 0;
	const route = routeEnd === -1 ? body : body.slice(0, routeEnd);
	const flags = body
		.slice(route.length)
		.split(/[?&]/)
		.filter((flag) => flag !== "" && !FLAGS.has(flag.split("=")[0]));
	if (renderer !== null) {
		flags.push(renderer);
	}
	if (flags.length === 0) {
		return route === "" ? "" : `#${route}`;
	}
	return `#${route}${route === "" ? "" : "?"}${flags.join("&")}`;
}

/**
 * The renderer the page's address asks for, if it asks for one: read as the
 * engine reads it, a bare flag, `#webgl` (or `#webgl2`) before `#canvas`
 * before `#webgpu`.
 * @param hash - the fragment, `#` and all
 * @returns the renderer, or `null` when the game chooses
 */
export function addressRenderer(hash: string): RendererName | null {
	const flags = new Set(hash.replace(/^#/, "").split(/[?&]/));
	if (flags.has("webgl") || flags.has("webgl2")) {
		return "webgl";
	}
	if (flags.has("canvas")) {
		return "canvas";
	}
	return flags.has("webgpu") ? "webgpu" : null;
}

// the game's audio context, once it is known to have one
let context: AudioContext | null = null;

/**
 * The state of the audio context, read without making one: only once the
 * game has loaded a sound, which made it. Asked for before, the engine
 * would create one in a game that has none.
 * @returns `"suspended"`, `"running"`..., or `null` where there is no
 * context to read
 */
export function audioState(): string | null {
	if (context === null) {
		if (
			audio.getBackend() !== "webaudio" ||
			!loader.getAssetList().some((asset) => asset.type === "audio")
		) {
			return null;
		}
		context = audio.getAudioContext();
	}
	return context?.state ?? null;
}
