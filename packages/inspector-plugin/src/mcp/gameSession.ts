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

/** something a page said: an error, a warning, a log */
export interface PageMessage {
	kind: "error" | "warning" | "exception" | "log";
	text: string;
	/** milliseconds since the game was opened */
	at: number;
	/**
	 * Where it was said, the innermost call first: each frame as
	 * `function (file:line:column)`, the page's own address left out of the
	 * file. Empty when the browser gave none.
	 */
	stack: string[];
}

/** a rectangle on the game's screen, in renderer pixels */
export interface PictureRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** the colours of an area of a picture: {@link GameSession.pixels} */
export interface PixelStats {
	/** the area read, in renderer pixels, cut to the screen */
	rect: PictureRect;
	/** how many pixels were read */
	count: number;
	/** the average of each channel, red, green, blue and alpha, 0 to 255 */
	mean: [number, number, number, number];
	/** the least of each channel */
	min: [number, number, number, number];
	/** the most of each channel */
	max: [number, number, number, number];
}

/** how two pictures differ: {@link GameSession.compare} */
export interface PictureDifference {
	/** how many pixels differ by more than the tolerance, in a channel */
	changed: number;
	/** how many pixels were compared */
	total: number;
	/** the rectangle around those that differ, in renderer pixels; `null` for none */
	rect: PictureRect | null;
	/** the largest difference in a channel, 0 to 255 */
	largest: number;
}

/** how many messages of each sort are kept: the latest */
const MOST_MESSAGES = 200;

/** how many pictures are kept under a name, at most */
const MOST_PICTURES = 16;

// the frames of a stack as an exception writes them, one a line, `at` dropped
function framesOf(stack: string | undefined): string[] {
	return (stack ?? "")
		.split("\n")
		.slice(1)
		.map((line) => line.trim().replace(/^at /, ""))
		.filter((line) => line !== "");
}

