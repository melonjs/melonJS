import { existsSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { add } from "./add.js";
import { apiIndex, classMembers, findMelon, lookup, suggest } from "./api.js";
import { checkGame } from "./check.js";
import { create } from "./create.js";
import { loadSkills, readSection, search, sections } from "./docs.js";
import {
	catalog,
	findExample,
	githubSource,
	listing,
	readExample,
	readExampleFile,
	release,
} from "./examples.js";
import { guideOf, PLUGINS } from "./plugins.js";
import { Runner } from "./run.js";
import { collect } from "./term.js";
import { latestVersion } from "./tools.js";

/** the protocol versions this server speaks, the latest first */
const VERSIONS = [
	"2025-11-25",
	"2025-06-18",
	"2025-03-26",
	"2024-11-05",
	"2024-10-07",
];

const INSTRUCTIONS = `Tools for making a melonJS game. create_game makes a new one from the official template; add_plugins installs melonJS plugins in a game and registers them. search_docs and read_doc answer from melonJS's guides (its skills), lookup_api from its API, and read_example gives the code of its examples (complete games and demos), all for the version of melonJS the game has installed: read them rather than guessing an API. check_game finds the mistakes melonJS does not report (a missing \`await app.init()\`, absolute asset paths, deprecated calls...). run_game runs the game and opens it with its inspector, whose tools (game_overview, scene_tree, find_nodes, screenshot, press_keys, console_messages...) come with this server once it runs: run the game and look at it before saying it works.`;

/** the API of each installed melonJS, indexed once */
const indexes = new Map();

/** where the examples are read from, unless the server says otherwise */
const github = githubSource();

/**
 * @typedef {object} Tool
 * @property {string} name - its name
 * @property {string} description - what it does, for the assistant
 * @property {object} inputSchema - its arguments, as a JSON schema
 * @property {object} annotations - hints for the client
 * @property {(args: any, project: string, server: Server) => Promise<string | { content: any[] }>} run - what it does: its answer's text, or the answer whole
 */

/**
 * @typedef {object} Server
 * @property {string} dir - the folder the tools work in
 * @property {string} version - this package's version
 * @property {import("./examples.js").Source} [examples] - where the examples are read from (default: GitHub)
 * @property {boolean} [allowEdits] - offer the inspector's `set_value`, which changes values in the game
 * @property {Runner} [runner] - the game running, made on first use
 */

/**
 * The game running, for a server: made on first use.
 * @param {Server} server - the server
 * @returns {Runner}
 */
function runnerOf(server) {
	server.runner ??= new Runner({
		version: server.version,
		allowEdits: server.allowEdits === true,
	});
	return server.runner;
}

const project = {
	type: "string",
	description:
		"the game's folder, relative to the server's or absolute (default: the server's folder)",
};

/**
 * The tools.
 * @type {Tool[]}
 */
export const TOOLS = [
	{
		name: "create_game",
		description:
			"Make a new melonJS game in a new folder, from the official template: TypeScript, Vite, the latest melonJS, the inspector in development, an optional Electron build. 2D, or 3D (a Camera3d, lights, a glTF model on a floor). Installs its dependencies unless told not to.",
		inputSchema: {
			type: "object",
			properties: {
				folder: {
					type: "string",
					description:
						"the new game's folder, which must not exist or be empty; its name names the game",
				},
				dimension: {
					type: "string",
					enum: ["2d", "3d"],
					description:
						"2d: a 2D game (a camera in pixels, a text on screen); 3d: a 3D game, for a perspective view, meshes or glTF models (a Camera3d, a sun and a soft light, a floor, a turning cube from data/model/cube.glb). Default: 2d",
				},
				install: {
					type: "boolean",
					description: "install the dependencies (default: true)",
				},
				git: {
					type: "boolean",
					description:
						"create a git repository (default: true, false inside a repository)",
				},
			},
			required: ["folder"],
		},
		annotations: {
			title: "Create a melonJS game",
			readOnlyHint: false,
			destructiveHint: false,
			openWorldHint: true,
		},
		run: async (args, dir) => {
			const { code, text } = await collect(() =>
				create({
					folder: resolve(dir, args.folder),
					dimension: args.dimension === "3d" ? "3d" : "2d",
					yes: true,
					install: args.install ?? true,
					git: args.git,
				}),
			);
			if (code !== 0) {
				throw new Error(clean(text));
			}
			const game = resolve(dir, args.folder);
			const files =
				args.dimension === "3d"
					? `- src/index.ts: where it starts: new Application with cameraClass: Camera3d, await app.init(), the plugins, the assets, the screens
- src/manifest.ts: the assets to load, from src/data/ (paths relative: data/...), the model data/model/cube.glb among them
- src/scripts/stage/play.ts: the play screen, built in onResetEvent: the lights, the floor, the cube, the camera (orbit), a text; title.ts: the title screen
- src/scripts/renderables/cube.ts: the cube, a GLTFModel turning in update(dt)`
					: `- src/index.ts: where it starts: new Application, await app.init(), the plugins, the assets, the screens
- src/manifest.ts: the assets to load, from src/data/ (paths relative: data/...)
- src/scripts/stage/play.ts: the play screen, built in onResetEvent; title.ts: the title screen`;
			const guide =
				args.dimension === "3d"
					? `read_doc({ skill: "melonjs-3d" }) first: y goes down and z away from the camera, the inverse of OpenGL. read_doc({ skill: "melonjs" }) says which other guide covers the task`
					: `read_doc({ skill: "melonjs" }) says which guide covers the task`;
			return `${clean(text)}

The game is in ${game}:
${files}
- npm run dev serves it; npm run build checks the types and builds it

Before writing its code, ${guide}; check_game({ project: ${JSON.stringify(game)} }) checks it after.`;
		},
	},
	{
		name: "list_plugins",
		description:
			"List the official melonJS plugins add_plugins can add, with what each one does.",
		inputSchema: { type: "object", properties: {} },
		annotations: { title: "List melonJS plugins", readOnlyHint: true },
		run: async () =>
			PLUGINS.map(
				(entry) =>
					`- ${entry.id} (${entry.pkg}): ${entry.about}. ${entry.register === undefined ? "Installed; its setup is printed." : `Installed and registered${entry.register.devOnly === true ? " in development only" : ""}.`} Guide: ${guideOf(entry)}`,
			).join("\n"),
	},
	{
		name: "add_plugins",
		description:
			"Install melonJS plugins in a game at their latest version, and register them in its entry file after `await app.init()` and before the assets load, where that is safe; for the others the lines to write are returned.",
		inputSchema: {
			type: "object",
			properties: {
				plugins: {
					type: "array",
					items: { type: "string" },
					description: "the plugins, by id (see list_plugins) or package name",
				},
				project,
				install: {
					type: "boolean",
					description:
						"install them (default: true); false only registers plugins installed already",
				},
			},
			required: ["plugins"],
		},
		annotations: {
			title: "Add melonJS plugins",
			readOnlyHint: false,
			destructiveHint: false,
			openWorldHint: true,
		},
		run: async (args, dir) => {
			if (!Array.isArray(args.plugins) || args.plugins.length === 0) {
				throw new Error("name at least one plugin: see list_plugins");
			}
			const { code, text } = await collect(() =>
				add({
					plugins: args.plugins.map(String),
					list: false,
					install: args.install ?? true,
					dir,
				}),
			);
			if (code !== 0) {
				throw new Error(clean(text));
			}
			return clean(text);
		},
	},
	{
		name: "search_docs",
		description:
			"Search melonJS's guides (the skills that ship with the engine, one per subsystem, each with a table of symptoms and their causes) for the version the game has installed, and its API names. Returns the best sections, to read with read_doc.",
		inputSchema: {
			type: "object",
			properties: {
				query: {
					type: "string",
					description:
						"what to find, in words: `sprite animation`, `audio not playing`, `Camera3d shadows`",
				},
				limit: {
					type: "number",
					description: "how many sections (default: 6, at most 20)",
				},
				project,
			},
			required: ["query"],
		},
		annotations: {
			title: "Search the melonJS guides",
			readOnlyHint: true,
			openWorldHint: true,
		},
		run: async (args, dir) => {
			const { skills, version, from } = await loadSkills(dir);
			const limit = Math.min(Math.max(Number(args.limit ?? 6), 1), 20);
			const results = search(skills, String(args.query), limit);
			// the guides that answer best, by their two best sections: a
			// long guide does not win by its length
			const bySkill = new Map();
			for (const { section, score } of search(
				skills,
				String(args.query),
				300,
			)) {
				const best = bySkill.get(section.skill) ?? [];
				if (best.length < 2) {
					best.push(score);
					bySkill.set(section.skill, best);
				}
			}
			const guides = [...bySkill]
				.map(([name, [first, second = 0]]) => [name, first + second / 2])
				.sort((x, y) => y[1] - x[1])
				.slice(0, 3)
				.map(([name]) => name);
			const lines = [
				`melonJS ${version} (${from === "installed" ? "installed in the game" : "latest on npm: none is installed"})`,
				...(guides.length > 0
					? [
							`The guides for it: ${guides.join(", ")} (read_doc({ skill }) reads one whole)`,
						]
					: []),
				"",
			];
			if (results.length === 0) {
				lines.push(
					"Nothing found: read_doc without arguments lists the guides.",
				);
			}
			for (const { section, excerpt } of results) {
				lines.push(
					`## ${section.skill}: ${section.heading.replace(/^#+\s*/, "")}`,
					`read_doc({ skill: ${JSON.stringify(section.skill)}, section: ${JSON.stringify(section.heading.replace(/^#+\s*/, ""))} })`,
					`> ${excerpt}`,
					"",
				);
			}
			const melon = findMelon(dir);
			if (melon !== null) {
				const index = apiIndexOf(melon);
				const words = String(args.query)
					.split(/\s+/)
					.filter((w) => w.length > 2);
				const names = [
					...new Set(
						words.flatMap((w) =>
							suggest(index, w).filter((n) => !n.includes(".")),
						),
					),
				].slice(0, 12);
				if (names.length > 0) {
					lines.push(`API names: ${names.join(", ")} (see lookup_api)`);
				}
			}
			return lines.join("\n").trim();
		},
	},
	{
		name: "read_doc",
		description:
			"Read a melonJS guide (skill), or one of its sections, for the version the game has installed. Without a skill, lists them: start at `melonjs`, which says which one to read for a task.",
		inputSchema: {
			type: "object",
			properties: {
				skill: {
					type: "string",
					description:
						"the guide: `melonjs`, `melonjs-audio`, `melonjs-physics`...",
				},
				section: {
					type: "string",
					description: "words of a heading in it, to read that section alone",
				},
				project,
			},
		},
		annotations: {
			title: "Read a melonJS guide",
			readOnlyHint: true,
			openWorldHint: true,
		},
		run: async (args, dir) => {
			const { skills, version } = await loadSkills(dir);
			if (args.skill === undefined || args.skill === "") {
				return [
					`The guides of melonJS ${version}:`,
					"",
					...skills.map((s) => `- ${s.name}: ${summary(s.description)}`),
				].join("\n");
			}
			const wanted = String(args.skill).toLowerCase();
			const skill =
				skills.find((s) => s.name === wanted) ??
				skills.find((s) => s.name === `melonjs-${wanted}`);
			if (skill === undefined) {
				throw new Error(
					`no guide named ${String(args.skill)}: ${skills.map((s) => s.name).join(", ")}`,
				);
			}
			if (args.section !== undefined && args.section !== "") {
				const text = readSection(skill, String(args.section));
				if (text === null) {
					const headings = sections(skill).map((x) =>
						x.heading.replace(/^#+\s*/, ""),
					);
					throw new Error(
						`no section of ${skill.name} has "${String(args.section)}" in its heading. Its sections: ${headings.join(" | ")}`,
					);
				}
				return text.trim();
			}
			return skill.text.trim();
		},
	},
	{
		name: "lookup_api",
		description:
			"Look up a melonJS class, function or member in the version the game has installed: its signature, its documentation, and whether it is deprecated. Takes `Application`, `Sprite.setCurrentAnimation` (found on a parent class too), `loader.preload`, `pool.register`.",
		inputSchema: {
			type: "object",
			properties: {
				name: {
					type: "string",
					description:
						"the name: `Class`, `Class.member`, `namespace.function`",
				},
				project,
			},
			required: ["name"],
		},
		annotations: { title: "Look up the melonJS API", readOnlyHint: true },
		run: async (args, dir) => {
			const melon = findMelon(dir);
			if (melon === null) {
				throw new Error(
					`melonjs is not installed in ${dir}: install it (npm install), or see https://melonjs.github.io/melonJS/llms.txt`,
				);
			}
			const index = apiIndexOf(melon);
			const name = String(args.name);
			const found = lookup(index, name);
			if (found.length === 0) {
				const close = suggest(index, name);
				return `${name} is not in melonJS ${index.version}.${close.length > 0 ? ` Close names: ${close.join(", ")}` : ""}`;
			}
			return found
				.map((d) =>
					[
						`## ${d.owner === null ? d.name : `${d.owner}.${d.name}`} (${d.kind}, melonJS ${index.version}, ${d.file})`,
						...(d.deprecated === null ? [] : [`DEPRECATED: ${d.deprecated}`]),
						"```ts",
						d.signature,
						"```",
						d.doc.replace(/^@(category|ignore|internal)\b.*$\n?/gm, "").trim(),
						...(d.kind === "class" || d.kind === "interface"
							? classSummary(index, d.name)
							: []),
					].join("\n"),
				)
				.join("\n\n");
		},
	},
	{
		name: "read_example",
		description:
			"Read one of melonJS's examples, at the release the game has installed: complete games (platformers, a shoot-'em-up, physics puzzles, a 3D platformer...) and demos of one feature each. Without an example, lists them with what each shows, the 2D games, the 3D games, the 2D demos... With words (`3d`, `2d platformer`, `physics tiled`), lists those that have them all: a word that is a tag (2d, 3d, game, demo, physics, tiled...) is the example's tag. With one, returns its code (all of a small one; of a large one, its entry file and what fits, the rest to read with `file`) and its assets. Read from GitHub.",
		inputSchema: {
			type: "object",
			properties: {
				example: {
					type: "string",
					description:
						"the example: its address (`platformer`, `whac-a-mole`), or words of its title, tags or description to find it or narrow the list (`3d`, `2d platformer`, `3d game`)",
				},
				file: {
					type: "string",
					description:
						"one of its files, as the example's answer lists it: `entities/player.ts`, `public/assets/platformer/map/map1.tmx`",
				},
				project,
			},
		},
		annotations: {
			title: "Read a melonJS example",
			readOnlyHint: true,
			openWorldHint: true,
		},
		run: async (args, dir, server) => {
			const source = server.examples ?? github;
			const version =
				findMelon(dir)?.version ?? (await latestVersion("melonjs"));
			const { ref, files } = await release(source, version);
			const examples = await catalog(source, ref, files);
			const note =
				ref === version
					? ""
					: `melonJS ${version} has no release tag on GitHub: these are the examples of master, which may differ from it.\n\n`;
			if (args.example === undefined || args.example === "") {
				return `${note}${[
					`The examples of melonJS ${ref}, ${String(examples.length)}: read_example({ example }) reads one, by its address, and words narrow the list (\`3d\`, \`2d platformer\`). Each plays at https://melonjs.github.io/melonJS/examples/<address>/`,
					"",
					...listing(examples),
				].join("\n")}`;
			}
			const found = findExample(examples, String(args.example));
			if (found.length === 0) {
				throw new Error(
					`no example matches "${String(args.example)}": read_example without an example lists them`,
				);
			}
			if (found.length > 1) {
				return [
					`${String(found.length)} examples have "${String(args.example)}": read one by its address`,
					"",
					...listing(found),
				].join("\n");
			}
			if (args.file !== undefined && args.file !== "") {
				return `${note}${await readExampleFile(source, ref, files, found[0], String(args.file))}`;
			}
			return `${note}${await readExample(source, ref, files, found[0])}`;
		},
	},
	{
		name: "check_game",
		description:
			"Check a melonJS game's code for the mistakes melonJS runs without reporting: a missing `await app.init()`, renderables built before it, absolute asset paths (which break once served from a folder), an audio `src` naming a file, `audio.init()` after the preload, `this.z`, pointer events on a kinematic object, and the use of anything the installed melonJS deprecates. Each finding names the guide that explains it.",
		inputSchema: { type: "object", properties: { project } },
		annotations: { title: "Check a melonJS game", readOnlyHint: true },
		run: async (_, dir) => {
			if (!existsSync(dir)) {
				throw new Error(`no folder ${dir}`);
			}
			const { findings, files, version } = checkGame(dir);
			const head = `${String(files)} files checked${version === null ? " (melonjs is not installed: deprecated calls were not looked for)" : ` against melonJS ${version}`}`;
			if (findings.length === 0) {
				return `${head}: nothing found.`;
			}
			return [
				`${head}: ${String(findings.length)} found. A line with \`melonjs-check-ignore\` on it or above it is left out.`,
				"",
				...findings.map(
					(f) =>
						`${f.file}:${String(f.line)} [${f.rule}${f.certain ? "" : ", possibly"}] ${f.message} (guide: ${f.skill})`,
				),
			].join("\n");
		},
	},
	{
		name: "run_game",
		description:
			"Run a melonJS game and open it with its inspector, to see it work: starts the game's dev server (Vite), or uses the one the user runs already, then opens the game in a browser driven by the inspector's MCP server, from the @melonjs/inspector-plugin the game installed (every game create_game makes has it). The inspector's tools then come with this server: game_overview, scene_tree, find_nodes, inspect_node, screenshot, press_keys, click_game, step_frames, trace_values, console_messages... The dev server reloads the game when its files change. Returns the game's address, which the user can open to play it, and an overview of the game running. Run the game and look at it before saying it works.",
		inputSchema: {
			type: "object",
			properties: {
				project,
				url: {
					type: "string",
					description:
						"where the game is served already, by a server of its own: opened as it is, and no dev server is started",
				},
				headed: {
					type: "boolean",
					description:
						"show the browser's window, for the user to watch, or to play between two calls (default: false)",
				},
				seed: {
					type: "integer",
					description:
						"draw Math.random from this seed: the game gets the same random numbers on every run",
				},
				width: {
					type: "integer",
					description: "the window's width, in CSS pixels (1280)",
				},
				height: {
					type: "integer",
					description: "the window's height, in CSS pixels (800)",
				},
			},
		},
		annotations: {
			title: "Run a melonJS game",
			readOnlyHint: false,
			destructiveHint: false,
			openWorldHint: false,
		},
		run: async (args, dir, server) => {
			const runner = runnerOf(server);
			const number = (value) =>
				typeof value === "number" && Number.isFinite(value) ? value : undefined;
			const { url, served, theirs, overview } = await runner.run(dir, {
				url:
					typeof args.url === "string" && args.url !== ""
						? args.url
						: undefined,
				headed: args.headed === true,
				seed: number(args.seed),
				width: number(args.width),
				height: number(args.height),
			});
			const names = runner.tools.map((tool) => tool.name);
			return [
				served
					? `The game runs at ${url}, on ${theirs ? "the dev server that ran already, the user's own, which stop_game leaves running" : "its dev server"}: the user can open it in a browser to play it. It reloads by itself when its files change.`
					: `The game at ${url} is open.`,
				`Its inspector is open on it, in a browser of its own${args.headed === true ? ", shown" : ""}. Its tools look inside the game and play it: ${names.join(", ")}. A client that does not list them reaches each with inspect_game({ tool, arguments }). stop_game stops the game.`,
				"",
				"The game now:",
				overview,
			].join("\n");
		},
	},
	{
		name: "inspect_game",
		description:
			"Call one of the inspector's tools on the game run_game opened, by its name: for a client that does not list them as tools of their own once the game runs. Without a tool, lists them, with what each takes.",
		inputSchema: {
			type: "object",
			properties: {
				tool: {
					type: "string",
					description:
						"the inspector's tool: game_overview, scene_tree, find_nodes, inspect_node, screenshot, press_keys, console_messages...",
				},
				arguments: {
					type: "object",
					description: "its arguments, as it takes them",
				},
			},
		},
		annotations: { title: "Use the game's inspector", readOnlyHint: false },
		run: async (args, _, server) => {
			const runner = runnerOf(server);
			const tools = runner.tools;
			if (tools.length === 0 || runner.game === null) {
				throw new Error(
					"No game is running: run_game({ project }) runs one and opens it with its inspector",
				);
			}
			if (typeof args.tool !== "string" || args.tool === "") {
				return [
					"The inspector's tools, for inspect_game({ tool, arguments }):",
					"",
					...tools.map(
						(tool) =>
							`- ${String(tool.name)}: ${String(tool.description)}\n  takes: ${JSON.stringify(tool.inputSchema?.properties ?? {})}`,
					),
				].join("\n");
			}
			if (!tools.some((tool) => tool.name === args.tool)) {
				throw new Error(
					`The inspector has no tool ${args.tool}: ${tools.map((tool) => tool.name).join(", ")}`,
				);
			}
			return runner.call(
				args.tool,
				typeof args.arguments === "object" && args.arguments !== null
					? args.arguments
					: {},
			);
		},
	},
	{
		name: "stop_game",
		description:
			"Stop the game run_game runs: close its browser, and stop the dev server run_game started (one the user ran already keeps running).",
		inputSchema: { type: "object", properties: {} },
		annotations: {
			title: "Stop the melonJS game",
			readOnlyHint: false,
			destructiveHint: false,
		},
		run: async (_, __, server) => {
			const stopped = await runnerOf(server).stop();
			if (stopped.length === 0) {
				return "No game was running.";
			}
			const said = stopped.join(", and ");
			return `${said[0].toUpperCase()}${said.slice(1)}.`;
		},
	},
];

/**
 * What a class has, for lookup_api: its constructor, its members, its parent.
 * @param {import("./api.js").ApiIndex} index - the declarations
 * @param {string} name - the class
 * @returns {string[]} lines
 */
function classSummary(index, name) {
	const { constructors, methods, properties, parent } = classMembers(
		index,
		name,
	);
	return [
		"",
		...constructors.map(
			(c) => `\`new ${name}${c.signature.replace(/^constructor/, "")}\``,
		),
		...(methods.length > 0 ? [`Methods: ${methods.join(", ")}`] : []),
		...(properties.length > 0 ? [`Properties: ${properties.join(", ")}`] : []),
		...(parent === null
			? []
			: [
					`Extends ${parent}: lookup_api({ name: "${parent}" }) for what it adds`,
				]),
	];
}

/**
 * A command's output for a tool's answer: no blank lines around it.
 * @param {string} text - the output
 * @returns {string}
 */
function clean(text) {
	return text.replace(/^\s*\n/, "").trimEnd();
}

/**
 * A guide's description, short: what it covers, without its trigger words.
 * @param {string} description - the description
 * @returns {string}
 */
function summary(description) {
	const covers = description.split(/\s*Triggers on:/)[0];
	const sentence = /^.{40,}?[.;](?=\s)/.exec(covers)?.[0] ?? covers;
	return sentence.length > 220 ? `${sentence.slice(0, 217)}...` : sentence;
}

/**
 * The API index of an installed melonJS, built once.
 * @param {{ root: string, version: string }} melon - the installed melonJS
 * @returns {import("./api.js").ApiIndex}
 */
function apiIndexOf(melon) {
	const key = `${melon.root}@${melon.version}`;
	if (!indexes.has(key)) {
		indexes.set(key, apiIndex(melon));
	}
	return indexes.get(key);
}

/**
 * Answer one JSON-RPC message.
 * @param {any} message - the message
 * @param {Server} server - its folder, its version
 * @returns {Promise<object | null>} the answer, null for a notification
 */
export async function answer(message, server) {
	const { id, method, params } = message ?? {};
	if (id === undefined || id === null) {
		return null;
	}
	const reply = (result) => ({ jsonrpc: "2.0", id, result });
	const fail = (code, text) => ({
		jsonrpc: "2.0",
		id,
		error: { code, message: text },
	});
	switch (method) {
		case "initialize": {
			const asked = params?.protocolVersion;
			return reply({
				protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
				// the inspector's tools come once a game runs
				capabilities: { tools: { listChanged: true } },
				serverInfo: {
					name: "create-melonjs",
					title: "melonJS",
					version: server.version,
				},
				instructions: INSTRUCTIONS,
			});
		}
		case "ping":
			return reply({});
		case "tools/list": {
			const inspector = await runnerOf(server).listFrom(server.dir);
			return reply({
				tools: [
					...TOOLS.map((tool) => ({
						name: tool.name,
						description: tool.description,
						inputSchema: tool.inputSchema,
						annotations: tool.annotations,
					})),
					...inspector.filter(
						(tool) => !TOOLS.some((own) => own.name === tool.name),
					),
				],
			});
		}
		case "tools/call": {
			const tool = TOOLS.find((t) => t.name === params?.name);
			const args = params?.arguments ?? {};
			try {
				if (tool === undefined) {
					// one of the inspector's, on the game running
					const runner = runnerOf(server);
					if (!runner.tools.some((t) => t.name === params?.name)) {
						return fail(-32602, `Unknown tool: ${String(params?.name)}`);
					}
					return reply(await runner.call(String(params.name), args));
				}
				const dir =
					typeof args.project === "string" && args.project !== ""
						? resolve(server.dir, args.project)
						: server.dir;
				const out = await tool.run(args, dir, server);
				return reply(
					typeof out === "string"
						? { content: [{ type: "text", text: out }] }
						: out,
				);
			} catch (error) {
				return reply({
					content: [
						{
							type: "text",
							text: error instanceof Error ? error.message : String(error),
						},
					],
					isError: true,
				});
			}
		}
		default:
			return fail(-32601, `Method not found: ${String(method)}`);
	}
}

/**
 * `create-melonjs mcp`: the MCP server, over stdio, one JSON message a line.
 * stdout carries the protocol alone: anything else printed goes to stderr.
 * @param {Server} server - the folder the tools work in, and the version
 * @returns {Promise<number>} the exit code, once the client is gone
 */
export function serve(server) {
	console.log = console.error;
	console.info = console.error;
	let queue = Promise.resolve();
	let pending = "";
	const send = (out) => {
		if (out !== null) {
			process.stdout.write(`${JSON.stringify(out)}\n`);
		}
	};
	// the game it runs ends with it
	const runner = runnerOf(server);
	runner.onToolsChanged = () => {
		send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
	};
	process.on("exit", () => {
		runner.close();
	});
	for (const signal of ["SIGINT", "SIGTERM"]) {
		process.once(signal, () => {
			runner.close();
			process.exit(0);
		});
	}
	process.stdin.setEncoding("utf8");
	process.stdin.on("data", (chunk) => {
		pending += chunk;
		let at;
		while ((at = pending.indexOf("\n")) >= 0) {
			const line = pending.slice(0, at).trim();
			pending = pending.slice(at + 1);
			if (line === "") {
				continue;
			}
			// one at a time, in order: the tools share the output collector
			queue = queue.then(async () => {
				let message;
				try {
					message = JSON.parse(line);
				} catch {
					send({
						jsonrpc: "2.0",
						id: null,
						error: { code: -32700, message: "Parse error" },
					});
					return;
				}
				if (Array.isArray(message)) {
					const answers = [];
					for (const one of message) {
						const out = await answer(one, server);
						if (out !== null) {
							answers.push(out);
						}
					}
					if (answers.length > 0) {
						send(answers);
					}
				} else {
					send(await answer(message, server));
				}
			});
		}
	});
	return new Promise((done) => {
		process.stdin.on("end", () => {
			void queue.then(() => {
				runner.close();
				done(0);
			});
		});
	});
}
