/**
 * melonJS — Solitaire: is the game still going, or is the player stuck?
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Card } from "../entities/card";
import {
	type Column,
	type Foundation,
	followsInColumn,
} from "../entities/piles";

/**
 * Whether a move is left that gets the player further, maybe after a few others
 * that only take cards back and forth. In doubt it says yes: a game that can
 * still be won must not end.
 * @param drawn - the cards of the stock and the waste: they all come up in turn
 * @param columns - the seven columns
 * @param foundations - the four piles to fill
 */
export const hasMovesLeft = (
	drawn: Card[],
	columns: Column[],
	foundations: Foundation[],
) => {
	const hasEmptyColumn = columns.some((column) => !column.topCard);
	const ends = findEnds(columns, foundations, hasEmptyColumn);

	const fitsOnFoundation = (card: Card) => {
		return foundations.some((foundation) => foundation.accepts([card]));
	};
	const fitsOnColumn = (card: Card) => {
		return fitsOnEnd(card, ends, hasEmptyColumn);
	};

	if (drawn.some((card) => fitsOnFoundation(card) || fitsOnColumn(card))) {
		return true;
	}
	return columns.some(({ cards, topCard }) => {
		if (topCard && fitsOnFoundation(topCard)) {
			return true;
		}
		return cards.some((card, index) => {
			if (!card.faceUp || !fitsOnColumn(card)) {
				return false;
			}
			// what is under the cards once they have moved
			const under = cards[index - 1];
			if (!under) {
				// a king would only go from one empty column to another
				return !card.isKing;
			}
			return !under.faceUp || fitsOnFoundation(under);
		});
	});
};

const fitsOnEnd = (card: Card, ends: Set<Card>, hasEmptyColumn: boolean) => {
	if (card.isKing) {
		return hasEmptyColumn;
	}
	return [...ends].some((end) => followsInColumn(card, end));
};

/**
 * The cards that can be at the end of a column, to put another one on: those
 * that are now, those taken back from a foundation, and those under cards that
 * can go elsewhere. Each one found may make room for more.
 */
const findEnds = (
	columns: Column[],
	foundations: Foundation[],
	hasEmptyColumn: boolean,
) => {
	const ends = new Set<Card>();
	for (const { topCard } of columns) {
		if (topCard) {
			ends.add(topCard);
		}
	}

	let found = 0;
	while (found < ends.size) {
		found = ends.size;
		for (const { cards } of foundations) {
			// from the top one down: one that cannot go holds those under it
			for (const card of cards.slice().reverse()) {
				if (!fitsOnEnd(card, ends, hasEmptyColumn)) {
					break;
				}
				ends.add(card);
			}
		}
		for (const { cards } of columns) {
			cards.forEach((card, index) => {
				const under = cards[index - 1];
				if (under?.faceUp && fitsOnEnd(card, ends, hasEmptyColumn)) {
					ends.add(under);
				}
			});
		}
	}
	return ends;
};
