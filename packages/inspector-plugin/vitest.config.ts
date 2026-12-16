/// <reference types="vitest" />
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// The inspector listens to real pointer events and reads a live scene, so
// the tests run in a browser, as the engine's do.
export default defineConfig({
	test: {
		include: ["**/*.{test,spec}.[jt]s?(x)"],
		// the MCP server is a Node program: its tests are in vitest.mcp.config.ts
		exclude: ["tests/mcp/**", "**/node_modules/**"],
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
