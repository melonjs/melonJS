import {
	type Browser,
	chromium,
	type LaunchOptions,
	type Page,
} from "playwright-core";

/** how the browser the game runs in is found and shown */
export interface BrowserOptions {
	/** the browser's program, instead of the one Playwright installed */
	executablePath?: string | undefined;
	/** an installed browser to use by name: `"chrome"`, `"msedge"` */
	channel?: string | undefined;
	/** show the browser's window (false): a person can then watch, and play */
	headed?: boolean | undefined;
	/** more arguments for the browser's command line */
	args?: string[] | undefined;
}

/** something a page said that deserves reading: an error, a warning */
export interface PageMessage {
	kind: "error" | "warning" | "exception";
	text: string;
	/** milliseconds since the game was opened */
	at: number;
}

/** how many messages of the page are kept: the latest */
const MOST_MESSAGES = 200;

/** how long a game is given to load and register its inspector, in milliseconds */
const LOAD_TIMEOUT = 30000;

const NOT_OPEN =
	"No game is open. Call open_game first, with the address the game is served at (its dev server).";

const NO_INSPECTOR = [
	"The page loaded, but it has no melonJS inspector: `$inspector` is not defined.",
	"Register the plugin in the game, before loader.preload:",
	'  import { InspectorPlugin } from "@melonjs/inspector-plugin";',
	'  plugin.register(InspectorPlugin, "inspector");',
	"and do not pass `consoleHandle: false`.",
].join("\n");

/**
 * One game, open in a browser this process drives: the page, what it said,
 * and the way to ask its inspector. Everything the server's tools do goes
 * through here; it knows nothing of MCP.
 */
export class GameSession {
	private readonly options: BrowserOptions;
	private browser: Browser | null = null;
	private page: Page | null = null;
	private messages: PageMessage[] = [];
	private opened = 0;
	private address = "";

	/** @param options - how to find and show the browser */
	constructor(options: BrowserOptions = {}) {
		this.options = options;
	}

	/** whether a game is open */
	get isOpen(): boolean {
		return this.page !== null;
	}

	/** the address of the game that is open, or an empty string */
	get url(): string {
		return this.address;
	}

	/**
	 * Open a game, and wait for its inspector. One already open is closed.
	 * @param url - where the game is served
	 * @param size - the size of the window, in CSS pixels
	 * @param size.width - its width
	 * @param size.height - its height
	 */
	async open(
		url: string,
		size: { width: number; height: number } = { width: 1280, height: 800 },
	): Promise<void> {
		await this.closePage();
		this.browser ??= await this.launch();
		const page = await this.browser.newPage({ viewport: size });
		this.page = page;
		this.address = url;
		this.messages = [];
		this.opened = Date.now();
		page.on("console", (message) => {
			const type = message.type();
			if (type === "error" || type === "warning") {
				this.note(type, message.text());
			}
		});
		page.on("pageerror", (error) => {
			this.note("exception", error.stack ?? error.message);
		});
		await page.goto(url, { waitUntil: "domcontentloaded" });
		try {
			await page.waitForFunction(
				() => typeof Reflect.get(globalThis, "$inspector") === "object",
				null,
				{ timeout: LOAD_TIMEOUT },
			);
		} catch {
			const errors = this.messages
				.filter((message) => message.kind !== "warning")
				.slice(-5)
				.map((message) => `  ${message.text.split("\n")[0]}`);
			throw new Error(
				errors.length === 0
					? NO_INSPECTOR
					: `${NO_INSPECTOR}\nThe page also reported:\n${errors.join("\n")}`,
			);
		}
	}

	/**
	 * Ask the game's inspector: a method of its query, by name.
	 * @param method - the method, as `inspector.query` names it
	 * @param args - what to call it with: plain data
	 * @returns what it returned: plain data
	 */
	async ask(method: string, ...args: unknown[]): Promise<unknown> {
		return this.current().evaluate(
			async ([name, given]) => {
				const query = Reflect.get(globalThis, "$inspector") as
					| Record<string, unknown>
					| undefined;
				const call = query?.[name];
				if (typeof call !== "function") {
					throw new Error(
						query === undefined
							? "The game's inspector is gone: the page was reloaded or the plugin destroyed. Call open_game again."
							: `This version of the inspector has no ${name}(): update @melonjs/inspector-plugin.`,
					);
				}
				const result: unknown = await (
					call as (...values: unknown[]) => unknown
				).apply(query, given);
				// `undefined` does not travel: `null` says "nothing" as well
				return result === undefined ? null : result;
			},
			[method, args] as [string, unknown[]],
		);
	}

