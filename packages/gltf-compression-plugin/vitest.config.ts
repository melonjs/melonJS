/// <reference types="vitest" />
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { viteWasm } from "./scripts/wasm.ts";

// The decoders run their WebAssembly, and the models load through the
// engine's own loader, so the tests run in a browser, as the engine's do.
export default defineConfig({
	plugins: [viteWasm],
	// the Draco glue is turned into a module by viteWasm, not pre-bundled
	optimizeDeps: { exclude: ["draco3dgltf"] },
	test: {
		include: ["**/*.{test,spec}.[jt]s?(x)"],
		browser: {
			enabled: true,
			provider: playwright(),
			instances: [
				{
					browser: "chromium",
					headless: true,
					screenshotFailures: false,
				},
			],
		},
	},
});
