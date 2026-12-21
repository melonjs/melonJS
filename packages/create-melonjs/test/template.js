// The template, as games made from it, a 2D one and a 3D one: scaffolded by
// the command, installed with this workspace's melonJS and inspector (built),
// built for the web and for Electron, and run in a browser, from a subfolder
// as itch.io or GitHub Pages serve it, and on Vite's dev server. A console
// error, a deprecation warning or a file not found fails it. Needs the
// network (npm install) and Playwright's Chromium: `pnpm build` first.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
	createReadStream,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = fileURLToPath(new URL("..", import.meta.url));
const PACKAGES = resolve(HERE, "..");
const { chromium } = createRequire(join(PACKAGES, "..", "package.json"))(
	"playwright",
);
const shell = process.platform === "win32";

/** run a program, its output shown, failing on a non-zero exit */
function sh(command, args, cwd, env = {}) {
	process.stdout.write(`\n$ ${command} ${args.join(" ")}\n`);
	execFileSync(command, args, {
		cwd,
		stdio: "inherit",
		shell,
		env: { ...process.env, ...env },
	});
}

/** console lines that are not the game's: headless Chromium has no GPU */
const NOISE = [
	/GL Driver Message/,
	/WebGPU/i,
	/No available adapters/,
	/\[vite\]/,
];

/**
 * Load a page in Chromium and report what went wrong on it.
 * @param {string} url - the page
 * @param {(page: import("playwright").Page) => Promise<string | null>} [check] - more to
 * check on the page, once the game runs: what is wrong, null when nothing is
 * @returns {Promise<string[]>} what went wrong
 */
async function visit(url, check) {
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		const lines = [];
		const problems = [];
		page.on("console", (message) => {
			const text = message.text();
			lines.push(text);
			if (NOISE.some((noise) => noise.test(text))) {
				return;
			}
			if (message.type() === "error" || /deprecated/i.test(text)) {
				problems.push(`console ${message.type()}: ${text}`);
			}
		});
		page.on("pageerror", (error) =>
			problems.push(`page error: ${error.message}`),
		);
		page.on("response", (response) => {
			if (response.status() >= 400) {
				problems.push(`${String(response.status())} ${response.url()}`);
			}
		});
		await page.goto(url);
		await page.waitForFunction(
			() => document.querySelector("#screen canvas") !== null,
			null,
			{ timeout: 15000 },
		);
		// the loader and the first frames
		await page.waitForTimeout(2000);
		const wrong = check === undefined ? null : await check(page);
		if (wrong !== null) {
			problems.push(`${wrong}; the console said:\n${lines.join("\n")}`);
		}
		return problems;
	} finally {
		await browser.close();
	}
}

/**
 * Serve a folder over HTTP.
 * @param {string} root - the folder
 * @returns {Promise<{ url: string, close: () => void }>}
 */
async function serve(root) {
	const types = {
		".html": "text/html",
		".js": "text/javascript",
		".css": "text/css",
		".png": "image/png",
		".glb": "model/gltf-binary",
		".fnt": "text/plain",
		".ttf": "font/ttf",
	};
	const server = createServer((request, response) => {
		const path = join(
			root,
			decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname),
		);
		const file =
			existsSync(path) && statSync(path).isDirectory()
				? join(path, "index.html")
				: path;
		if (!file.startsWith(root) || !existsSync(file)) {
			response.writeHead(404).end();
			return;
		}
		response.writeHead(200, {
			"content-type": types[extname(file)] ?? "application/octet-stream",
		});
		createReadStream(file).pipe(response);
	});
	await new Promise((done) => server.listen(0, "127.0.0.1", done));
	return {
		url: `http://127.0.0.1:${String(server.address().port)}`,
		close: () => server.close(),
	};
}

/**
 * Start a game's dev server, as `npm run dev` does.
 * @param {string} game - the game's folder
 * @param {number} port - the port to serve it on
 * @returns {Promise<{ url: string, stop: () => Promise<void> }>} where it
 * serves the game, and how to stop it
 */
