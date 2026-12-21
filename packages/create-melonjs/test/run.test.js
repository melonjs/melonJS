// run_game, inspect_game and stop_game, against stand-ins: a Vite that
// serves one page, and an inspector's MCP server that answers as the real one
// does, without a browser. test/template.js runs the real ones.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { answer } from "../lib/mcp.js";
import { Runner } from "../lib/run.js";

/**
 * a Vite: serves a page, and says where as Vite does; or, where a dev server
 * runs already (its address in running.txt), says so as Vite 8.4.5 does
 */
const VITE = `const { existsSync, readFileSync } = require("node:fs");
if (existsSync("running.txt")) {
	console.error("error when starting dev server:\\n  Plugin: vite:command-lock\\n  Error: Found another Vite dev process for this project at " + readFileSync("running.txt", "utf8") + " (PID 4242).\\n  Pass --bypass-lock to bypass this check.");
	process.exit(1);
}
const { createServer } = require("node:http");
const server = createServer((request, response) => response.end("the game"));
server.listen(0, "127.0.0.1", () => {
	console.log("\\n  VITE ready\\n\\n  ➜  Local:   http://127.0.0.1:" + server.address().port + "/\\n");
});`;

/**
 * An inspector's MCP server: the loading screen is up for the first
 * overview after open_game, and every answer says the options it was run with
 */
const INSPECTOR = `const flags = process.argv.slice(2);
let open = null;
let overviews = 0;
const tools = ["open_game", "close_game", "game_overview", "screenshot"].map((name) => ({
	name,
	description: "the stand-in's " + name,
	inputSchema: { type: "object", properties: {} },
}));
const text = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
	buffer += chunk;
	let at;
	while ((at = buffer.indexOf("\\n")) >= 0) {
		const message = JSON.parse(buffer.slice(0, at));
		buffer = buffer.slice(at + 1);
		if (message.id === undefined) continue;
		let result;
		if (message.method === "initialize") {
			result = { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stand-in", version: "9.9.9" } };
		} else if (message.method === "tools/list") {
			result = { tools };
		} else {
			const { name, arguments: args } = message.params;
			if (name === "open_game") {
				open = args;
				overviews = 0;
				result = text({ loading: true, flags, open });
			} else if (name === "game_overview") {
				overviews++;
				result = text({ loading: overviews < 2, flags, open, overviews });
			} else if (name === "screenshot") {
				result = { content: [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }, { type: "text", text: "the game's canvas" }] };
			} else {
				open = null;
				result = text({ closed: true });
			}
		}
		send({ jsonrpc: "2.0", id: message.id, result });
	}
});
process.stdin.on("end", () => process.exit(0));`;

/**
 * A package in a game's node_modules.
 * @param {string} game - the game's folder
 * @param {string} name - the package
 * @param {object} pkg - its package.json
 * @param {Record<string, string>} files - its files, by name
 */
function install(game, name, pkg, files) {
	const root = join(game, "node_modules", ...name.split("/"));
	mkdirSync(root, { recursive: true });
	writeFileSync(join(root, "package.json"), JSON.stringify({ name, ...pkg }));
	for (const [file, text] of Object.entries(files)) {
		writeFileSync(join(root, file), text);
	}
}

/**
 * A game's folder, with what is asked of it installed.
 * @param {string} dir - where
 * @param {{ vite?: boolean, inspector?: boolean }} has - what it has
 * @returns {string} the folder
 */
function makeGame(dir, { vite = true, inspector = true }) {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "package.json"), "{}");
	if (vite) {
		install(dir, "vite", { bin: { vite: "vite.js" } }, { "vite.js": VITE });
	}
	if (inspector) {
		install(
			dir,
			"@melonjs/inspector-plugin",
			{ version: "9.9.9", bin: { "melonjs-inspector-mcp": "mcp.js" } },
			{ "mcp.js": INSPECTOR },
		);
	}
	return dir;
}

/**
 * Ask a server something.
 * @param {object} server - the server
 * @param {string} method - what
 * @param {object} [params] - with what
 * @returns {Promise<any>} the answer
 */
