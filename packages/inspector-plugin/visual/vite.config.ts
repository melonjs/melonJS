import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = dirname(fileURLToPath(import.meta.url));

// The plugin's example pages, for developers: `pnpm -F
// @melonjs/inspector-plugin visual`. Each runs an example of
// `packages/examples` as it is, from its own folder, with the inspector added
// to it. Not part of the published package.
//
// `BUILT=1 pnpm visual` runs them with the plugin as it is published
// (`build/index.js`, after `pnpm build`) rather than from its source: what a
// game gets, with React as it ships. From the source, the dev server gives
// React's development build, which is several times slower at drawing; time
// the inspector on the built one (`visual/measure.mjs`).
const built = process.env.BUILT === "1";

export default defineConfig({
	root: here,
	// the examples' assets, where the examples expect them
	publicDir: resolve(here, "../../examples/public"),
	resolve: {
		dedupe: ["melonjs"],
		alias: built
			? [
					{
						find: /^\.\.\/src\/index\.ts$/,
						replacement: resolve(here, "../build/index.js"),
					},
				]
			: [],
	},
	optimizeDeps: {
		// serve the engine as built, picked up again after `pnpm build`
		exclude: ["melonjs"],
	},
	build: {
		outDir: resolve(here, "dist"),
		emptyOutDir: true,
		target: "es2022",
		rolldownOptions: {
			input: {
				index: resolve(here, "index.html"),
				"3d": resolve(here, "3d.html"),
			},
		},
	},
});
