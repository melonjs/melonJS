/**
 * melonJS — 3D Platformer: binding the controls, and giving them back.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { input } from "melonjs";
import { ACTIONS } from "./actions";
import { PAD, PAD_SLOTS } from "./pad";

/** Bind the keyboard and the gamepads to the game's actions. */
export const bindControls = () => {
	for (const [action, keys, lock] of ACTIONS) {
		for (const key of keys) {
			input.bindKey(key, action, lock);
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