	/**
	 * Press keys, as a player does: all down together, held, then released.
	 * @param keys - the keys, as Playwright names them: `"ArrowRight"`, `"Space"`, `"a"`
	 * @param holdMs - how long they are held, in milliseconds
	 */
	async press(keys: string[], holdMs: number): Promise<void> {
		const page = this.current();
		await this.focus();
		for (const key of keys) {
			await page.keyboard.down(key);
		}
		await page.waitForTimeout(holdMs);
		for (const key of [...keys].reverse()) {
			await page.keyboard.up(key);
		}
	}

	/**
	 * Click the game at a point of its screen.
	 * @param x - x on the game's screen, in renderer pixels
	 * @param y - y on the game's screen, in renderer pixels
	 */
	async click(x: number, y: number): Promise<void> {
		const page = this.current();
		const point = await this.onPage(x, y);
		await page.mouse.click(point.x, point.y);
	}

	/**
	 * A picture of the game as it is drawn now.
	 * @returns a PNG, in base64
	 */
	async screenshot(): Promise<string> {
		const canvas = this.current().locator("canvas").first();
		return (await canvas.screenshot({ type: "png" })).toString("base64");
	}

	/**
	 * Let the game run.
	 * @param ms - for how long, in milliseconds
	 */
	async wait(ms: number): Promise<void> {
		await this.current().waitForTimeout(ms);
	}

	/**
	 * What the page said since the game was opened: errors, warnings,
	 * exceptions nobody caught.
	 * @param kinds - which of them
	 * @returns the messages, the latest last
	 */
	said(kinds: PageMessage["kind"][]): PageMessage[] {
		return this.messages.filter((message) => kinds.includes(message.kind));
	}

	/** close the game, and the browser with it */
	async close(): Promise<void> {
		await this.closePage();
		await this.browser?.close().catch(() => undefined);
		this.browser = null;
	}

	private current(): Page {
		if (this.page === null) {
			throw new Error(NOT_OPEN);
		}
		return this.page;
	}

	private note(kind: PageMessage["kind"], text: string): void {
		this.messages.push({
			kind,
			text: text.slice(0, 2000),
			at: Date.now() - this.opened,
		});
		if (this.messages.length > MOST_MESSAGES) {
			this.messages.shift();
		}
	}

	// keys go to what has the focus: the page, not the address bar
	private async focus(): Promise<void> {
		await this.current()
			.locator("canvas")
			.first()
			.focus({ timeout: 2000 })
			.catch(() => undefined);
	}

	// a point of the game's screen as a point of the page
	private async onPage(
		x: number,
		y: number,
	): Promise<{ x: number; y: number }> {
		return this.current().evaluate(
			([gameX, gameY]) => {
				const canvas = document.querySelector("canvas");
				if (canvas === null) {
					throw new Error("The page has no canvas.");
				}
				const rect = canvas.getBoundingClientRect();
				return {
					x: rect.left + (gameX * rect.width) / canvas.width,
					y: rect.top + (gameY * rect.height) / canvas.height,
				};
			},
			[x, y] as [number, number],
		);
	}

	private async closePage(): Promise<void> {
		await this.page?.close().catch(() => undefined);
		this.page = null;
		this.address = "";
	}

	// the browser: the one asked for, the one Playwright installed, or Chrome
	private async launch(): Promise<Browser> {
		const base: LaunchOptions = {
			headless: this.options.headed !== true,
			args: this.options.args ?? [],
		};
		if (this.options.executablePath !== undefined) {
			return chromium.launch({
				...base,
				executablePath: this.options.executablePath,
			});
		}
		if (this.options.channel !== undefined) {
			return chromium.launch({ ...base, channel: this.options.channel });
		}
		try {
			return await chromium.launch(base);
		} catch (first) {
			try {
				return await chromium.launch({ ...base, channel: "chrome" });
			} catch {
				throw new Error(
					[
						"No browser to run the game in. One of:",
						"  npx playwright install chromium",
						"  install Google Chrome",
						"  set MELONJS_INSPECTOR_BROWSER to a Chromium browser's program",
						`(${first instanceof Error ? first.message.split("\n")[0] : String(first)})`,
					].join("\n"),
				);
			}
		}
	}
}
