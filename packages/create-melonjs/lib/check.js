import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { apiIndex, deprecatedUses, findMelon } from "./api.js";

/**
 * @typedef {object} Finding
 * @property {string} rule - what it is
 * @property {string} file - where, from the game's folder
 * @property {number} line - on which line, from 1
 * @property {string} message - what is wrong, and what to do
 * @property {string} skill - the guide that explains it
 * @property {boolean} certain - false where it may be something else
 */

/** folders that are not the game's own code */
const SKIP = new Set([
	"node_modules",
	"dist",
	"dist-electron",
	"build",
	"release",
	".git",
]);

/**
 * The game's source files.
 * @param {string} dir - where to look
 * @returns {string[]}
 */
function sources(dir) {
	return readdirSync(dir).flatMap((name) => {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			return SKIP.has(name) || name.startsWith(".") ? [] : sources(full);
		}
		return /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name) && !name.endsWith(".d.ts")
			? [full]
			: [];
	});
}

/** the renderables a game cannot build before the renderer exists */
const NEEDS_RENDERER =
	/\bnew\s+(?:me\.)?(Sprite|Text|BitmapText|NineSliceSprite|ImageLayer|ParticleEmitter|Mesh|GLTFModel|UITextButton)\s*\(/;

/**
 * The rules: each from a skill's symptom table, a mistake that runs without
 * an error and does the wrong thing.
 * @type {{ rule: string, skill: string, find: (text: string, lines: string[]) => { line: number, message: string }[] }[]}
 */
const RULES = [
	{
		rule: "init-not-awaited",
		skill: "melonjs-getting-started",
		find: (text, lines) => {
			const at = lines.findIndex((line) =>
				/\bnew\s+(?:me\.)?Application\s*\(/.test(line),
			);
			if (at < 0 || /await\s+[\w$.]+\.init\(\s*\)/.test(text)) {
				return [];
			}
			return [
				{
					line: at,
					message:
						"`await app.init()` is never called: it builds the renderer, without it nothing is drawn, and `new Sprite()` or `new Text()` throw reading `renderer`",
				},
			];
		},
	},
	{
		rule: "built-before-init",
		skill: "melonjs-getting-started",
		find: (_, lines) => {
			const init = lines.findIndex((line) =>
				/^await\s+[\w$.]+\.init\(\s*\)/.test(line),
			);
			const found = [];
			for (let i = 0; i < init; i++) {
				const m = /^\S.*/.test(lines[i]) ? NEEDS_RENDERER.exec(lines[i]) : null;
				if (m !== null) {
					found.push({
						line: i,
						message: `a ${m[1]} built before \`await app.init()\`: it needs the renderer, which init() builds`,
					});
				}
			}
			return found;
		},
	},
	{
		rule: "absolute-asset-path",
		skill: "melonjs-deployment",
		find: (_, lines) =>
			lines.flatMap((line, i) =>
				/\bsrc\s*:\s*["']\/(?!\/)/.test(line)
					? [
							{
								line: i,
								message:
									"an asset path from the server's root: the game cannot find it once served from a folder (itch.io, GitHub Pages) or by Electron. Write it relative: `data/...`",
							},
						]
					: [],
			),
	},
	{
		rule: "audio-src-file",
		skill: "melonjs-audio",
		find: (text) => {
			const found = [];
			for (const m of text.matchAll(/\{[^{}]*\}/g)) {
				if (
					/\btype\s*:\s*["']audio["']/.test(m[0]) &&
					/\bsrc\s*:\s*["'][^"']+\.(mp3|ogg|wav|m4a|aac|webm|flac|opus)["']/.test(
						m[0],
					)
				) {
					found.push({
						line:
							text
								.slice(0, (m.index ?? 0) + m[0].search(/\bsrc\s*:/))
								.split("\n").length - 1,
						message:
							"an audio asset's `src` is its folder, not a file: the loader adds the asset's name and each format given to `audio.init()`",
					});
				}
			}
			return found;
		},
	},
	{
		rule: "audio-init-after-preload",
		skill: "melonjs-audio",
		find: (_, lines) => {
			const init = lines.findIndex((line) => /\baudio\.init\(/.test(line));
			const preload = lines.findIndex((line) =>
				/\bloader\.preload\(/.test(line),
			);
			return init > preload && preload >= 0
				? [
						{
							line: init,
							message:
								"`audio.init()` after `loader.preload()`: it must come first, to say which formats the sounds are loaded in",
						},
					]
				: [];
		},
	},
	{
		rule: "z-property",
		skill: "melonjs-renderables",
		find: (_, lines) =>
			lines.flatMap((line, i) =>
				/\bthis\.z\s*=(?!=)/.test(line)
					? [
							{
								line: i,
								message:
									"a renderable has no `z`: the draw order is given when it is added, `addChild(child, z)`",
							},
						]
					: [],
			),
	},
	{
		rule: "pointer-kinematic",
		skill: "melonjs-input",
		find: (text, lines) => {
			if (
				/isKinematic\s*=\s*false|\bbodyDef\b|new\s+(?:me\.)?Body\s*\(/.test(
					text,
				)
			) {
				return [];
			}
			return lines.flatMap((line, i) =>
				/registerPointerEvent\([^)]*\bthis\b/.test(line)
					? [
							{
								line: i,
								message:
									"`isKinematic` is true by default, which leaves this object out of pointer events: set `this.isKinematic = false` (a body sets it)",
							},
						]
					: [],
			);
		},
	},
];

/**
 * Check a game's code for the mistakes melonJS does not report: those of
 * the skills' symptom tables, and the use of anything the installed melonJS
 * deprecates. A line with `melonjs-check-ignore` on it or on the line above
 * is left out.
 * @param {string} dir - the game's folder
 * @returns {{ findings: Finding[], files: number, version: string | null }}
 */
export function checkGame(dir) {
	const root = existsSync(join(dir, "src")) ? join(dir, "src") : dir;
	const melon = findMelon(dir);
	const uses = melon === null ? [] : deprecatedUses(apiIndex(melon));
	const files = sources(root);
	/** @type {Finding[]} */
	const findings = [];
	for (const file of files) {
		const text = readFileSync(file, "utf8");
		const lines = text.split(/\r?\n/);
		const rel = relative(dir, file);
		const ignored = (i) =>
			/melonjs-check-ignore/.test(lines[i]) ||
			(i > 0 && /melonjs-check-ignore/.test(lines[i - 1]));
		const comment = (i) => /^\s*(\/\/|\*|\/\*)/.test(lines[i]);
		const add = (rule, skill, i, message, certain = true) => {
			if (!ignored(i) && !comment(i)) {
				findings.push({
					rule,
					file: rel,
					line: i + 1,
					message,
					skill,
					certain,
				});
			}
		};
		for (const { rule, skill, find } of RULES) {
			for (const { line, message } of find(text, lines)) {
				add(rule, skill, line, message);
			}
		}
		lines.forEach((line, i) => {
			for (const use of uses) {
				if (use.pattern.test(line)) {
					const what = use.certain
						? `\`${use.name}\` is deprecated`
						: `\`${use.name}\` is deprecated, if this is one`;
					add(
						"deprecated",
						"melonjs-20-migration",
						i,
						`${what}: ${use.note}`,
						use.certain,
					);
				}
			}
		});
	}
	return { findings, files: files.length, version: melon?.version ?? null };
}