async function ask(server, method, params = {}) {
	return answer({ jsonrpc: "2.0", id: 1, method, params }, server);
}

/**
 * Call one of a server's tools.
 * @param {object} server - the server
 * @param {string} name - the tool
 * @param {object} [args] - its arguments
 * @returns {Promise<{ text: string, isError: boolean, result: any }>}
 */
async function call(server, name, args = {}) {
	const out = await ask(server, "tools/call", { name, arguments: args });
	assert.ok("result" in out, JSON.stringify(out));
	return {
		text: out.result.content
			.filter((part) => part.type === "text")
			.map((part) => part.text)
			.join("\n"),
		isError: out.result.isError === true,
		result: out.result,
	};
}

/**
 * The names of a server's tools.
 * @param {object} server - the server
 * @returns {Promise<string[]>}
 */
async function names(server) {
	return (await ask(server, "tools/list")).result.tools.map((t) => t.name);
}

/**
 * A server, and how many times it said its tools changed.
 * @param {string} dir - its folder
 * @param {boolean} [allowEdits] - offer set_value
 */
function makeServer(dir, allowEdits = false) {
	const runner = new Runner({ version: "0.0.0", allowEdits });
	const server = { dir, version: "0.0.0", runner, changed: 0 };
	runner.onToolsChanged = () => {
		server.changed++;
	};
	return server;
}

