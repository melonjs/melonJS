/**
 * Raptor Rush: the controls, which are one action. A click and any gamepad
 * press the same key, and so does the button shown on a touch screen.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { GamepadPlugin } from "@melonjs/gamepad-plugin";
import { device, input, plugin } from "melonjs";

const { KEY } = input;

export const bindControls = () => {
	for (const key of [KEY.SPACE, KEY.UP, KEY.W]) {
		input.bindKey(key, "jump");
	}
	input.bindGamepad(
		"any",
		{ type: "buttons", code: input.GAMEPAD.BUTTONS.FACE_1 },
		KEY.SPACE,
	);
	if (device.touch) {
		// it rests under the right thumb, and answers wherever a finger lands
		plugin.register(GamepadPlugin, "gamepad", {
			sticks: 0,
			buttons: [{ label: "JUMP", floating: true, area: "screen" }],
		});
	} else {
		input.bindPointer(KEY.SPACE);
	}
};
