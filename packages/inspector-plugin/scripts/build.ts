import { rm } from "node:fs/promises";
import esbuild, { type BuildOptions } from "esbuild";
import packageJson from "../package.json" with { type: "json" };

const banner = [
	"/*!",
	` * ${packageJson.description} - ${packageJson.version}`,
	" * http://www.melonjs.org",
	` * ${packageJson.name} is licensed under the MIT License.`,
	" * http://www.opensource.org/licenses/mit-license",
	` * @copyright (C) 2011 - ${new Date().getFullYear()} ${packageJson.author}`,
	" */",
].join("\n");

const buildOptions = {
	entryPoints: ["src/index.ts"],
	// React is inside the plugin: a game installs nothing for it, and a
	// React of the page's own is left alone
	external: ["melonjs"],
	jsx: "automatic",
	define: { "process.env.NODE_ENV": '"production"' },
	format: "esm",
	outdir: "build",
	// What a game loads to look at itself, not to be read: minified, and
	// with no source map, which would be twice its size again. Classes and
	// functions keep their names: the engine registers a plugin under its
	// class's name when given none (`plugin.register(InspectorPlugin)`).
	minify: true,
	keepNames: true,
	sourcemap: false,
	bundle: true,
	banner: {
		js: banner,
	},
} satisfies BuildOptions;

// The MCP server: a Node program, with what it is made of inside it, so that
// a game installing the plugin installs none of that. The browser it drives
// stays a package of its own.
const serverOptions = {
	entryPoints: ["src/mcp/index.ts", "src/mcp/cli.ts"],
	platform: "node",
	target: "node20",
	format: "esm",
	outdir: "build/mcp",
	sourcemap: true,
	bundle: true,
	external: ["playwright-core"],
	banner: {
		// what a bundled CommonJS dependency expects to find
		js: `${banner}\nimport { createRequire as __createRequire } from "node:module";\nconst require = __createRequire(import.meta.url);`,
	},
} satisfies BuildOptions;

if (process.argv[2] === "watch") {
	const ctx = await esbuild.context(buildOptions);
	await ctx.watch({});
} else {
	// the map of a build of before, which had one
	await rm("build/index.js.map", { force: true });
	await esbuild.build(buildOptions);
	await esbuild.build(serverOptions);
}
