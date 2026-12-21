import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";

/** how long the dev server and the inspector's server have to start */
const START_TIMEOUT = 30000;

/** how long one call to the inspector's server may take */
const CALL_TIMEOUT = 120000;

/** how long run_game waits for the game's loading screen to go */
const LOAD_TIMEOUT = 15000;

/** the inspector's tools that run_game and stop_game stand for */
const COVERED = new Set(["open_game", "close_game"]);

/**
 * What Vite says, from 8.4.5, when a dev server of the same project runs
 * already, and where that one serves the game
 */
const RUNNING =
	/Found another Vite dev process for this project at (https?:\/\/\S+) \(PID/;

/** the protocol version asked of the inspector's server */
const PROTOCOL = "2025-06-18";

/**
 * @typedef {object} Installed
 * @property {string} root - its folder
 * @property {any} pkg - its package.json
 */

/**
 * A package installed for a game, in its node_modules or one above it.
 * @param {string} dir - the game's folder
 * @param {string} name - the package
 * @returns {Installed | null}
 */
export function findPackage(dir, name) {
	for (let at = resolve(dir); ; at = dirname(at)) {
		const file = join(at, "node_modules", ...name.split("/"), "package.json");
		if (existsSync(file)) {
			return {
				root: dirname(file),
				pkg: JSON.parse(readFileSync(file, "utf8")),
			};
		}
		if (dirname(at) === at) {
			return null;
		}
	}
}

/**
 * The file a package's command runs.
 * @param {Installed} found - the package
 * @param {string} command - the command's name
 * @returns {string | null}
 */
function binOf(found, command) {
	const { bin } = found.pkg;
	const path = typeof bin === "string" ? bin : bin?.[command];
	return typeof path === "string" ? join(found.root, path) : null;
}

/**
 * The text of a tool's answer.
 * @param {any} result - the answer
 * @returns {string}
 */
function textOf(result) {
	return (result?.content ?? [])
		.filter((part) => part.type === "text")
		.map((part) => String(part.text))
		.join("\n");
}

/**
 * Whether an overview of the game says its loading screen is up.
 * @param {string} overview - the overview, as JSON
 * @returns {boolean}
 */
function isLoading(overview) {
	try {
		return JSON.parse(overview)?.loading === true;
	} catch {
		return false;
	}
}

/**
 * The inspector's MCP server, run from the game's own install, spoken to as
 * its client: one JSON message a line, over its stdin and stdout.
 */
class InspectorServer {
	/**
	 * @param {string} bin - its program
	 * @param {string[]} flags - its options
	 * @param {string} cwd - where it runs
	 */
	constructor(bin, flags, cwd) {
		this.bin = bin;
		this.flags = flags.join(" ");
		/** @type {any[]} its tools, but those run_game and stop_game stand for */
		this.tools = [];
		this.gone = false;
		/** the end of what it wrote on stderr */
		this.errors = "";
		this.next = 1;
		/** @type {Map<number, { ok: (value: any) => void, fail: (error: Error) => void }>} */
		this.pending = new Map();
		this.child = spawn(process.execPath, [bin, ...flags], {
			cwd,
			stdio: ["pipe", "pipe", "pipe"],
		});
		let buffer = "";
		this.child.stdout.setEncoding("utf8");
		this.child.stdout.on("data", (chunk) => {
			buffer += chunk;
			let at;
			while ((at = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, at).trim();
				buffer = buffer.slice(at + 1);
				this.receive(line);
			}
		});
		this.child.stderr.setEncoding("utf8");
		this.child.stderr.on("data", (chunk) => {
			this.errors = (this.errors + chunk).slice(-2000);
		});
		// written to once it has gone: said by the exit below
		this.child.stdin.on("error", () => {});
		const end = (why) => {
			this.gone = true;
			for (const call of this.pending.values()) {
				call.fail(new Error(`the inspector's server stopped${why}`));
			}
			this.pending.clear();
		};
		this.child.on("error", (error) => {
			end(`: ${error.message}`);
		});
		this.child.on("exit", (code) => {
			end(
				`${code === null ? "" : ` (exit code ${String(code)})`}${this.errors === "" ? "" : `: ${this.errors.trim()}`}`,
			);
		});
	}

	/**
	 * One line it wrote: the answer to a call.
	 * @param {string} line - the line
	 */
	receive(line) {
		let message;
		try {
			message = JSON.parse(line);
		} catch {
			return;
		}
		const call = this.pending.get(message?.id);
		if (call === undefined) {
			// a notification, or a request of its own: nothing it needs
			return;
		}
		this.pending.delete(message.id);
		if (message.error !== undefined) {
			call.fail(new Error(String(message.error.message)));
		} else {
			call.ok(message.result);
		}
	}

	/**
	 * Ask it something, and wait for the answer.
	 * @param {string} method - what
	 * @param {object} params - with what
	 * @param {number} [timeout] - how long to wait, in milliseconds
	 * @returns {Promise<any>} the result
	 */
	request(method, params, timeout = CALL_TIMEOUT) {
		if (this.gone) {
			return Promise.reject(new Error("the inspector's server has stopped"));
		}
		const id = this.next++;
		return new Promise((ok, fail) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				fail(
					new Error(
						`the inspector's server did not answer ${method} in ${String(timeout / 1000)} s`,
					),
				);
			}, timeout);
			this.pending.set(id, {
				ok: (value) => {
					clearTimeout(timer);
					ok(value);
				},
				fail: (error) => {
					clearTimeout(timer);
					fail(error);
				},
			});
			this.child.stdin.write(
				`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
			);
		});
	}

	/**
	 * Begin the session, and learn its tools.
	 * @param {string} version - this package's version, to introduce itself
	 */
	async start(version) {
		await this.request(
			"initialize",
			{
				protocolVersion: PROTOCOL,
				capabilities: {},
				clientInfo: { name: "create-melonjs", version },
			},
			START_TIMEOUT,
		);
		this.child.stdin.write(
			`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
		);
		const { tools } = await this.request("tools/list", {}, START_TIMEOUT);
		this.tools = (Array.isArray(tools) ? tools : []).filter(
			(tool) => !COVERED.has(tool.name),
		);
	}

	/** End it: its stdin closed, it closes its browser and leaves. */
	stop() {
		this.child.stdin.end();
		setTimeout(() => {
			this.child.kill();
		}, 3000).unref();
	}
}

