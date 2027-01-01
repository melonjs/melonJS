/**
 * melonJS — Solitaire: the rules in short, and the credits.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { BitmapText, device, type Renderable, UIPanel } from "melonjs";
import { FONT, KING } from "../constants";
import { createCardSheet } from "../entities/cardsheet";
import { CardExample, type CardExampleSettings } from "./cardexample";
import { Dialog } from "./dialog";
import { createButton, createLabel } from "./widgets";

const HEADING_COLOR = "#ffd23f";
const TEXT_COLOR = "#dfe8e2";
const CREDITS_COLOR = "#8ea398";
const LINE_HEIGHT = 1.2;

// the suits, in the order of the picture
const HEARTS = 0;
const DIAMONDS = 1;
const CLUBS = 2;
const SPADES = 3;
const QUEEN = KING - 1;

const COLUMN_EXAMPLES: CardExampleSettings[] = [
	{
		cards: [
			[7, SPADES],
			[6, HEARTS],
		],
		isRight: true,
		caption: "red on black",
	},
	{
		cards: [
			[7, DIAMONDS],
			[6, HEARTS],
		],
		isRight: false,
		caption: "same color",
	},
	{
		cards: [[KING, CLUBS]],
		isOnEmptyPlace: true,
		isRight: true,
		caption: "only a king",
	},
	{
		cards: [[QUEEN, HEARTS]],
		isOnEmptyPlace: true,
		isRight: false,
		caption: "not a queen",
	},
];

const PILE_EXAMPLES: CardExampleSettings[] = [
	{
		cards: [
			[1, HEARTS],
			[2, HEARTS],
		],
		isRight: true,
		caption: "same suit",
	},
	{
		cards: [
			[1, HEARTS],
			[2, SPADES],
		],
		isRight: false,
		caption: "other suit",
	},
];

/** What cannot be shown: what each line is about, and the line. */
const getHints = () => {
	const press = device.isMobile ? "Tap" : "Click";
	return [
		["DECK", `${press} to turn a card over, or to refill it.`],
		[
			"SHORTCUT",
			`Double ${press.toLowerCase()} a card to send it to its pile.`,
		],
		["SCORE", "+10 on a pile, -10 if taken back, +5 from the deck."],
	];
};

/** Things next to each other, or under each other. */
const createGroup = (
	layout: "row" | "column",
	gap: number,
	children: Renderable[],
) => {
	const group = new UIPanel(0, 0, {
		width: 0,
		height: 0,
		autoSize: true,
		borderColor: null,
		layout,
		gap,
		blocking: false,
	});
	for (const child of children) {
		group.addChild(child);
	}
	return group;
};

/** The cards that go together and those that do not, under a heading. */
const createExamples = (heading: string, examples: CardExampleSettings[]) => {
	const sheet = createCardSheet();
	return createGroup("column", 16, [
		createLabel(heading, 3, HEADING_COLOR),
		createGroup(
			"row",
			32,
			examples.map((example) => new CardExample(sheet, example)),
		),
	]);
};

/** Lines of text with some room between them. */
const createLines = (lines: string[], color: string) => {
	return new BitmapText(0, 0, {
		font: FONT,
		size: 3,
		lineHeight: LINE_HEIGHT,
		fillStyle: color,
		text: lines,
	});
};

export class Rules extends Dialog {
	/** pressed beside the box: a click that began elsewhere does not count */
	private isPressed = false;

	/** @param onClose - called when the player has read enough */
	constructor(private readonly onClose: () => void) {
		super("KLONDIKE SOLITAIRE", "#8fd14f");

		this.box.addChild(
			createGroup("row", 72, [
				createExamples("COLUMNS GO DOWN", COLUMN_EXAMPLES),
				createExamples("PILES GO UP", PILE_EXAMPLES),
			]),
		);
		const hints = getHints();
		const headings = hints.map(([heading]) => heading);
		const texts = hints.map(([, text]) => text);
		this.box.addChild(
			createGroup("row", 30, [
				createLines(headings, HEADING_COLOR),
				createLines(texts, TEXT_COLOR),
			]),
		);
		this.box.addChild(createButton("GOT IT", 260, onClose));
		this.box.addChild(
			createLabel("cards: Kenney    engine: melonJS", 2, CREDITS_COLOR),
		);
	}

	override onClick() {
		this.isPressed = true;
		return false;
	}

	override onRelease() {
		if (this.isPressed) {
			this.onClose();
		}
		return false;
	}
}
