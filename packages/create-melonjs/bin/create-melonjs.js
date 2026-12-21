#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { add } from "../lib/add.js";
import { create } from "../lib/create.js";
import { logo } from "../lib/logo.js";
import { serve } from "../lib/mcp.js";
import { bold, cyan, dim, mark } from "../lib/term.js";

const { version } = JSON.parse(
	readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

const HELP = `
${bold("Usage")}

  npm create melonjs@latest ${dim("[folder] [-- options]")}
  npm create melonjs@latest add ${dim("[plugin...]")}

${bold("A new game")}, in a new folder: the melonJS template (TypeScript, Vite,
the inspector in development, an optional desktop build with Electron), with
the latest melonJS.

  --2d, --3d         a 2D or a 3D game (asked; 2D with --yes)
  -y, --yes          take every default answer, without asking
  --no-install       do not install the dependencies
  --no-git           do not create a git repository

${bold("add")}: plugins for the game of the current folder, at their latest
version, registered in its entry file where that is safe.

  --list             list the plugins
  --no-install       only register them, they are installed already

${bold("mcp")}: an MCP server for a coding assistant, over stdio: it creates games,
adds plugins, answers from the guides, the examples and the API of the
melonJS a game installed, checks a game for the mistakes melonJS does not
report, and runs it with its inspector, to look inside it and play it.

  --project <folder> the folder its tools work in (default: the current one)
  --allow-edits      let it change values in a running game (the inspector's
                     set_value), to try a fix before writing it

  -h, --help         this help
  -v, --version      the version

${bold("Examples")}

  ${cyan("npm create melonjs@latest my-game")}
  ${cyan("npm create melonjs@latest my-game -- --yes --no-git")}
  ${cyan("npm create melonjs@latest my-3d-game -- --3d")}
  ${cyan("npm create melonjs@latest add inspector")}
  ${cyan("claude mcp add melonjs -- npx -y create-melonjs@latest mcp")}
`;

async function main() {
	let parsed;
	try {
		parsed = parseArgs({
			allowPositionals: true,
			allowNegative: true,
			options: {
				yes: { type: "boolean", short: "y", default: false },
				"2d": { type: "boolean" },
				"3d": { type: "boolean" },
				install: { type: "boolean" },
				git: { type: "boolean" },
				list: { type: "boolean", default: false },
				project: { type: "string" },
				"allow-edits": { type: "boolean", default: false },
				help: { type: "boolean", short: "h", default: false },
				version: { type: "boolean", short: "v", default: false },
			},
		});
	} catch (error) {
		process.stderr.write(
			`  ${mark.fail()} ${error instanceof Error ? error.message : String(error)}\n${HELP}`,
		);
		return 1;
	}
	const { values, positionals } = parsed;
	if (values.version) {
		process.stdout.write(`${version}\n`);
		return 0;
	}
	if (values.help) {
		process.stdout.write(HELP);
		return 0;
	}
	// before anything is printed: stdout carries the protocol alone
	if (positionals[0] === "mcp") {
		return serve({
			dir: resolve(values.project ?? "."),
			version,
			allowEdits: values["allow-edits"],
		});
	}
	if (process.stdout.isTTY) {
		process.stdout.write(`${logo(`create-melonjs ${version}`)}\n`);
	}
	if (positionals[0] === "add") {
		return add({
			plugins: positionals.slice(1),
			list: values.list,
			install: values.install ?? true,
		});
	}
	if (values["2d"] === true && values["3d"] === true) {
		process.stderr.write(`  ${mark.fail()} --2d or --3d, not both\n${HELP}`);
		return 1;
	}
	if (positionals.length > 1) {
		process.stderr.write(
			`  ${mark.fail()} One folder at a time: ${positionals.join(" ")}\n${HELP}`,
		);
		return 1;
	}
	let dimension;
	if (values["3d"] === true || values["2d"] === false) {
		dimension = "3d";
	} else if (values["2d"] === true || values["3d"] === false) {
		dimension = "2d";
	}
	return create({
		folder: positionals[0],
		dimension,
		yes: values.yes,
		install: values.install,
		git: values.git,
	});
}

process.exitCode = await main();
