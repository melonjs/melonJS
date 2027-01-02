/**
 * melonJS — Solitaire: the moves played so far, to take them back.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Card } from "../entities/card";
import type { Pile } from "../entities/piles";

/** The table at some point of the game. */
interface Snapshot {
	score: number;
	piles: { pile: Pile; cards: Card[]; faceUp: boolean[] }[];
}

export class History {
	/** the table as it was before each move, then as it is now */
	private readonly snapshots: Snapshot[] = [];

	/** @param piles - every pile of the table, with its cards dealt */
	constructor(private readonly piles: Pile[]) {
		this.record(0);
	}

	get canUndo() {
		return this.snapshots.length > 1;
	}

	/** Remember the table, after a move. */
	record(score: number) {
		const piles = this.piles.map((pile) => ({
			pile,
			cards: pile.cards.slice(),
			faceUp: pile.cards.map((card) => card.faceUp),
		}));
		this.snapshots.push({ score, piles });
	}

	/**
	 * Put the cards back where they were before the last move.
	 * @returns the score at that time
	 */
	undo() {
		this.snapshots.pop();
		const { score, piles } = this.snapshots[this.snapshots.length - 1];
		for (const { pile, cards, faceUp } of piles) {
			pile.restore(cards, faceUp);
		}
		return score;
	}
}
