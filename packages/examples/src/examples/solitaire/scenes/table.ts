/**
 * melonJS — Solitaire: the table, where the cards are dealt and the score kept.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type Application,
	type Draggable,
	device,
	event,
	type ParticleEmitter,
	type Renderable,
	type ScanlineEffect,
	Stage,
	Tween,
	utils,
} from "melonjs";
import { CARD_HEIGHT, CARD_WIDTH, GAP, KING, PANEL_WIDTH } from "../constants";
import { Card } from "../entities/card";
import { createCardSheet } from "../entities/cardsheet";
import { Column, Foundation, type Pile, Stock, Waste } from "../entities/piles";
import { createConfetti, createGoldDust, createSparks } from "../fx/particles";
import { Popup } from "../fx/popup";
import {
	playCardSound,
	playDefeatTune,
	playEmptyColumnNotes,
	playRankNote,
	playVictoryTune,
} from "../fx/sfx";
import { hasMovesLeft } from "../lib/moves";
import { Swirl } from "../shaders/swirl";
import { DealPrompt } from "../ui/dealprompt";
import { GameOver } from "../ui/gameover";
import { Panel } from "../ui/panel";
import { Rules } from "../ui/rules";
import { TurnPhone } from "../ui/turnPhone";

const SUITS = 4;
const COLUMNS = 7;

/** between the piles and the edges of the screen */
const MARGIN = 18;
/** the stock and the waste, in the middle of the panel */
const STOCK_X = (PANEL_WIDTH - CARD_WIDTH) / 2;

// the cards are dealt one after the other, in milliseconds
const DEAL_DELAY = 200;
const DEAL_STEP = 35;

// a card reaches its foundation
const SPARKS = 14;
const SPARKS_COMPLETE = 60;
const SHAKE = { strength: 4, duration: 120 };
const WARMING_TIME = 800;
const UNWINDING_TIME = 1800;
/** the points pop up under the top of the screen, which they rise to */
const POPUP_MIN_Y = 70;

const RED_SPARKS = "#ff5a6e";
const BLACK_SPARKS = "#9fb4c8";

/** Every card, shuffled, lying on the stock. */
const createDeck = (stock: Stock) => {
	const sheet = createCardSheet();
	const x = stock.pos.x + CARD_WIDTH / 2;
	const y = stock.pos.y + CARD_HEIGHT / 2;
	const deck: Card[] = [];
	for (let suit = 0; suit < SUITS; suit++) {
		for (let rank = 1; rank <= KING; rank++) {
			deck.push(new Card(rank, suit, sheet, x, y));
		}
	}
	return utils.array.shuffle(deck);
};

export class TableStage extends Stage {
	private app!: Application;
	private paint!: Swirl;
	private panel!: Panel;
	private stock!: Stock;
	private waste!: Waste;
	private columns: Column[] = [];
	private foundations: Foundation[] = [];
	/** only the first game waits for the player: the others start with a click */
	private isFirstGame = true;
	private dealPrompt?: DealPrompt | undefined;
	private gameOver?: GameOver | undefined;
	private rules?: Rules | undefined;
	private turnPhone?: TurnPhone | undefined;
	private warming?: Tween;
	private score = 0;
	private moves = 0;

	/** @param scanlines - the lines of an old screen, and its dark corners */
	constructor(private readonly scanlines: ScanlineEffect) {
		super();
	}

	override onResetEvent(app: Application) {
		this.app = app;
		this.score = 0;
		this.moves = 0;
		this.dealPrompt = undefined;
		this.gameOver = undefined;
		this.rules = undefined;
		this.turnPhone = undefined;

		this.addScenery();
		this.addPiles();
		this.layOut();
		this.addCards();
		if (this.isFirstGame) {
			this.isFirstGame = false;
			this.waitToDeal();
		} else {
			this.deal();
		}
		this.checkPhone();

		// after the cards are made: each has picked itself up, or refused to, by
		// the time the table hears of it
		event.on(event.DRAGSTART, this.stirPaint, this);
		event.on(event.DRAGEND, this.calmPaint, this);
		event.on(event.VIEWPORT_ONRESIZE, this.onResize, this);
	}

