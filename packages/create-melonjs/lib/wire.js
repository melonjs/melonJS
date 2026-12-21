import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** @import { PluginEntry } from "./plugins.js" */

/**
 * Where a game starts: the module index.html loads, else a usual name.
 * @param {string} dir - the project's folder
 * @returns {string | null} its path from the folder, null when none is found
 */
export function entryFile(dir) {
	const html = join(dir, "index.html");
	if (existsSync(html)) {
		const script = /<script[^>]*type="module"[^>]*src="\/?([^"]+)"/.exec(
			readFileSync(html, "utf8"),
		);
		if (script !== null && existsSync(join(dir, script[1]))) {
			return script[1];
		}
	}
	const usual = ["src/index.ts", "src/main.ts", "src/index.js", "src/main.js"];
	return usual.find((file) => existsSync(join(dir, file))) ?? null;
}

/**
 * The lines that register a plugin.
 * @param {PluginEntry} entry - the plugin
 * @param {string} app - the name of the game's Application
 * @param {string} indent - one level of indentation
 * @returns {{ imports: string | null, block: string[] }} the import to add at
 * the top (none for a development-only plugin, imported where it is
 * registered), and the lines that register it
 */
function registration(entry, app, indent) {
	const { className, name, withApp, devOnly } =
		/** @type {import("./plugins.js").Registration} */ (entry.register);
	const args = [className];
	if (name !== undefined) {
		args.push(`"${name}"`);
	}
	if (withApp === true) {
		args.push(app);
	}
	const call = `plugin.register(${args.join(", ")});`;
	if (devOnly === true) {
		return {
			imports: null,
			block: [
				`// ${entry.about}, in development only`,
				"if (import.meta.env.DEV) {",
				`${indent}const { ${className} } = await import("${entry.pkg}");`,
				`${indent}${call}`,
				"}",
			],
		};
	}
	return {
		imports: `import { ${className} } from "${entry.pkg}";`,
		block: [`// ${entry.about}`, call],
	};
}

/**
 * Register a plugin in a game's entry file: after `await app.init()`, before
 * the assets are loaded (a plugin that reads assets must be there first).
 * Nothing is guessed: where the file does not read as expected, it is left
 * as it was and the reason is returned.
 * @param {string} source - the entry file's text
 * @param {PluginEntry} entry - the plugin
 * @param {{ vite: boolean }} project - what the project is built with
 * @returns {{ source: string } | { already: true } | { reason: string }}
 */
export function wire(source, entry, project) {
	if (source.includes(`"${entry.pkg}"`) || source.includes(`'${entry.pkg}'`)) {
		return { already: true };
	}
	if (entry.register?.devOnly === true && !project.vite) {
		return {
			reason:
				"it is loaded in development only through Vite's import.meta.env.DEV",
		};
	}
	const eol = source.includes("\r\n") ? "\r\n" : "\n";
	const lines = source.split(/\r?\n/);

	// the game's Application, once initialised
	const initAt = lines.findIndex((line) =>
		/^\s*await\s+[\w$.]+\.init\(\s*\)\s*;?\s*$/.test(line),
	);
	if (initAt < 0) {
		return { reason: "no `await app.init();` line" };
	}
	const app = /await\s+([\w$.]+)\.init/.exec(lines[initAt])?.[1] ?? "app";
	const at = /^\s*/.exec(lines[initAt])?.[0] ?? "";

	// `plugin`, from the melonjs import
	const melon = /import\s*\{([^}]*)\}\s*from\s*["']melonjs["']\s*;?/.exec(
		source,
	);
	if (melon === null) {
		return { reason: 'no `import { ... } from "melonjs"`' };
	}
	const unit =
		/^( +|\t)/m.exec(source.slice(melon.index + melon[0].length))?.[1] ?? "\t";
	const { imports, block } = registration(entry, app, unit);

	// before the assets load, with the comment above that call; else after init
	let insertAt = initAt + 1;
	const preloadAt = lines.findIndex(
		(line, i) => i > initAt && /\bloader\.preload\(/.test(line),
	);
	if (preloadAt > 0) {
		insertAt = preloadAt;
		while (insertAt - 1 > initAt && /^\s*\/\//.test(lines[insertAt - 1])) {
			insertAt--;
		}
		lines.splice(insertAt, 0, ...block.map((line) => at + line), "");
	} else {
		lines.splice(insertAt, 0, "", ...block.map((line) => at + line));
	}
	let result = lines.join(eol);

	// the imports: `plugin` from melonjs, and the plugin's class
	const names = melon[1]
		.split(",")
		.map((name) => name.trim())
		.filter(Boolean);
	if (!names.includes("plugin")) {
		const multiline = melon[1].includes("\n");
		const list = multiline
			? `${melon[1].replace(/,?\s*$/, "")},${eol}${unit}plugin,${eol}`
			: ` ${[...names, "plugin"].join(", ")} `;
		result = result.replace(melon[0], melon[0].replace(melon[1], list));
	}
	if (imports !== null) {
		// the last `import ... from "..."` at the top level, one statement each
		const all = [
			...result.matchAll(/^import\s[^;]*?\sfrom\s*["'][^"']+["'];?[ \t]*$/gm),
		];
		const last = all.at(-1);
		const end = last === undefined ? 0 : (last.index ?? 0) + last[0].length;
		result = `${result.slice(0, end)}${end > 0 ? eol : ""}${imports}${end > 0 ? "" : eol}${result.slice(end)}`;
	}
	return { source: result };
}
