import type { Renderable } from "melonjs";
import { className, formatNumber } from "./format.ts";
import { asNumber, asObject, asText, read } from "./reading.ts";

/**
 * The shader effects on a renderable, or on a camera: read here so that the
 * dock shows them without knowing how an effect keeps its uniforms.
 */

/** a shading language an effect is written in */
export type ShaderLanguage = "glsl" | "wgsl";

/** one effect of a renderable, as the Effects section reads it */
export interface EffectInfo {
	/** the effect's class: `GlowEffect`, or `ShaderEffect` for a custom one */
	name: string;
	/** whether it is applied, and when it is not, why */
	status: string;
	/** whether it is applied */
	active: boolean;
	/** the values it was given, by uniform name */
	uniforms: [name: string, value: unknown][];
	/** the extra pictures it samples, by uniform name */
	textures: [name: string, description: string][];
	/** its source in each language it is written in */
	sources: Partial<Record<ShaderLanguage, string>>;
	/** the language the renderer runs, or `null` for one that runs no shader */
	running: ShaderLanguage | null;
}

/** uniforms the renderer sets itself on every effect */
const ENGINE_UNIFORMS = new Set(["uProjectionMatrix", "uSampler"]);

// a uniform's value on one line: a number, or the numbers of a vector
function uniformValue(value: unknown): unknown {
	if (ArrayBuffer.isView(value) || Array.isArray(value)) {
		const numbers = Array.from(value as ArrayLike<number>);
		const shown = numbers
			.slice(0, 16)
			.map((n) =>
				typeof n === "number" ? formatNumber(Math.round(n * 1000) / 1000) : "?",
			);
		return numbers.length > 16
			? `${shown.join(", ")}… (${String(numbers.length)} values)`
			: shown.join(", ");
	}
	return value;
}

function languageOf(effect: object): ShaderLanguage | null {
	const language = read(asObject(read(effect, "_renderer")), "shaderLanguage");
	return language === "glsl" || language === "wgsl" ? language : null;
}

function sourcesOf(effect: object): EffectInfo["sources"] {
	const body = read(effect, "_fragmentBody");
	if (typeof body === "string") {
		return { glsl: body };
	}
	const sources: EffectInfo["sources"] = {};
	const glsl = asText(read(asObject(body), "glsl"));
	const wgsl = asText(read(asObject(body), "wgsl"));
	if (glsl !== undefined) {
		sources.glsl = glsl;
	}
	if (wgsl !== undefined) {
		sources.wgsl = wgsl;
	}
	return sources;
}

function describe(effect: object): EffectInfo {
	const running = languageOf(effect);
	const sources = sourcesOf(effect);
	const enabled = read(effect, "enabled") === true;
	let status: string;
	if (read(effect, "destroyed") === true) {
		status = "destroyed";
	} else if (running === null) {
		status = "off: this renderer runs no shader (Canvas)";
	} else if (
		Object.keys(sources).length > 0 &&
		sources[running] === undefined
	) {
		status = `off: it has no ${running.toUpperCase()} source`;
	} else {
		status = enabled ? "on" : "off";
	}
	if (read(effect, "shared") === true) {
		status += " · shared";
	}

	const uniforms: EffectInfo["uniforms"] = [];
	const values = read(effect, "_uniformValues");
	if (values instanceof Map) {
		for (const [name, value] of values as Map<unknown, unknown>) {
			// the engine's own, set for every effect: nothing the game gave
			if (
				typeof name === "string" &&
				!name.startsWith("ME_") &&
				!ENGINE_UNIFORMS.has(name)
			) {
				uniforms.push([name, uniformValue(value)]);
			}
		}
	}
	const textures: EffectInfo["textures"] = [];
	const extra = read(effect, "_extraTextures");
	if (extra instanceof Map) {
		for (const [name, entry] of extra as Map<unknown, unknown>) {
			const image = asObject(read(asObject(entry), "image"));
			const width = asNumber(read(image, "width"));
			const height = asNumber(read(image, "height"));
			const repeat = asText(read(asObject(entry), "repeat"));
			const size =
				width === undefined || height === undefined
					? "texture"
					: `texture ${String(width)} × ${String(height)}`;
			textures.push([
				String(name),
				repeat === undefined || repeat === "no-repeat"
					? size
					: `${size}, ${repeat}`,
			]);
		}
	}
	return {
		name: className(effect),
		status,
		active: enabled && status.startsWith("on"),
		uniforms,
		textures,
		sources,
		running,
	};
}

/**
 * The shader effects on a renderable or a camera, in the order they are
 * applied.
 * @param target - the renderable, or the camera
 * @returns its effects, or an empty list when it has none
 */
export function effectsOf(target: Renderable): EffectInfo[] {
	const effects: unknown = (target as { postEffects?: unknown }).postEffects;
	if (!Array.isArray(effects)) {
		return [];
	}
	const list: EffectInfo[] = [];
	for (const effect of effects) {
		if (typeof effect === "object" && effect !== null) {
			try {
				list.push(describe(effect as object));
			} catch {
				// an effect of another kind, which says nothing of itself
			}
		}
	}
	return list;
}
