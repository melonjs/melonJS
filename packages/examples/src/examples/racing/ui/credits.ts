/**
 * The two racing games' credits, in a popup over the title screen.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, input, Text, UIPanel } from "melonjs";
import { button } from "./button";
import { FONT, INK, WHITE, YELLOW } from "./theme";

const text = (words: string, size: number, fillStyle: string) => {
	return new Text(0, 0, {
		font: FONT,
		size,
		fillStyle,
		textAlign: "center",
		text: words,
	});
};

/** Who made what: a heading, and its line. */
const creditsOf = (pack: string) => {
	return [
		["ENGINE", "made with melonJS, melonjs.org"],
		["CARS AND TRACK", `${pack} by Kenney, CC0`],
		["SOUNDS", "engine and knocks by Kenney, CC0\ntyres by Landeplage, CC0"],
		["FONT", "Fredoka by The Fredoka Project Authors, OFL"],
	];
};

/**
 * The credits, on a card over the title screen.
 * @param app - the running application
 * @param pack - the pack the game's pictures or models are from
 * @param onClose - called once the card is closed
 */
export const showCredits = (
	app: Application,
	pack: string,
	onClose: () => void,
) => {
	const { width, height } = app.viewport;
	// the veil stops the clicks and, as it is modal, keeps the arrow keys
	const veil = new UIPanel(0, 0, {
		width,
		height,
		fillColor: "#1b1d3099",
		modal: true,
	});
	veil.floating = true;
	const card = new UIPanel(0, 0, {
		width: 100,
		height: 100,
		fillColor: INK,
		borderColor: WHITE,
		borderWidth: 4,
		radius: 24,
		title: "CREDITS",
		titleFont: FONT,
		titleFontSize: 40,
		titleFillStyle: YELLOW,
		layout: "column",
		align: "center",
		padding: 28,
		gap: 18,
		autoSize: true,
	});
	veil.addChild(card);
	for (const [heading, line] of creditsOf(pack)) {
		const entry = new UIPanel(0, 0, {
			width: 100,
			height: 10,
			layout: "column",
			align: "center",
			padding: 0,
			gap: 2,
			autoSize: true,
		});
		card.addChild(entry);
		entry.addChild(text(heading, 18, YELLOW));
		entry.addChild(text(line, 24, WHITE));
	}
	const close = button(0, 0, {
		text: "BACK",
		bindKey: input.KEY.ESC,
		onClick: () => {
			app.world.removeChild(veil);
			onClose();
		},
	});
	card.addChild(close);
	// it is as wide as what is written on it
	card.pos.set((width - card.width) / 2, (height - card.height) / 2);
	app.world.addChild(veil);
	app.world.moveToTop(veil);
	close.focus();
};
