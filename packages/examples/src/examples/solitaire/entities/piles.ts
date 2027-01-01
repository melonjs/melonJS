/**
 * melonJS — Solitaire: the piles, and the rules of each.
 *
 * A pile is a `DropTarget`: the engine calls its `drop()` with the card let go
 * on it, and the pile takes that card if the rules allow it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type DraggableSprite,
	DropTarget,
	input,
	type Renderer,
} from "melonjs";
import {
	ART_SCALE,
	CARD_HEIGHT,
	CARD_STEP,
	CARD_WIDTH,
	CORNER,
	SHADOW_COLOR,
} from "../constants";
import { playFlipSound, playStockSound } from "../fx/sfx";
import { Card, shadowSide } from "./card";

/** how much of a card face down shows under the one lying on it */
const FACE_DOWN_STEP = 4 * ART_SCALE;
/** how far the place of a pile shows around its cards */
const MARGIN = 6;
/** for a card put on a foundation: it is lost if the card is taken back */
const FOUNDATION_POINTS = 10;
/** for a card of the waste put on a column */
const WASTE_POINTS = 5;

const PLACE_COLOR = "#00000030";
/** how far the shadow of the whole pile falls */
const PILE_SHADOW = { x: 24, y: 9 };

export abstract class Pile extends DropTarget {
	/** from the one on the table to the one on top */
	readonly cards: Card[] = [];
	/** called when the player moved a card to this pile, with what it scores */
	onMove?: (card: Card, points: number) => void;
	/** called when the player took the last card of this pile */
	onEmpty?: () => void;

	constructor() {
		super(0, 0, CARD_WIDTH, CARD_HEIGHT);
		this.anchorPoint.set(0, 0);
	}

	get topCard(): Card | undefined {
		return this.cards.at(-1);
	}

	// --- the rules, which each kind of pile has its own of -------------------

	/** Whether cards, the lowest one first, can be put on this pile. */
	accepts(_cards: Card[]) {
		return false;
	}

	/** The points for putting a card on this pile, which it is not in yet. */
	protected pointsFor(_card: Card) {
		return 0;
	}

	/** How far below the first card of the pile another one lies. */
	protected offsetOf(_index: number) {
		return 0;
	}

	/** The cards that are picked up with one of them. */
	cardsFrom(card: Card) {
		return [card];
	}

	// --- moving cards --------------------------------------------------------

	override drop(card: DraggableSprite) {
		if (!(card instanceof Card) || card.hand.length === 0) {
			return;
		}
		if (card.pile === this) {
			return;
		}
		// nor on a pile whose last cards are in the player's other hand
		if (!this.isHeld && this.accepts(card.hand)) {
			this.receive(card.letGo());
		} else if (this.getBounds().contains(card.pos.x, card.pos.y)) {
			// it was meant for this pile, not only touching it on its way home
			card.refused = true;
		}
	}

	/** Take cards that the player moved here, and say what it scores. */
	receive(cards: Card[]) {
		const [card] = cards;
		const points = this.pointsFor(card);
		const from = card.pile;
		this.take(cards);
		this.onMove?.(card, points);
		if (from?.cards.length === 0) {
			from.onEmpty?.();
		}
	}

	/** Put the pile, with its cards, somewhere on the table. */
	place(x: number, y: number) {
		this.setPosition(x, y);
		this.arrange();
	}

	/** Put cards on top of this pile, and out of the one they were in. */
	take(cards: Card[], delay = 0) {
		for (const card of cards) {
			card.pile?.give(card);
			card.pile = this;
			this.cards.push(card);
			card.bringToFront();
		}
		this.arrange(delay);
	}

	/** Take back the cards this pile had before a move. */
	restore(cards: Card[], faceUp: boolean[]) {
		const returning = cards.filter((card) => card.pile !== this);
		this.cards.splice(0, this.cards.length, ...cards);
		cards.forEach((card, index) => {
			card.pile = this;
			card.turnOver(faceUp[index]);
		});
		for (const card of returning) {
			card.bringToFront();
		}
		this.arrange();
	}

	/** Let a card go to another pile. */
	protected give(card: Card) {
		this.cards.splice(this.cards.indexOf(card), 1);
	}

	/** Send every card to its place in the pile: a sprite is placed by its middle. */
	protected arrange(delay = 0) {
		this.cards.forEach((card, index) => {
			card.moveTo(
				this.pos.x + CARD_WIDTH / 2,
				this.pos.y + CARD_HEIGHT / 2 + this.offsetOf(index),
				delay,
			);
		});
	}

