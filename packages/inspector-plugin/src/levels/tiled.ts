import type { Renderable } from "melonjs";
import { customRows, fixed } from "../properties/rows.ts";
import type { InspectorGroup, InspectorProperty } from "../types.ts";
import { formatDegrees, formatSize } from "../util/format.ts";
import {
	asNumber,
	asObject,
	asText,
	call,
	namesOf,
	read,
} from "../util/read.ts";
import { currentLevelOf } from "./currentLevel.ts";

/**
 * What a Tiled map (or a Sprite Fusion one, loaded the same way) says of the
 * things it placed. A renderable built from a map keeps little of it: its
 * name, its id. The rest is read back from the map the level director holds.
 */

// Custom properties as Tiled saves them: a list of named values in JSON, a
// plain object once a map was read from XML.
function namedValues(given: unknown): Record<string, unknown> | undefined {
	if (Array.isArray(given)) {
		const values: Record<string, unknown> = {};
		for (const entry of given) {
			const name = asText(read(asObject(entry), "name"));
			if (name !== undefined) {
				values[name] = read(asObject(entry), "value");
			}
		}
		return Object.keys(values).length === 0 ? undefined : values;
	}
	const values = asObject(given) as Record<string, unknown> | undefined;
	return values === undefined || Object.keys(values).length === 0
		? undefined
		: values;
}

// a layer of the map's own data, by name, group layers included
function savedLayer(layers: unknown, name: string): object | undefined {
	if (!Array.isArray(layers)) {
		return undefined;
	}
	for (const entry of layers) {
		const layer = asObject(entry);
		if (read(layer, "name") === name && read(layer, "type") !== "group") {
			return layer;
		}
		const inside = savedLayer(read(layer, "layers"), name);
		if (inside !== undefined) {
			return inside;
		}
	}
	return undefined;
}

/**
 * What the map's author set on a layer, in Tiled's Custom Properties.
 * @param layer - a tile or image layer of the loaded map
 * @returns the values by name, or `undefined` when it has none
 */
export function layerProperties(
	layer: Renderable,
): Record<string, unknown> | undefined {
	const map = currentLevelOf("tiled");
	const name = asText(layer.name);
	if (map === undefined || name === undefined) {
		return undefined;
	}
	const saved = savedLayer(read(asObject(read(map, "data")), "layers"), name);
	return namedValues(read(saved, "properties"));
}

/** an object of a map, and the object layer it is in */
interface PlacedObject {
	object: object;
	layer: string | undefined;
}

/**
 * The objects of each map by their id, read once each time the map is
 * loaded: a map keeps its place in the level director, and reads its objects
 * again, each time its level is.
 */
const indexes = new WeakMap<
	object,
	{ first: unknown; count: number; byId: Map<unknown, PlacedObject> }
>();

function collect(
	groups: unknown,
	index: Map<unknown, PlacedObject>,
	layer?: string,
): void {
	if (!Array.isArray(groups)) {
		return;
	}
	for (const entry of groups) {
		const item = asObject(entry);
		if (item === undefined) {
			continue;
		}
		const inside = read(item, "objects");
		if (Array.isArray(inside)) {
			// an object layer, or a group of layers
			collect(inside, index, asText(read(item, "name")) ?? layer);
		} else if (read(item, "id") !== undefined && layer !== undefined) {
			index.set(read(item, "id"), { object: item, layer });
		}
	}
}

// the object of the loaded map a renderable was built from, by its id
function placedObject(target: Renderable): PlacedObject | undefined {
	const map = currentLevelOf("tiled");
	const id = read(target, "id");
	if (map === undefined || typeof id !== "number") {
		return undefined;
	}
	const groups = read(map, "objectGroups");
	const first: unknown = Array.isArray(groups) ? groups[0] : undefined;
	const count = Array.isArray(groups) ? groups.length : 0;
	let index = indexes.get(map);
	if (index === undefined || index.first !== first || index.count !== count) {
		index = { first, count, byId: new Map() };
		collect(groups, index.byId);
		indexes.set(map, index);
	}
	return index.byId.get(id);
}

/**
 * Whether a renderable was built from an object of the loaded Tiled map.
 * @param target - the renderable
 */
export function isTiledObject(target: Renderable): boolean {
	return placedObject(target) !== undefined;
}

// the tileset an object was placed from
function tilesetOf(object: object): object | undefined {
	return asObject(read(asObject(read(object, "tile")), "tileset"));
}

// the class of the tile an object was placed from: what an object with no
// class of its own is built by
function tileClassOf(object: object): string | undefined {
	const tileset = tilesetOf(object);
	const id = read(asObject(read(object, "tile")), "tileId");
	return tileset === undefined
		? undefined
		: asText(call(tileset, "getTileClass", id));
}

// the class an object was given in Tiled
function ownClassOf(object: object): string | undefined {
	return asText(read(object, "class")) ?? asText(read(object, "type"));
}

/**
 * The class a renderable has in the Tiled map it was built from: its
 * object's, or that of the tile the object was placed from.
 * @param target - the renderable
 * @returns the class, or `undefined` when neither has one
 */
