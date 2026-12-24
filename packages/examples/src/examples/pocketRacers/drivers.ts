/**
 * Pocket Racers: how the rivals drive these cars.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { makeRival } from "../racing/drivers/rival";

const SETTINGS = { cornering: 1350, braking: 700, steering: 3, dodge: 60 };

/**
 * @param lane - how far to the right of the middle it keeps
 * @param pace - how fast it dares to go: 1 takes the bends at their limit
 */
export const rival = (lane: number, pace: number) => {
	return makeRival(SETTINGS, lane, pace);
};
