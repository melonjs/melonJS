/**
 * Toy Car Race: how the rivals drive these cars.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { makeRival } from "../racing/drivers/rival";
import { UNIT } from "./constants";

const SETTINGS = {
	cornering: 15 * UNIT,
	braking: 9 * UNIT,
	steering: 2.5,
	dodge: 0.3 * UNIT,
};

/**
 * @param lane - how far to the right of the middle it keeps, in units
 * @param pace - how fast it dares to go: 1 takes the bends at their limit
 */
export const rival = (lane: number, pace: number) => {
	return makeRival(SETTINGS, lane * UNIT, pace);
};
