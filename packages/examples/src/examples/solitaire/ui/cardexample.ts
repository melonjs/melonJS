/**
 * melonJS — Solitaire: a few cards that go together, or do not, for the rules.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Renderable,
	type Renderer,
	Sprite,
	type TextureAtlas,
	UIPanel,
} from "melonjs";
import {
	ART_SCALE,
	CARD_HEIGHT,
	CARD_STEP,
	CARD_WIDTH,
	CORNER,
} from "../constants";
import { faceName } from "../entities/cardsheet";
import { createLabel } from "./widgets";

const RIGHT_COLOR = "#4fa83a";
const WRONG_COLOR = "#d8394a";
const MARK_SIZE = 54;
/** how far the mark sticks out of the corner of the card */
const MARK_OVERHANG = 12;
const CAPTION_GAP = 14;
const CAPTION_HEIGHT = 22;

export interface CardExampleSettings {
	/** the rank and the suit of each card, the lowest one first */
	cards: [rank: number, suit: number][];
	/** whether the cards lie on an empty place */
	isOnEmptyPlace?: boolean;
	isRight: boolean;
	caption: string;
}

/** A green check or a red cross, in a disc. */
class Mark extends Renderable {
	constructor(
		x: number,
		y: number,
		private readonly isRight: boolean,
	) {
		super(x, y, MARK_SIZE, MARK_SIZE);
		this.anchorPoint.set(0, 0);
	}

	override draw(renderer: Renderer) {
		const radius = MARK_SIZE / 2;
		const x = this.pos.x + radius;
		const y = this.pos.y + radius;
		renderer.setColor("#ffffff");
		renderer.fillEllipse(x, y, radius, radius);
		renderer.setColor(this.isRight ? RIGHT_COLOR : WRONG_COLOR);
		renderer.fillEllipse(x, y, radius - 4, radius - 4);

		renderer.setColor("#ffffff");
		renderer.lineWidth = 7;
		renderer.beginPath();
		if (this.isRight) {
			renderer.moveTo(x - 12, y + 1);
			renderer.lineTo(x - 3, y + 10);
			renderer.lineTo(x + 13, y - 9);
		} else {
			renderer.moveTo(x - 10, y - 10);
			renderer.lineTo(x + 10, y + 10);
			renderer.moveTo(x + 10, y - 10);
			renderer.lineTo(x - 10, y + 10);
		}
		renderer.stroke();
	}
}

export class CardExample extends UIPanel {
	constructor(
		sheet: TextureAtlas,
		{ cards, isOnEmptyPlace = false, isRight, caption }: CardExampleSettings,
	) {
		const cardsHeight = CARD_HEIGHT + CARD_STEP;
		super(0, 0, {
			width: CARD_WIDTH,
			height: cardsHeight + CAPTION_GAP + CAPTION_HEIGHT,
			borderColor: null,
			blocking: false,
		});

		if (isOnEmptyPlace) {
			this.addChild(
				new UIPanel(0, 0, {
					width: CARD_WIDTH,
					height: CARD_HEIGHT,
					fillColor: "#00000050",
					borderColor: "#8ea398",
					radius: CORNER,
					blocking: false,
				}),
			);
		}
		cards.forEach(([rank, suit], index) => {
			const card = new Sprite(0, 0, {
				image: sheet,
				region: faceName(rank, suit),
				anchorPoint: { x: 0, y: 0 },
			});
			card.scale(ART_SCALE);
			// one that goes on an empty place is a little lower, to show it
			card.pos.y = (isOnEmptyPlace ? index + 1 : index) * CARD_STEP;
			this.addChild(card);
		});
		this.addChild(
			new Mark(
				CARD_WIDTH - MARK_SIZE + MARK_OVERHANG,
				cardsHeight - MARK_SIZE + MARK_OVERHANG,
				isRight,
			),
		);

		const label = createLabel(caption, 2, "#dfe8e2");
		label.textAlign = "center";
		label.setPosition(CARD_WIDTH / 2, cardsHeight + CAPTION_GAP);
		this.addChild(label);
	}
}
