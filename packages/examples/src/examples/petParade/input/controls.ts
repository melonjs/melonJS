/**
 * melonJS — Pet Parade: the controls.
 *
 * The game only ever reads named actions ("left", "run"...). The keyboard,
 * any gamepad and the touch controls all press them: a pad presses the keys
 * bound to an action, and on a touch screen the stick and the button of
 * `@melonjs/gamepad-plugin` are read as one more gamepad.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { GamepadPlugin } from "@melonjs/gamepad-plugin";
import { input, plugin } from "melonjs";

const { KEY } = input;
const { BUTTONS, AXES } = input.GAMEPAD;

/** each action, and the keys that press it */
const ACTIONS: [action: string, keys: number[]][] = [
	["left", [KEY.LEFT, KEY.A]],
	["right", [KEY.RIGHT, KEY.D]],
	["forward", [KEY.UP, KEY.W]],
	["back", [KEY.DOWN, KEY.S]],
	["run", [KEY.SHIFT]],
	["restart", [KEY.R, KEY.ENTER]],
];

/** a button or a stick direction of a pad */
type PadInput = { type: "buttons" | "axes"; code: number; threshold?: number };

/** the key each pad button and stick direction presses */
const PAD: [key: number, button: PadInput][] = [
	[KEY.LEFT, { type: "buttons", code: BUTTONS.LEFT }],
	[KEY.RIGHT, { type: "buttons", code: BUTTONS.RIGHT }],
	[KEY.UP, { type: "buttons", code: BUTTONS.UP }],
	[KEY.DOWN, { type: "buttons", code: BUTTONS.DOWN }],
	[KEY.LEFT, { type: "axes", code: AXES.LX, threshold: -0.25 }],
	[KEY.RIGHT, { type: "axes", code: AXES.LX, threshold: 0.25 }],
	[KEY.UP, { type: "axes", code: AXES.LY, threshold: -0.25 }],
	[KEY.DOWN, { type: "axes", code: AXES.LY, threshold: 0.25 }],
	[KEY.SHIFT, { type: "buttons", code: BUTTONS.FACE_1 }],
	[KEY.ENTER, { type: "buttons", code: BUTTONS.FACE_2 }],
];

/** a pad's slot is the order it was plugged in: every slot is bound */
const PAD_SLOTS = [0, 1, 2, 3];

/** Bind the keyboard and the gamepads to the game's actions. */
export const bindControls = () => {
	for (const [action, keys] of ACTIONS) {
		for (const key of keys) {
			input.bindKey(key, action);
		}
	}
	for (const slot of PAD_SLOTS) {
		for (const [key, button] of PAD) {
			input.bindGamepad(slot, button, key);
		}
	}
};

/** Give the keys and the gamepads back. */
export const unbindControls = () => {
	for (const slot of PAD_SLOTS) {
		for (const [, button] of PAD) {
			input.unbindGamepad(slot, button.code, button.type);
		}
	}
	for (const [, keys] of ACTIONS) {
		for (const key of keys) {
			input.unbindKey(key);
		}
	}
};

/**
 * How far a pair of opposite actions is pushed.
 * @param negative - the action that pushes it back
 * @param positive - the action that pushes it on
 * @returns -1, 0 (neither, or both), or 1
 */
export const axis = (negative: string, positive: string) => {
	return (
		(input.isKeyPressed(positive) ? 1 : 0) -
		(input.isKeyPressed(negative) ? 1 : 0)
	);
};

/**
 * The stick and the run button drawn over the game on a touch screen, read
 * as the gamepad of slot 0. Both float, the two-thumb layout: the stick comes
 * under the left thumb wherever it lands on the left half of the screen, and
 * a press anywhere on the right half is the button. Registered once: the
 * plugin keeps them when the game is played again.
 */
export const addTouchControls = () => {
	if (plugin.cache.gamepad) {
		return;
	}
	plugin.register(GamepadPlugin, "gamepad", {
		// the stick leans the D-pad as it goes: all eight directions
		sticks: [{ floating: true, hideAtRest: true, dpadThreshold: 0.3 }],
		buttons: [{ floating: true, hideAtRest: true, label: "RUN" }],
	});
};

/**
 * Whether the game is played with the touch controls.
 * @returns true on a touch screen, with no real pad in use
 */
export const touchControlsShown = () => {
	const gamepad = plugin.cache.gamepad as GamepadPlugin | undefined;
	return gamepad?.visible === true;
};