// a console call's arguments as the console writes them: `%s`, `%d`, `%o`
// filled in, `%c` and its style dropped
function consoleText(values: string[]): string {
	if (values.length === 0) {
		return "";
	}
	const [first, ...rest] = values;
	let next = 0;
	const text = first.replace(/%[sdifoOc%]/g, (token) => {
		if (token === "%%") {
			return "%";
		}
		const value = rest[next++] ?? "";
		return token === "%c" ? "" : value;
	});
	return [text, ...rest.slice(next)].join(" ").trim();
}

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
	/** what the page said, in the order it said it, logs among the rest */
	private messages: PageMessage[] = [];
	/** the titles of the console groups open now, the outermost first */
	private groups: string[] = [];
	private readonly pictures = new Map<string, string>();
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
	 * @param [options] - how
	 * @param [options.seed] - draw `Math.random` from this seed, before any
	 * of the game's code runs: the same numbers on every run
	 */
	async open(
		url: string,
		size: { width: number; height: number } = { width: 1280, height: 800 },
		options: { seed?: number | undefined } = {},
	): Promise<void> {
		await this.closePage();
		this.browser ??= await this.launch();
		const page = await this.browser.newPage({ viewport: size });
		this.page = page;
		this.address = url;
		this.messages = [];
		this.groups = [];
		this.pictures.clear();
		this.opened = Date.now();
		if (options.seed !== undefined) {
			// Math.random from a seed, before any of the game's code runs: the
			// same seed draws the same numbers (mulberry32)
			await page.addInitScript((seed: number) => {
				let state = seed >>> 0;
				Math.random = () => {
					state = (state + 0x6d2b79f5) | 0;
					let t = Math.imul(state ^ (state >>> 15), 1 | state);
					t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
					return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
				};
			}, options.seed);
		}
		await this.listen(page);
		page.on("pageerror", (error) => {
			this.note("exception", error.message, framesOf(error.stack));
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
		await this.holding(keys, () => page.waitForTimeout(holdMs));
	}

	/**
	 * Hold keys down while something runs, as a player holds them through
	 * the frames played: all down before it, released after it, whatever
	 * becomes of it.
	 * @param keys - the keys, as Playwright names them: `"ArrowRight"`, `"Space"`, `"a"`
	 * @param run - what runs while they are held
	 * @returns what it gave
	 */
	async holding<T>(keys: string[], run: () => Promise<T>): Promise<T> {
		if (keys.length === 0) {
			return run();
		}
		const page = this.current();
		await this.focus();
		for (const key of keys) {
			await page.keyboard.down(key);
		}
		try {
			return await run();
		} finally {
			for (const key of [...keys].reverse()) {
				await page.keyboard.up(key);
			}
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
	 * A picture of the game as it is drawn now: the whole of it, or an area
	 * of it, enlarged or not.
	 * @param [options] - what of it
	 * @param [options.rect] - the area, in renderer pixels; cut to the screen
	 * @param [options.scale] - how many times larger, each pixel a square (1)
	 * @param [options.keep] - keep the frame under this name, for
	 * {@link GameSession.compare}: as the renderer drew it, its own pixels
	 * @returns a PNG, in base64
	 */
	async screenshot(
		options: {
			rect?: PictureRect | undefined;
			scale?: number | undefined;
			keep?: string | undefined;
		} = {},
	): Promise<string> {
		const whole = await this.capture();
		if (options.keep !== undefined) {
			this.keep(options.keep, await this.frame());
		}
		if (options.rect === undefined && (options.scale ?? 1) === 1) {
			return whole;
		}
		return (await this.inPage("crop", whole, null, {
			rect: options.rect ?? null,
			scale: options.scale ?? 1,
		})) as string;
	}

	/**
	 * The colours of an area of the game as it is drawn now: each channel's
	 * average, least and most.
	 * @param rect - the area, in renderer pixels; a point is one of 1 × 1
	 * @returns the colours
	 */
	async pixels(rect: PictureRect): Promise<PixelStats> {
		return (await this.inPage("stats", await this.frame(), null, {
			rect,
		})) as PixelStats;
	}

	/**
	 * How two pictures differ, pixel by pixel.
	 * @param before - the name a picture was kept under
	 * @param [after] - the name of another, or the game as drawn now
	 * @param [options] - how
	 * @param [options.rect] - compare this area alone, in renderer pixels
	 * @param [options.tolerance] - how much a channel may differ and still
	 * count as the same, 0 to 255 (8)
	 * @returns the difference
	 */
	async compare(
		before: string,
		after?: string,
		options: { rect?: PictureRect | undefined; tolerance?: number } = {},
	): Promise<PictureDifference> {
		const first = this.kept(before);
		const second = after === undefined ? await this.frame() : this.kept(after);
		return (await this.inPage("compare", first, second, {
			rect: options.rect ?? null,
			tolerance: options.tolerance ?? 8,
		})) as PictureDifference;
	}

	/** the names pictures are kept under, the oldest first */
	get keptPictures(): string[] {
		return [...this.pictures.keys()];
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
	 * exceptions nobody caught, and with `"log"` what it logged.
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

	private note(
		kind: PageMessage["kind"],
		text: string,
		stack: string[] = [],
	): void {
		const origin = this.address === "" ? "" : new URL(this.address).origin;
		this.messages.push({
			kind,
			text: text.slice(0, 2000),
			at: Date.now() - this.opened,
			stack: stack
				.slice(0, 12)
				.map((frame) => (origin === "" ? frame : frame.split(origin).join(""))),
		});
		// at most so many of each sort, logs counted apart: a game logging
		// every frame does not push its errors out
		const log = kind === "log";
		const same = this.messages.filter(
			(entry) => (entry.kind === "log") === log,
		);
		if (same.length > MOST_MESSAGES) {
			this.messages.splice(this.messages.indexOf(same[0]), 1);
		}
	}

	// A console call, of a type as the browser names it. A group's title is
	// a message of its own, and is said again with each message in it: the
	// engine says what is deprecated in a group's title, and its stack in a
	// warning inside it.
	private heard(type: string, text: string, frames: string[] = []): void {
		if (type === "endGroup") {
			this.groups.pop();
			return;
		}
		const said =
			this.groups.length === 0 ? text : `${this.groups.join(": ")}: ${text}`;
		const kind =
			type === "error" || type === "assert"
				? "error"
				: type === "warning"
					? "warning"
					: "log";
		this.note(kind, said, frames);
		if (type === "startGroup" || type === "startGroupCollapsed") {
			this.groups.push(text);
		}
	}

	// What the page says on its console, with where it said it: the browser's
	// own protocol gives each console call its stack, which a console event
	// does not. A browser without it says the text alone.
	private async listen(page: Page): Promise<void> {
		try {
			const protocol = await page.context().newCDPSession(page);
			protocol.on("Runtime.consoleAPICalled", (call) => {
				const text = consoleText(
					call.args.map((arg) =>
						arg.value !== undefined
							? String(arg.value)
							: (arg.unserializableValue ?? arg.description ?? ""),
					),
				);
				const frames = (call.stackTrace?.callFrames ?? []).map(
					(frame) =>
						`${frame.functionName === "" ? "(anonymous)" : frame.functionName} (${frame.url}:${String(frame.lineNumber + 1)}:${String(frame.columnNumber + 1)})`,
				);
				this.heard(call.type, text, frames);
			});
			await protocol.send("Runtime.enable");
		} catch {
			page.on("console", (message) => {
				this.heard(message.type(), message.text());
			});
		}
	}

	// The frame as the renderer drew it, its own pixels at its own size,
	// from the inspector: what colours are measured on. The canvas as the
	// page shows it is larger or smaller and smoothed, which blends what
	// lies side by side. A page with an older inspector gives that instead.
	private async frame(): Promise<string> {
		try {
			const picture = await this.ask("picture");
			if (typeof picture === "string") {
				return picture;
			}
		} catch (error) {
			if (
				!(error instanceof Error) ||
				!error.message.includes("has no picture()")
			) {
				throw error;
			}
		}
		return this.capture();
	}

	// the game's canvas as the page shows it, overlays and all: a PNG in base64
	private async capture(): Promise<string> {
		const canvas = this.current().locator("canvas").first();
		return (await canvas.screenshot({ type: "png" })).toString("base64");
	}

	private keep(name: string, picture: string): void {
		this.pictures.delete(name);
		this.pictures.set(name, picture);
		if (this.pictures.size > MOST_PICTURES) {
			const oldest = this.pictures.keys().next().value;
			if (oldest !== undefined) {
				this.pictures.delete(oldest);
			}
		}
	}

	private kept(name: string): string {
		const picture = this.pictures.get(name);
		if (picture === undefined) {
			throw new Error(
				`No picture kept as "${name}": take one with screenshot and keep. Kept: ${this.keptPictures.join(", ") || "none"}.`,
			);
		}
		return picture;
	}

	// Work on pictures in the page, which decodes a PNG and reads its pixels
	// with what every browser has: no image library in this process. A
	// picture is the canvas as the page shows it, so an area in renderer
	// pixels is scaled by how large the page shows the canvas.
	private async inPage(
		task: "crop" | "stats" | "compare",
		first: string,
		second: string | null,
		given: Record<string, unknown>,
	): Promise<unknown> {
		return this.current().evaluate(
			async ([what, a, b, args]) => {
				const decode = async (base64: string) => {
					const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
					return createImageBitmap(new Blob([bytes], { type: "image/png" }));
				};
				const game = document.querySelector("canvas");
				if (game === null) {
					throw new Error("The page has no canvas.");
				}
				const picture = await decode(a);
				const sx = picture.width / game.width;
				const sy = picture.height / game.height;
				type Rect = { x: number; y: number; width: number; height: number };
				// an area in renderer pixels, cut to the screen, whole pixels
				const cut = (rect: Rect | null): Rect => {
					const r = rect ?? {
						x: 0,
						y: 0,
						width: game.width,
						height: game.height,
					};
					const x = Math.max(0, Math.floor(r.x));
					const y = Math.max(0, Math.floor(r.y));
					const right = Math.min(game.width, Math.ceil(r.x + r.width));
					const bottom = Math.min(game.height, Math.ceil(r.y + r.height));
					if (right <= x || bottom <= y) {
						throw new Error(
							`That area is off the screen, which is ${String(game.width)} × ${String(game.height)}.`,
						);
					}
					return { x, y, width: right - x, height: bottom - y };
				};
				// the pixels of an area, in renderer pixels
				const pixelsOf = (image: ImageBitmap, r: Rect) => {
					const canvas = new OffscreenCanvas(r.width, r.height);
					const context = canvas.getContext("2d");
					if (context === null) {
						throw new Error("No 2D canvas to read pixels with.");
					}
					context.imageSmoothingEnabled = false;
					context.drawImage(
						image,
						r.x * sx,
						r.y * sy,
						r.width * sx,
						r.height * sy,
						0,
						0,
						r.width,
						r.height,
					);
					return context.getImageData(0, 0, r.width, r.height).data;
				};
				const area = cut(args.rect as Rect | null);
				if (what === "crop") {
					const scale = Math.max(
						1,
						Math.min(8, Math.round(args.scale as number)),
					);
					const canvas = new OffscreenCanvas(
						area.width * scale,
						area.height * scale,
					);
					const context = canvas.getContext("2d");
					if (context === null) {
						throw new Error("No 2D canvas to crop with.");
					}
					context.imageSmoothingEnabled = false;
					context.drawImage(
						picture,
						area.x * sx,
						area.y * sy,
						area.width * sx,
						area.height * sy,
						0,
						0,
						canvas.width,
						canvas.height,
					);
					const blob = await canvas.convertToBlob({ type: "image/png" });
					const bytes = new Uint8Array(await blob.arrayBuffer());
					let text = "";
					for (let i = 0; i < bytes.length; i += 0x8000) {
						text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
					}
					return btoa(text);
				}
				const data = pixelsOf(picture, area);
				if (what === "stats") {
					const sum = [0, 0, 0, 0];
					const min = [255, 255, 255, 255];
					const max = [0, 0, 0, 0];
					for (let i = 0; i < data.length; i += 4) {
						for (let c = 0; c < 4; c++) {
							const v = data[i + c];
							sum[c] += v;
							min[c] = Math.min(min[c], v);
							max[c] = Math.max(max[c], v);
						}
					}
					const count = data.length / 4;
					return {
						rect: area,
						count,
						mean: sum.map((v) => Math.round((v / count) * 10) / 10),
						min,
						max,
					};
				}
				if (b === null) {
					throw new Error("Nothing to compare with.");
				}
				const other = await decode(b);
				if (other.width !== picture.width || other.height !== picture.height) {
					throw new Error(
						"The two pictures are not the same size: the game's canvas changed size between them.",
					);
				}
				const theirs = pixelsOf(other, area);
				const tolerance = args.tolerance as number;
				let changed = 0;
				let largest = 0;
				let left = Infinity;
				let top = Infinity;
				let right = -Infinity;
				let bottom = -Infinity;
				for (let i = 0; i < data.length; i += 4) {
					let most = 0;
					for (let c = 0; c < 4; c++) {
						most = Math.max(most, Math.abs(data[i + c] - theirs[i + c]));
					}
					largest = Math.max(largest, most);
					if (most > tolerance) {
						changed++;
						const p = i / 4;
						const x = area.x + (p % area.width);
						const y = area.y + Math.floor(p / area.width);
						left = Math.min(left, x);
						top = Math.min(top, y);
						right = Math.max(right, x);
						bottom = Math.max(bottom, y);
					}
				}
				return {
					changed,
					total: data.length / 4,
					rect:
						changed === 0
							? null
							: {
									x: left,
									y: top,
									width: right - left + 1,
									height: bottom - top + 1,
								},
					largest,
				};
			},
			[task, first, second, given] as [
				string,
				string,
				string | null,
				Record<string, unknown>,
			],
		);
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
