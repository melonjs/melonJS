/**
 * melonJS — 3D Platformer: a time, written out.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */

/**
 * A time, as minutes and seconds.
 * @param ms - the time, in milliseconds
 * @returns for example "1:07.4"
 */
export const formatTime = (ms: number) => {
	const tenths = Math.floor(ms / 100);
	const minutes = Math.floor(tenths / 600);
	const seconds = Math.floor(tenths / 10) % 60;
	return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths % 10}`;
};