/**
 * The inspector's MCP server as a game installed it.
 * @param {string} dir - the game's folder
 * @returns {string} its program
 */
function inspectorBin(dir) {
	const found = findPackage(dir, "@melonjs/inspector-plugin");
	if (found === null) {
		throw new Error(
			`${dir} has no @melonjs/inspector-plugin installed: add_plugins({ plugins: ["inspector"] }) adds it to the game`,
		);
	}
	const bin = binOf(found, "melonjs-inspector-mcp");
	if (bin === null) {
		throw new Error(
			`@melonjs/inspector-plugin ${String(found.pkg.version)} has no MCP server: add_plugins({ plugins: ["inspector"] }) installs the latest`,
		);
	}
	return bin;
}

/**
 * @typedef {object} RunOptions
 * @property {string} [url] - where the game is served already: no dev server is started
 * @property {boolean} [headed] - show the browser's window
 * @property {number} [seed] - draw `Math.random` from this seed
 * @property {number} [width] - the window's width
 * @property {number} [height] - the window's height
 */

/**
 * The game running now: its dev server, and the inspector's MCP server of
 * the game, which opens it in a browser of its own and looks inside it.
 * One game at a time.
 */
export class Runner {
	/**
	 * @param {object} options - how
	 * @param {string} options.version - this package's version
	 * @param {boolean} [options.allowEdits] - offer the inspector's `set_value`
	 */
	constructor({ version, allowEdits = false }) {
		this.version = version;
		this.allowEdits = allowEdits;
		/** @type {InspectorServer | null} */
		this.inspector = null;
		/**
		 * the game's dev server: one started for it, or one that ran already,
		 * whose `child` is null
		 * @type {{ dir: string, url: string, child: import("node:child_process").ChildProcess | null, gone: boolean } | null}
		 */
		this.devServer = null;
		/** @type {{ dir: string, url: string } | null} the game open in the inspector */
		this.game = null;
		/** called when the tools offered change */
		this.onToolsChanged = () => {};
	}

