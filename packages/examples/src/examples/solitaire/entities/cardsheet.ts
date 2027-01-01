/**
 * melonJS — Solitaire: the picture with every card, cut by name.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { TextureAtlas } from "melonjs";
import { ART_HEIGHT, ART_WIDTH, KING } from "../constants";

/** the rows of the picture */
const SUITS = ["hearts", "diamonds", "clubs", "spades"];

/** each card is in the middle of a larger cell, with a line between two cells */
const CELL = { framewidth: 64, frameheight: 64, spacing: 1 };
const CELL_STEP = CELL.framewidth + CELL.spacing;
const MARGIN_X = (CELL.framewidth - ART_WIDTH) / 2;
const MARGIN_Y = (CELL.frameheight - ART_HEIGHT) / 2;

/** the back of a card, after the king of the second row */
export const BACK = "back";

/**
 * The name of a card's face, such as "hearts-12" for the queen of hearts.
 * @param rank - from 1, the ace, to 13, the king
 * @param suit - from 0 to 3: hearts, diamonds, clubs, spades
 */
export const faceName = (rank: number, suit: number) => {
	return `${SUITS[suit]}-${rank}`;
};

/** The cards without the empty space around them: it is not to be touched. */
export const createCardSheet = () => {
	const sheet = new TextureAtlas(CELL, "cards");
	const cut = (name: string, column: number, row: number) => {
		sheet.addRegion(
			name,
			column * CELL_STEP + MARGIN_X,
			row * CELL_STEP + MARGIN_Y,
			ART_WIDTH,
			ART_HEIGHT,
		);
	};

	SUITS.forEach((_, suit) => {
		for (let rank = 1; rank <= KING; rank++) {
			cut(faceName(rank, suit), rank - 1, suit);
		}
	});
	cut(BACK, KING, 1);
	return sheet;
};