async function devServer(game, port) {
	// Vite itself: killing npx would leave it running, and with it its lock
	// on the project, and this script
	const vite = spawn(
		process.execPath,
		[
			join(game, "node_modules", "vite", "bin", "vite.js"),
			"--port",
			String(port),
			"--strictPort",
			"--host",
			"127.0.0.1",
		],
		// its address unstyled, to be read: CI asks for colours
		{ cwd: game, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" } },
	);
	const gone = new Promise((done) => {
		vite.once("close", done);
	});
	const stop = async () => {
		vite.kill();
		await gone;
	};
	let output = "";
	try {
		await new Promise((ready, fail) => {
			const timer = setTimeout(
				() => fail(new Error(`vite did not start:\n${output}`)),
				30000,
			);
			vite.stdout.on("data", (data) => {
				output += String(data);
				if (output.includes(`:${String(port)}/`)) {
					clearTimeout(timer);
					ready(undefined);
				}
			});
			vite.stderr.on("data", (data) => {
				output += String(data);
			});
			vite.once("close", (code) => {
				clearTimeout(timer);
				fail(new Error(`vite stopped (${String(code)}):\n${output}`));
			});
		});
	} catch (error) {
		await stop();
		throw error;
	}
	return { url: `http://127.0.0.1:${String(port)}/`, stop };
}

/**
 * Run a game on Vite's dev server, and report what went wrong on its page.
 * @param {string} game - the game's folder
 * @param {number} port - the port to serve it on
 * @param {(page: import("playwright").Page) => Promise<string | null>} check - what to check on the page
 * @returns {Promise<string[]>} what went wrong
 */
async function onDevServer(game, port, check) {
	const server = await devServer(game, port);
	try {
		return await visit(server.url, check);
	} finally {
		await server.stop();
	}
}

/**
 * Whether I opens the inspector.
 * @param {import("playwright").Page} page - the game's page
 * @returns {Promise<string | null>} what is wrong, null when nothing is
 */
async function opensTheInspector(page) {
	await page.keyboard.press("i");
	await page.waitForTimeout(500);
	const open = await page.evaluate(
		() => document.querySelector(".mji")?.hidden === false,
	);
	return open ? null : "I did not open the inspector";
}

/**
 * Whether the inspector is left out of a production build.
 * @param {import("playwright").Page} page - the game's page
 * @returns {Promise<string | null>} what is wrong, null when nothing is
 */
async function noInspector(page) {
	return (await page.$(".mji")) === null
		? null
		: "the inspector is in the production build";
}

/**
 * This package's MCP server, run in a folder, and spoken to as a client does.
 * @param {string} cwd - the folder
 */
async function mcpSession(cwd) {
	const child = spawn(
		process.execPath,
		[join(HERE, "bin", "create-melonjs.js"), "mcp"],
		{
			cwd,
			stdio: ["pipe", "pipe", "inherit"],
			// the browser of this workspace's Playwright, which the pages above
			// ran in: the inspector the game installed comes with the newest
			// Playwright, whose browser CI's image may not have yet
			env: {
				...process.env,
				MELONJS_INSPECTOR_BROWSER: chromium.executablePath(),
			},
		},
	);
	const pending = new Map();
	let buffer = "";
	let next = 1;
	child.stdout.setEncoding("utf8");
	child.stdout.on("data", (chunk) => {
		buffer += chunk;
		let at;
		while ((at = buffer.indexOf("\n")) >= 0) {
			const message = JSON.parse(buffer.slice(0, at));
			buffer = buffer.slice(at + 1);
			pending.get(message.id)?.(message);
			pending.delete(message.id);
		}
	});
	const request = (method, params) =>
		new Promise((done) => {
			const id = next++;
			pending.set(id, done);
			child.stdin.write(
				`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
			);
		});
	await request("initialize", {
		protocolVersion: "2025-06-18",
		capabilities: {},
		clientInfo: { name: "template-test", version: "0" },
	});
	return {
		/**
		 * @param {string} name - the tool
		 * @param {object} [args] - its arguments
		 * @returns {Promise<{ text: string, isError: boolean }>}
		 */
		call: async (name, args = {}) => {
			const { result } = await request("tools/call", {
				name,
				arguments: args,
			});
			return {
				text: result.content
					.filter((part) => part.type === "text")
					.map((part) => part.text)
					.join("\n"),
				isError: result.isError === true,
			};
		},
		close: () =>
			new Promise((done) => {
				child.on("exit", done);
				child.stdin.end();
			}),
	};
}

const work = mkdtempSync(join(tmpdir(), "create-melonjs-template-"));
const game = join(work, "games", "space-game");
const game3d = join(work, "games", "space-game-3d");
let failed = false;
try {
	// this workspace's packages, packed as \`npm publish\` packs them
	for (const pkg of ["melonjs", "inspector-plugin"]) {
		sh("npm", ["pack", "--pack-destination", work], join(PACKAGES, pkg));
	}
	const tarball = (prefix) =>
		join(
			work,
			readdirSync(work).find(
				(file) => file.startsWith(prefix) && file.endsWith(".tgz"),
			) ?? "",
		);

	// the games, made by the command
	for (const [folder, dimension] of [
		[game, "--2d"],
		[game3d, "--3d"],
	]) {
		sh(
			process.execPath,
			[
				join(HERE, "bin", "create-melonjs.js"),
				folder,
				dimension,
				"--no-install",
				"--no-git",
			],
			work,
		);
	}
	const pkgFile = join(game, "package.json");
	const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
	pkg.dependencies.melonjs = `file:${tarball("melonjs-")}`;
	pkg.devDependencies["@melonjs/inspector-plugin"] =
		`file:${tarball("melonjs-inspector-plugin-")}`;
	writeFileSync(pkgFile, JSON.stringify(pkg, null, "\t"));
	// Electron's own binary is not needed to build its files
	sh("npm", ["install", "--no-audit", "--no-fund"], game, {
		ELECTRON_SKIP_BINARY_DOWNLOAD: "1",
	});

	// the 3D game has the same dependencies: it shares the 2D one's
	symlinkSync(
		join(game, "node_modules"),
		join(game3d, "node_modules"),
		"junction",
	);

	// built: the type check, the web build, the desktop build
	sh("npm", ["run", "build"], game);
	sh("npm", ["run", "electron:build"], game);
	sh("npm", ["run", "build"], game3d);

	// the web builds, from a subfolder; the inspector is for development only
	const site = await serve(work);
	try {
		assert.deepEqual(
			await visit(`${site.url}/games/space-game/dist/`, noInspector),
			[],
			"the build, served from a subfolder",
		);
		assert.deepEqual(
			await visit(`${site.url}/games/space-game-3d/dist/`, noInspector),
			[],
			"the 3D build, served from a subfolder",
		);
	} finally {
		site.close();
	}

	// the dev server, with the inspector
	assert.deepEqual(
		await onDevServer(game, 5179, opensTheInspector),
		[],
		"the dev server, with the inspector",
	);
	// the 3D game draws its cube with a Camera3d, the inspector says
	assert.deepEqual(
		await onDevServer(game3d, 5180, async (page) => {
			const seen = await page.evaluate(() => {
				const inspector = globalThis.$inspector;
				return {
					camera: inspector.overview().camera,
					cube: inspector.find({ class: "Cube" })[0]?.drawn === true,
					lights: inspector.find({ class: "Light3d" }).length,
				};
			});
			if (seen.camera !== "3d" || !seen.cube || seen.lights !== 2) {
				return `the 3D scene is not as made: ${JSON.stringify(seen)}`;
			}
			return opensTheInspector(page);
		}),
		[],
		"the 3D game on the dev server",
	);

	// the MCP server runs the 3D game, and the inspector's tools look inside
	const mcp = await mcpSession(join(work, "games"));
	try {
		const ran = await mcp.call("run_game", { project: "space-game-3d" });
		assert.ok(!ran.isError, ran.text);
		assert.match(ran.text, /, on its dev server:/, ran.text);
		assert.match(ran.text, /"camera": "3d"/, ran.text);
		const cube = await mcp.call("find_nodes", { class: "Cube" });
		assert.match(cube.text, /"drawn": true/, cube.text);
		assert.match(
			(await mcp.call("stop_game")).text,
			/is closed, and its dev server is stopped/,
		);

		// the user's own dev server running: Vite runs one a project, so
		// run_game uses it, and stop_game leaves it running
		const own = await devServer(game3d, 5181);
		try {
			const shared = await mcp.call("run_game", { project: "space-game-3d" });
			assert.ok(!shared.isError, shared.text);
			assert.match(
				shared.text,
				/^The game runs at http:\/\/127\.0\.0\.1:5181\/, on the dev server that ran already/,
				shared.text,
			);
			assert.match(shared.text, /"camera": "3d"/, shared.text);
			assert.match(
				(await mcp.call("stop_game")).text,
				/is closed, and its dev server, which ran before, still runs/,
			);
			assert.ok((await fetch(own.url)).ok, "the user's dev server");
		} finally {
			await own.stop();
		}
	} finally {
		await mcp.close();
	}

	// Electron's main process, against a stand-in for Electron: it is an ES
	// module, so it must not use __dirname, and finds its files
	const stub = join(game, "node_modules", "electron-stub");
	mkdirSync(stub, { recursive: true });
	writeFileSync(
		join(stub, "package.json"),
		JSON.stringify({ name: "electron", type: "module", main: "index.js" }),
	);
	writeFileSync(
		join(stub, "index.js"),
		`export const app = { whenReady: () => Promise.resolve(), on() {}, quit() {} };
export class BrowserWindow {
	constructor(options) { globalThis.opened = options; }
	loadFile(file) { globalThis.loaded = file; }
	loadURL() {}
	on() {}
}`,
	);
	const main = readFileSync(
		join(game, "dist-electron", "main.js"),
		"utf8",
	).replace(
		/from\s*["']electron["']/,
		`from ${JSON.stringify(pathToFileURL(join(stub, "index.js")).href)}`,
	);
	writeFileSync(
		join(game, "dist-electron", "main-check.js"),
		`${main}\nawait new Promise((r) => setTimeout(r, 50));\nconsole.log(JSON.stringify({ preload: globalThis.opened.webPreferences.preload, page: globalThis.loaded }));\n`,
	);
	const opened = JSON.parse(
		execFileSync(
			process.execPath,
			[join(game, "dist-electron", "main-check.js")],
			{ cwd: game, encoding: "utf8" },
		)
			.trim()
			.split("\n")
			.at(-1),
	);
	assert.ok(
		existsSync(opened.preload),
		`the preload script: ${opened.preload}`,
	);
	assert.ok(existsSync(opened.page), `the page: ${opened.page}`);

	process.stdout.write("\n✔ the 2D and 3D templates build and run\n");
} catch (error) {
	failed = true;
	process.stderr.write(
		`\n✖ ${error instanceof Error ? error.message : String(error)}\n`,
	);
} finally {
	rmSync(work, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