	/**
	 * The inspector's tools, while its server runs.
	 * @returns {any[]}
	 */
	get tools() {
		return this.inspector === null || this.inspector.gone
			? []
			: this.inspector.tools;
	}

	/**
	 * The inspector's server of the game in a folder, started unless it runs
	 * already with the same options.
	 * @param {string} dir - the game's folder
	 * @param {boolean} headed - show the browser's window
	 * @param {boolean} [quiet] - do not say the tools changed
	 * @returns {Promise<InspectorServer>}
	 */
	async inspectorFor(dir, headed, quiet = false) {
		const bin = inspectorBin(dir);
		const flags = [
			...(headed ? ["--headed"] : []),
			...(this.allowEdits ? ["--allow-edits"] : []),
		];
		const running = this.inspector;
		if (
			running !== null &&
			!running.gone &&
			running.bin === bin &&
			running.flags === flags.join(" ")
		) {
			return running;
		}
		const before = this.tools.map((tool) => tool.name).join(" ");
		running?.stop();
		this.inspector = null;
		this.game = null;
		const inspector = new InspectorServer(bin, flags, dir);
		try {
			await inspector.start(this.version);
		} catch (error) {
			inspector.stop();
			throw new Error(
				`the inspector's server did not start: ${error instanceof Error ? error.message : String(error)}`,
				{ cause: error },
			);
		}
		this.inspector = inspector;
		if (!quiet && this.tools.map((tool) => tool.name).join(" ") !== before) {
			this.onToolsChanged();
		}
		return inspector;
	}

	/**
	 * The inspector's tools, from the game in a folder when none runs yet: a
	 * client that does not follow the list's changes still sees them, when
	 * its server works in a game.
	 * @param {string} dir - the folder
	 * @returns {Promise<any[]>}
	 */
	async listFrom(dir) {
		if (
			this.inspector === null &&
			findPackage(dir, "@melonjs/inspector-plugin") !== null
		) {
			try {
				await this.inspectorFor(dir, false, true);
			} catch {
				// listed without them: run_game says what is wrong
			}
		}
		return this.tools;
	}

	/**
	 * The game's dev server, started unless it runs already: the one started
	 * before, or one that ran before run_game, the user's own, which Vite
	 * does not start a second of.
	 * @param {string} dir - the game's folder
	 * @returns {Promise<string>} where it serves the game
	 */
	async serve(dir) {
		// one that ran before is looked for again: it may have stopped since
		if (
			this.devServer?.dir === dir &&
			this.devServer.child !== null &&
			!this.devServer.gone
		) {
			return this.devServer.url;
		}
		this.stopServer();
		if (!existsSync(join(dir, "package.json"))) {
			throw new Error(`no game in ${dir}: it has no package.json`);
		}
		const vite = findPackage(dir, "vite");
		const bin = vite === null ? null : binOf(vite, "vite");
		if (bin === null) {
			throw new Error(
				`${dir} has no Vite installed: install its dependencies (npm install), or serve the game yourself and give run_game its url`,
			);
		}
		const child = spawn(process.execPath, [bin, "--host", "127.0.0.1"], {
			cwd: dir,
			env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
			stdio: ["ignore", "pipe", "pipe"],
		});
		const server = { dir, url: "", child, gone: false };
		this.devServer = server;
		let output = "";
		const url = await new Promise((ok, fail) => {
			const timer = setTimeout(() => {
				fail(
					new Error(
						`the dev server did not start in ${String(START_TIMEOUT / 1000)} s:\n${output.trim()}`,
					),
				);
			}, START_TIMEOUT);
			const read = (chunk) => {
				output = (output + String(chunk)).slice(-3000);
				const local = /Local:\s+(https?:\/\/\S+)/.exec(output);
				if (local !== null) {
					clearTimeout(timer);
					ok(local[1]);
				}
			};
			child.stdout.on("data", read);
			child.stderr.on("data", read);
			child.on("error", (error) => {
				clearTimeout(timer);
				fail(error);
			});
			// once its output is read whole, which "exit" may come before
			child.on("close", (code) => {
				clearTimeout(timer);
				const running = RUNNING.exec(output);
				if (running !== null) {
					server.child = null;
					ok(running[1]);
					return;
				}
				server.gone = true;
				fail(
					new Error(
						`the dev server stopped (exit code ${String(code)}):\n${output.trim()}`,
					),
				);
			});
		}).catch((error) => {
			this.stopServer();
			throw error;
		});
		server.url = url;
		return url;
	}

