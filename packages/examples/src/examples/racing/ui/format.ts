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
	const seconds = time / 1000;
	const minutes = Math.floor(seconds / 60);
	return `${minutes}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
};
