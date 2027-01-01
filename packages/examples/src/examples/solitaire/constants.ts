/**
 * melonJS — Solitaire: the sizes and the fonts that several files share.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */

/** the smallest view of the table: a wider or a taller screen shows more of it */
export const MIN_WIDTH = 1440;
export const MIN_HEIGHT = 810;

/** a card in its picture, which is drawn three times as large */
export const ART_WIDTH = 42;
export const ART_HEIGHT = 60;
export const ART_CORNER = 3;
export const ART_SCALE = 3;

/** a card on the table */
export const CARD_WIDTH = ART_WIDTH * ART_SCALE;
export const CARD_HEIGHT = ART_HEIGHT * ART_SCALE;
/** how much of a card shows under the one lying on it */
export const CARD_STEP = 14 * ART_SCALE;
/** the radius of a card's corners */
export const CORNER = ART_CORNER * ART_SCALE;
export const SHADOW_COLOR = "#00000050";

/** the ranks of a suit, from the ace, 1, to the king */
export const KING = 13;

/** between two piles */
export const GAP = 18;
/** the panel on the left */
export const PANEL_WIDTH = 204;

/** for the titles, the score and the main buttons */
export const BOLD_FONT = "thick";
/** for everything else */
export const FONT = "minogram";