	/** Stop the dev server, if one runs. */
	stopServer() {
		if (this.devServer !== null) {
			this.devServer.child?.kill();
			this.devServer = null;
		}
	}

	/**
	 * Run a game, and open it with its inspector.
	 * @param {string} dir - the game's folder
	 * @param {RunOptions} options - how
	 * @returns {Promise<{ url: string, served: boolean, theirs: boolean, overview: string }>}
	 * where the game is, whether on its dev server, whether that one ran
	 * before, and the game running
	 */
	async run(dir, options) {
		// what is missing is said before anything starts
		inspectorBin(dir);
		const served = options.url === undefined;
		if (!served) {
			this.stopServer();
		}
		const url = options.url ?? (await this.serve(dir));
		const inspector = await this.inspectorFor(dir, options.headed === true);
		const result = await inspector.request("tools/call", {
			name: "open_game",
			arguments: {
				url,
				...(options.seed === undefined ? {} : { seed: options.seed }),
				...(options.width === undefined ? {} : { width: options.width }),
				...(options.height === undefined ? {} : { height: options.height }),
			},
		});
		if (result?.isError === true) {
			throw new Error(textOf(result));
		}
		this.game = { dir, url };
		// the game itself, rather than its loading screen
		let overview = textOf(result);
		const until = Date.now() + LOAD_TIMEOUT;
		while (isLoading(overview) && Date.now() < until) {
			await new Promise((wait) => {
				setTimeout(wait, 250);
			});
			const again = await inspector.request("tools/call", {
				name: "game_overview",
				arguments: {},
			});
			if (again?.isError === true) {
				break;
			}
			overview = textOf(again);
		}
		const theirs = served && this.devServer?.child === null;
		return { url, served, theirs, overview };
	}

	/**
	 * Call one of the inspector's tools on the game open.
	 * @param {string} name - the tool
	 * @param {object} args - its arguments
	 * @returns {Promise<any>} its answer, as it gave it
	 */
	call(name, args) {
		if (this.game === null || this.inspector === null || this.inspector.gone) {
			throw new Error(
				"No game is running: run_game({ project }) runs one and opens it with its inspector",
			);
		}
		return this.inspector.request("tools/call", { name, arguments: args });
	}

	/**
	 * Stop the game: close its browser, stop its dev server.
	 * @returns {Promise<string[]>} what was stopped
	 */
	async stop() {
		const stopped = [];
		if (this.game !== null && this.inspector !== null && !this.inspector.gone) {
			try {
				await this.inspector.request(
					"tools/call",
					{ name: "close_game", arguments: {} },
					15000,
				);
			} catch {
				// it is gone with its browser
			}
			stopped.push(`the game at ${this.game.url} is closed`);
		}
		this.game = null;
		if (this.devServer !== null) {
			stopped.push(
				this.devServer.child === null
					? "its dev server, which ran before, still runs"
					: "its dev server is stopped",
			);
			this.stopServer();
		}
		return stopped;
	}

	/** End everything now: the client has gone. */
	close() {
		this.stopServer();
		this.inspector?.stop();
		this.inspector?.child.kill();
		this.inspector = null;
		this.game = null;
	}
}
