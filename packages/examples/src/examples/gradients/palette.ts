/**
 * Gradients: the colors of each moment of the day.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */

export type Mood = "night" | "dawn" | "day" | "dusk";

interface Palette {
	/** from the top to the horizon */
	sky: string[];
	/** the farthest mountains, and the nearest */
	mountains: [string, string];
	/** from the horizon to the shore */
	lake: string[];
	/** the clouds, as red, green and blue */
	cloud: string;
	/** the letters, from top to bottom */
	text: string[];
}

export const PALETTES: Record<Mood, Palette> = {
	night: {
		sky: ["#040716", "#0b1338", "#1e2c66", "#3c4f93"],
		mountains: ["#34437f", "#060a1c"],
		lake: ["#2b3b7a", "#0c1436", "#050919"],
		cloud: "96, 112, 176",
		text: ["#ffffff", "#c9d8ff", "#7f96e8"],
	},
	dawn: {
		sky: ["#2c2d70", "#8b539f", "#f18d80", "#ffdca6"],
		mountains: ["#d990a0", "#2a2150"],
		lake: ["#f6b896", "#8a5a94", "#2c2a62"],
		cloud: "255, 196, 190",
		text: ["#fffdf2", "#ffd9a8", "#ff8f8a"],
	},
	day: {
		sky: ["#1a66c8", "#4aa0ea", "#98d2f6", "#e6f6fb"],
		mountains: ["#a3c9e0", "#1d4a50"],
		lake: ["#b4ddf0", "#3f94c8", "#125088"],
		cloud: "255, 255, 255",
		text: ["#ffffff", "#fff3c4", "#ffc24a"],
	},
	dusk: {
		sky: ["#1d1a4c", "#76327f", "#e8586b", "#ffb861"],
		mountains: ["#c5667f", "#1b1236"],
		lake: ["#f39a6c", "#8a3a74", "#221a4b"],
		cloud: "255, 150, 140",
		text: ["#fff8e2", "#ffbe6b", "#ff5f78"],
	},
};

export const MOODS = Object.keys(PALETTES) as Mood[];
