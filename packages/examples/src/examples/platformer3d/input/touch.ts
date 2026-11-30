/**
 * melonJS — 3D Platformer: the controls drawn on a touch screen.
 *
 * The floating stick and button of `@melonjs/gamepad-plugin`, which the
 * engine reads as one more gamepad: they press what a pad presses
 * (`pad.ts`).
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
 *
 * Both are floating, the two-thumb layout: the stick comes under the left
 * thumb wherever it lands on the left half of the screen, a press anywhere
 * on the right half is the jump button, and each goes back to its corner
 * when let go. They stay drawn at rest, to show a new player what there is
 * to press (`hideAtRest` would show them only while held).
 */
export const addTouchControls = () => {
	plugin.register(GamepadPlugin, "gamepad", {
		// the stick rests in the lower left corner, and leans the D-pad as
		// it goes: all eight directions
		sticks: [{ floating: true, dpadThreshold: 0.3 }],
		// the jump button rests above the lower right corner, which is the
		// credit's
		buttons: [
			{ floating: true, label: "A", position: { right: 86, bottom: 150 } },
		],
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
