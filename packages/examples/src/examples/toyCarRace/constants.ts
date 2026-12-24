/**
 * Toy Car Race: what more than one file needs.
 * melonJS is Y-down, in 3D too: up is a negative y, and the table is at y = 0.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Vector3d } from "melonjs";

/** pixels in one unit of the kit's models: a car is a little under one long */
export const UNIT = 64;
/** the middle of the table, and of the track on it */
export const TABLE_MIDDLE = new Vector3d(4 * UNIT, 0, 6 * UNIT);

/** how long and wide the table is */
export const TABLE_SIZE = 90 * UNIT;

/** the player's car first, then its rivals */
export const CARS = [
	"vehicle-racer",
	"vehicle-speedster",
	"vehicle-truck",
	"vehicle-monster-truck",
] as const;

export type CarModel = (typeof CARS)[number];

/** in front of the scene: with a `Camera3d`, the smaller depth is closer */
export const HUD_DEPTH = 1;
