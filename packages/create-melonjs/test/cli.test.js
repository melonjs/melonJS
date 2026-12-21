import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { packageName, scaffold, titleOf } from "../lib/create.js";
import { findPlugin, PLUGINS } from "../lib/plugins.js";
import { wire } from "../lib/wire.js";

const BIN = fileURLToPath(new URL("../bin/create-melonjs.js", import.meta.url));
const TEMPLATE_ENTRY = readFileSync(
	new URL("../template/src/index.ts", import.meta.url),
	"utf8",
);

/**
 * Run the command, without a terminal, as a script or an assistant does.
 * @param {string[]} args - its arguments
 * @param {string} cwd - where
 * @param {Record<string, string>} [env] - more of the environment
 * @returns {Promise<{ code: number, out: string }>}
 */
function cli(args, cwd, env = {}) {
	return new Promise((resolve) => {
		const child = spawn(process.execPath, [BIN, ...args], {
			cwd,
			env: { ...process.env, npm_config_user_agent: "npm/11", ...env },
		});
		let out = "";
		child.stdout.on("data", (d) => {
			out += d;
		});
		child.stderr.on("data", (d) => {
			out += d;
		});
		child.on("close", (code) => {
			resolve({ code: code ?? -1, out });
		});
	});
}

/** @type {(plugin: string) => import("../lib/plugins.js").PluginEntry} */
const plugin = (id) => {
	const entry = findPlugin(id);
	assert.ok(entry, id);
	return entry;
};

describe("names", () => {
	it("makes a package name of a folder's", () => {
		assert.equal(packageName("My Cool_Game"), "my-cool-game");
		assert.equal(packageName("..hidden"), "hidden");
		assert.equal(packageName("!!!"), "");
	});
	it("makes a title of a package name", () => {
		assert.equal(titleOf("my-cool-game"), "My Cool Game");
		assert.equal(titleOf("space.invaders"), "Space Invaders");
	});
});

describe("scaffold", () => {
	let dir;
	before(() => {
		dir = join(mkdtempSync(join(tmpdir(), "create-melonjs-")), "my-cool-game");
		scaffold(
			dir,
			"my-cool-game",
			new Map([
				["melonjs", "21.0.0"],
				["@melonjs/inspector-plugin", "0.3.1"],
			]),
		);
	});
	after(() => {
		rmSync(join(dir, ".."), { recursive: true, force: true });
	});

	it("names the game, its page, its README and its desktop app", () => {
		const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
		assert.equal(pkg.name, "my-cool-game");
		assert.equal(pkg.build.productName, "My Cool Game");
		assert.equal(pkg.build.appId, "com.example.mycoolgame");
		assert.match(
			readFileSync(join(dir, "index.html"), "utf8"),
			/<title>My Cool Game<\/title>/,
		);
		assert.match(
			readFileSync(join(dir, "README.md"), "utf8"),
			/^# My Cool Game$/m,
		);
	});
	it("writes the melonJS packages at the versions found", () => {
		const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
		assert.equal(pkg.dependencies.melonjs, "^21.0.0");
		assert.equal(pkg.devDependencies["@melonjs/inspector-plugin"], "^0.3.1");
	});
	it("gives the project its .gitignore", () => {
		assert.ok(existsSync(join(dir, ".gitignore")));
		assert.ok(!existsSync(join(dir, "_gitignore")));
	});
});

describe("scaffold, 3D", () => {
	let dir;
	before(() => {
		dir = join(mkdtempSync(join(tmpdir(), "create-melonjs-")), "my-3d-game");
		scaffold(dir, "my-3d-game", new Map(), "3d");
	});
	after(() => {
		rmSync(join(dir, ".."), { recursive: true, force: true });
	});

	it("lays the 3D files over the template's", () => {
		const entry = readFileSync(join(dir, "src", "index.ts"), "utf8");
		assert.match(entry, /cameraClass: Camera3d/);
		assert.match(
			readFileSync(join(dir, "src", "manifest.ts"), "utf8"),
			/type: "glb", src: "data\/model\/cube\.glb"/,
		);
		assert.ok(existsSync(join(dir, "src", "data", "model", "cube.glb")));
		assert.ok(
			existsSync(join(dir, "src", "scripts", "renderables", "cube.ts")),
		);
		// what is not 3D is the template's
		assert.ok(existsSync(join(dir, "src", "scripts", "stage", "title.ts")));
		assert.ok(existsSync(join(dir, "src", "electron", "main.ts")));
		assert.match(
			readFileSync(join(dir, "README.md"), "utf8"),
			/^# My 3d Game$/m,
		);
	});
	it("keeps the template's tsconfig.json, and the placeholders of empty folders only", () => {
		assert.equal(
			readFileSync(join(dir, "tsconfig.json"), "utf8"),
			readFileSync(
				new URL("../template/tsconfig.json", import.meta.url),
				"utf8",
			),
		);
		assert.ok(
			!existsSync(join(dir, "src", "scripts", "renderables", ".placeholder")),
		);
		assert.ok(existsSync(join(dir, "src", "data", "img", ".placeholder")));
	});
	it("leaves a 2D game 2D", () => {
		const flat = join(dir, "..", "flat-game");
		scaffold(flat, "flat-game", new Map());
		assert.ok(
			!readFileSync(join(flat, "src", "index.ts"), "utf8").includes("Camera3d"),
		);
		assert.ok(!existsSync(join(flat, "src", "data", "model")));
		assert.ok(
			existsSync(join(flat, "src", "scripts", "renderables", ".placeholder")),
		);
	});
});