	override onDestroyEvent() {
		event.off(event.DRAGSTART, this.stirPaint, this);
		event.off(event.DRAGEND, this.calmPaint, this);
		event.off(event.VIEWPORT_ONRESIZE, this.onResize, this);
	}

	// --- setting the table ---------------------------------------------------

	private addScenery() {
		const { world, viewport } = this.app;
		this.paint = new Swirl();
		this.panel = new Panel(() => {
			this.showRules();
		});
		world.addChild(this.paint);
		world.addChild(this.panel);

		viewport.clearPostEffects();
		viewport.addPostEffect(this.scanlines);
	}

	private addPiles() {
		this.waste = new Waste();
		this.stock = new Stock(this.waste);

		this.columns = [];
		for (let i = 0; i < COLUMNS; i++) {
			const column = new Column();
			column.onEmpty = () => {
				playEmptyColumnNotes();
				this.addParticles(createGoldDust(column));
			};
			this.columns.push(column);
		}

		this.foundations = [];
		for (let i = 0; i < SUITS; i++) {
			this.foundations.push(new Foundation());
		}

		const piles = [
			this.stock,
			this.waste,
			...this.columns,
			...this.foundations,
		];
		for (const pile of piles) {
			pile.onMove = (card, points) => {
				this.countMove(card, pile, points);
			};
			this.app.world.addChild(pile);
		}
	}

	/** The whole deck, on the stock. */
	private addCards() {
		const deck = createDeck(this.stock);
		for (const card of deck) {
			card.onDoubleClick = () => {
				this.sendToFoundation(card);
			};
			this.app.world.addChild(card);
		}
		this.stock.take(deck);
	}

	/** The opening screen: the paint is a vortex, which unwinds as the cards go out. */
	private waitToDeal() {
		const start = () => {
			this.stock.onDeal = undefined;
			this.panel.allowNewGame(true);
			this.dealPrompt?.leave();
			this.dealPrompt = undefined;
			new Tween(this.paint)
				.to(
					{ vortex: 0 },
					{ duration: UNWINDING_TIME, easing: Tween.Easing.Cubic.Out },
				)
				.start();
			this.deal();
		};
		this.paint.vortex = 1;
		this.panel.allowNewGame(false);
		this.stock.onDeal = start;
		this.dealPrompt = new DealPrompt(start);
		this.dealPrompt.cover(this.app.viewport.width, this.app.viewport.height);
		this.addInFront(this.dealPrompt);
	}

	/** One card on each column, then one on each but the first, and so on. */
	private deal() {
		let delay = DEAL_DELAY;
		for (let row = 0; row < COLUMNS; row++) {
			for (const column of this.columns.slice(row)) {
				column.take(this.stock.cards.slice(-1), delay);
				delay += DEAL_STEP;
			}
			this.columns[row].topCard?.turnOver(true);
		}
	}

	private onResize() {
		this.layOut();
		this.checkPhone();
	}

	/** Put everything in its place, for the size of the screen. */
	private layOut() {
		const { width, height } = this.app.viewport;
		this.paint.cover(width, height);
		this.panel.resize(PANEL_WIDTH, height);
		this.dealPrompt?.cover(width, height);
		this.gameOver?.cover(width, height);
		this.rules?.cover(width, height);

		const { pilesY } = this.panel;
		this.stock.place(STOCK_X, pilesY);
		this.waste.place(STOCK_X, pilesY + CARD_HEIGHT + GAP);

		// the foundations down the right side
		const foundationsX = width - CARD_WIDTH - MARGIN;
		this.foundations.forEach((foundation, i) => {
			foundation.place(foundationsX, MARGIN + i * (CARD_HEIGHT + GAP));
		});

		// the columns in the middle of what is left
		const columnsWidth = COLUMNS * (CARD_WIDTH + GAP) - GAP;
		const columnsX = (PANEL_WIDTH + foundationsX - columnsWidth) / 2;
		this.columns.forEach((column, i) => {
			// a card can be let go anywhere down the column
			column.resize(CARD_WIDTH, height - MARGIN * 2);
			column.place(columnsX + i * (CARD_WIDTH + GAP), MARGIN);
		});
	}

