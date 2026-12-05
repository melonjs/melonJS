/**
 * melonJS — 3D Platformer: the game's actions, and the keys that press them.
 *
 * One set of named actions, read by the hero and the camera. A gamepad and
 * the touch controls press the same actions, through the keys bound here
 * (`pad.ts`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { input } from "melonjs";

const { KEY } = input;

/**
 * Each action, the keys that press it, and whether one press is one action
 * (jump) or it holds for as long as the key does.
 */
export const ACTIONS: [action: string, keys: number[], lock: boolean][] = [
	["left", [KEY.LEFT, KEY.A], false],
	["right", [KEY.RIGHT, KEY.D], false],
	["up", [KEY.UP, KEY.W], false],
	["down", [KEY.DOWN, KEY.S], false],
	["jump", [KEY.SPACE, KEY.X], true],
	["turnLeft", [KEY.Q], false],
	["turnRight", [KEY.E], false],
];

/** the actions that play the hero: the first of them pressed starts the clock */
export const HERO_ACTIONS = ["left", "right", "up", "down", "jump"];
