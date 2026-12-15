import { defineConfig } from "vitest/config";

// A Node program: its tests run in Node, and start a browser themselves.
export default defineConfig({
	test: {
		include: ["tests/**/*.spec.ts"],
		testTimeout: 60000,
		hookTimeout: 60000,
	},
});