export function classInMap(target: Renderable): string | undefined {
	const object = placedObject(target)?.object;
	return object === undefined
		? undefined
		: (ownClassOf(object) ?? tileClassOf(object));
}

// what the object is in Tiled: a rectangle, a tile, a text...
function shapeOf(object: object): string | undefined {
	if (asNumber(read(object, "gid")) !== undefined) {
		return "tile";
	}
	if (asObject(read(object, "text")) !== undefined) {
		return "text";
	}
	const kinds: [string, string][] = [
		["isPoint", "point"],
		["isEllipse", "ellipse"],
		["isCapsule", "capsule"],
		["isPolygon", "polygon"],
		["isPolyLine", "polyline"],
	];
	for (const [flag, kind] of kinds) {
		if (read(object, flag) === true) {
			return kind;
		}
	}
	return "rectangle";
}

function objectRows(placed: PlacedObject): InspectorProperty[] {
	const object = placed.object;
	const rotation = asNumber(read(object, "rotation"));
	const width = asNumber(read(object, "width"));
	const height = asNumber(read(object, "height"));
	return [
		fixed("Object id", read(object, "id")),
		fixed("Name in the map", asText(read(object, "name"))),
		fixed("Class in the map", ownClassOf(object)),
		fixed("Object layer", placed.layer),
		fixed("Shape", shapeOf(object)),
		fixed("Placed at", { x: read(object, "x"), y: read(object, "y") }),
		fixed(
			"Size in the map",
			// a polygon has points, and no box
			width === undefined ||
				height === undefined ||
				(width === 0 && height === 0)
				? undefined
				: { x: width, y: height },
		),
		fixed(
			"Rotation in the map",
			rotation === undefined || rotation === 0
				? undefined
				: formatDegrees(rotation),
		),
		fixed("Placed tile", asNumber(read(object, "gid"))),
		fixed("Class of its tile", tileClassOf(object)),
		fixed("Tileset", asText(read(tilesetOf(object), "name"))),
		// its own properties, with those of the tile it was placed from
		...customRows(call(object, "resolvedProperties")),
	];
}

/**
 * The section saying what a renderable was in the Tiled map it was built
 * from: the object's layer, class, shape, and the custom properties its
 * author gave it.
 * @returns the section
 */
export function tiledObjectGroup(): InspectorGroup {
	return {
		title: "Tiled object",
		properties: (target) => {
			const placed = placedObject(target);
			return placed === undefined ? [] : objectRows(placed);
		},
	};
}

// how many objects the map's object layers hold, group layers included
function countObjects(groups: unknown): number {
	if (!Array.isArray(groups)) {
		return 0;
	}
	let count = 0;
	for (const entry of groups) {
		const inside = read(asObject(entry), "objects");
		count += Array.isArray(inside) ? countObjects(inside) : 1;
	}
	return count;
}

// "Tiled 1.11.2", or "Sprite Fusion" for a map that tool exported
function editorOf(map: object): string {
	const data = asObject(read(map, "data"));
	if (
		typeof read(data, "tileSize") === "number" &&
		read(data, "tilewidth") === undefined
	) {
		return "Sprite Fusion";
	}
	const version = asText(read(map, "tiledversion"));
	return version === undefined || version === "undefined"
		? "Tiled"
		: `Tiled ${version}`;
}

/**
 * What the loaded Tiled map is: its size, how it is laid out, what it holds.
 * @param map - the map, as the level director keeps it
 * @returns the rows of the Level section
 */
export function tiledLevelRows(map: object): InspectorProperty[] {
	const cols = asNumber(read(map, "cols"));
	const rows = asNumber(read(map, "rows"));
	const tilewidth = asNumber(read(map, "tilewidth"));
	const tileheight = asNumber(read(map, "tileheight"));
	const layers = read(map, "layers");
	const groups = read(map, "objectGroups");
	const tilesets = read(asObject(read(map, "tilesets")), "tilesets");
	return [
		fixed("Level", read(map, "name")),
		fixed("Made with", editorOf(map)),
		fixed("Map size", formatSize(cols, rows, "tiles")),
		fixed(
			"In pixels",
			cols === undefined ||
				rows === undefined ||
				tilewidth === undefined ||
				tileheight === undefined ||
				read(map, "orientation") !== "orthogonal"
				? undefined
				: formatSize(cols * tilewidth, rows * tileheight),
		),
		fixed("Map tile size", formatSize(tilewidth, tileheight)),
		fixed("Map orientation", read(map, "orientation")),
		fixed("Map render order", read(map, "renderorder")),
		fixed("Infinite", Boolean(read(map, "infinite"))),
		fixed("Map class", asText(read(map, "class"))),
		fixed("Background", asText(read(map, "backgroundcolor"))),
		fixed("Layers", Array.isArray(layers) ? layers.length : undefined),
		fixed(
			"Objects",
			Array.isArray(groups)
				? `${String(countObjects(groups))} in ${String(groups.length)} object layers`
				: undefined,
		),
		fixed("Map tilesets", namesOf(tilesets)),
		...customRows(namedValues(read(asObject(read(map, "data")), "properties"))),
	];
}
