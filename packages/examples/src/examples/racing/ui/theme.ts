/**
 * The two racing games' lettering: one font, and three colors.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
/** the name the font is loaded under */
export const FONT = "Fredoka";
/** to add to the preload list */
export const FONT_ASSET = {
	name: FONT,
	type: "fontface",
	src: `${import.meta.env.BASE_URL}assets/petParade/font/Fredoka.woff2`,
};
export const WHITE = "#ffffff";
export const YELLOW = "#ffd84a";
/** the outline of the text, and the dark of the panels */
export const INK = "#2c2f4a";
