import { Container, type Renderable } from "melonjs";
import { parentOf } from "../scene/nodeKind.ts";
import type { InspectorGroup, InspectorProperty } from "../types.ts";
import { currentLevel, formatOf } from "./currentLevel.ts";
import { gltfLevelRows } from "./gltf.ts";
import { isLdtkEntity, ldtkLevelRows } from "./ldtk.ts";
import { isTiledObject, tiledLevelRows } from "./tiled.ts";
import { isLevelLayer } from "./tileLayers.ts";

// what the loaded level is, by the editor it was made with
function levelRows(): InspectorProperty[] {
	const map = currentLevel();
	if (map === undefined) {
		return [];
	}
	switch (formatOf(map)) {
		case "tiled":
			return tiledLevelRows(map);
		case "ldtk":
			return ldtkLevelRows(map);
		case "gltf":
			return gltfLevelRows(map);
		default:
			return [];
	}
}

// the world itself, which nothing holds: a camera is in no container
// either, and is no level
function isRoot(target: Renderable): boolean {
	return target instanceof Container && parentOf(target) === undefined;
}

/**
 * The section saying what level is loaded: shown on the world, and on the
 * layers of the level.
 * @returns the section
 */
export function levelGroup(): InspectorGroup {
	return {
		title: "Level",
		properties: (target) =>
			isRoot(target) || isLevelLayer(target) ? levelRows() : [],
	};
}

/**
 * What in the loaded level placed a renderable, when the level did: an
 * object of a Tiled map, an entity of an LDtk level.
 * @param target - the renderable
 * @returns what it is in the level's editor, or `undefined` for what the
 * game's own code added
 */
export function placedBy(target: Renderable): string | undefined {
	if (isTiledObject(target)) {
		return "a Tiled object";
	}
	return isLdtkEntity(target) ? "an LDtk entity" : undefined;
}
