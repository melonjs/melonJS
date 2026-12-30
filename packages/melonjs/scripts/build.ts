import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "vite";
import packageJson from "../package.json" with { type: "json" };
import { stripShaderComments } from "./strip-shader-comments.ts";

const banner = [
	"/*!",
	` * ${packageJson.description} - ${packageJson.version}`,
	" * http://www.melonjs.org",
	` * ${packageJson.name} is licensed under the MIT License.`,
	" * http://www.opensource.org/licenses/mit-license",
	` * @copyright (C) 2011 - ${new Date().getFullYear()} ${packageJson.author}`,
	" */",
].join("\n");

// Shaders are bundled as text, which no minifier reads: their comments are
// taken out here, or they are shipped to every game
const shaders: Plugin = {
	name: "strip-shader-comments",
	enforce: "pre",
	async load(id) {
		if (!/\.(vert|frag|wgsl)$/.test(id)) {
			return null;
		}
		const source = stripShaderComments(await readFile(id, "utf8"));
		return {
			code: `export default ${JSON.stringify(source)};`,
			map: null,
			moduleType: "js",
		};
	},
};

// One output file per source module: a single pre-bundled file keeps every
// module-level statement of the engine in any game that imports one class
await build({
	configFile: false,
	root: fileURLToPath(new URL("..", import.meta.url)),
	publicDir: false,
	logLevel: "warn",
	define: { __VERSION__: JSON.stringify(packageJson.version) },
	plugins: [shaders],
	build: {
		outDir: "build",
		emptyOutDir: false,
		target: "es2022",
		minify: false,
		sourcemap: true,
		watch: process.argv[2] === "watch" ? {} : null,
		lib: {
			entry: "src/index.ts",
			formats: ["es"],
		},
		rolldownOptions: {
			output: {
				preserveModules: true,
				preserveModulesRoot: "src",
				entryFileNames: "[name].js",
				banner: (chunk) => {
					return chunk.name === "index" ? banner : "";
				},
			},
		},
	},
});
