import { plugin } from "melonjs";
import { InspectorPlugin } from "../src/index.ts";

/**
 * Add the inspector to a game that is already running: what a game does in
 * one line, `plugin.register(InspectorPlugin, "inspector")`. Its own button,
 * in the game's corner, opens it on a screen without a keyboard.
 *
 * The games on these pages are the examples of `packages/examples`, as they
 * are: nothing of them is copied here. One that registers the inspector
 * itself, as the 3D platformer does, keeps its own.
 */
export function attachInspector(): void {
	if (plugin.cache.inspector === undefined) {
		plugin.register(InspectorPlugin, "inspector");
	}
	// at hand in the console
	Object.assign(globalThis, { inspector: plugin.cache.inspector });
}
