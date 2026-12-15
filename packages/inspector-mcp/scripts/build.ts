import esbuild, { type BuildOptions } from "esbuild";
import packageJson from "../package.json" with { type: "json" };

const banner = [
	"/*!",
	` * ${packageJson.description} - ${packageJson.version}`,
	" * http://www.melonjs.org",
	` * ${packageJson.name} is licensed under the MIT License.`,
	" * http://www.opensource.org/licenses/mit-license",
	` * @copyright (C) 2011 - ${String(new Date().getFullYear())} ${packageJson.author}`,
	" */",
].join("\n");

// a Node program: its dependencies stay packages, installed beside it
const buildOptions = {
	entryPoints: ["src/index.ts", "src/cli.ts"],
	platform: "node",
	target: "node20",
	format: "esm",
	outdir: "build",
	sourcemap: true,
	bundle: true,
	packages: "external",
	banner: { js: banner },
} satisfies BuildOptions;

await esbuild.build(buildOptions);
