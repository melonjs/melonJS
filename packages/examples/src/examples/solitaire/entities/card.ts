/**
 * melonJS — Solitaire: a card, moved with the pointer.
 *
 * `DraggableSprite` draws it and does the dragging. A card adds the rest: only
 * one that is face up can be picked up, it takes along the cards lying on it, and
 * it glides back to its place unless a pile takes it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	DraggableSprite,
	device,
	input,
	math,
	type Pointer,
	type Renderer,
	type TextureAtlas,
	Tween,
} from "melonjs";
import {
	ART_CORNER,
	ART_SCALE,
	CARD_STEP,
	KING,
	SHADOW_COLOR,
} from "../constants";
import { playDealSound, playRefusalSound } from "../fx/sfx";
import { BACK, faceName } from "./cardsheet";
import type { Pile } from "./piles";

// how long each movement takes, in milliseconds
const GLIDE_TIME = 260;
const TURN_TIME = 260;
const BOUNCE_TIME = 300;
const SHAKE_TIME = 350;
const HOP_TIME = 900;

// how fast a card follows what it is after: the higher, the closer
const LIFT_SPEED = 14;
const LEAN_SPEED = 12;
const TRAIL_SPEED = 25;

/** the tick felt as it is picked up, on a phone that can, in milliseconds */
const PICK_UP_VIBRATION = 12;
/** and the double one when it cannot go where it was let go */
const REFUSAL_VIBRATION = [25, 50, 25];

/** how high it rises under the pointer, when 1 is in the hand */
const HOVER_LIFT = 0.3;
/** how much larger it is drawn in the hand, and as it lands */
const LIFT_GROWTH = 0.08;
const BOUNCE_GROWTH = 0.05;

/** how far it goes to each side as it shakes its head, and how many times */
const SHAKE_WIDTH = 9;
const SHAKES = 3;
/** how high it hops to show that it can be played, and how many times */
const HOP_HEIGHT = 14;
const HOPS = 2;

/** the lean, in radians, for a speed of one pixel a second, and at most */
const LEAN_PER_SPEED = 0.00016;
const MAX_LEAN = 0.3;
/** no card is laid quite straight, in radians */
const MAX_TILT = 0.018;

/** how far its shadow falls, in pixels of the art, and how much further in the hand */
const SHADOW = { x: 4, y: 3 };
const LIFTED_SHADOW = { x: 17, y: 9 };

/**
 * Which way a card's shadow falls, as the light is over the middle of the table.
 * @param x - the middle of the card
 * @param viewWidth - the width of the table
 * @returns from -0.5 on the left of the table to 0.5 on its right
 */
export const shadowSide = (x: number, viewWidth: number) => {
	return x / viewWidth - 0.5;
};

export class Card extends DraggableSprite {
	/** the pile it is in */
	pile?: Pile;
	faceUp = false;
	/** the side that is seen: the other one until it is half turned over */
	private showsFace = false;
	/**
	 * The cards being moved with the pointer: this one, then those on it. They
	 * are still there when let go, for the pile that is to take them.
	 */
	hand: Card[] = [];
	/** called when the player double clicks it, or taps it twice, face up */
	onDoubleClick?: () => void;
	/** set by a pile that cannot take it: it says so, unless another one does */
	refused = false;
	/** whether it lies still on its pile */
	atRest = true;

	private held = false;
	private hovered = false;

	/** its place on the table, and the tween that takes it there */
	private home = { x: 0, y: 0 };
	private glide?: Tween;

	/** how high above the table it is, from 0 to 1 */
	private lift = 0;
	/** how far it leans into its movement, in radians */
	private lean = 0;
	private previousX: number;
	private readonly tilt = math.randomFloat(-MAX_TILT, MAX_TILT);
	/** goes from 1 to 0 as it turns over, and the tween that does it */
	private turning = 0;
	private turn?: Tween;
	/** goes from 1 to 0 as it lands, and the tween that does it */
	private bounce = 0;
	private landing?: Tween;
	/** goes from 1 to 0 as it shakes its head, and the tween that does it */
	private shake = 0;
	private shaking?: Tween;
	/** goes from 1 to 0 as it hops, and the tween that does it */
	private hop = 0;
	private hopping?: Tween;

