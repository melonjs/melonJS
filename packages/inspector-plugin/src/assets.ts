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

/** what is known of an asset, for its row and for the preview */
export interface AssetInfo {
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

	constructor() {
		event.on(event.LOADER_PROGRESS, this.onLoaded);
	}

	/** stop watching assets load */
	destroy(): void {
		event.off(event.LOADER_PROGRESS, this.onLoaded);
		this.seen.clear();
	}

	/**
	 * The assets, by kind then by name.
	 * @returns every asset known of
	 */
	list(): AssetEntry[] {
		const entries = new Map<string, AssetEntry>(this.seen);
		const listed = (loader as unknown as Lister).getAssetList?.() ?? [];
		for (const { type, name } of listed) {
			const kind = SAME_AS[type] ?? type;
			const key = `${kind}\n${name}`;
			if (!entries.has(key)) {
				entries.set(key, { type: kind, name, src: undefined });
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
	 * How much memory the loaded images take once they are textures: four
	 * bytes a pixel, which is what the graphics card keeps of each.
	 * @returns the total, in bytes
	 */
	textureBytes(): number {
		let bytes = 0;
		for (const entry of this.list()) {
			if (entry.type !== "image") {
				continue;
			}
			try {
				const image: unknown = loader.getImage(entry.name);
				if (isObject(image)) {
					const width = Number(image.naturalWidth ?? image.width);
					const height = Number(image.naturalHeight ?? image.height);
					if (Number.isFinite(width) && Number.isFinite(height)) {
						bytes += width * height * 4;
					}
				}
			} catch {
				// no longer loaded
			}
		}
		return bytes;
	}

	/**
	 * What is known of one asset: read from the loader, by its name.
	 * @param entry - the asset
	 */
	info(entry: AssetEntry): AssetInfo {
		const info: AssetInfo = {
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
		if (entry.src !== undefined) {
			info.lines.push(["Source", entry.src]);
		}
		return info;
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
					info.lines.push(
						["Size", `${String(width)} × ${String(height)} pixels`],
						// four bytes a pixel, once it is a texture
						["As a texture", `about ${formatBytes(width * height * 4)}`],
					);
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
		this.seen.set(`${kind}\n${name}`, {
			type: kind,
			name,
			src: typeof src === "string" ? src : undefined,
		});
	};
}
