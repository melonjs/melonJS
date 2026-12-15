import {
	ImageLayer,
	PlacedTileLayer,
	type Renderable,
	TileLayer,
} from "melonjs";
import {
	asNumber,
	asObject,
	asText,
	customRows,
	field,
	fixed,
	read,
} from "../reading.ts";
import type { InspectorGroup, InspectorProperty } from "../types.ts";
import { currentLevelOf } from "./currentLevel.ts";
import { layerProperties } from "./tiled.ts";

/**
 * Tile layers, whatever editor they come from: a Tiled map's, an LDtk
 * level's, or one a game builds in code. What the layer is, and the tile
 * under a click.
 */

/** the tile a point of a layer falls on, as the Tile section shows it */
export interface TileHit {
	/** the layer's cell, for a layer on a grid */
	cell?: { x: number; y: number } | undefined;
	/** the tile's id within its tileset */
	localId: number | undefined;
	/** its id in the map, where a map numbers its tilesets one after the other */
	gid: number | undefined;
	tileset: object | undefined;
	flippedX: unknown;
	flippedY: unknown;
	flippedDiagonally: unknown;
	/** how many tiles are stacked at this point, for a layer of placed tiles */
	stacked?: number | undefined;
	opacity?: number | undefined;
	/** the class the tile was given in the editor */
	tileClass: string | undefined;
	/** how many frames the tile's animation has */
	frames: number | undefined;
	/** what the editor's author set on the tile */
	properties: object | undefined;
}

type Method = (...args: unknown[]) => unknown;

// call a method an object may not have, as a level's classes differ
function call(target: object | undefined, name: string, ...args: unknown[]) {
	const method = read(target, name);
	return typeof method === "function"
		? (method as Method).apply(target, args)
		: undefined;
}

// what a tileset knows of one of its tiles
function tilesetFacts(
	tileset: object | undefined,
	gid: number | undefined,
	localId: number | undefined,
): Pick<TileHit, "tileClass" | "frames" | "properties"> {
	const animations = read(tileset, "animations");
	const animation =
		animations instanceof Map ? asObject(animations.get(localId)) : undefined;
	const frames = read(animation, "frames");
	return {
		tileClass: asText(call(tileset, "getTileClass", gid)),
		frames: Array.isArray(frames) ? frames.length : undefined,
		properties: asObject(call(tileset, "getTileProperties", gid)),
	};
}

/**
 * The tile of a layer at a point, or `undefined` where the layer has none:
 * a click goes through a layer there.
 * @param layer - a renderable, which may not be a tile layer at all
 * @param x - the point, in the layer's own pixels
 * @param y - the point, in the layer's own pixels
 * @returns the tile, or `undefined`
 */
export function tileAt(
	layer: Renderable,
	x: number,
	y: number,
): TileHit | undefined {
	if (layer instanceof PlacedTileLayer) {
		const stack = layer.tilesAt(x, y);
		const placed = asObject(layer.getTile(stack[stack.length - 1]));
		if (placed === undefined) {
			return undefined;
		}
		const tileset = asObject(read(layer, "tileset"));
		const localId = asNumber(read(placed, "tileId"));
		const first = asNumber(read(tileset, "firstgid"));
		const gid =
			localId === undefined || first === undefined
				? undefined
				: localId + first;
		const flip = asNumber(read(placed, "flip")) ?? 0;
		return {
			localId,
			gid,
			tileset,
			flippedX: (flip & 1) !== 0,
			flippedY: (flip & 2) !== 0,
			flippedDiagonally: undefined,
			stacked: stack.length,
			opacity: asNumber(read(placed, "alpha")),
			...tilesetFacts(tileset, gid, localId),
		};
	}
	if (typeof read(layer, "getTile") !== "function") {
		return undefined;
	}
	const tile = asObject(call(layer, "getTile", x, y));
	if (tile === undefined) {
		return undefined;
	}
	const tileset = asObject(read(tile, "tileset"));
	const gid = asNumber(read(tile, "tileId"));
	const first = asNumber(read(tileset, "firstgid"));
	const localId =
		gid === undefined || first === undefined ? undefined : gid - first;
	const col = asNumber(read(tile, "col"));
	const row = asNumber(read(tile, "row"));
	const facts = tilesetFacts(tileset, gid, localId);
	// a cell may have properties of its own, over its tile's
	const own = asObject(call(layer, "getTileProperties", col, row));
	return {
		cell:
			col === undefined || row === undefined ? undefined : { x: col, y: row },
		localId,
		gid,
		tileset,
		flippedX: read(tile, "flippedX"),
		flippedY: read(tile, "flippedY"),
		flippedDiagonally: read(tile, "flippedAD"),
		...facts,
		properties: own ?? facts.properties,
	};
}

