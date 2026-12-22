/**
 * Pet Parade: the controls. Keys press actions, and gamepads press keys.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { GamepadPlugin } from "@melonjs/gamepad-plugin";
import { input, plugin } from "melonjs";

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
		action: "forward",
		keys: [KEY.UP, KEY.W],
		pad: [
			{ type: "buttons", code: BUTTONS.UP },
			{ type: "axes", code: AXES.LY, threshold: -0.1 },
		],
	},
	{
		action: "back",
		keys: [KEY.DOWN, KEY.S],
		pad: [
			{ type: "buttons", code: BUTTONS.DOWN },
			{ type: "axes", code: AXES.LY, threshold: 0.1 },
		],
	},
	{
		action: "run",
		keys: [KEY.SHIFT],
		pad: [{ type: "buttons", code: BUTTONS.FACE_1 }],
	},
	{
		action: "restart",
		keys: [KEY.ENTER, KEY.R],
		pad: [{ type: "buttons", code: BUTTONS.FACE_2 }],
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
	// on a touch screen only: a stick under the left thumb, and the right half
	// of the screen to run
	plugin.register(GamepadPlugin, "gamepad", {
		sticks: [{ floating: true, hideAtRest: true }],
		buttons: [{ floating: true, hideAtRest: true, label: "RUN" }],
	});
};
