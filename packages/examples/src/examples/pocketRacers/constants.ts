/**
 * Pocket Racers: what more than one file needs.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */

/** a tile of the circuit, in pixels: the road is two wide */
export const TILE = 128;
/** from the middle of the road to its kerbs */
export const HALF_ROAD = TILE - 16;

/** The player's car first, then its rivals: a pickup is heavier. */
export const CARS = [
	{ region: "car_red_small_1.png", weight: 1 },
	{ region: "car_blue_small_5.png", weight: 0.9 },
	{ region: "car_green_small_3.png", weight: 1.1 },
	{ region: "car_yellow_small_4.png", weight: 1.7 },
];

/**
 * What is drawn over what. The map's layers are 0 to 5, in their order in
 * Tiled: the ground, the road, its middle line, the paint on it, the scenery,
 * and what cars drive under. In one layer, what is lower on the screen is in
 * front.
 */
export const DEPTH = { marks: 3.5, cars: 4, smoke: 4.6, hud: 1000 };