describe("wire", () => {
	it("knows the template has the inspector already", () => {
		assert.deepEqual(
			wire(TEMPLATE_ENTRY, plugin("inspector"), { vite: true }),
			{ already: true },
		);
	});

	it("registers a development tool before the assets load, in development only", () => {
		const result = wire(TEMPLATE_ENTRY, plugin("debug"), { vite: true });
		assert.ok("source" in result);
		const source = result.source;
		const block = [
			"// a panel with the frame rate, hitboxes and velocities, in development only",
			"if (import.meta.env.DEV) {",
			'\tconst { DebugPanelPlugin } = await import("@melonjs/debug-plugin");',
			'\tplugin.register(DebugPanelPlugin, "debugPanel");',
			"}",
			"",
			"// load the assets listed in manifest.ts, with the loading screen up",
			"await loader.preload(DataManifest);",
		].join("\n");
		assert.ok(source.includes(block), source);
		// imported where it is registered, not at the top
		assert.ok(!/^import .*debug-plugin/m.test(source));
		// and once only
		assert.deepEqual(wire(source, plugin("debug"), { vite: true }), {
			already: true,
		});
	});

	it("imports a plugin at the top, and registers it with the app where it takes it", () => {
		const result = wire(TEMPLATE_ENTRY, plugin("spine"), { vite: true });
		assert.ok("source" in result);
		const lines = result.source.split("\n");
		const imported = lines.indexOf(
			'import { SpinePlugin } from "@melonjs/spine-plugin";',
		);
		assert.ok(
			imported >
				lines.findIndex((l) => l.includes('from "./scripts/stage/title"')),
		);
		assert.ok(imported < lines.indexOf('import "./index.css";'));
		const registered = lines.indexOf(
			'plugin.register(SpinePlugin, "SpinePlugin", app);',
		);
		assert.ok(registered > lines.indexOf("await app.init();"));
		assert.ok(
			registered < lines.indexOf("await loader.preload(DataManifest);"),
		);
	});

	it("adds `plugin` to the melonjs import", () => {
		const source =
			'import { Application } from "melonjs";\n\nconst game = new Application(320, 240);\nawait game.init();\n';
		const result = wire(source, plugin("tiled-inflate"), { vite: false });
		assert.ok("source" in result);
		assert.equal(
			result.source,
			[
				'import { Application, plugin } from "melonjs";',
				'import { TiledInflatePlugin } from "@melonjs/tiled-inflate-plugin";',
				"",
				"const game = new Application(320, 240);",
				"await game.init();",
				"",
				"// Tiled maps saved with compressed layers (gzip, zlib, zstd)",
				"plugin.register(TiledInflatePlugin);",
				"",
			].join("\n"),
		);
	});

	it("adds `plugin` to a melonjs import over several lines", () => {
		const source =
			'import {\n\tApplication,\n\tloader,\n} from "melonjs";\n\nconst app = new Application(320, 240);\nawait app.init();\n';
		const result = wire(source, plugin("gltf-compression"), { vite: true });
		assert.ok("source" in result);
		assert.ok(
			result.source.startsWith(
				'import {\n\tApplication,\n\tloader,\n\tplugin,\n} from "melonjs";\n',
			),
			result.source,
		);
	});

	it("leaves a file it cannot read as expected, and says why", () => {
		const noInit =
			'import { Application } from "melonjs";\nconst app = new Application(1, 1);\n';
		assert.ok("reason" in wire(noInit, plugin("debug"), { vite: true }));
		const namespace =
			'import * as me from "melonjs";\nconst app = new me.Application(1, 1);\nawait app.init();\n';
		assert.ok(
			"reason" in wire(namespace, plugin("tiled-inflate"), { vite: true }),
		);
		// development only means Vite's import.meta.env.DEV
		assert.ok(
			"reason" in
				wire(TEMPLATE_ENTRY.replace(/^.*inspector.*$/gm, ""), plugin("debug"), {
					vite: false,
				}),
		);
	});
});

