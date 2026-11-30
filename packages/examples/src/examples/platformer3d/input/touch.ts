/**
 * melonJS — 3D Platformer: the controls drawn on a touch screen.
 *
 * The stick and the button of `@melonjs/gamepad-plugin`, which the engine
 * reads as one more gamepad: they press what a pad presses (`pad.ts`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { GamepadPlugin } from "@melonjs/gamepad-plugin";
import { plugin } from "melonjs";

/**
 * The stick and the jump button drawn over the game on a touch screen
 * (`enabled` defaults to `device.touch`), reported as the gamepad of slot 0.
 * Registered once, after `app.init()`: the plugin keeps them across stage
 * changes, and hides them while a real pad is in use.
 */
export const addTouchControls = () => {
	plugin.register(GamepadPlugin, "gamepad", {
		// the stick keeps the lower left corner, and leans the D-pad as it
		// goes: all eight directions
		sticks: [{ dpadThreshold: 0.3 }],
		// the jump button sits above the lower right corner, which is the
		// credit's
		buttons: [{ label: "A", position: { right: 86, bottom: 150 } }],
	});
};

/**
 * Whether the touch controls are on the screen.
 * @returns true on a touch screen, with no real pad in use
 */
export const touchControlsShown = () => {
	const gamepad = plugin.cache.gamepad as GamepadPlugin | undefined;
	return gamepad?.visible === true;
};
