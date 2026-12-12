/**
 * How the decoders' WebAssembly gets into the plugin, shared by the build
 * (esbuild) and the tests (Vite), so that both load the decoders the same way.
 *
 * - `import bytes from "x.wasm?base64"` gives the file as a base64 string,
 *   embedded in the chunk that imports it: the published plugin holds its
 *   WebAssembly, and a game needs no file to host and no bundler setting.
 * - The Emscripten glue each decoder ships (`draco_decoder_gltf_nodejs.js`,
 *   `basis_transcoder.js`) is a script that defines one function, the module
 *   factory: an `export default` of it is added, so it is imported as an ES
 *   module.
 */
import { readFile } from "node:fs/promises";
import type { Plugin as EsbuildPlugin } from "esbuild";
import type { Plugin as VitePlugin } from "vite";

/** the Emscripten glue files, and the factory each defines */
const GLUE: [RegExp, string][] = [
	[/draco_decoder_gltf_nodejs\.js$/, "DracoDecoderModule"],
	[/basis_transcoder\.js$/, "BASIS"],
];

/** any of the glue files */
const ANY_GLUE = new RegExp(
	GLUE.map(([test]) => {
		return test.source;
	}).join("|"),
);

const BASE64 = "?base64";

/**
 * The file a `.wasm?base64` import names.
 * @param id - the import
 * @returns the file, or undefined for any other import
 */
function base64Source(id: string): string | undefined {
	return id.endsWith(`.wasm${BASE64}`)
		? id.slice(0, -BASE64.length)
		: undefined;
}

/**
 * The glue as an ES module, or undefined for any other file.
 * @param path - the file
 * @param code - its source
 * @returns the source with its factory exported
 */
function glueModule(path: string, code: string): string | undefined {
	for (const [test, name] of GLUE) {
		if (test.test(path)) {
			return `${code}\nexport default ${name};\n`;
		}
	}
	return undefined;
}

/**
 * A base64 string module of a file.
 * @param path - the .wasm file
 * @returns an ES module exporting its bytes in base64
 */
async function base64Module(path: string): Promise<string> {
	const bytes = await readFile(path);
	return `export default ${JSON.stringify(bytes.toString("base64"))};\n`;
}

/** The esbuild side, for the published build. */
export const esbuildWasm: EsbuildPlugin = {
	name: "melonjs-wasm",
	setup(build) {
		build.onResolve({ filter: /\.wasm\?base64$/ }, async (args) => {
			const file = base64Source(args.path);
			if (file === undefined) {
				return undefined;
			}
			const result = await build.resolve(file, {
				kind: args.kind,
				resolveDir: args.resolveDir,
			});
			if (result.errors.length > 0) {
				return { errors: result.errors };
			}
			return { path: result.path, namespace: "wasm-base64" };
		});
		build.onLoad({ filter: /.*/, namespace: "wasm-base64" }, async (args) => {
			return { contents: await base64Module(args.path), loader: "js" };
		});
		build.onLoad({ filter: ANY_GLUE }, async (args) => {
			const code = await readFile(args.path, "utf8");
			return { contents: glueModule(args.path, code) ?? code, loader: "js" };
		});
	},
};

/** The Vite side, for the tests. */
export const viteWasm: VitePlugin = {
	name: "melonjs-wasm",
	enforce: "pre",
	async resolveId(source, importer) {
		const file = base64Source(source);
		if (file === undefined) {
			return null;
		}
		const resolved = await this.resolve(file, importer, { skipSelf: true });
		return resolved ? `${resolved.id}${BASE64}` : null;
	},
	async load(id) {
		const file = base64Source(id);
		return file !== undefined ? base64Module(file) : null;
	},
	transform(code, id) {
		return glueModule(id.split("?")[0], code) ?? null;
	},
};
