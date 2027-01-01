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
	// the addresses of examples that were renamed
	redirects: {
		"/graphics/": `${process.env.VITE_BASE_PATH || "/"}primitives/`,
		"/drag-and-drop/": `${process.env.VITE_BASE_PATH || "/"}solitaire/`,
		"/webgpu/": process.env.VITE_BASE_PATH || "/",
	},
	integrations: [
		react({
			// Tiled writes its tilesets as `.tsx`: XML, not React
			exclude: ["**/assets/**"],
		}),
	],
	vite: {
		plugins: [
			// A running game cannot be swapped for new code. When a file an
			// example runs changes, its own or a workspace package's build (the
			// engine, a plugin), the page loads again. Left to React's Fast
			// Refresh, which cannot refresh an example (`createExampleComponent`
			// returns no named component), Vite re-ran the example in the page
			// it was running in: a second game, a plugin registered twice, and
			// then a reload anyway.
			{
				name: "examples:reload-on-change",
				hotUpdate({ file }) {
					if (
						this.environment.name === "client" &&
						(file.includes("/src/examples/") ||
							/\/packages\/[^/]+\/build\//.test(file))
					) {
						this.environment.hot.send({ type: "full-reload" });
						return [];
					}
					return undefined;
				},
			},
		],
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
		build: {
			// a screenshot stays a file, however small: image search cannot list
			// one that is written into the page
			assetsInlineLimit: (file) =>
				file.includes("/src/thumbnails/") ? false : undefined,
			// classes keep their names, for the inspector on the live site
			rolldownOptions: { output: { keepNames: true } },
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
