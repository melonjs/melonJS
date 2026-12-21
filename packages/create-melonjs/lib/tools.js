import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

/** the package managers known, by their lock file */
const LOCK_FILES = [
	["pnpm-lock.yaml", "pnpm"],
	["yarn.lock", "yarn"],
	["bun.lock", "bun"],
	["bun.lockb", "bun"],
	["package-lock.json", "npm"],
];

/**
 * The package manager to use: the one whose lock file is in the folder, else
 * the one that ran this command (`pnpm create melonjs`), else npm.
 * @param {string} [dir] - a project's folder
 * @returns {"npm" | "pnpm" | "yarn" | "bun"}
 */
export function packageManager(dir) {
	if (dir !== undefined) {
		for (const [file, name] of LOCK_FILES) {
			if (existsSync(join(dir, file))) {
				return name;
			}
		}
	}
	const agent = (process.env.npm_config_user_agent ?? "").split("/")[0];
	return agent === "pnpm" || agent === "yarn" || agent === "bun"
		? agent
		: "npm";
}

/**
 * The arguments that add packages to a project.
 * @param {string} pm - the package manager
 * @param {string[]} packages - the packages, with their versions
 * @param {boolean} dev - as development dependencies
 * @returns {string[]}
 */
export function addArgs(pm, packages, dev) {
	if (pm === "npm") {
		return ["install", ...(dev ? ["--save-dev"] : []), ...packages];
	}
	return ["add", ...(dev ? [pm === "bun" ? "--dev" : "-D"] : []), ...packages];
}

/**
 * How a project's script is run, to print it.
 * @param {string} pm - the package manager
 * @param {string} script - the script's name
 * @returns {string}
 */
export function runCommand(pm, script) {
	return pm === "npm" || pm === "bun"
		? `${pm} run ${script}`
		: `${pm} ${script}`;
}

/**
 * How this command is run again, to print it: `npm create melonjs@latest add`.
 * @param {string} pm - the package manager
 * @param {string} args - its arguments
 * @returns {string}
 */
export function createCommand(pm, args) {
	return pm === "npm"
		? `npm create melonjs@latest ${args}`
		: `${pm} create melonjs ${args}`;
}

/**
 * Run a program to its end, without a shell, its output kept rather than
 * shown.
 * @param {string} command - the program
 * @param {string[]} args - its arguments
 * @param {string} cwd - where it runs
 * @returns {Promise<{ code: number, output: string }>} its exit code (-1 when
 * it could not start) and what it printed
 */
export function run(command, args, cwd) {
	return new Promise((resolve) => {
		let output = "";
		// npm, pnpm and yarn are .cmd files on Windows, which only a shell runs
		const child = spawn(command, args, {
			cwd,
			shell: process.platform === "win32",
			stdio: ["ignore", "pipe", "pipe"],
		});
		child.stdout.on("data", (chunk) => {
			output += chunk;
		});
		child.stderr.on("data", (chunk) => {
			output += chunk;
		});
		child.on("error", (error) => {
			resolve({ code: -1, output: error.message });
		});
		child.on("close", (code) => {
			resolve({ code: code ?? -1, output });
		});
	});
}

/**
 * The latest version of a package, from the registry npm uses.
 * @param {string} name - the package
 * @returns {Promise<string>} the version
 * @throws {Error} when the registry does not answer within 8 seconds
 */
export async function latestVersion(name) {
	const registry = (
		process.env.npm_config_registry ?? "https://registry.npmjs.org/"
	).replace(/\/?$/, "/");
	const response = await fetch(
		`${registry}${name.replaceAll("/", "%2f")}/latest`,
		{
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(8000),
		},
	);
	if (!response.ok) {
		throw new Error(
			`${name}: the registry answered ${String(response.status)}`,
		);
	}
	const { version } = await response.json();
	if (typeof version !== "string") {
		throw new Error(`${name}: no version in the registry's answer`);
	}
	return version;
}

/**
 * A JSON file, read.
 * @param {string} file - its path
 * @returns {any}
 */
export function readJson(file) {
	return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * The end of a program's output, to show when it failed.
 * @param {string} output - what it printed
 * @param {number} [lines] - how many lines to keep
 * @returns {string}
 */
export function tail(output, lines = 15) {
	return output
		.trimEnd()
		.split("\n")
		.slice(-lines)
		.map((line) => `    ${line}`)
		.join("\n");
}
