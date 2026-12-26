/**
 * Type-check the PUBLISHED declarations of a plugin or an adapter, the way a
 * game that installs it reads them. Run from the package's own folder, as the
 * tail of its `types` script.
 *
 * `pnpm lint` checks the source, and a game most often compiles with
 * `skipLibCheck`, which hides what is wrong inside a declaration: a type it
 * cannot find is `any`, so what it describes is not checked, and nobody is
 * told. That is what a JSDoc type with no `@import` becomes, and a type taken
 * from a library that installing the package does not install.
 *
 * Libraries named after the command are ones the user of an entry point brings,
 * and are let through: the inspector's `./mcp` gives an MCP server to connect,
 * which takes the MCP library to do.
 *
 * The engine has a check of its own, which also looks for internals that leak:
 * `packages/melonjs/scripts/check-declarations.ts`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve, sep } from "node:path";

interface Manifest {
	name: string;
	types: string;
	exports?: Record<string, string | { types?: string }>;
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
}

const root = process.cwd();
const buildDir = resolve(root, "build");
const manifest = JSON.parse(
	readFileSync(join(root, "package.json"), "utf8"),
) as Manifest;
const problems: string[] = [];

/** what a game imports: the package, and each of its other entry points */
const entries = new Set([resolve(root, manifest.types)]);
for (const entry of Object.values(manifest.exports ?? {})) {
	if (typeof entry === "object" && entry.types !== undefined) {
		entries.add(resolve(root, entry.types));
	}
}

// through `node`, not `npx`, which Node cannot start on Windows
const tsc = spawnSync(
	process.execPath,
	[
		createRequire(import.meta.url).resolve("typescript/lib/tsc.js"),
		"--noEmit",
		// and say which files it read
		"--listFiles",
		"--strict",
		"--pretty",
		"false",
		"--target",
		"es2022",
		"--module",
		"esnext",
		"--moduleResolution",
		"bundler",
		"--lib",
		"es2022,dom",
		"--ignoreConfig",
		...entries,
	],
	{ cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
);
if (tsc.error !== undefined || tsc.status === null) {
	problems.push(`the type-check could not be run: ${String(tsc.error)}`);
}
/** the package's own declarations, those its entry points lead to */
const reached: string[] = [];
for (const line of (tsc.stdout ?? "").split(/\r?\n/)) {
	if (line.endsWith(".d.ts") && resolve(line).startsWith(buildDir + sep)) {
		reached.push(resolve(line));
	}
	const file = /^(.+?)\(\d+,\d+\): error /.exec(line)?.[1];
	// an error inside a library is its own; one with no file is about the run
	if (
		file === undefined
			? /^error /.test(line)
			: resolve(root, file).startsWith(buildDir + sep)
	) {
		problems.push(line);
	}
}

// A library that is only a devDependency resolves here, and not in a game. So
// do the types of one that has none of its own, from its `@types` package.
const installed = new Set([
	...Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies }),
	...process.argv.slice(2),
]);
for (const path of reached) {
	const code = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
	for (const [, specifier] of code.matchAll(
		/(?:from|import|import\(|reference types=)\s*["']([^."'][^"']*)["']/g,
	)) {
		const parts = specifier.split("/");
		const name = parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
		const types = `@types/${name.replace(/^@/, "").replace("/", "__")}`;
		const missing = !installed.has(name)
			? name
			: existsSync(join(root, "node_modules", types)) && !installed.has(types)
				? types
				: undefined;
		if (missing !== undefined) {
			problems.push(
				`${relative(root, path)} takes a type from "${specifier}", and ` +
					`installing the package does not install "${missing}"`,
			);
		}
	}
}

if (reached.length < entries.size) {
	problems.push("the type-check did not read the package's declarations");
}

if (problems.length > 0) {
	console.error(
		`\nthe published types of ${manifest.name} have problems:\n\n  ${problems.join("\n  ")}\n`,
	);
	process.exit(1);
}
console.log(`check-plugin-types: ${manifest.name} compiles in a game`);
