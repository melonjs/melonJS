import { LDtkObject, type Renderable } from "melonjs";
import { customRows, fixed } from "../properties/rows.ts";
import type { InspectorGroup, InspectorProperty } from "../types.ts";
import { formatSize } from "../util/format.ts";
import { asNumber, asObject, asText, call, read } from "../util/read.ts";
import { currentLevelOf } from "./currentLevel.ts";

/**
 * What an LDtk project says of the things it placed. An entity built by a
 * game's own class keeps only its name and its iid: its fields, its tags and
 * its layer are read back from the project, by that iid.
 */

/** an entity as the Entity section reads it, wherever it was found */
interface EntityFacts {
	identifier: unknown;
	iid: unknown;
	layer: unknown;
	level: unknown;
	tags: unknown;
	pivot: unknown;
	color: unknown;
	size: unknown;
	fields: unknown;
}

// the values of an entity's fields by name, from the project's own data
function fieldValues(instances: unknown): Record<string, unknown> {
	const values: Record<string, unknown> = {};
	if (Array.isArray(instances)) {
		for (const entry of instances) {
			const name = asText(read(asObject(entry), "__identifier"));
			if (name !== undefined) {
				values[name] = read(asObject(entry), "__value");
			}
		}
	}
	return values;
}

// an entity a game's own class built, found in the project by its iid
function foundEntity(target: Renderable): EntityFacts | undefined {
	const map = currentLevelOf("ldtk");
	const iid = read(target, "id");
	if (map === undefined || typeof iid !== "string") {
		return undefined;
	}
	const found = find(iid);
	const instance = asObject(read(found, "instance"));
	if (instance === undefined) {
		return undefined;
	}
	const pivot = read(instance, "__pivot");
	return {
		identifier: read(instance, "__identifier"),
		iid,
		layer: read(found, "layer"),
		level: read(asObject(read(found, "level")), "identifier"),
		tags: read(instance, "__tags"),
		pivot: Array.isArray(pivot)
			? { x: pivot[0] as unknown, y: pivot[1] as unknown }
			: undefined,
		color: read(instance, "__smartColor"),
		size: { x: read(instance, "width"), y: read(instance, "height") },
		fields: fieldValues(read(instance, "fieldInstances")),
	};
}

// an entity no class was registered for: the engine's own object keeps it all
function keptEntity(target: LDtkObject): EntityFacts {
	const source = asObject(read(target, "source"));
	return {
		identifier: read(source, "name") ?? target.name,
		iid: target.iid,
		layer: read(source, "layer"),
		level: read(source, "level"),
		tags: target.tags,
		pivot: target.pivot,
		color: read(source, "color"),
		size: { x: read(source, "width"), y: read(source, "height") },
		fields: target.fields,
	};
}

/**
 * Whether a renderable was built from an entity of the loaded LDtk level.
 * @param target - the renderable
 */
export function isLdtkEntity(target: Renderable): boolean {
	if (target instanceof LDtkObject) {
		return true;
	}
	const iid = read(target, "id");
	return (
		typeof iid === "string" &&
		currentLevelOf("ldtk") !== undefined &&
		asObject(read(find(iid), "instance")) !== undefined
	);
}

// the project's own lookup of an entity, by its iid or a reference to it
function find(reference: unknown): object | undefined {
	const project = asObject(read(currentLevelOf("ldtk"), "project"));
	return asObject(call(project, "findObject", reference));
}

// What a record of a field is, where LDtk has a name for it: a reference to
// another entity, a point of the grid.
function describeField(value: object): string | undefined {
	if (typeof read(value, "entityIid") === "string") {
		const found = find(value);
		const name = read(asObject(read(found, "instance")), "__identifier");
		return typeof name === "string"
			? `→ ${name} in ${String(read(found, "layer"))}`
			: `→ ${String(read(value, "entityIid"))}`;
	}
	const cx = asNumber(read(value, "cx"));
	const cy = asNumber(read(value, "cy"));
	return cx === undefined || cy === undefined
		? undefined
		: `(${String(cx)}, ${String(cy)})`;
}

function entityRows(entity: EntityFacts): InspectorProperty[] {
	const tags = Array.isArray(entity.tags) ? entity.tags : [];
	return [
		fixed("Entity", entity.identifier),
		fixed("Iid", entity.iid),
		fixed("In layer", entity.layer),
		fixed("In level", entity.level),
		fixed("Tags", tags.length === 0 ? undefined : tags.join(", ")),
		fixed("Pivot", entity.pivot),
		fixed("Size in the editor", entity.size),
		fixed("Editor color", entity.color),
		...customRows(entity.fields, describeField),
	];
}

