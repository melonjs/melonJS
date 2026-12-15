import { defineConfig } from "vitest/config";

// The MCP server is a Node program: its tests run in Node, and start a
// browser themselves.
export default defineConfig({
	test: {
		include: ["tests/mcp/**/*.spec.ts"],
		testTimeout: 60000,
		hookTimeout: 60000,
	},
});