	/** Whether cards of this pile are in the player's hand. */
	get isHeld() {
		return this.cards.some((card) => card.dragging);
	}

	// --- its place on the table ----------------------------------------------

	override draw(renderer: Renderer) {
		const { x, y } = this.pos;
		renderer.setColor(PLACE_COLOR);
		renderer.fillRoundRect(
			x - MARGIN,
			y - MARGIN,
			CARD_WIDTH + MARGIN * 2,
			CARD_HEIGHT + MARGIN * 2,
			CORNER + MARGIN,
		);

		// one shadow under all the cards at rest: a shadow each would add up
		const lowest = this.cards.filter((card) => card.atRest).at(-1);
		if (lowest) {
			const side = shadowSide(
				x + CARD_WIDTH / 2,
				this.parentApp.viewport.width,
			);
			renderer.setColor(SHADOW_COLOR);
			renderer.fillRoundRect(
				x + side * PILE_SHADOW.x,
				y + PILE_SHADOW.y,
				CARD_WIDTH,
				lowest.pos.y + CARD_HEIGHT / 2 - y,
				CORNER,
			);
		}
	}
}

/** In a column, a card goes on one of the next rank and of the other color. */
export const followsInColumn = (card: Card, below: Card) => {
	return card.rank === below.rank - 1 && card.isRed !== below.isRed;
};

/** One of the seven columns: it goes down one rank at a time, from a king. */
export class Column extends Pile {
	override accepts([card]: Card[]) {
		return this.topCard ? followsInColumn(card, this.topCard) : card.isKing;
	}

	protected override pointsFor(card: Card) {
		if (card.pile instanceof Foundation) {
			// taken back: what it scored is lost
			return -FOUNDATION_POINTS;
		}
		return card.pile instanceof Waste ? WASTE_POINTS : 0;
	}

	protected override offsetOf(index: number) {
		const faceDown = this.cards.filter((card) => !card.faceUp).length;
		if (index < faceDown) {
			return index * FACE_DOWN_STEP;
		}
		return faceDown * FACE_DOWN_STEP + (index - faceDown) * CARD_STEP;
	}

	override cardsFrom(card: Card) {
		return this.cards.slice(this.cards.indexOf(card));
	}

	protected override give(card: Card) {
		super.give(card);
		this.topCard?.turnOver(true);
	}
}

/**
 * One of the four piles to fill: a suit, from the ace up to the king. Its top
 * card can be taken back to a column.
 */
export class Foundation extends Pile {
	get isComplete() {
		return this.topCard?.isKing === true;
	}

	override accepts([card, ...others]: Card[]) {
		const isSameSuit = !this.topCard || card.suit === this.topCard.suit;
		const isNextRank = card.rank === this.cards.length + 1;
		return isSameSuit && isNextRank && others.length === 0;
	}

	protected override pointsFor(card: Card) {
		// an ace may go from one foundation to another
		return card.pile instanceof Foundation ? 0 : FOUNDATION_POINTS;
	}
}

/** The cards turned over from the stock. */
export class Waste extends Pile {}

/** The cards left after the deal: a press turns the next one over. */
export class Stock extends Pile {
	/** called by a press instead, as long as the cards are not dealt */
	onDeal?: (() => void) | undefined;

	constructor(private readonly waste: Waste) {
		super();
	}

	/** The more cards, the thicker the stock. */
	protected override offsetOf(index: number) {
		return -Math.floor(index / 6) * 2;
	}

	override onActivateEvent() {
		// the cards on it are face down: they are not picked up, so the press
		// goes through them to the stock
		input.registerPointerEvent("pointerdown", this, () => {
			if (this.onDeal) {
				this.onDeal();
				return;
			}
			// not while another finger holds the card of the waste
			if (this.waste.isHeld) {
				return;
			}
			if (this.topCard) {
				this.turnNextCard(this.topCard);
			} else {
				this.takeWasteBack();
			}
		});
	}

	override onDeactivateEvent() {
		input.releasePointerEvent("pointerdown", this);
	}

	private turnNextCard(card: Card) {
		playFlipSound();
		this.waste.take([card]);
		card.turnOver(true);
		this.onMove?.(card, 0);
	}

	private takeWasteBack() {
		const cards = this.waste.cards.slice().reverse();
		if (cards.length === 0) {
			return;
		}
		playStockSound();
		this.take(cards);
		for (const card of cards) {
			card.turnOver(false);
		}
		this.onMove?.(cards[0], 0);
	}
}
