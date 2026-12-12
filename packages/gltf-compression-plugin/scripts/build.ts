import esbuild, { type BuildOptions } from "esbuild";
import packageJson from "../package.json" with { type: "json" };
import { esbuildWasm } from "./wasm.ts";

const banner = [
	"/*!",
	` * ${packageJson.description} - ${packageJson.version}`,
	" * http://www.melonjs.org",
	` * ${packageJson.name} is licensed under the MIT License.`,
	" * http://www.opensource.org/licenses/mit-license",
	` * @copyright (C) 2011 - ${new Date().getFullYear()} ${packageJson.author}`,
	" * Bundles meshoptimizer (MIT), Draco (Apache-2.0) and Basis Universal",
	" * (Apache-2.0): see THIRD_PARTY_NOTICES.md",
	" */",
].join("\n");

const buildOptions = {
	entryPoints: ["src/index.ts"],
	// the Emscripten glue reads files with these under Node only
	external: ["melonjs", "fs", "node:fs", "path", "node:path"],
	target: "es2022",
	// each decoder in a chunk of its own, downloaded when a model needs it
	splitting: true,
	format: "esm",
	outdir: "build",
	sourcemap: true,
	bundle: true,
	plugins: [esbuildWasm],
	banner: {
		js: banner,
	},
	logOverride: {
		// the glue tests `typeof module` and `typeof exports` before using them
		"commonjs-variable-in-esm": "silent",
	},
} satisfies BuildOptions;

await esbuild.build(buildOptions);
