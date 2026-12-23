import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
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
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { apiIndex, findMelon, lookup } from "../lib/api.js";
import { checkGame } from "../lib/check.js";
import { scaffold } from "../lib/create.js";
import {
	ASSETS,
	catalog,
	EXAMPLES,
	findExample,
	parseMeta,
	readExample,
	readExampleFile,
	release,
} from "../lib/examples.js";
import { answer } from "../lib/mcp.js";

const BIN = fileURLToPath(new URL("../bin/create-melonjs.js", import.meta.url));
// this workspace's engine: its types and its skills
const MELON = fileURLToPath(new URL("../../melonjs", import.meta.url));
// this checkout, whose examples stand in for those on GitHub
const REPOSITORY = fileURLToPath(new URL("../../..", import.meta.url));

/**
 * The examples of this checkout, as GitHub serves them at any release.
 * @param {string[]} [missing] - the releases it has no tag for
 * @returns {import("../lib/examples.js").Source}
 */
function localSource(missing = []) {
	const files = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.name.startsWith(".")) {
				// not in the repository
			} else if (entry.isDirectory()) {
				walk(path);
			} else {
				files.push({
					path: relative(REPOSITORY, path).split("\\").join("/"),
					size: statSync(path).size,
				});
			}
		}
	};
	walk(join(REPOSITORY, EXAMPLES));
	walk(join(REPOSITORY, ASSETS));
	return {
		tree: async (ref) => (missing.includes(ref) ? null : files),
		text: async (_, path) => readFileSync(join(REPOSITORY, path), "utf8"),
		url: (ref, path) => `https://example.test/${ref}/${path}`,
	};
}

/**
 * A folder that has melonJS installed, as a game does.
 * @param {string} dir - the folder
 */
function installMelon(dir) {
	mkdirSync(join(dir, "node_modules"), { recursive: true });
	symlinkSync(
		MELON,
		join(dir, "node_modules", "melonjs"),
		process.platform === "win32" ? "junction" : "dir",
	);
}

/**
 * Call a tool through the protocol.
 * @param {string} dir - the server's folder
 * @param {string} name - the tool
 * @param {object} args - its arguments
 * @returns {Promise<{ text: string, isError: boolean }>}
 */
async function tool(dir, name, args = {}, server = {}) {
	const out = await answer(
		{
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name, arguments: args },
		},
		{ dir, version: "0.0.0", ...server },
	);
	assert.ok(out !== null && "result" in out, JSON.stringify(out));
	return {
		text: out.result.content[0].text,
		isError: out.result.isError === true,
	};
}

const MISTAKES = `import { Application, audio, loader, pool, Sprite, TMXTileMap } from "melonjs";

const app = new Application(800, 600, { parent: "screen" });

await loader.preload([
	{ name: "hero", type: "image", src: "/data/img/hero.png" },
	{ name: "jump", type: "audio", src: "data/sfx/jump.mp3" },
]);
audio.init("mp3,ogg");
pool.register("hero", Sprite);
// melonjs-check-ignore
pool.pull("hero");

class Enemy extends Sprite {
	constructor() {
		super(0, 0, { image: "enemy" });
		this.z = 3;
		this.isKinematic = true;
		this.shader = undefined;
	}
}
export { app, Enemy, TMXTileMap };
`;

const BEFORE_INIT = `import { Application, Sprite, input } from "melonjs";

const app = new Application(800, 600, { parent: "screen" });
const hero = new Sprite(0, 0, { image: "hero" });
await app.init();

class Button extends Sprite {
	constructor() {
		super(0, 0, { image: "button" });
		input.registerPointerEvent("pointerdown", this, () => {});
	}
}
export { hero, Button };
`;

