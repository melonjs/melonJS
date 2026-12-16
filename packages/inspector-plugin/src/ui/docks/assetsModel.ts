import {
	type AssetCatalog,
	type AssetEntry,
	assetKey,
} from "../../assets/assetCatalog.ts";
import { Signal, Store } from "../../util/store.ts";

/** what the Assets panel needs from outside */
export interface AssetsModelOptions {
	/** what the game has loaded */
	catalog: AssetCatalog;
	/**
	 * Whether the panel is in sight. One behind another tab waits until it
	 * is brought forward; always in sight when left out.
	 */
	isShowing?: () => boolean;
}

/** how many readings of the memory the graph keeps, and how often one is taken */
export const ASSET_READINGS = 180;
const REFRESHES_A_READING = 4;

/**
 * What the Assets panel shows: what the game has loaded, by kind, with a
 * filter, which kinds are closed and which asset was clicked. It reads the
 * catalog it is given and keeps; a component draws it. It knows nothing of
 * the scene.
 */
export class AssetsModel extends Store {
	/** emitted each time the panel was read while in sight: the graph is drawn then */
	readonly read = new Signal();
	/** the memory taken over time, the oldest first */
	readonly readings: number[] = [];
	/** what the game has loaded */
	readonly catalog: AssetCatalog;
	private readonly isShowing: () => boolean;
	private sinceReading = REFRESHES_A_READING;
	private lastTotal = -1;
	private shown: AssetEntry[] = [];
	private loaded = 0;
	private readonly collapsed = new Set<string>();
	private picked: string | null = null;
	private signature = "";
	private filterText = "";

	/** @param options - the catalog to list */
	constructor(options: AssetsModelOptions) {
		super();
		this.catalog = options.catalog;
		this.isShowing = options.isShowing ?? (() => true);
	}

	/** the assets the filter keeps, in the catalog's order */
	get entries(): readonly AssetEntry[] {
		return this.shown;
	}

	/** how many assets are loaded, whatever the filter keeps */
	get total(): number {
		return this.loaded;
	}

	/** the asset that was clicked, by its key; `null` for none */
	get selected(): string | null {
		return this.picked;
	}

	/**
	 * Whether a kind of asset is listed closed.
	 * @param kind - the kind
	 */
	isCollapsed(kind: string): boolean {
		return this.collapsed.has(kind);
	}

	/** what the filter holds */
	get filter(): string {
		return this.filterText;
	}

	/**
	 * Keep the assets whose name or kind holds a text.
	 * @param text - what was typed in the filter
	 */
	setFilter(text: string): void {
		this.filterText = text;
		this.refresh(true);
	}

	/**
	 * Close a kind that is open, open one that is closed.
	 * @param kind - the kind
	 */
	toggleKind(kind: string): void {
		if (this.collapsed.has(kind)) {
			this.collapsed.delete(kind);
		} else {
			this.collapsed.add(kind);
		}
		this.refresh(true);
	}

	/**
	 * A click on an asset shows it below; a second lets it go.
	 * @param entry - the asset
	 */
	pick(entry: AssetEntry): void {
		const key = assetKey(entry);
		this.picked = this.picked === key ? null : key;
		this.refresh(true);
	}

	/**
	 * Read what is loaded again, and tell of it if it changed.
	 * @param force - tell of it even if it did not
	 */
	refresh(force = false): void {
		// the memory is read whether or not the panel shows, so that its
		// graph has a past when it does
		if (++this.sinceReading >= REFRESHES_A_READING) {
			this.sinceReading = 0;
			this.readings.push(this.catalog.memory().total);
			if (this.readings.length > ASSET_READINGS) {
				this.readings.shift();
			}
		}
		// a panel behind another tab waits until it is brought forward
		if (!this.isShowing() && !force) {
			return;
		}
		const total = this.catalog.memory().total;
		const all = this.catalog.list();
		const query = this.filterText.trim().toLowerCase();
		const entries =
			query === ""
				? all
				: all.filter(
						(entry) =>
							entry.name.toLowerCase().includes(query) ||
							entry.type.toLowerCase().includes(query),
					);
		const signature = [
			// the loader said something changed: the same names may be other files
			String(this.catalog.version),
			...entries.map(assetKey),
			Array.from(this.collapsed).join(","),
			this.picked ?? "",
		].join("\n");
		const changed =
			force || signature !== this.signature || total !== this.lastTotal;
		this.shown = entries;
		this.loaded = all.length;
		this.lastTotal = total;
		if (signature !== this.signature || force) {
			this.signature = signature;
			// an asset that was unloaded is no longer the one shown
			if (
				this.picked !== null &&
				!entries.some((entry) => assetKey(entry) === this.picked)
			) {
				this.picked = null;
			}
		}
		if (changed) {
			this.changed();
		}
		this.read.emit();
	}

	/** forget who listens */
	destroy(): void {
		this.forgetListeners();
	}
}