	/**
	 * @param rank - from 1, the ace, to 13, the king
	 * @param suit - from 0 to 3: hearts, diamonds, clubs, spades
	 * @param sheet - the picture of every card
	 * @param x - where its middle is to begin with
	 * @param y - where its middle is to begin with
	 */
	constructor(
		readonly rank: number,
		readonly suit: number,
		private readonly sheet: TextureAtlas,
		x: number,
		y: number,
	) {
		super(x, y, { image: sheet, region: BACK });
		this.previousX = x;
	}

	get isRed() {
		return this.suit < 2;
	}

	get isKing() {
		return this.rank === KING;
	}

	override onActivateEvent() {
		input.registerPointerEvent("pointerenter", this, () => {
			this.hovered = true;
		});
		input.registerPointerEvent("pointerleave", this, () => {
			this.hovered = false;
		});
		// returning false keeps the pointer from the cards under this one. A
		// card being moved lets it through, to the ones it may be dropped on.
		input.registerPointerEvent("pointermove", this, () => this.dragging);
	}

	override onDeactivateEvent() {
		this.glide?.stop();
		input.releasePointerEvent("pointerenter", this);
		input.releasePointerEvent("pointerleave", this);
		input.releasePointerEvent("pointermove", this);
		input.releasePointerEvent("dblclick", this);
	}

	// --- moving it -----------------------------------------------------------

	override dragStart(pointer: Pointer) {
		// not one of a pile that another finger is already taking cards from
		if (!this.faceUp || !this.pile || this.pile.isHeld) {
			return undefined;
		}
		this.refused = false;
		this.hand = this.pile.cardsFrom(this);
		for (const card of this.hand) {
			card.glide?.stop();
			card.held = true;
			card.atRest = false;
			card.bringToFront();
		}
		device.vibrate(PICK_UP_VIBRATION);
		return super.dragStart(pointer);
	}

	override dragEnd(pointer?: Pointer) {
		// back to their place: a pile that takes them gives them a new one
		for (const card of this.hand) {
			card.goHome();
		}
		return super.dragEnd(pointer);
	}

	/**
	 * Take the cards out of the player's hand, for a pile.
	 * @returns the cards, the lowest one first
	 */
	letGo() {
		const cards = this.hand;
		for (const card of cards) {
			card.held = false;
		}
		// over two piles, a hand goes to the first that takes it
		this.hand = [];
		this.refused = false;
		return cards;
	}

	bringToFront() {
		this.parentApp.world.moveToTop(this);
	}

	/**
	 * Give it a place on the table, which it glides to. One in the player's hand
	 * stays there, and goes to that place once let go.
	 * @param x - the place of its middle
	 * @param y - the place of its middle
	 * @param delay - how long it waits before it leaves, in milliseconds
	 */
	moveTo(x: number, y: number, delay = 0) {
		const isNewPlace = this.home.x !== x || this.home.y !== y;
		this.home = { x, y };
		if (isNewPlace && !this.held) {
			// only the cards being dealt wait for their turn
			this.goHome(delay, delay > 0 ? playDealSound : undefined);
		}
	}

	private goHome(delay = 0, onLeave?: () => void) {
		this.held = false;
		this.atRest = false;
		this.glide?.stop();
		this.glide = new Tween(this.pos)
			.to(this.home, {
				duration: GLIDE_TIME,
				delay,
				easing: Tween.Easing.Cubic.Out,
			})
			.onStart(() => {
				onLeave?.();
			})
			.onComplete(() => {
				this.land();
			})
			.start();
	}

	private land() {
		this.atRest = true;
		this.bounce = 1;
		this.landing?.stop();
		this.landing = new Tween(this)
			.to(
				{ bounce: 0 },
				{ duration: BOUNCE_TIME, easing: Tween.Easing.Back.Out },
			)
			.start();
	}

	/**
	 * No: it cannot go there.
	 * @param cards - those that shake, when it has others on it
	 */
	shakeHead(cards: Card[] = [this]) {
		playRefusalSound();
		device.vibrate(REFUSAL_VIBRATION);
		for (const card of cards) {
			card.startShaking();
		}
	}

	private startShaking() {
		this.shake = 1;
		this.shaking?.stop();
		this.shaking = new Tween(this)
			.to({ shake: 0 }, { duration: SHAKE_TIME })
			.start();
	}

