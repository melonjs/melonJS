import { defineConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";

export default defineConfig({
	// relative paths: the build works from any folder
	base: "",
	build: {
		assetsDir: "assets",
		emptyOutDir: true,
		outDir: "dist",
		target: "esnext",
		// melonJS alone is about 1 MB minified (about 330 KB gzipped)
		chunkSizeWarningLimit: 2048,
	},
	plugins: [
		// the game's assets, from src/data/ to data/ in the build
		viteStaticCopy({
			targets: [
				{
					src: "src/data/**/*",
					dest: "data",
					// without it, the files land in data/src/data/
					rename: { stripBase: 2 },
				},
			],
		}),
	],
});
