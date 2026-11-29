/**
 * melonJS — 3D Platformer: the controls.
 *
 * One set of named actions, read by the hero and the camera, and three ways
 * to press them: the keyboard, a gamepad, and on a touch screen the stick
 * and button of `@melonjs/gamepad-plugin`, which the engine reads as one
 * more gamepad. So the gamepad bindings below are the touch controls too.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { GamepadPlugin } from "@melonjs/gamepad-plugin";
import { input, plugin } from "melonjs";

const { KEY } = input;
const { BUTTONS, AXES } = input.GAMEPAD;

// each action, the keys that press it, and whether one press is one action
// (jump) or it holds for as long as the key does
const ACTIONS: [action: string, keys: number[], lock: boolean][] = [
	["left", [KEY.LEFT, KEY.A], false],
	["right", [KEY.RIGHT, KEY.D], false],
	["up", [KEY.UP, KEY.W], false],
	["down", [KEY.DOWN, KEY.S], false],
	["jump", [KEY.SPACE, KEY.X], true],
	["turnLeft", [KEY.Q], false],
	["turnRight", [KEY.E], false],
];

// A pad presses the key of an action, so it has to be bound first. The left
// stick and the D-pad walk, the right stick turns the camera, the face
// buttons jump. A stick answers past 0.35 of its travel: the threshold is
// added to the deadzone, 0.1.
const PAD: [
	key: number,
	button: { type: "buttons" | "axes"; code: number; threshold?: number },
][] = [
	[KEY.LEFT, { type: "buttons", code: BUTTONS.LEFT }],
	[KEY.RIGHT, { type: "buttons", code: BUTTONS.RIGHT }],
	[KEY.UP, { type: "buttons", code: BUTTONS.UP }],
	[KEY.DOWN, { type: "buttons", code: BUTTONS.DOWN }],
	[KEY.LEFT, { type: "axes", code: AXES.LX, threshold: -0.25 }],
	[KEY.RIGHT, { type: "axes", code: AXES.LX, threshold: 0.25 }],
	[KEY.UP, { type: "axes", code: AXES.LY, threshold: -0.25 }],
	[KEY.DOWN, { type: "axes", code: AXES.LY, threshold: 0.25 }],
	[KEY.Q, { type: "axes", code: AXES.RX, threshold: -0.25 }],
	[KEY.E, { type: "axes", code: AXES.RX, threshold: 0.25 }],
	[KEY.Q, { type: "buttons", code: BUTTONS.L1 }],
	[KEY.E, { type: "buttons", code: BUTTONS.R1 }],
	[KEY.SPACE, { type: "buttons", code: BUTTONS.FACE_1 }],
	[KEY.SPACE, { type: "buttons", code: BUTTONS.FACE_2 }],
];

// a pad's slot is the order it was plugged in: bind every slot
const SLOTS = [0, 1, 2, 3];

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

/** Bind the keyboard and the gamepads to the game's actions. */
export const bindControls = () => {
	for (const [action, keys, lock] of ACTIONS) {
		for (const key of keys) {
			input.bindKey(key, action, lock);
		}
	}
	for (const slot of SLOTS) {
		for (const [key, button] of PAD) {
			input.bindGamepad(slot, button, key);
		}
	}
};

/** Give the keys and the gamepads back. */
export const unbindControls = () => {
	for (const slot of SLOTS) {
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