/**
 * Where on the game the last click landed, and what it selected: what the
 * Tile section needs to name the tile under the pointer.
 */
export interface PickContext {
	/** the click that made the selection, or `null` when it came otherwise */
	pick: { target: Renderable; x: number; y: number } | null;
}

// the tile the click that selected this layer landed on
function pickedTile(
	target: Renderable,
	context: PickContext,
): TileHit | undefined {
	const pick = context.pick;
	return pick?.target === target ? tileAt(target, pick.x, pick.y) : undefined;
}

// the value an LDtk IntGrid layer holds where the click landed
function intGridUnder(
	target: Renderable,
	context: PickContext,
): string | undefined {
	const pick = context.pick;
	const map = currentLevelOf("ldtk");
	if (pick?.target !== target || map === undefined) {
		return undefined;
	}
	const grid = asObject(call(map, "getIntGrid", target.name));
	const value = asNumber(call(grid, "valueAtPixel", pick.x, pick.y));
	if (value === undefined || value === 0) {
		return undefined;
	}
	const names = read(grid, "names");
	const name = names instanceof Map ? asText(names.get(value)) : undefined;
	return name === undefined ? String(value) : `${String(value)} (${name})`;
}

/**
 * The section naming the tile under the click that selected a layer.
 * @param context - where the last click landed
 * @returns the section
 */
export function tileGroup(context: PickContext): InspectorGroup {
	return {
		title: "Tile under the click",
		properties: (target) => {
			const tile = pickedTile(target, context);
			if (tile === undefined) {
				return [];
			}
			const tileset = tile.tileset;
			const width = asNumber(read(tileset, "tilewidth"));
			const height = asNumber(read(tileset, "tileheight"));
			return [
				fixed("Cell", tile.cell),
				fixed("Tile id", tile.gid),
				fixed("Id in its tileset", tile.localId),
				fixed("Tileset", read(tileset, "name")),
				fixed("Tile class", tile.tileClass),
				fixed(
					"Tile size",
					width === undefined || height === undefined
						? undefined
						: `${String(width)} × ${String(height)}`,
				),
				fixed(
					"Animation",
					tile.frames === undefined
						? undefined
						: `${String(tile.frames)} frames`,
				),
				fixed("Flipped X", tile.flippedX),
				fixed("Flipped Y", tile.flippedY),
				fixed("Flipped diagonally", tile.flippedDiagonally),
				fixed("Tile opacity", tile.opacity),
				fixed(
					"Stacked here",
					tile.stacked !== undefined && tile.stacked > 1
						? `${String(tile.stacked)} tiles`
						: undefined,
				),
				fixed("IntGrid value", intGridUnder(target, context)),
				...customRows(tile.properties),
			];
		},
	};
}

/** how many cells of each layer hold a tile, until the layer changes */
const painted = new WeakMap<object, { version: unknown; count: number }>();

// how many of a layer's cells hold a tile
function paintedCells(layer: TileLayer): number | undefined {
	const data: unknown = layer.layerData;
	if (!ArrayBuffer.isView(data)) {
		return undefined;
	}
	const version: unknown = layer.dataVersion;
	const known = painted.get(layer);
	if (known !== undefined && known.version === version) {
		return known.count;
	}
	// two slots a cell: the tile, then how it is flipped
	const slots = data as unknown as ArrayLike<number>;
	let count = 0;
	for (let i = 0; i < slots.length; i += 2) {
		if (slots[i] !== 0) {
			count++;
		}
	}
	painted.set(layer, { version, count });
	return count;
}

