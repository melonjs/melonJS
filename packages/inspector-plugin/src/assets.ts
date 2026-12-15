import { event, loader } from "melonjs";
import { formatNumber } from "./format.ts";

/** one asset the game has loaded */
export interface AssetEntry {
	/** its type, as the loader files it: `"image"`, `"tmx"`, `"json"`, `"audio"`... */
	type: string;
	name: string;
	/** where it was loaded from, when the inspector saw it load */
	src: string | undefined;
}

/** what can be drawn as a picture of an asset */
export type AssetPicture = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/** what the assets take in memory, in all and by kind */
export interface AssetMemory {
	/** the total, in bytes */
	total: number;
	/** the same, for each kind that takes any, the largest first */
	kinds: { type: string; bytes: number }[];
}

/** what is known of an asset, for its row and for the preview */
export interface AssetInfo {
	/** about how much memory it takes, in bytes; `undefined` when not known */
	bytes: number | undefined;
	/** a few words for its row: a size, a count */
	detail: string;
	/** a picture of it, for an image */
	picture: AssetPicture | undefined;
	/** what the preview lists, as label and value */
	lines: [string, string][];
}

/** the kinds of asset, in the order the dock lists them, with their headings */
export const ASSET_KINDS: [type: string, heading: string][] = [
	["image", "Images"],
	["tmx", "Maps"],
	["gltf", "Models"],
	["obj", "Models (OBJ)"],
	["mtl", "Materials"],
	["audio", "Sounds"],
	["json", "JSON"],
	["binary", "Binary"],
	["video", "Videos"],
	["fontface", "Fonts"],
	["shader", "Shaders"],
];

/** the types that are one kind of asset under several names */
const SAME_AS: Record<string, string> = {
	tsx: "tmx",
	tilemap: "tmx",
	spritefusion: "tmx",
	glb: "gltf",
};

/** the kinds the loader keeps by name, and so lists: the others are only seen loading */
const LISTED_KINDS = new Set([
	"binary",
	"image",
	"json",
	"tmx",
	"video",
	"obj",
	"gltf",
	"mtl",
	"shader",
	"fontface",
]);

/** `loader.getAssetList`, which a later engine has and an earlier one does not */
interface Lister {
	getAssetList?: () => { type: string; name: string }[];
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function isPicture(value: unknown): value is AssetPicture {
	return (
		value instanceof HTMLImageElement ||
		value instanceof HTMLCanvasElement ||
		(typeof ImageBitmap !== "undefined" && value instanceof ImageBitmap)
	);
}

/** past this many values, what an asset holds is no longer counted */
const MAX_VALUES = 400000;

/**
 * About how much memory a value takes, by what it holds: a picture as the
 * texture it becomes (four bytes a pixel), a buffer by its length, text at
 * two bytes a character, a number at eight, and an object or a list as the
 * sum of what is in it. An estimate, for telling a megabyte from a kilobyte:
 * a page is not told what its objects really take.
 * @param value - what an asset holds
 * @returns the estimate, in bytes
 */
export function estimateBytes(value: unknown): number {
	const seen = new Set<object>();
	let budget = MAX_VALUES;
	const measure = (item: unknown): number => {
		if (budget-- <= 0) {
			return 0;
		}
		switch (typeof item) {
			case "string":
				return item.length * 2;
			case "number":
				return 8;
			case "boolean":
				return 4;
			case "object":
				break;
			default:
				return 0;
		}
		if (item === null || seen.has(item)) {
			return 0;
		}
		seen.add(item);
		if (isPicture(item)) {
			const width =
				item instanceof HTMLImageElement ? item.naturalWidth : item.width;
			const height =
				item instanceof HTMLImageElement ? item.naturalHeight : item.height;
			return width * height * 4;
		}
		if (item instanceof ArrayBuffer) {
			return item.byteLength;
		}
		if (ArrayBuffer.isView(item)) {
			// counted once, however many views share it
			if (seen.has(item.buffer)) {
				return 0;
			}
			seen.add(item.buffer);
			return item.buffer.byteLength;
		}
		// what is in the page is not the asset's: an element, a window
		if (typeof Node !== "undefined" && item instanceof Node) {
			return 0;
		}
		let bytes = 0;
		if (Array.isArray(item)) {
			for (const element of item) {
				bytes += measure(element);
			}
			return bytes;
		}
		for (const key of Object.keys(item)) {
			bytes += key.length * 2 + measure((item as Record<string, unknown>)[key]);
		}
		return bytes;
	};
	return measure(value);
}

/**
 * A size in bytes, as a person reads one.
 * @param bytes - the size
 */
export function formatBytes(bytes: number): string {
	if (bytes < 1024) {
		return `${String(bytes)} B`;
	}
	if (bytes < 1048576) {
		return `${formatNumber(Math.round(bytes / 102.4) / 10)} kB`;
	}
	return `${formatNumber(Math.round(bytes / 104857.6) / 10)} MB`;
}

/**
 * What a game has loaded. The names come from the loader itself where it
 * lists them (`loader.getAssetList`), and from watching assets load, which
 * also tells where each came from and names what the loader keeps no list
 * of (sounds). It reads; it loads and unloads nothing.
 */
export class AssetCatalog {
	/** the assets seen loading since the inspector was registered */
	private readonly seen = new Map<string, AssetEntry>();
	/** what each asset takes in memory, worked out once for each */
	private readonly sizes = new Map<string, number | undefined>();
	private changes = 0;