// a wall the engine built from an IntGrid layer
function wallRows(target: Renderable): InspectorProperty[] {
	const value = asNumber(read(target, "intGridValue"));
	if (value === undefined) {
		return [];
	}
	return [
		fixed("IntGrid layer", target.name),
		fixed("IntGrid value", value),
		fixed("Value name", asText(read(target, "intGridName"))),
	];
}

/**
 * The sections for what an LDtk level placed: an entity with its fields, a
 * wall with the IntGrid value it stands for.
 * @returns the sections
 */
export function ldtkGroups(): InspectorGroup[] {
	return [
		{
			title: "LDtk entity",
			properties: (target) => {
				const entity =
					target instanceof LDtkObject
						? keptEntity(target)
						: foundEntity(target);
				return entity === undefined ? [] : entityRows(entity);
			},
		},
		{ title: "LDtk wall", properties: wallRows },
	];
}

// the names of a level's IntGrid layers
function intGridNames(info: object | undefined): string | undefined {
	const layers = read(asObject(read(info, "json")), "layerInstances");
	if (!Array.isArray(layers)) {
		return undefined;
	}
	const names = layers
		.filter((layer) => read(asObject(layer), "__type") === "IntGrid")
		.map((layer) => asText(read(asObject(layer), "__identifier")))
		.filter((name) => name !== undefined);
	return names.length === 0 ? undefined : names.join(", ");
}

// "Level_1 (east), Level_2 (south)"
function neighbours(info: object | undefined): string | undefined {
	const list = read(info, "neighbours");
	if (!Array.isArray(list) || list.length === 0) {
		return undefined;
	}
	const sides: Record<string, string> = {
		n: "north",
		s: "south",
		e: "east",
		w: "west",
		ne: "north-east",
		nw: "north-west",
		se: "south-east",
		sw: "south-west",
		"<": "below",
		">": "above",
		o: "overlapping",
	};
	return list
		.map((entry) => {
			const dir = asText(read(asObject(entry), "dir")) ?? "";
			return `${String(read(asObject(entry), "identifier"))} (${sides[dir] ?? dir})`;
		})
		.join(", ");
}

/**
 * What the loaded LDtk level, or world, is.
 * @param map - the level or the world, as the level director keeps it
 * @returns the rows of the Level section
 */
export function ldtkLevelRows(map: object): InspectorProperty[] {
	const info = asObject(read(map, "info"));
	const project = asObject(read(map, "project"));
	const json = asObject(read(project, "json"));
	const version = asText(read(json, "jsonVersion"));
	const inWorld = read(info, "levels");
	const isWorld = Array.isArray(inWorld);
	const loadedNames = call(map, "loadedLevels");
	const levels = read(project, "levels");
	return [
		fixed(isWorld ? "World" : "Level", read(info, "identifier")),
		fixed("Made with", version === undefined ? "LDtk" : `LDtk ${version}`),
		fixed("Project", read(project, "name")),
		fixed("In world", isWorld ? undefined : asText(read(info, "world"))),
		fixed("World layout", read(info, "layout") ?? read(json, "worldLayout")),
		fixed(
			"Levels loaded",
			Array.isArray(loadedNames)
				? `${String(loadedNames.length)} of ${isWorld ? String(inWorld.length) : "?"}: ${loadedNames.join(", ")}`
				: undefined,
		),
		fixed(
			"Levels in project",
			Array.isArray(levels) ? levels.length : undefined,
		),
		fixed(
			"Placed at",
			isWorld ? undefined : { x: read(info, "x"), y: read(info, "y") },
		),
		fixed("Depth", isWorld ? undefined : read(info, "depth")),
		fixed("Level size", formatSize(read(map, "width"), read(map, "height"))),
		fixed(
			"In cells",
			formatSize(
				read(map, "cols"),
				read(map, "rows"),
				`of ${String(read(map, "tilewidth"))}`,
			),
		),
		fixed("Background", asText(read(map, "backgroundcolor"))),
		fixed("Neighbours", isWorld ? undefined : neighbours(info)),
		fixed("IntGrid layers", isWorld ? undefined : intGridNames(info)),
		...customRows(isWorld ? undefined : read(map, "fields")),
	];
}
