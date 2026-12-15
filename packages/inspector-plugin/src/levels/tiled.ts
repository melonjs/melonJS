import type { Renderable } from "melonjs";
import {
	asNumber,
	asObject,
	asText,
	customRows,
	fixed,
	read,
} from "../reading.ts";
import type { InspectorGroup, InspectorProperty } from "../types.ts";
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

/** the objects of each map by their id, read once a map */
const indexes = new WeakMap<object, Map<unknown, PlacedObject>>();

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
	let index = indexes.get(map);
	if (index === undefined) {
		index = new Map();
		collect(read(map, "objectGroups"), index);
		indexes.set(map, index);
	}
	return index.get(id);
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

// an object's own properties, with those of the tile it was placed from
function objectProperties(object: object): unknown {
	const resolved = read(object, "resolvedProperties");
	if (typeof resolved !== "function") {
		return undefined;
	}
	try {
		return (resolved as () => unknown).call(object);
	} catch {
		return undefined;
	}
}

function objectRows(placed: PlacedObject): InspectorProperty[] {
	const object = placed.object;
	const rotation = asNumber(read(object, "rotation"));
	const width = asNumber(read(object, "width"));
	const height = asNumber(read(object, "height"));
	return [
		fixed("Object id", read(object, "id")),
		fixed("Name in the map", asText(read(object, "name"))),
		fixed(
			"Class in the map",
			asText(read(object, "class")) ?? asText(read(object, "type")),
		),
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
				: `${String(Math.round(((rotation * 180) / Math.PI) * 100) / 100)}°`,
		),
		fixed("Placed tile", asNumber(read(object, "gid"))),
		...customRows(objectProperties(object)),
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
	const names = Array.isArray(tilesets)
		? tilesets
				.map((set) => asText(read(asObject(set), "name")))
				.filter((name) => name !== undefined)
		: [];
	return [
		fixed("Level", read(map, "name")),
		fixed("Made with", editorOf(map)),
		fixed(
			"Map size",
			cols === undefined || rows === undefined
				? undefined
				: `${String(cols)} × ${String(rows)} tiles`,
		),
		fixed(
			"In pixels",
			cols === undefined ||
				rows === undefined ||
				tilewidth === undefined ||
				tileheight === undefined ||
				read(map, "orientation") !== "orthogonal"
				? undefined
				: `${String(cols * tilewidth)} × ${String(rows * tileheight)}`,
		),
		fixed(
			"Map tile size",
			tilewidth === undefined || tileheight === undefined
				? undefined
				: `${String(tilewidth)} × ${String(tileheight)}`,
		),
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
		fixed("Map tilesets", names.length === 0 ? undefined : names.join(", ")),
		...customRows(namedValues(read(asObject(read(map, "data")), "properties"))),
	];
}