	constructor() {
		event.on(event.LOADER_PROGRESS, this.onLoaded);
		event.on(event.LOADER_COMPLETE, this.onChanged);
		event.on(event.LEVEL_LOADED, this.onChanged);
	}

	/** stop watching assets load */
	destroy(): void {
		event.off(event.LOADER_PROGRESS, this.onLoaded);
		event.off(event.LOADER_COMPLETE, this.onChanged);
		event.off(event.LEVEL_LOADED, this.onChanged);
		this.seen.clear();
		this.sizes.clear();
	}

	/**
	 * A number that changes each time the loader says something was loaded,
	 * or a level was: what is drawn from the catalog is drawn again then,
	 * even if the names are the same (a level's tileset under the name of
	 * the last one's).
	 */
	get version(): number {
		return this.changes;
	}

	/**
	 * What the assets take in memory: see {@link estimateBytes}.
	 * @returns the total and what each kind takes
	 */
	memory(): AssetMemory {
		const byKind = new Map<string, number>();
		let total = 0;
		for (const entry of this.list()) {
			const bytes = this.sizeOf(entry);
			if (bytes !== undefined && bytes > 0) {
				total += bytes;
				byKind.set(entry.type, (byKind.get(entry.type) ?? 0) + bytes);
			}
		}
		return {
			total,
			kinds: Array.from(byKind, ([type, bytes]) => ({ type, bytes })).sort(
				(a, b) => b.bytes - a.bytes,
			),
		};
	}

	/**
	 * The assets, by kind then by name.
	 * @returns every asset known of
	 */
	list(): AssetEntry[] {
		const entries = new Map<string, AssetEntry>(this.seen);
		const lister = (loader as unknown as Lister).getAssetList;
		if (lister !== undefined) {
			const loaded = new Set<string>();
			for (const { type, name } of lister()) {
				const kind = SAME_AS[type] ?? type;
				const key = `${kind}\n${name}`;
				loaded.add(key);
				if (!entries.has(key)) {
					entries.set(key, { type: kind, name, src: undefined });
				}
			}
			// What was seen loading and is no longer in the loader has been
			// unloaded, with its level or on its own: it leaves the list.
			// Only for what the loader lists: it keeps no list of sounds.
			for (const [key, entry] of entries) {
				if (LISTED_KINDS.has(entry.type) && !loaded.has(key)) {
					entries.delete(key);
					this.seen.delete(key);
					this.sizes.delete(key);
				}
			}
		}
		const order = new Map(ASSET_KINDS.map(([type], index) => [type, index]));
		return Array.from(entries.values()).sort(
			(a, b) =>
				(order.get(a.type) ?? 99) - (order.get(b.type) ?? 99) ||
				a.type.localeCompare(b.type) ||
				a.name.localeCompare(b.name),
		);
	}

	/**
	 * What is known of one asset: read from the loader, by its name.
	 * @param entry - the asset
	 */
	info(entry: AssetEntry): AssetInfo {
		const info: AssetInfo = {
			bytes: this.sizeOf(entry),
			detail: "",
			picture: undefined,
			lines: [
				["Type", entry.type],
				["Name", entry.name],
			],
		};
		try {
			this.describe(entry, info);
		} catch {
			// an asset the loader no longer has: its name is all there is
		}
		if (info.bytes !== undefined && info.bytes > 0) {
			info.lines.push(["In memory", `about ${formatBytes(info.bytes)}`]);
		}
		if (entry.src !== undefined) {
			info.lines.push(["Source", entry.src]);
		}
		return info;
	}

