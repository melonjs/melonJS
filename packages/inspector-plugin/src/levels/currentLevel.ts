import { level } from "melonjs";
import { asObject, asText, read } from "../util/read.ts";

/** the editors and formats a level comes from */
export type LevelFormat = "tiled" | "ldtk" | "gltf";

/**
 * The level the game has loaded, as the level director keeps it: a Tiled map,
 * an LDtk level or world, a glTF scene.
 * @returns it, or `undefined` when no level is loaded
 */
export function currentLevel(): object | undefined {
	try {
		return asObject(level.getCurrentLevel());
	} catch {
		// no level was ever loaded
		return undefined;
	}
}

/**
 * @param map - a level, as {@link currentLevel} gives it
 * @returns where it comes from, or `undefined` for a format not known here
 */
export function formatOf(map: object | undefined): LevelFormat | undefined {
	switch (asText(read(map, "format"))) {
		case "tmx":
			return "tiled";
		case "ldtk":
			return "ldtk";
		case "gltf":
		case "glb":
			return "gltf";
		default:
			return undefined;
	}
}

/**
 * @param format - the format looked for
 * @returns the loaded level when it is of that format
 */
export function currentLevelOf(format: LevelFormat): object | undefined {
	const map = currentLevel();
	return formatOf(map) === format ? map : undefined;
}
