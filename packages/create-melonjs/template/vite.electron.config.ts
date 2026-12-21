import { defineConfig } from "vite";
import electron from "vite-plugin-electron/simple";
import { viteStaticCopy } from "vite-plugin-static-copy";

export default defineConfig({
	base: "./",
	build: {
		assetsDir: "assets",
		emptyOutDir: true,
		outDir: "dist",
		target: "esnext",
	},
	plugins: [
		// the main process is built as an ES module, the preload script as
		// the CommonJS Electron needs for it
		electron({
			main: {
				entry: "src/electron/main.ts",
			},
			preload: {
				input: "src/electron/preload.ts",
			},
		}),
		viteStaticCopy({
			targets: [
				{
					src: "src/data/**/*",
					dest: "data",
					// vite-plugin-static-copy 4 keeps the whole matched path
					// under dest, so without this the files land in
					// data/src/data/ and nothing resolves at /data/.
					rename: { stripBase: 2 },
				},
			],
		}),
	],
});