describe("the command", () => {
	let work;
	let registry;
	let registryUrl;
	before(async () => {
		work = mkdtempSync(join(tmpdir(), "create-melonjs-cli-"));
		// a registry that knows two versions
		registry = createServer((request, response) => {
			const versions = {
				"/melonjs/latest": "21.0.0",
				"/@melonjs%2finspector-plugin/latest": "0.3.1",
			};
			const version = versions[request.url ?? ""];
			response.writeHead(version ? 200 : 404, {
				"content-type": "application/json",
			});
			response.end(JSON.stringify(version ? { version } : {}));
		});
		await new Promise((resolve) => registry.listen(0, "127.0.0.1", resolve));
		registryUrl = `http://127.0.0.1:${String(registry.address().port)}/`;
	});
	after(() => {
		registry.close();
		rmSync(work, { recursive: true, force: true });
	});

	it("creates a game with the latest melonJS, asking nothing", async () => {
		const { code, out } = await cli(
			["game-one", "--no-install", "--no-git"],
			work,
			{
				npm_config_registry: registryUrl,
			},
		);
		assert.equal(code, 0, out);
		assert.match(out, /melonJS 21\.0\.0/);
		const pkg = JSON.parse(
			readFileSync(join(work, "game-one", "package.json"), "utf8"),
		);
		assert.equal(pkg.dependencies.melonjs, "^21.0.0");
		assert.match(out, /npm install/);
		assert.match(out, /npm run dev/);
	});

	it("keeps the template's versions when the registry does not answer", async () => {
		const { code, out } = await cli(
			["game-two", "--no-install", "--no-git"],
			work,
			{
				npm_config_registry: "http://127.0.0.1:9/",
			},
		);
		assert.equal(code, 0, out);
		assert.match(out, /did not answer/);
		const pkg = JSON.parse(
			readFileSync(join(work, "game-two", "package.json"), "utf8"),
		);
		const template = JSON.parse(
			readFileSync(
				new URL("../template/package.json", import.meta.url),
				"utf8",
			),
		);
		assert.equal(pkg.dependencies.melonjs, template.dependencies.melonjs);
	});

	it("makes a 3D game with --3d, a 2D one without a terminal to ask", async () => {
		const made = await cli(
			["game-3d", "--3d", "--no-install", "--no-git"],
			work,
			{
				npm_config_registry: "http://127.0.0.1:9/",
			},
		);
		assert.equal(made.code, 0, made.out);
		assert.match(made.out, /a 3D game/);
		assert.match(
			readFileSync(join(work, "game-3d", "src", "index.ts"), "utf8"),
			/cameraClass: Camera3d/,
		);
		assert.ok(
			!readFileSync(join(work, "game-one", "src", "index.ts"), "utf8").includes(
				"Camera3d",
			),
		);
		const both = await cli(["game-both", "--2d", "--3d"], work);
		assert.equal(both.code, 1);
		assert.match(both.out, /--2d or --3d, not both/);
		assert.ok(!existsSync(join(work, "game-both")));
	});

	it("refuses a folder that is not empty, and a missing one without a terminal", async () => {
		writeFileSync(join(work, "taken"), "");
		assert.equal((await cli(["."], work)).code, 1);
		assert.equal((await cli([], work)).code, 1);
	});

	it("adds a plugin to the game of the current folder", async () => {
		const game = join(work, "game-one");
		const { code, out } = await cli(
			["add", "tiled-inflate", "--no-install"],
			game,
		);
		assert.equal(code, 0, out);
		assert.match(
			readFileSync(join(game, "src", "index.ts"), "utf8"),
			/plugin\.register\(TiledInflatePlugin\);/,
		);
		assert.match(out, /registered in src\/index\.ts/);
	});

	it("prints what to write for a plugin it does not register", async () => {
		const { code, out } = await cli(
			["add", "matter", "--no-install"],
			join(work, "game-one"),
		);
		assert.equal(code, 0, out);
		assert.match(out, /MatterAdapter\.create/);
	});

	it("lists the plugins, and refuses one it does not know", async () => {
		const game = join(work, "game-one");
		const listed = await cli(["add", "--list"], game);
		for (const entry of PLUGINS) {
			assert.ok(listed.out.includes(entry.id), entry.id);
		}
		assert.equal((await cli(["add", "nope", "--no-install"], game)).code, 1);
	});

	it("refuses to add where there is no melonJS game", async () => {
		assert.equal((await cli(["add", "debug", "--no-install"], work)).code, 1);
	});

	it("prints its version and its help", async () => {
		const pkg = JSON.parse(
			readFileSync(new URL("../package.json", import.meta.url), "utf8"),
		);
		assert.equal((await cli(["--version"], work)).out.trim(), pkg.version);
		assert.match(
			(await cli(["--help"], work)).out,
			/npm create melonjs@latest add/,
		);
	});
});
