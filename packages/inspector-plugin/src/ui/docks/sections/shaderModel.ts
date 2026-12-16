import type { Renderable } from "melonjs";
import {
	type EffectInfo,
	effectsOf,
	type ShaderLanguage,
} from "../../../properties/shaders.ts";
import { Store } from "../../../util/store.ts";

/** the languages a source may be in, as they are listed */
export const SHADER_LANGUAGES: [ShaderLanguage, string][] = [
	["glsl", "GLSL"],
	["wgsl", "WGSL"],
];

/**
 * The source without the indentation of the code it was written in.
 * @param source - the source, as the effect holds it
 */
export function tidyShader(source: string): string {
	const lines = source.replace(/\t/g, "  ").split("\n");
	while (lines.length > 0 && lines[0].trim() === "") {
		lines.shift();
	}
	while (lines.length > 0 && lines[lines.length - 1].trim() === "") {
		lines.pop();
	}
	const indent = Math.min(
		...lines
			.filter((line) => line.trim() !== "")
			.map((line) => line.length - line.trimStart().length),
	);
	return lines
		.map((line) => (Number.isFinite(indent) ? line.slice(indent) : line))
		.join("\n");
}

/**
 * What the Shader source section shows: the selection's shader effects,
 * and which of their sources are opened to be read. It reads and keeps; a
 * component draws it.
 */
export class ShaderModel extends Store {
	private target: Renderable | null = null;
	private shown: EffectInfo[] = [];
	/** the sources shown open, by effect and language */
	private readonly open = new Set<string>();
	private drawn = "";

	/** the selection's effects, as they were last read */
	get effects(): readonly EffectInfo[] {
		return this.shown;
	}

	/**
	 * Whether a source is opened.
	 * @param key - the effect's place and the language
	 */
	isOpen(key: string): boolean {
		return this.open.has(key);
	}

	/**
	 * Open a source that is closed, close one that is open.
	 * @param key - the effect's place and the language
	 */
	toggle(key: string): void {
		if (this.open.has(key)) {
			this.open.delete(key);
		} else {
			this.open.add(key);
		}
		this.refresh();
	}

	/**
	 * Take the selection.
	 * @param target - the selection, or `null`
	 * @returns whether it has a shader's source to show
	 */
	show(target: Renderable | null): boolean {
		if (target !== this.target) {
			this.target = target;
			this.open.clear();
		}
		this.shown = target === null ? [] : effectsOf(target);
		return this.shown.some((effect) => Object.keys(effect.sources).length > 0);
	}

	/** tell of the effects, if they or what is open changed */
	refresh(): void {
		const signature = this.shown
			.map(
				(effect) =>
					// by its length too: another effect of the same class in its place
					`${effect.name}:${Object.entries(effect.sources)
						.map(([language, source]) => `${language} ${String(source.length)}`)
						.join(",")}:${String(effect.running)}`,
			)
			.concat(Array.from(this.open))
			.join("\n");
		if (signature !== this.drawn) {
			this.drawn = signature;
			this.changed();
		}
	}

	/** forget the selection */
	destroy(): void {
		this.target = null;
		this.shown = [];
		this.forgetListeners();
	}
}
