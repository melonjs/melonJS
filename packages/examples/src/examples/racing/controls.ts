/**
 * The two racing games' controls. Keys press actions, and gamepads press keys.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { GamepadPlugin } from "@melonjs/gamepad-plugin";
import { device, input, plugin } from "melonjs";

const { KEY } = input;
const { BUTTONS, AXES } = input.GAMEPAD;

/** a gamepad's button, or one direction of its stick */
type PadInput = { type: "buttons" | "axes"; code: number; threshold?: number };

const ACTIONS: { action: string; keys: number[]; pad: PadInput[] }[] = [
	{
		action: "left",
		keys: [KEY.LEFT, KEY.A],
		pad: [
			{ type: "buttons", code: BUTTONS.LEFT },
			{ type: "axes", code: AXES.LX, threshold: -0.1 },
		],
	},
	{
		action: "right",
		keys: [KEY.RIGHT, KEY.D],
		pad: [
			{ type: "buttons", code: BUTTONS.RIGHT },
			{ type: "axes", code: AXES.LX, threshold: 0.1 },
		],
	},
	{
		action: "gas",
		keys: [KEY.UP, KEY.W],
		pad: [
			{ type: "buttons", code: BUTTONS.FACE_1 },
			{ type: "buttons", code: BUTTONS.R2 },
		],
	},
	{
		action: "brake",
		keys: [KEY.DOWN, KEY.S],
		pad: [
			{ type: "buttons", code: BUTTONS.FACE_2 },
			{ type: "buttons", code: BUTTONS.L2 },
			// on a touch screen, pull the stick straight down: a thumb that steers
			// leans it a little that way too
			{ type: "axes", code: AXES.LY, threshold: 0.8 },
		],
	},
	{
		action: "start",
		keys: [KEY.ENTER, KEY.SPACE],
		pad: [{ type: "buttons", code: BUTTONS.START }],
	},
];

export const bindControls = () => {
	for (const { action, keys, pad } of ACTIONS) {
		for (const key of keys) {
			input.bindKey(key, action);
		}
		for (const button of pad) {
			// any gamepad, the touch controls included
			input.bindGamepad("any", button, keys[0]);
		}
	}
	// a stick under the left thumb, and the right half of the screen for the gas
	plugin.register(GamepadPlugin, "gamepad", {
		sticks: [{ floating: true, hideAtRest: true }],
		buttons: [{ floating: true, hideAtRest: true, label: "GAS" }],
		enabled: false,
	});
};

/**
 * The touch controls, on a touch screen: for the race only, as they would take
 * the taps meant for a button.
 */
export const showTouchControls = (on: boolean) => {
	(plugin.cache.gamepad as GamepadPlugin).enabled = on && device.touch;
};
