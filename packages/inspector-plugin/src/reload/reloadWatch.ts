import {
	FileWatcher,
	hasDevServerReload,
	isLocalAddress,
} from "./fileWatcher.ts";

/** how the page is loaded again on a change: the plugin's `watch` option */
export type ReloadOption =
	| boolean
	| { interval?: number; reload?: (url: string) => void }
	| undefined;

/**
 * Loads the page again when one of its files changes on the server, and
 * says what it is doing about it. Where a development server already
 * reloads the page, it leaves the watching to it.
 */
export class ReloadWatch {
	private watcher: FileWatcher | null = null;
	/** what is said in place of how many files are watched */
	private said = "";

	/**
	 * @param option - `false` for no watching; how often, and how to reload.
	 * Left out, the files are watched at a local address alone
	 * @param onChange - called before the page is loaded again, to keep
	 * what should survive it
	 * @param hostname - where the page is
	 */
	constructor(
		option: ReloadOption,
		onChange: () => void,
		hostname = globalThis.location.hostname,
	) {
		if (
			option === false ||
			(option === undefined && !isLocalAddress(hostname))
		) {
			return;
		}
		if (hasDevServerReload()) {
			this.said = "reloads with the dev server";
			return;
		}
		const settings = option === true || option === undefined ? {} : option;
		this.watcher = new FileWatcher({
			...(settings.interval === undefined
				? {}
				: { interval: settings.interval }),
			onChange: (url) => {
				this.said = `${url.split("/").pop() ?? "a file"} changed, reloading`;
				onChange();
				if (settings.reload === undefined) {
					globalThis.location.reload();
				} else {
					settings.reload(url);
				}
			},
		});
		this.watcher.start();
	}

	/** what a status bar says of the watching, or an empty string for nothing */
	get note(): string {
		return this.watcher === null || this.said !== ""
			? this.said
			: `watching ${String(this.watcher.watched)} files`;
	}

	/** stop watching */
	stop(): void {
		this.watcher?.stop();
	}
}
