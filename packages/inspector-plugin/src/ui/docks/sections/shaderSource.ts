import type { Renderable } from "melonjs";
import {
	type EffectInfo,
	effectsOf,
	type ShaderLanguage,
} from "../../../properties/shaders.ts";
import { el } from "../../widgets/dom.ts";
import { twisty } from "../../widgets/sectionTitle.ts";
import type { DockWidget } from "./dockWidget.ts";
import { highlightShader } from "./shaderHighlight.ts";

const LANGUAGES: [ShaderLanguage, string][] = [
	["glsl", "GLSL"],
	["wgsl", "WGSL"],
];

// the source without the indentation of the code it was written in
function tidy(source: string): string {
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
 * The source of the selection's shader effects, in the Inspector dock: one
 * line an effect and a language, opened to read the code. What the effect is
 * given to the renderer, as its author wrote it.
 */
export class ShaderSource implements DockWidget {
	readonly title = "Shader source";
	readonly after = "Effects";
	readonly element: HTMLElement;
	private target: Renderable | null = null;
	private effects: EffectInfo[] = [];
	/** the sources shown open, by effect and language */
	private readonly open = new Set<string>();
	private drawn = "";

	constructor() {
		this.element = el("div", "mji-shader");
		this.element.addEventListener("click", (event) => {
			const head =
				event.target instanceof Element
					? event.target.closest<HTMLElement>(".mji-shader-head")
					: null;
			const key = head?.dataset.source;
			if (key === undefined) {
				return;
			}
			if (this.open.has(key)) {
				this.open.delete(key);
			} else {
				this.open.add(key);
			}
			this.drawn = "";
			this.refresh();
		});
	}

	show(target: Renderable | null): boolean {
		if (target !== this.target) {
			this.target = target;
			this.open.clear();
			this.drawn = "";
		}
		this.effects = target === null ? [] : effectsOf(target);
		return this.effects.some(
			(effect) => Object.keys(effect.sources).length > 0,
		);
	}

	refresh(): void {
		const signature = this.effects
			.map(
				(effect) =>
					// by its length too: another effect of the same class in its place
					`${effect.name}:${Object.entries(effect.sources)
						.map(([language, source]) => `${language} ${String(source.length)}`)
						.join(",")}:${String(effect.running)}`,
			)
			.concat(Array.from(this.open))
			.join("\n");
		if (signature === this.drawn) {
			return;
		}
		this.drawn = signature;
		const nodes: HTMLElement[] = [];
		this.effects.forEach((effect, index) => {
			for (const [language, label] of LANGUAGES) {
				const source = effect.sources[language];
				if (source === undefined) {
					continue;
				}
				const text = tidy(source);
				const key = `${String(index)}:${language}`;
				const opened = this.open.has(key);
				const head = el("button", "mji-shader-head");
				head.type = "button";
				head.dataset.source = key;
				head.setAttribute("aria-expanded", String(opened));
				const running = effect.running === language;
				head.append(
					el("span", "mji-twisty", twisty(opened)),
					el("span", "mji-shader-name", effect.name),
					el("span", "mji-shader-language", label),
					el(
						"span",
						"mji-shader-lines",
						`${String(text.split("\n").length)} lines${running ? "" : " · not the one running"}`,
					),
				);
				head.title = running
					? `The ${label} source of ${effect.name}, which this renderer runs`
					: `The ${label} source of ${effect.name}: this renderer runs ${effect.running === null ? "no shader" : effect.running.toUpperCase()}`;
				nodes.push(head);
				if (opened) {
					const code = el("pre", "mji-shader-code");
					code.append(...highlightShader(text, language));
					nodes.push(code);
				}
			}
		});
		this.element.replaceChildren(...nodes);
	}

	destroy(): void {
		this.target = null;
		this.effects = [];
		this.element.remove();
	}
}
