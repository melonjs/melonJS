/**
 * melonJS — Solitaire: what can still be played.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Card } from "../entities/card";
import {
	type Column,
	type Foundation,
	followsInColumn,
	type Stock,
	type Waste,
} from "../entities/piles";

/**
 * Whether a move is left that gets the player further, maybe after a few others
 * that only take cards back and forth. In doubt it says yes: a game that can
 * still be won must not end.
 * @param columns - the seven columns
 * @param foundations - the four piles to fill
 */
export const hasMovesLeft = (
	stock: Stock,
	waste: Waste,
	columns: Column[],
	foundations: Foundation[],
) => {
	const hasEmptyColumn = columns.some((column) => !column.topCard);
	const ends = findEnds(columns, foundations, hasEmptyColumn);

	const fitsOnColumn = (card: Card) => {
		return fitsOnEnd(card, ends, hasEmptyColumn);
	};

	// the cards of the stock and the waste all come up in turn
	const drawn = [...stock.cards, ...waste.cards];
	if (
		drawn.some((card) => {
			return fitsOnFoundation(card, foundations) || fitsOnColumn(card);
		})
	) {
		return true;
	}
	return columns.some(({ cards, topCard }) => {
		if (topCard && fitsOnFoundation(topCard, foundations)) {
			return true;
		}
		return cards.some((card, index) => {
			return (
				card.faceUp &&
				fitsOnColumn(card) &&
				isWorthMoving(card, cards[index - 1], foundations)
			);
		});
	});
};

const fitsOnFoundation = (card: Card, foundations: Foundation[]) => {
	return foundations.some((foundation) => foundation.accepts([card]));
};

/**
 * Whether moving a card to another column gets the player further.
 * @param card - the card, with those on it
 * @param under - the one it lies on, if any
 */
const isWorthMoving = (
	card: Card,
	under: Card | undefined,
	foundations: Foundation[],
) => {
	if (!under) {
		// a king would only go from one empty column to another
		return !card.isKing;
	}
	return !under.faceUp || fitsOnFoundation(under, foundations);
};

/**
 * A move to show to a player who sees none: the cards to pick up, or the one to
 * turn over. There is none to show when the stock is to be refilled, or when the
 * cards have to be taken back and forth.
 */
export const findHint = (
	stock: Stock,
	waste: Waste,
	columns: Column[],
	foundations: Foundation[],
): Card[] => {
	const fitsOnColumn = (card: Card) => {
		return columns.some((column) => column.accepts([card]));
	};

	for (const { topCard } of [...columns, waste]) {
		if (topCard && fitsOnFoundation(topCard, foundations)) {
			return [topCard];
		}
	}
	for (const { cards } of columns) {
		const index = cards.findIndex((card, i) => {
			return (
				card.faceUp &&
				fitsOnColumn(card) &&
				isWorthMoving(card, cards[i - 1], foundations)
			);
		});
		if (index >= 0) {
			return cards.slice(index);
		}
	}
	if (waste.topCard && fitsOnColumn(waste.topCard)) {
		return [waste.topCard];
	}
	return stock.topCard ? [stock.topCard] : [];
};

/** Whether only the foundations are left to fill, one card after the other. */
export const isSolved = (stock: Stock, waste: Waste, columns: Column[]) => {
	return (
		!stock.topCard &&
		!waste.topCard &&
		columns.every(({ cards }) => cards.every((card) => card.faceUp))
	);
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