	/** Here: it can be played. */
	beckon() {
		this.hop = 1;
		this.hopping?.stop();
		this.hopping = new Tween(this)
			.to({ hop: 0 }, { duration: HOP_TIME })
			.start();
	}

	/** The whole hand says no where it was let go, then goes back. */
	private returnHand() {
		this.refused = false;
		this.shakeHead(this.hand);
		for (const card of this.hand) {
			card.goHome(SHAKE_TIME);
		}
	}

	turnOver(faceUp: boolean) {
		if (this.faceUp !== faceUp) {
			this.faceUp = faceUp;
			this.listenForDoubleClick();
			this.turning = 1;
			this.turn?.stop();
			this.turn = new Tween(this)
				.to({ turning: 0 }, { duration: TURN_TIME })
				.start();
		}
	}

	/** Not face down: those of the stock hear each click that turns one over. */
	private listenForDoubleClick() {
		input.releasePointerEvent("dblclick", this);
		if (this.faceUp) {
			input.registerPointerEvent("dblclick", this, () => {
				this.onDoubleClick?.();
				return false;
			});
		}
	}

	// --- each frame ----------------------------------------------------------

	override update(dt: number) {
		super.update(dt);
		const seconds = dt / 1000;
		if (this.dragging) {
			this.trailHand(seconds);
		} else if (this.refused) {
			// every pile it was let go on has answered by now
			this.returnHand();
		}

		// it rises in the hand, and a little under the pointer
		const rise = this.hovered && this.faceUp ? HOVER_LIFT : 0;
		this.lift = math.damp(this.lift, this.held ? 1 : rise, LIFT_SPEED, seconds);

		// the faster it goes to a side, the more it leans
		const speed = (this.pos.x - this.previousX) / Math.max(seconds, 0.001);
		const lean = math.clamp(speed * LEAN_PER_SPEED, -MAX_LEAN, MAX_LEAN);
		this.lean = math.damp(this.lean, lean, LEAN_SPEED, seconds);
		this.previousX = this.pos.x;

		this.showSide();
		this.pose();
		return true;
	}

	/** Half way through turning over, its other side comes up. */
	private showSide() {
		const isFace = this.turning > 0.5 ? !this.faceUp : this.faceUp;
		if (isFace !== this.showsFace) {
			this.showsFace = isFace;
			const name = isFace ? faceName(this.rank, this.suit) : BACK;
			this.setRegion(this.sheet.getRegion(name));
		}
	}

	/** Turn it and size it, around its middle. */
	private pose() {
		const size =
			ART_SCALE * (1 + this.lift * LIFT_GROWTH + this.bounce * BOUNCE_GROWTH);
		// half way through turning over it is seen edge on: almost no width
		const width = Math.max(Math.abs(1 - 2 * this.turning), 0.01);
		const swing = Math.sin(this.shake * SHAKES * math.TAU) * this.shake;
		const rise = Math.abs(Math.sin(this.hop * HOPS * Math.PI));
		this.currentTransform
			.identity()
			.translate(swing * SHAKE_WIDTH, -rise * HOP_HEIGHT)
			.rotate(this.tilt + this.lean);
		this.scale(size * width, size);
	}

	/** Each card of the hand follows the one it lies on, a little late. */
	private trailHand(seconds: number) {
		for (let i = 1; i < this.hand.length; i++) {
			const { pos } = this.hand[i];
			const under = this.hand[i - 1].pos;
			this.hand[i].setPosition(
				math.damp(pos.x, under.x, TRAIL_SPEED, seconds),
				math.damp(pos.y, under.y + CARD_STEP, TRAIL_SPEED, seconds),
			);
		}
	}

	override draw(renderer: Renderer) {
		// one shadow under the whole pile serves for the cards at rest
		if (!this.atRest || this.lift > 0.02) {
			this.drawShadow(renderer);
		}
		super.draw(renderer);
	}

	/** The higher the card, the further its shadow. */
	private drawShadow(renderer: Renderer) {
		const side = shadowSide(this.pos.x, this.parentApp.viewport.width);
		renderer.setColor(SHADOW_COLOR);
		renderer.fillRoundRect(
			this.pos.x + side * (SHADOW.x + this.lift * LIFTED_SHADOW.x),
			this.pos.y + SHADOW.y + this.lift * LIFTED_SHADOW.y,
			this.width,
			this.height,
			ART_CORNER,
		);
	}
}