describe("running a game", () => {
	let work;
	const servers = [];
	before(() => {
		work = mkdtempSync(join(tmpdir(), "create-melonjs-run-"));
		makeGame(join(work, "game"), {});
	});
	after(() => {
		for (const server of servers) {
			server.runner.close();
		}
		rmSync(work, { recursive: true, force: true });
	});

	it("runs a game, opens it with its inspector, and offers the inspector's tools", async () => {
		const server = makeServer(work);
		servers.push(server);
		assert.ok(!(await names(server)).includes("screenshot"));
		const unknown = await ask(server, "tools/call", { name: "screenshot" });
		assert.equal(unknown.error?.code, -32602);

		const ran = await call(server, "run_game", { project: "game", seed: 7 });
		assert.ok(!ran.isError, ran.text);
		const url = /The game runs at (http:\/\/127\.0\.0\.1:\d+\/)/.exec(
			ran.text,
		)?.[1];
		assert.ok(url, ran.text);
		assert.equal(await (await fetch(url)).text(), "the game");
		// opened at the dev server's address, with the options given
		assert.match(ran.text, new RegExp(`"url":"${url}"`));
		assert.match(ran.text, /"seed":7/);
		// the game, once its loading screen has gone
		assert.match(ran.text, /"loading":false/);
		assert.match(ran.text, /game_overview, screenshot/);

		// said once, and listed: all but those run_game and stop_game stand for
		assert.equal(server.changed, 1);
		const tools = await names(server);
		assert.ok(tools.includes("screenshot") && tools.includes("game_overview"));
		assert.ok(!tools.includes("open_game") && !tools.includes("close_game"));

		// an answer passed through whole: a picture stays a picture
		const shot = await call(server, "screenshot");
		assert.equal(shot.result.content[0].type, "image");
		assert.equal(shot.text, "the game's canvas");

		// the same, through inspect_game, for a client that lists them not
		const listed = await call(server, "inspect_game");
		assert.match(listed.text, /- screenshot: the stand-in's screenshot/);
		const through = await call(server, "inspect_game", {
			tool: "screenshot",
		});
		assert.equal(through.result.content[0].type, "image");
		const nope = await call(server, "inspect_game", { tool: "open_game" });
		assert.ok(nope.isError);
		assert.match(nope.text, /no tool open_game: game_overview, screenshot/);

		// run again: the same dev server, the same inspector's server
		const again = await call(server, "run_game", { project: "game" });
		assert.match(again.text, new RegExp(`The game runs at ${url}`));
		assert.equal(server.changed, 1);

		// stopped: the game closed, its dev server gone
		const stopped = await call(server, "stop_game");
		assert.equal(
			stopped.text,
			`The game at ${url} is closed, and its dev server is stopped.`,
		);
		await assert.rejects(fetch(url));
		const after = await call(server, "screenshot");
		assert.ok(after.isError);
		assert.match(after.text, /No game is running: run_game/);
		assert.equal(
			(await call(server, "stop_game")).text,
			"No game was running.",
		);
	});

	it("shows the browser's window when asked, and lets the inspector change values when allowed", async () => {
		const server = makeServer(work, true);
		servers.push(server);
		const shown = await call(server, "run_game", {
			project: "game",
			headed: true,
		});
		assert.match(shown.text, /"flags":\["--headed","--allow-edits"\]/);
		assert.match(shown.text, /in a browser of its own, shown/);
		// a hidden window again: the inspector's server is started again
		const hidden = await call(server, "run_game", { project: "game" });
		assert.match(hidden.text, /"flags":\["--allow-edits"\]/);
		// with the same tools: nothing to say
		assert.equal(server.changed, 1);
		await call(server, "stop_game");
	});

	it("uses the dev server the user runs already, and leaves it running", async () => {
		const server = makeServer(work);
		servers.push(server);
		const busy = makeGame(join(work, "busy"), {});
		writeFileSync(join(busy, "running.txt"), "http://localhost:5173/");
		const ran = await call(server, "run_game", { project: "busy" });
		assert.ok(!ran.isError, ran.text);
		assert.match(
			ran.text,
			/^The game runs at http:\/\/localhost:5173\/, on the dev server that ran already, the user's own, which stop_game leaves running:/,
		);
		assert.match(ran.text, /"url":"http:\/\/localhost:5173\/"/);
		assert.equal(server.runner.devServer?.child, null);
		assert.equal(
			(await call(server, "stop_game")).text,
			"The game at http://localhost:5173/ is closed, and its dev server, which ran before, still runs.",
		);

		// stopped since: run_game starts one of its own
		rmSync(join(busy, "running.txt"));
		const own = await call(server, "run_game", { project: "busy" });
		assert.match(
			own.text,
			/^The game runs at http:\/\/127\.0\.0\.1:\d+\/, on its dev server:/,
		);
		assert.match(
			(await call(server, "stop_game")).text,
			/is closed, and its dev server is stopped\.$/,
		);
	});

	it("opens a game served already, without a dev server", async () => {
		const server = makeServer(work);
		servers.push(server);
		const ran = await call(server, "run_game", {
			project: "game",
			url: "http://127.0.0.1:9/",
		});
		assert.match(ran.text, /^The game at http:\/\/127\.0\.0\.1:9\/ is open\./);
		assert.equal(server.runner.devServer, null);
		assert.equal(
			(await call(server, "stop_game")).text,
			"The game at http://127.0.0.1:9/ is closed.",
		);
	});

	it("lists the inspector's tools at once in a game's folder", async () => {
		const server = makeServer(join(work, "game"));
		servers.push(server);
		assert.ok((await names(server)).includes("screenshot"));
		// listed, not changed
		assert.equal(server.changed, 0);
		// nothing is open yet
		const early = await call(server, "screenshot");
		assert.ok(early.isError);
		assert.match(early.text, /No game is running/);
	});

	it("says what a game is missing, and starts nothing", async () => {
		const server = makeServer(work);
		servers.push(server);
		makeGame(join(work, "no-inspector"), { inspector: false });
		const noInspector = await call(server, "run_game", {
			project: "no-inspector",
		});
		assert.ok(noInspector.isError);
		assert.match(
			noInspector.text,
			/has no @melonjs\/inspector-plugin installed: add_plugins/,
		);
		assert.equal(server.runner.devServer, null);

		makeGame(join(work, "no-vite"), { vite: false });
		const noVite = await call(server, "run_game", { project: "no-vite" });
		assert.ok(noVite.isError);
		assert.match(
			noVite.text,
			/has no Vite installed: install its dependencies/,
		);
	});
});