	// what the loader holds under an asset's name, whatever its kind
	private dataOf(entry: AssetEntry): unknown {
		switch (entry.type) {
			case "image":
				return loader.getImage(entry.name);
			case "tmx":
				return loader.getTileMap(entry.name);
			case "json":
				return loader.getJSON(entry.name);
			case "binary":
				return loader.getBinary(entry.name);
			case "gltf":
				return loader.getGLTF(entry.name);
			case "obj":
				return loader.getOBJ(entry.name);
			case "mtl":
				return loader.getMTL(entry.name);
			default:
				return undefined;
		}
	}

	// about what an asset takes in memory: worked out once, and again after
	// the loader has said something changed
	private sizeOf(entry: AssetEntry): number | undefined {
		const key = `${entry.type}\n${entry.name}`;
		if (!this.sizes.has(key)) {
			let bytes: number | undefined;
			try {
				const data = this.dataOf(entry);
				bytes =
					data === undefined || data === null ? undefined : estimateBytes(data);
			} catch {
				bytes = undefined;
			}
			this.sizes.set(key, bytes);
		}
		return this.sizes.get(key);
	}

	private describe(entry: AssetEntry, info: AssetInfo): void {
		switch (entry.type) {
			case "image": {
				const image: unknown = loader.getImage(entry.name);
				if (!isObject(image)) {
					return;
				}
				const width = Number(image.naturalWidth ?? image.width);
				const height = Number(image.naturalHeight ?? image.height);
				if (Number.isFinite(width) && Number.isFinite(height)) {
					info.detail = `${String(width)} × ${String(height)}`;
					info.lines.push([
						"Size",
						`${String(width)} × ${String(height)} pixels`,
					]);
				}
				if (isPicture(image)) {
					info.picture = image;
				}
				return;
			}
			case "tmx": {
				const map: unknown = loader.getTileMap(entry.name);
				if (!isObject(map)) {
					return;
				}
				const { width, height, tilewidth, tileheight } = map;
				if (typeof width === "number" && typeof height === "number") {
					info.detail = `${String(width)} × ${String(height)} tiles`;
					info.lines.push(["Size", info.detail]);
				}
				if (typeof tilewidth === "number" && typeof tileheight === "number") {
					info.lines.push([
						"Tile",
						`${String(tilewidth)} × ${String(tileheight)} pixels`,
					]);
				}
				if (Array.isArray(map.layers)) {
					info.lines.push(["Layers", String(map.layers.length)]);
				}
				return;
			}
			case "json": {
				const data: unknown = loader.getJSON(entry.name);
				if (Array.isArray(data)) {
					info.detail = `${String(data.length)} items`;
				} else if (isObject(data)) {
					info.detail = `${String(Object.keys(data).length)} keys`;
				}
				if (info.detail !== "") {
					info.lines.push(["Holds", info.detail]);
				}
				return;
			}
			case "binary": {
				const data: unknown = loader.getBinary(entry.name);
				const size =
					typeof data === "string"
						? data.length
						: isObject(data) && typeof data.byteLength === "number"
							? data.byteLength
							: undefined;
				if (size !== undefined) {
					info.detail = formatBytes(size);
					info.lines.push(["Size", info.detail]);
				}
				return;
			}
			case "gltf": {
				const scene: unknown = loader.getGLTF(entry.name);
				if (isObject(scene) && Array.isArray(scene.nodes)) {
					const count = scene.nodes.length;
					info.detail = `${String(count)} ${count === 1 ? "mesh" : "meshes"}`;
					info.lines.push(["Holds", info.detail]);
				}
				return;
			}
			default:
				return;
		}
	}

	private readonly onLoaded = (_progress: number, resource: unknown): void => {
		if (!isObject(resource)) {
			return;
		}
		const { name, type, src } = resource;
		if (typeof name !== "string" || typeof type !== "string") {
			return;
		}
		const kind = SAME_AS[type] ?? type;
		const key = `${kind}\n${name}`;
		this.seen.set(key, {
			type: kind,
			name,
			src: typeof src === "string" ? src : undefined,
		});
		// loaded again, it may be another file under the same name
		this.sizes.delete(key);
		this.changes++;
	};

	// a preload finished, or a level was loaded: what is shown is read again
	private readonly onChanged = (): void => {
		this.changes++;
	};
}
