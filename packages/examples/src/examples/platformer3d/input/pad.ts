/**
 * melonJS — 3D Platformer: what a gamepad presses.
 *
 * A pad presses the key of an action, so the keys are bound first
 * (`actions.ts`). The left stick and the D-pad walk, the right stick turns
 * the camera, the face buttons jump. On a touch screen the stick and button
 * of `@melonjs/gamepad-plugin` are read as one more gamepad, so these are
 * the touch controls' bindings too.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { input } from "melonjs";

const { KEY } = input;
const { BUTTONS, AXES } = input.GAMEPAD;

/** a button or a stick direction of a pad */
type PadInput = { type: "buttons" | "axes"; code: number; threshold?: number };

/**
 * The key each button and stick direction presses. A stick answers past
 * 0.35 of its travel: the threshold is added to the deadzone, 0.1.
 */
export const PAD: [key: number, button: PadInput][] = [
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

/** a pad's slot is the order it was plugged in: every slot is bound */
export const PAD_SLOTS = [0, 1, 2, 3];
