import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { findPlugin, guideOf, PLUGINS } from "./plugins.js";
import { canAsk, text } from "./prompt.js";
import {
	bold,
	cyan,
	dim,
	mark,
	spinner,
	write,
	writeError,
	yellow,
} from "./term.js";
import {
	addArgs,
	createCommand,
	packageManager,
	readJson,
	run,
	tail,
} from "./tools.js";
import { entryFile, wire } from "./wire.js";

/** @import { PluginEntry } from "./plugins.js" */

/**
 * The plugins, one a line.
 * @returns {string}
 */
function list() {
	const width = Math.max(...PLUGINS.map((entry) => entry.id.length));
	return PLUGINS.map(
		(entry, i) =>
			`  ${dim(String(i + 1).padStart(2))}  ${bold(entry.id.padEnd(width))}  ${entry.about}`,
	).join("\n");
}

/**
 * The plugins asked for, by their ids, package names or numbers in the list.
 * @param {string[]} words - what was typed
 * @returns {{ entries: PluginEntry[], unknown: string[] }}
 */
function pick(words) {
	const entries = [];
	const unknown = [];
	for (const word of words.flatMap((w) => w.split(/[\s,]+/)).filter(Boolean)) {
		const number = Number(word);
		const entry = Number.isInteger(number)
			? PLUGINS[number - 1]
			: findPlugin(word);
		if (entry === undefined) {
			unknown.push(word);
		} else if (!entries.includes(entry)) {
			entries.push(entry);
		}
	}
	return { entries, unknown };
}

/**
 * `create-melonjs add [plugin...]`: install plugins at their latest version
 * in the game of the current folder, and register them where that can be
 * done safely; print what to write for the others.
 * @param {object} options - the command line
 * @param {string[]} options.plugins - the plugins asked for
 * @param {boolean} options.list - list them, and nothing else
 * @param {boolean} options.install - install them (false: only register them)
 * @param {string} [options.dir] - the game's folder, the current one by default
 * @returns {Promise<number>} the exit code
 */
export async function add(options) {
	const dir = options.dir ?? process.cwd();
	const pm = packageManager(dir);
	if (options.list) {
		write(`\n${list()}\n\n  ${cyan(createCommand(pm, "add <plugin...>"))}\n\n`);
		return 0;
	}

	// a melonJS game here
	const pkgFile = join(dir, "package.json");
	if (!existsSync(pkgFile)) {
		writeError(
			`  ${mark.fail()} No package.json here: run it in your game's folder.\n`,
		);
		return 1;
	}
	const pkg = readJson(pkgFile);
	const deps = { ...pkg.dependencies, ...pkg.devDependencies };
	if (!("melonjs" in deps)) {
		writeError(
			`  ${mark.fail()} This project does not use melonjs: run it in your game's folder.\n`,
		);
		return 1;
	}

	// which plugins
	let words = options.plugins;
	if (words.length === 0) {
		if (!canAsk()) {
			writeError(
				`\n${list()}\n\n  ${mark.fail()} Name the plugins to add: ${createCommand(pm, "add <plugin...>")}\n\n`,
			);
			return 1;
		}
		write(`\n${list()}\n\n`);
		words = [
			await text("Plugins to add, by name or number:", {
				initial: "inspector",
				validate: (answer) => {
					const { entries, unknown } = pick([answer]);
					if (unknown.length > 0) {
						return `Unknown: ${unknown.join(", ")}`;
					}
					return entries.length === 0 ? "Name at least one" : null;
				},
			}),
		];
	}
	const { entries, unknown } = pick(words);
	if (unknown.length > 0) {
		writeError(
			`  ${mark.fail()} Unknown plugin: ${unknown.join(", ")}. The plugins:\n\n${list()}\n\n`,
		);
		return 1;
	}
	write("\n");

	// installed, at their latest version
	if (options.install) {
		for (const dev of [false, true]) {
			const group = entries.filter((entry) => (entry.dev === true) === dev);
			if (group.length === 0) {
				continue;
			}
			const names = group.map((entry) => entry.pkg).join(", ");
			const step = spinner(`Installing ${names}`);
			const { code, output } = await run(
				pm,
				addArgs(
					pm,
					group.map((entry) => `${entry.pkg}@latest`),
					dev,
				),
				dir,
			);
			if (code !== 0) {
				step.fail(`${pm} could not install ${names}`);
				write(`${dim(tail(output))}\n`);
				return 1;
			}
			const versions = group.map((entry) => {
				const file = join(dir, "node_modules", entry.pkg, "package.json");
				return existsSync(file)
					? `${entry.pkg} ${String(readJson(file).version)}`
					: entry.pkg;
			});
			step.succeed(`Installed ${versions.join(", ")}`);
		}
	}

	// registered
	const entry = entryFile(dir);
	const vite = "vite" in deps;
	for (const plugin of entries) {
		const manual = (reason) => {
			write(`  ${mark.skip()} ${bold(plugin.id)}: ${yellow(reason)}\n`);
		};
		if (plugin.register !== undefined) {
			if (entry === null) {
				manual(
					"no entry file found (index.html's module script): register it as its guide says",
				);
			} else {
				const file = join(dir, entry);
				const result = wire(readFileSync(file, "utf8"), plugin, { vite });
				if ("source" in result) {
					writeFileSync(file, result.source);
					write(`  ${mark.ok()} ${bold(plugin.id)}: registered in ${entry}\n`);
				} else if ("already" in result) {
					write(`  ${mark.ok()} ${bold(plugin.id)}: already in ${entry}\n`);
				} else {
					manual(
						`not registered, ${result.reason}: register it as its guide says`,
					);
				}
			}
		}
		if (plugin.usage !== undefined) {
			const intro = plugin.register === undefined ? "To use it" : "Then";
			write(
				`${plugin.register === undefined ? "" : "\n"}  ${bold(plugin.id)}: ${intro}, as in its guide:\n\n${plugin.usage
					.split("\n")
					.map((line) => (line === "" ? "" : `    ${dim(line)}`))
					.join("\n")}\n\n`,
			);
		}
		write(`  ${dim(`guide: ${guideOf(plugin)}`)}\n\n`);
	}
	return 0;
}