// the names of the tilesets a layer draws from
function tilesetNames(layer: object): string | undefined {
	const group = asObject(read(layer, "tilesets"));
	const list = read(group, "tilesets");
	const sets: unknown[] = Array.isArray(list)
		? list
		: [read(layer, "tileset")].filter((set) => set !== undefined);
	const names = sets
		.map((set) => asText(read(asObject(set), "name")))
		.filter((name) => name !== undefined);
	return names.length === 0 ? undefined : names.join(", ");
}

// how a layer follows the camera, when it does not simply move with it
function scrolling(target: Renderable): unknown {
	const ratio = asObject(read(target, "ratio"));
	const x = asNumber(read(ratio, "x"));
	const y = asNumber(read(ratio, "y"));
	return x === undefined || y === undefined || (x === 1 && y === 1)
		? undefined
		: ratio;
}

const GRID_LAYER: InspectorProperty[] = [
	field("Layer class", "class"),
	{
		label: "Grid",
		get: (target) =>
			`${String(read(target, "cols"))} × ${String(read(target, "rows"))} tiles`,
	},
	{
		label: "Tile size",
		get: (target) =>
			`${String(read(target, "tilewidth"))} × ${String(read(target, "tileheight"))}`,
	},
	{
		label: "Tiles",
		get: (target) => {
			if (!(target instanceof TileLayer)) {
				return undefined;
			}
			const layer = target;
			const count = paintedCells(layer);
			return count === undefined
				? undefined
				: `${String(count)} of ${String(layer.cols * layer.rows)} cells`;
		},
	},
	{ label: "Tilesets", get: tilesetNames },
	field("Orientation", "orientation"),
	field("Render order", "renderorder"),
	// "shader", "prerender" or "perTile": what drawing the layer costs
	field("Drawn as", "renderMode"),
	field("Animated", "isAnimated"),
	{ label: "Scrolls at", get: scrolling },
	field("Collider", "collider"),
];

const PLACED_LAYER: InspectorProperty[] = [
	field("Layer class", "class"),
	{
		label: "Tiles",
		get: (target) => `${String(read(target, "length"))} placed`,
	},
	{ label: "Tilesets", get: tilesetNames },
	{ label: "Scrolls at", get: scrolling },
];

const IMAGE_LAYER: InspectorProperty[] = [
	field("Repeat", "repeat"),
	{ label: "Scrolls at", get: scrolling },
	{
		label: "Image size",
		get: (target) => {
			const image = asObject(read(target, "image"));
			const width = asNumber(read(image, "width"));
			const height = asNumber(read(image, "height"));
			return width === undefined || height === undefined
				? undefined
				: `${String(width)} × ${String(height)}`;
		},
	},
];

/**
 * @param target - a renderable
 * @returns whether it is a layer of a level: of tiles, or an image
 */
export function isLevelLayer(target: Renderable): boolean {
	return (
		target instanceof TileLayer ||
		target instanceof PlacedTileLayer ||
		target instanceof ImageLayer
	);
}

/**
 * The sections for the layers of a level.
 * @param context - where the last click landed, for the Tile section
 * @returns the sections, in the order they are shown
 */
export function layerGroups(context: PickContext): InspectorGroup[] {
	return [
		{
			title: "Tile layer",
			properties: (target) => {
				if (target instanceof TileLayer) {
					return GRID_LAYER;
				}
				return target instanceof PlacedTileLayer ? PLACED_LAYER : [];
			},
		},
		{
			title: "Image layer",
			properties: (target) => (target instanceof ImageLayer ? IMAGE_LAYER : []),
		},
		{
			title: "Layer properties",
			// what the map's author set on the layer, in Tiled
			properties: (target) =>
				isLevelLayer(target) ? customRows(layerProperties(target)) : [],
		},
		tileGroup(context),
	];
}