describe("the MCP server", () => {
	let game;
	before(() => {
		game = mkdtempSync(join(tmpdir(), "create-melonjs-mcp-"));
		installMelon(game);
		mkdirSync(join(game, "src"));
		writeFileSync(
			join(game, "package.json"),
			JSON.stringify({ name: "game", dependencies: { melonjs: "*" } }),
		);
		writeFileSync(join(game, "src", "mistakes.ts"), MISTAKES);
		writeFileSync(join(game, "src", "before.ts"), BEFORE_INIT);
	});
	after(() => {
		rmSync(game, { recursive: true, force: true });
	});

	it("speaks the protocol version the client asks for, else its latest", async () => {
		const init = (version) =>
			answer(
				{
					jsonrpc: "2.0",
					id: 1,
					method: "initialize",
					params: { protocolVersion: version },
				},
				{ dir: game, version: "9.9.9" },
			);
		assert.equal(
			(await init("2025-06-18"))?.result.protocolVersion,
			"2025-06-18",
		);
		const latest = await init("1999-01-01");
		assert.equal(latest?.result.protocolVersion, "2025-11-25");
		assert.equal(latest?.result.serverInfo.version, "9.9.9");
		assert.ok(latest?.result.capabilities.tools);
	});

	it("answers no notification, and refuses an unknown method or tool", async () => {
		const server = { dir: game, version: "0" };
		assert.equal(
			await answer(
				{ jsonrpc: "2.0", method: "notifications/initialized" },
				server,
			),
			null,
		);
		assert.equal(
			(await answer({ jsonrpc: "2.0", id: 2, method: "nope" }, server))?.error
				.code,
			-32601,
		);
		assert.equal(
			(
				await answer(
					{
						jsonrpc: "2.0",
						id: 3,
						method: "tools/call",
						params: { name: "nope" },
					},
					server,
				)
			)?.error.code,
			-32602,
		);
	});

	it("lists its tools, each with a schema", async () => {
		const out = await answer(
			{ jsonrpc: "2.0", id: 1, method: "tools/list" },
			{ dir: game, version: "0" },
		);
		const tools = out?.result.tools ?? [];
		assert.deepEqual(
			tools.map((t) => t.name),
			[
				"create_game",
				"list_plugins",
				"add_plugins",
				"search_docs",
				"read_doc",
				"lookup_api",
				"read_example",
				"check_game",
				"run_game",
				"inspect_game",
				"stop_game",
			],
		);
		for (const t of tools) {
			assert.equal(t.inputSchema.type, "object", t.name);
			assert.ok(t.description.length > 40, t.name);
		}
	});

	it("finds the mistakes melonJS does not report", async () => {
		const { text } = await tool(game, "check_game");
		const at = (file, line, rule) =>
			assert.ok(
				text.includes(`src/${file}:${String(line)} [${rule}`),
				`${file}:${line} ${rule}\n${text}`,
			);
		at("mistakes.ts", 3, "init-not-awaited");
		at("mistakes.ts", 6, "absolute-asset-path");
		at("mistakes.ts", 7, "audio-src-file");
		at("mistakes.ts", 9, "audio-init-after-preload");
		at("mistakes.ts", 10, "deprecated");
		at("mistakes.ts", 17, "z-property");
		at("mistakes.ts", 1, "deprecated");
		at("mistakes.ts", 19, "deprecated, possibly");
		at("before.ts", 4, "built-before-init");
		at("before.ts", 10, "pointer-kinematic");
		// the line under melonjs-check-ignore
		assert.ok(!text.includes("src/mistakes.ts:12 "), text);
		assert.match(text, /`pool\.register` is deprecated: since 18\.0\.0/);
	});

	it("finds nothing in a game made from the template, 2D or 3D", () => {
		for (const dimension of ["2d", "3d"]) {
			const dir = join(
				mkdtempSync(join(tmpdir(), "create-melonjs-clean-")),
				"clean-game",
			);
			try {
				scaffold(dir, "clean-game", new Map(), dimension);
				installMelon(dir);
				const { findings, files } = checkGame(dir);
				assert.ok(files >= 5);
				assert.deepEqual(findings, [], dimension);
			} finally {
				rmSync(join(dir, ".."), { recursive: true, force: true });
			}
		}
	});

	it("looks up the installed API: inherited members, namespaces, instances, deprecations", async () => {
		const index = apiIndex(
			/** @type {NonNullable<ReturnType<typeof findMelon>>} */ (
				findMelon(game)
			),
		);
		assert.equal(lookup(index, "Sprite.addPostEffect")[0]?.owner, "Renderable");
		assert.equal(lookup(index, "loader.preload")[0]?.kind, "function");
		assert.equal(lookup(index, "pool.register")[0]?.owner, "ObjectPool");

		const register = await tool(game, "lookup_api", { name: "pool.register" });
		assert.match(register.text, /DEPRECATED: since 18\.0\.0/);
		assert.match(register.text, /register\(className: string/);
		const typo = await tool(game, "lookup_api", { name: "loader.prelod" });
		assert.match(typo.text, /loader\.preload/);
	});

	it("finds what a namespace re-exports whole, and tells what a class has", async () => {
		// `input` gathers the keyboard's functions with `export * from`
		const bindKey = await tool(game, "lookup_api", { name: "input.bindKey" });
		assert.match(bindKey.text, /bindKey: \(keyCode: number, action: string/);
		const rect = await tool(game, "lookup_api", { name: "Rect" });
		assert.match(
			rect.text,
			/`new Rect\(x: number, y: number, w: number, h: number\);`/,
		);
		assert.match(rect.text, /Methods: .*\boverlaps\b/);
		// a getter is a property
		assert.match(rect.text, /Properties: .*\bleft\b/);
		assert.doesNotMatch(rect.text, /Methods: .*\bleft\b/);
		assert.match(rect.text, /Extends Polygon/);
	});

	it("ranks the guide made for a question first", async () => {
		for (const [query, guide] of [
			["bind a key to an action", "melonjs-input"],
			["collision callback", "melonjs-physics"],
			["camera follow player", "melonjs-camera-and-drawing"],
			["sound does not play", "melonjs-audio"],
		]) {
			const { text } = await tool(game, "search_docs", { query, limit: 3 });
			assert.match(
				text,
				new RegExp(`The guides for it: ${guide}`),
				`${query}\n${text}`,
			);
			assert.match(
				text.split("\n## ")[1] ?? "",
				new RegExp(`^${guide}:`),
				`${query}\n${text}`,
			);
		}
	});

	it("answers from the installed guides", async () => {
		const pkg = JSON.parse(readFileSync(join(MELON, "package.json"), "utf8"));
		const found = await tool(game, "search_docs", {
			query: "sprite animation",
			limit: 3,
		});
		assert.match(
			found.text,
			new RegExp(`melonJS ${RegExp.escape(pkg.version)} \\(installed`),
		);
		assert.match(found.text, /## melonjs-sprites-and-animation/);

		const listed = await tool(game, "read_doc");
		assert.match(listed.text, /- melonjs: /);
		// one short line a guide, not its whole description
		for (const line of listed.text
			.split("\n")
			.filter((l) => l.startsWith("- "))) {
			assert.ok(line.length < 260, line);
			assert.doesNotMatch(line, /Triggers on/);
		}
		const section = await tool(game, "read_doc", {
			skill: "audio",
			section: "Two setup rules",
		});
		assert.ok(
			section.text.startsWith("## Two setup rules"),
			section.text.slice(0, 80),
		);
		const missing = await tool(game, "read_doc", {
			skill: "audio",
			section: "nothing like it",
		});
		assert.ok(missing.isError);
		assert.match(missing.text, /Its sections: /);
	});

	it("creates a game, and says where its files are", async () => {
		const parent = mkdtempSync(join(tmpdir(), "create-melonjs-new-"));
		const registry = process.env.npm_config_registry;
		// no registry: the template's versions, at once
		process.env.npm_config_registry = "http://127.0.0.1:9/";
		try {
			const { text, isError } = await tool(parent, "create_game", {
				folder: "new-game",
				install: false,
				git: false,
			});
			assert.ok(!isError, text);
			assert.ok(text.startsWith("  "), text.slice(0, 40));
			assert.match(
				text,
				new RegExp(
					`The game is in ${join(parent, "new-game").replace(/[\\\\.]/g, "\\\\$&")}:`,
				),
			);
			assert.match(text, /src\/index\.ts: where it starts/);
			assert.match(text, /check_game\(/);
			assert.ok(!text.includes("Camera3d"), text);
			const flat = readFileSync(
				join(parent, "new-game", "src", "index.ts"),
				"utf8",
			);
			assert.ok(!flat.includes("Camera3d"));

			// in 3D: its own files, and the 3D guide first
			const made = await tool(parent, "create_game", {
				folder: "new-3d-game",
				dimension: "3d",
				install: false,
				git: false,
			});
			assert.ok(!made.isError, made.text);
			assert.match(made.text, /a 3D game/);
			assert.match(made.text, /src\/scripts\/renderables\/cube\.ts/);
			assert.match(made.text, /read_doc\(\{ skill: "melonjs-3d" \}\) first/);
			assert.match(
				readFileSync(join(parent, "new-3d-game", "src", "index.ts"), "utf8"),
				/cameraClass: Camera3d/,
			);
			const again = await tool(parent, "create_game", {
				folder: "new-game",
				install: false,
			});
			assert.ok(again.isError);
		} finally {
			if (registry === undefined) {
				delete process.env.npm_config_registry;
			} else {
				process.env.npm_config_registry = registry;
			}
			rmSync(parent, { recursive: true, force: true });
		}
	});

	it("adds a plugin to a game", async () => {
		const dir = join(
			mkdtempSync(join(tmpdir(), "create-melonjs-add-")),
			"game",
		);
		try {
			scaffold(dir, "game", new Map());
			const { text, isError } = await tool(dir, "add_plugins", {
				plugins: ["debug"],
				install: false,
			});
			assert.ok(!isError, text);
			assert.match(text, /debug: registered in src\/index\.ts/);
			assert.match(
				readFileSync(join(dir, "src", "index.ts"), "utf8"),
				/DebugPanelPlugin/,
			);
		} finally {
			rmSync(join(dir, ".."), { recursive: true, force: true });
		}
	});

	it("reads what each example's meta.ts says, a list of them too", () => {
		const [one] = parseMeta(
			readFileSync(join(REPOSITORY, EXAMPLES, "clipping", "meta.ts"), "utf8"),
			"clipping",
		);
		assert.equal(one.slug, "clipping");
		assert.equal(one.description, "Nested and animated `Container` clipping.");
		assert.deepEqual(one.tags, ["Demo", "2D", "Rendering"]);
		const two = parseMeta(
			readFileSync(join(REPOSITORY, EXAMPLES, "gltf", "meta.ts"), "utf8"),
			"gltf",
		);
		assert.deepEqual(
			two.map((e) => [e.slug, e.module]),
			[
				["gltf", "ExampleGltf.tsx"],
				["gltf-character", "ExampleGltfCharacter.tsx"],
			],
		);
	});

	it("finds an example by its address, its title or words of it", async () => {
		const source = localSource();
		const { ref, files } = await release(source, "20.21.0");
		const examples = await catalog(source, ref, files);
		// a folder without a meta.ts is code that examples share
		const slugs = readdirSync(join(REPOSITORY, EXAMPLES), {
			withFileTypes: true,
		})
			.filter((e) => e.isDirectory())
			.map((e) => join(REPOSITORY, EXAMPLES, e.name, "meta.ts"))
			.filter((meta) => existsSync(meta))
			.flatMap((meta) => readFileSync(meta, "utf8").match(/\bslug:/g));
		assert.equal(examples.length, slugs.length);
		const find = (q) => findExample(examples, q).map((e) => e.slug);
		assert.deepEqual(find("platformer"), ["platformer"]);
		assert.deepEqual(find("Whac-A-Mole"), ["whac-a-mole"]);
		assert.deepEqual(find("gltf-character"), ["gltf-character"]);
		assert.deepEqual(find("3d platformer"), ["platformer-3d"]);
		assert.ok(find("physics").length > 3);
		// a dimension, a kind: the example's tags
		const tagged = (q, tag) =>
			findExample(examples, q).every((e) => e.tags.includes(tag));
		assert.ok(tagged("3d", "3D") && tagged("2d", "2D"));
		assert.ok(tagged("3d games", "Game") && tagged("2d demos", "Demo"));
		assert.deepEqual(find("2d platformers"), [
			"ldtk-platformer",
			"platformer",
			"platformer-matter",
		]);
		// a tag word is not found in other words
		const box = {
			folder: "box",
			slug: "box",
			title: "Box",
			description: "Stacked crates on Box2D, through a Camera3d",
			tags: ["Demo", "3D", "Physics"],
			module: "",
		};
		assert.deepEqual(
			findExample([...examples, box], "2d physics").map((e) => e.slug),
			find("2d physics"),
		);
		assert.ok(findExample([...examples, box], "3d").includes(box));
		assert.deepEqual(find("no such thing"), []);
	});

	it("gives the code an example shares with another along with its own", async () => {
		const source = localSource();
		const { ref, files } = await release(source, "20.21.0");
		const examples = await catalog(source, ref, files);
		assert.ok(!examples.some((e) => e.slug === "racing"));
		for (const slug of ["toy-car-race", "pocket-racers"]) {
			const [game] = findExample(examples, slug);
			const text = await readExample(source, ref, files, game);
			assert.match(text, /^- \.\.\/racing\/Race\.ts \(/m);
			const race = await readExampleFile(
				source,
				ref,
				files,
				game,
				"../racing/Race.ts",
			);
			assert.match(race, /export class Race\b/);
		}
		// and nothing of the others for one that shares nothing
		const [mole] = findExample(examples, "whac-a-mole");
		assert.doesNotMatch(
			await readExample(source, ref, files, mole),
			/^- \.\.\//m,
		);
	});

	it("gives an example's code whole, and only the assets it loads", async () => {
		const source = localSource();
		const { ref, files } = await release(source, "20.21.0");
		const examples = await catalog(source, ref, files);
		const [mole] = findExample(examples, "whac-a-mole");
		const text = await readExample(source, ref, files, mole);
		assert.match(text, /^# Whac-A-Mole \(whac-a-mole\), melonJS 20\.21\.0/);
		assert.match(text, /- ExampleWhacAMole\.ts \([\d.]+ KB, starts it\)/);
		assert.match(text, /## mole\.ts\n```ts\n/);
		assert.doesNotMatch(text, /read it with `file`/);
		assert.match(text, /- public\/assets\/whac-a-mole\/fnt\/PressStart2P\.fnt/);
		assert.match(text, /- public\/assets\/whac-a-mole\/sfx\/: 4 \(mp3, ogg\)/);
		// the copies in its own folder are not what it loads
		assert.doesNotMatch(text, /^- assets\//m);
		// code in an assets folder is code; a Tiled tileset (.tsx) is not
		const [three] = findExample(examples, "platformer-3d");
		assert.match(
			await readExample(source, ref, files, three),
			/- assets\/manifest\.ts /,
		);
		const [platformer] = findExample(examples, "platformer");
		assert.doesNotMatch(
			await readExample(source, ref, files, platformer),
			/^- assets\/map\/tileset\.tsx/m,
		);
		// a large one: what fits, the rest to read one by one
		const [big] = findExample(examples, "earth-defender");
		const long = await readExample(source, ref, files, big);
		assert.match(long, /read it with `file`/);
		assert.ok(long.length < 60000, String(long.length));
		const later = /- (\S+) \([\d.]+ KB, read it with `file`\)/.exec(long)[1];
		const file = await readExampleFile(source, ref, files, big, later);
		assert.ok(
			file.includes(
				readFileSync(
					join(REPOSITORY, EXAMPLES, big.folder, later),
					"utf8",
				).trimEnd(),
			),
		);
		// an asset as text, an image as its address
		assert.match(
			await readExampleFile(
				source,
				ref,
				files,
				platformer,
				"public/assets/platformer/map/map1.tmx",
			),
			/<map /,
		);
		assert.match(
			await readExampleFile(
				source,
				ref,
				files,
				platformer,
				"public/assets/platformer/img/clouds.png",
			),
			/is not text .* downloads from https:\/\/example\.test\/20\.21\.0\/packages\/examples\/public\/assets\/platformer\/img\/clouds\.png/,
		);
		await assert.rejects(
			readExampleFile(source, ref, files, platformer, "nothing.ts"),
			/platformer has no file nothing\.ts/,
		);
	});

	it("reads the examples of the installed release, else master's", async () => {
		const installed = findMelon(game)?.version;
		const listed = await tool(
			game,
			"read_example",
			{},
			{ examples: localSource() },
		);
		assert.equal(listed.isError, false);
		assert.match(
			listed.text,
			new RegExp(`^The examples of melonJS ${RegExp.escape(installed)}, \\d+:`),
		);
		// games first
		// under a heading for each kind and dimension, which their tags do not repeat
		assert.match(listed.text, /\n\n## 2D games \(\d+\)\n- /);
		assert.match(listed.text, /\n\n## 3D games \(\d+\)\n- /);
		assert.match(listed.text, /\n\n## 2D demos \(\d+\)\n- /);
		assert.match(listed.text, /- platformer: Platformer: .*\[Platformer, /);
		const untagged = await tool(
			game,
			"read_example",
			{ example: "hello world" },
			{ examples: localSource([installed]) },
		);
		assert.match(
			untagged.text,
			/has no release tag on GitHub: these are the examples of master/,
		);
		assert.match(
			untagged.text,
			/# Hello World \(hello-world\), melonJS master/,
		);
		const several = await tool(
			game,
			"read_example",
			{ example: "physics" },
			{ examples: localSource() },
		);
		assert.match(
			several.text,
			/^\d+ examples have "physics": read one by its address\n\n## 2D games/,
		);
		const none = await tool(
			game,
			"read_example",
			{ example: "zzz" },
			{ examples: localSource() },
		);
		assert.equal(none.isError, true);
		assert.match(none.text, /no example matches "zzz"/);
	});

	it("serves over stdio, one message a line, stdout for the protocol alone", async () => {
		const server = spawn(process.execPath, [BIN, "mcp", "--project", game]);
		const lines = [];
		let buffer = "";
		server.stdout.on("data", (data) => {
			buffer += data;
		});
		const message = (id, method, params) =>
			`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`;
		server.stdin.write(
			message(1, "initialize", {
				protocolVersion: "2025-06-18",
				capabilities: {},
				clientInfo: { name: "test", version: "1" },
			}),
		);
		server.stdin.write(
			`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
		);
		// a message split across writes
		const call = message(2, "tools/call", {
			name: "lookup_api",
			arguments: { name: "Application" },
		});
		server.stdin.write(call.slice(0, 20));
		server.stdin.write(call.slice(20));
		server.stdin.end();
		const code = await new Promise((done) => server.on("close", done));
		assert.equal(code, 0);
		for (const line of buffer.trim().split("\n")) {
			lines.push(JSON.parse(line));
		}
		assert.deepEqual(
			lines.map((l) => l.id),
			[1, 2],
		);
		assert.match(lines[1].result.content[0].text, /## Application \(class/);
	});
});