	/** A phone held upright is to be turned first. */
	private checkPhone() {
		const { world, viewport } = this.app;
		if (this.turnPhone) {
			world.removeChild(this.turnPhone);
			this.turnPhone = undefined;
		}
		if (device.isMobile && viewport.height > viewport.width) {
			this.turnPhone = new TurnPhone(viewport.width, viewport.height);
			this.addInFront(this.turnPhone);
		}
	}

	private showRules() {
		const { world, viewport } = this.app;
		const rules = new Rules(() => {
			world.removeChild(rules);
			this.rules = undefined;
		});
		rules.cover(viewport.width, viewport.height);
		this.rules = rules;
		this.addInFront(rules);
	}

	// --- playing -------------------------------------------------------------

	/** The shortcut of a double click: to its foundation, if it can go there. */
	private sendToFoundation(card: Card) {
		const { pile } = card;
		if (!card.faceUp || pile instanceof Foundation) {
			return;
		}
		const foundation = this.foundations.find((foundation) => {
			return pile?.topCard === card && foundation.accepts([card]);
		});
		if (foundation) {
			foundation.receive([card]);
		} else {
			card.shakeHead();
		}
	}

	private countMove(card: Card, pile: Pile, points: number) {
		this.moves++;
		this.score += points;
		this.panel.showScore(this.score, this.moves);

		if (!(pile instanceof Stock)) {
			playCardSound();
		}
		let popup: Popup | undefined;
		if (points !== 0) {
			const x = pile.pos.x + CARD_WIDTH / 2;
			const y = Math.max(card.pos.y - CARD_HEIGHT / 2, POPUP_MIN_Y);
			popup = new Popup(x, y, points);
		}
		if (pile instanceof Foundation) {
			this.celebrate(card, pile);
		}
		if (popup) {
			this.addInFront(popup);
		}
		this.warmTable();

		if (this.foundations.every((foundation) => foundation.isComplete)) {
			this.win();
		} else if (!this.canGoOn()) {
			this.lose();
		}
	}

	private celebrate(card: Card, foundation: Foundation) {
		playRankNote(card.rank);
		// a complete suit gets a lot more of them
		const color = card.isRed ? RED_SPARKS : BLACK_SPARKS;
		const count = foundation.isComplete ? SPARKS_COMPLETE : SPARKS;
		this.addParticles(createSparks(foundation, color, count));
		this.app.viewport.shake(SHAKE.strength, SHAKE.duration);
	}

	/** The table goes from green to red as the foundations fill. */
	private warmTable() {
		let filled = 0;
		for (const { cards } of this.foundations) {
			filled += cards.length;
		}
		this.warming?.stop();
		this.warming = new Tween(this.paint)
			.to({ warmth: filled / (SUITS * KING) }, { duration: WARMING_TIME })
			.start();
	}

	private canGoOn() {
		const drawn = [...this.stock.cards, ...this.waste.cards];
		return hasMovesLeft(drawn, this.columns, this.foundations);
	}

	private lose() {
		playDefeatTune();
		this.showGameOver(false);
	}

	private win() {
		playVictoryTune();
		this.showGameOver(true);
		for (const confetti of createConfetti(this.app.viewport.width)) {
			this.addInFront(confetti);
			confetti.streamParticles();
		}
	}

	private showGameOver(isWon: boolean) {
		const { width, height } = this.app.viewport;
		this.gameOver = new GameOver(isWon, this.score);
		this.gameOver.cover(width, height);
		this.addInFront(this.gameOver);
	}

	private addParticles(burst: ParticleEmitter) {
		this.addInFront(burst);
		burst.burstParticles();
	}

	/** Over the cards, wherever they were brought to until now. */
	private addInFront(child: Renderable) {
		const { world } = this.app;
		world.addChild(child);
		world.moveToTop(child);
	}

	/** The paint of the table swirls around the cards in the player's hands. */
	private stirPaint(_event: unknown, card: Draggable) {
		if (card.dragging) {
			this.paint.stirWith(card);
		}
	}

	private calmPaint(_event: unknown, card: Draggable) {
		this.paint.letGoOf(card);
	}
}
