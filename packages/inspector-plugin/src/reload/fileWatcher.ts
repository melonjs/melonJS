/** how the watcher is set up */
export interface FileWatcherOptions {
	/**
	 * How often a round of checks is made, in milliseconds.
	 * @default 1000
	 */
	interval?: number;
	/** called once, with the address of the first file found changed */
	onChange: (url: string) => void;
	/**
	 * The files to watch, asked again at each round since a game keeps
	 * loading: by default, everything the page has loaded from its own
	 * origin. For tests, and for a page that knows better.
	 */
	urls?: () => string[];
	/** the `fetch` to ask with: the page's, unless a test gives another */
	fetch?: typeof globalThis.fetch;
}

/** how many files are asked about in one round */
const PER_ROUND = 6;

/**
 * Everything the page has loaded from its own origin: the page itself, its
 * scripts and style sheets, and what was fetched since (maps, images,
 * sounds, models), as the browser's own record of it has them.
 * @returns their addresses, without duplicates
 */
export function loadedFiles(): string[] {
	const origin = globalThis.location.origin;
	const urls = new Set<string>([globalThis.location.href.split("#")[0]]);
	for (const entry of globalThis.performance.getEntriesByType("resource")) {
		if (entry.name.startsWith(origin)) {
			urls.add(entry.name.split("#")[0]);
		}
	}
	return Array.from(urls);
}

/**
 * Whether a development server is already reloading the page when a file
 * changes (Vite's client is on it): the watcher then has nothing to add.
 */
export function hasDevServerReload(): boolean {
	return (
		document.querySelector('script[src*="/@vite/client"]') !== null ||
		globalThis.performance
			.getEntriesByType("resource")
			.some((entry) => entry.name.includes("/@vite/client"))
	);
}

/**
 * Whether an address is that of the computer the game is made on, or of one
 * on the same network: a phone that opens it there still follows its files.
 * A game on the web is not watched: a new version put online would load the
 * page again under whoever is playing.
 * @param hostname - as `location.hostname` gives it
 * @returns true for a local address
 */
export function isLocalAddress(hostname: string): boolean {
	return (
		hostname === "" ||
		/^(?:.+\.)?localhost$/.test(hostname) ||
		hostname.endsWith(".local") ||
		/^(?:127|10|192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01]))\.[\d.]+$/.test(
			hostname,
		) ||
		/^\[(?:::1|f[cd][\da-f]{2}:.*|fe80:.*)\]$/.test(hostname)
	);
}

/**
 * Watches the files a page has loaded, the only way a page can: by asking
 * the server about each in turn, and comparing what it says of the file
 * (its `ETag`, or its date and size) with what it said before. A server
 * that says nothing of a file leaves that file unwatched.
 *
 * It knows nothing of the inspector, nor of what to do about a change: it
 * reports the first one, once.
 */
export class FileWatcher {
	private readonly interval: number;
	private readonly onChange: (url: string) => void;
	private readonly urls: () => string[];
	private readonly fetch: typeof globalThis.fetch;
	/** what the server last said of each file; `null` for one it says nothing of */
	private readonly seen = new Map<string, string | null>();
	private timer: ReturnType<typeof setInterval> | undefined;
	/** where the next round starts in the list */
	private cursor = 0;
	private checking = false;
	private reported = false;
	/** goes up each time it is stopped: a round begun before then tells nothing */
	private stops = 0;

	/** @param options - how often to check, and what to do on a change */
	constructor(options: FileWatcherOptions) {
		this.interval = options.interval ?? 1000;
		this.onChange = options.onChange;
		this.urls = options.urls ?? loadedFiles;
		this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
	}

	/** how many files the server tells enough about to be watched */
	get watched(): number {
		let count = 0;
		for (const signature of this.seen.values()) {
			count += signature === null ? 0 : 1;
		}
		return count;
	}

	/** start checking */
	start(): void {
		this.timer ??= setInterval(() => {
			void this.check();
		}, this.interval);
	}

	/** stop checking: a round that is under way reports nothing */
	stop(): void {
		clearInterval(this.timer);
		this.timer = undefined;
		this.stops++;
	}

	/**
	 * One round: ask about the next few files. Called on a timer once
	 * started; a test calls it directly.
	 */
	async check(): Promise<void> {
		if (this.checking || this.reported) {
			return;
		}
		this.checking = true;
		const stops = this.stops;
		try {
			const urls = this.urls();
			const round = Math.min(PER_ROUND, urls.length);
			for (let i = 0; i < round; i++) {
				const url = urls[(this.cursor + i) % urls.length];
				const signature = await this.signatureOf(url);
				if (stops !== this.stops) {
					return;
				}
				// not answered this time: asked again at a later round
				if (signature === undefined) {
					continue;
				}
				const before = this.seen.get(url);
				this.seen.set(url, signature);
				if (
					before !== undefined &&
					before !== null &&
					signature !== null &&
					signature !== before
				) {
					this.reported = true;
					this.stop();
					this.onChange(url);
					return;
				}
			}
			this.cursor = urls.length === 0 ? 0 : (this.cursor + round) % urls.length;
		} finally {
			this.checking = false;
		}
	}

	// What the server says identifies this version of a file: `null` when it
	// says nothing of it, `undefined` when it could not be asked.
	private async signatureOf(url: string): Promise<string | null | undefined> {
		// asked once and found silent: not asked again
		if (this.seen.get(url) === null) {
			return null;
		}
		try {
			const response = await this.fetch(url, {
				method: "HEAD",
				cache: "no-store",
			});
			if (!response.ok) {
				return null;
			}
			const etag = response.headers.get("etag");
			if (etag !== null) {
				// `W/` is the same file, compressed on its way
				return etag.replace(/^W\//, "");
			}
			const modified = response.headers.get("last-modified");
			return modified === null
				? null
				: `${modified} ${response.headers.get("content-length") ?? ""}`;
		} catch {
			// offline, or a server that refuses the question: try again later
			return undefined;
		}
	}
}
