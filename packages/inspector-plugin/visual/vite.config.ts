import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = dirname(fileURLToPath(import.meta.url));

// The plugin's example pages, for developers: `pnpm -F
// @melonjs/inspector-plugin visual`. Each runs an example of
// `packages/examples` as it is, from its own folder, with the inspector added
// to it. Not part of the published package.
export default defineConfig({
	root: here,
	// the examples' assets, where the examples expect them
	publicDir: resolve(here, "../../examples/public"),
	resolve: {
		dedupe: ["melonjs"],
	},
	optimizeDeps: {
		// serve the engine as built, picked up again after `pnpm build`
		exclude: ["melonjs"],
	},
	build: {
		outDir: resolve(here, "dist"),
		emptyOutDir: true,
		target: "es2022",
		rollupOptions: {
			input: {
				index: resolve(here, "index.html"),
				"3d": resolve(here, "3d.html"),
			},
		},
	},
});
