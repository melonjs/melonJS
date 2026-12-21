import { plugin } from "melonjs";
import { InspectorPlugin } from "../src/index.ts";

/**
 * Add the inspector to a game that is already running: what a game does in
 * one line, `plugin.register(InspectorPlugin, "inspector")`, plus a button
 * for a screen without a keyboard.
 *
 * The games on these pages are the examples of `packages/examples`, as they
 * are: nothing of them is copied here. One that registers the inspector
 * itself, as the 3D platformer does, keeps its own.
 */
export function attachInspector(): void {
	if (plugin.cache.inspector === undefined) {
		plugin.register(InspectorPlugin, "inspector");
	}
	const inspector = plugin.cache.inspector as InstanceType<
		typeof InspectorPlugin
	>;
	const button = document.getElementById("open");
	if (button !== null) {
		button.addEventListener("click", () => {
			inspector.toggle();
			button.blur();
		});
		// the button is under the Scene dock while the inspector is open
		setInterval(() => {
			button.hidden = inspector.isOpen;
		}, 200);
	}
	// at hand in the console
	Object.assign(globalThis, { inspector });
}
