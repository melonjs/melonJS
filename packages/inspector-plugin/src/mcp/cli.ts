#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import packageJson from "../../package.json" with { type: "json" };
import { type BrowserOptions, GameSession } from "./gameSession.ts";
import { createServer } from "./server.ts";

const HELP = `melonjs-inspector-mcp ${packageJson.version}

An MCP server that looks inside a running melonJS game through
@melonjs/inspector-plugin. It speaks MCP on standard input and output:
add it to an MCP client, it is not run by hand.

Options
  --headed            show the browser's window
  --browser <path>    the browser's program (or MELONJS_INSPECTOR_BROWSER)
  --channel <name>    an installed browser by name: chrome, msedge
  --browser-arg <a>   one more argument for the browser; may be repeated
  --allow-edits       offer set_value, which changes values in the game
  --help              this text
`;

let allowEdits = false;

function options(argv: string[]): BrowserOptions | null {
	const browser: BrowserOptions = {
		executablePath: process.env.MELONJS_INSPECTOR_BROWSER,
		args: [],
	};
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--help" || arg === "-h") {
			return null;
		}
		if (arg === "--headed") {
			browser.headed = true;
		} else if (arg === "--browser") {
			browser.executablePath = argv[++i];
		} else if (arg === "--channel") {
			browser.channel = argv[++i];
		} else if (arg === "--browser-arg") {
			browser.args?.push(argv[++i] ?? "");
		} else if (arg === "--allow-edits") {
			allowEdits = true;
		} else {
			process.stderr.write(`unknown option: ${arg}\n`);
			return null;
		}
	}
	return browser;
}

const browser = options(process.argv.slice(2));
if (browser === null) {
	process.stdout.write(HELP);
	process.exit(0);
}
const session = new GameSession(browser);
const server = createServer(session, packageJson.version, { allowEdits });
const stop = (): void => {
	void session.close().finally(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
// the client went away: nothing to serve, and a browser to close
process.stdin.on("close", stop);
await server.connect(new StdioServerTransport());
