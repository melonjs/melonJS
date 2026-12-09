import react from "@astrojs/react";
import { defineConfig } from "astro/config";

// https://docs.astro.build/en/reference/configuration-reference/
export default defineConfig({
	site: "https://melonjs.github.io",
	// "/melonJS/examples/" when built for GitHub Pages (docs.yml)
	base: process.env.VITE_BASE_PATH || "/",
	// keeps `import.meta.env.BASE_URL` ending with "/", which the examples'
	// asset paths rely on
	trailingSlash: "always",
	devToolbar: { enabled: false },
	integrations: [
		react({
			// Tiled writes its tilesets as `.tsx`: XML, not React
			exclude: ["**/assets/**"],
		}),
	],
	vite: {
		assetsInclude: [
			"**/*.tmx",
			"**/*.tmj",
			"**/*.tsj",
			"**/*.xml",
			"**/*.dds",
			"**/*.pvr",
			"**/*.pkm",
			"**/*.ktx",
			"**/*.ktx2",
		],
		resolve: {
			dedupe: ["melonjs"],
		},
		optimizeDeps: {
			// Don't pre-bundle the workspace packages. Vite caches a pre-bundled
			// copy of deps and does NOT re-bundle on a workspace rebuild, so a
			// pre-bundled `melonjs` silently serves stale engine code after
			// `pnpm build` (you edit the engine, rebuild, and the example keeps
			// running the old bundle until a `--force` restart). Excluding them
			// makes the dev server pick up `build/index.js` changes on reload.
			exclude: [
				"melonjs",
				"@melonjs/debug-plugin",
				"@melonjs/gamepad-plugin",
				"@melonjs/pathfinding-plugin",
				"@melonjs/tiled-inflate-plugin",
			],
		},
	},
});
