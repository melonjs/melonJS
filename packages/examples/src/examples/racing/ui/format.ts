/**
 * How the two racing games write a place and a time.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
const PLACES = ["1st", "2nd", "3rd", "4th"];

/** A place in the race, from 1, as "1st". */
export const placeName = (place: number) => {
	return PLACES[place - 1];
};

/** A time in milliseconds, as "1:02.3". */
export const clockTime = (time: number) => {
	// rounded first: 59.96 seconds are 1:00.0, not 0:60.0
	const tenths = Math.round(time / 100);
	const seconds = ((tenths % 600) / 10).toFixed(1).padStart(4, "0");
	return `${Math.floor(tenths / 600)}:${seconds}`;
};
