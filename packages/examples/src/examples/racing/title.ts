/**
 * The two racing games' title screen: the name, RACE!, and the credits in a
 * popup.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Application,
	input,
	state,
	Text,
	UIPanel,
	UITextButton,
	type UITextButtonSettings,
} from "melonjs";
import { addKenneyCredit } from "../kenneyCredit";
import { FONT, INK, Label, YELLOW } from "./hud";

const BUTTON_WIDTH = 260;

const button = (
	x: number,
	y: number,
	settings: Partial<UITextButtonSettings>,
) => {
	return new UITextButton(x, y, {
		font: FONT,
		fontSize: 28,
		width: BUTTON_WIDTH,
		height: 58,
		labelFillStyle: "#ffffff",
		hoverOffColor: "#4a5a8c",
		hoverOnColor: "#6072ab",
		pressedColor: "#3a4770",
		borderColor: INK,
		hoverScale: 1.06,
		pressScale: 0.94,
		...settings,
	});
};

const text = (words: string, size: number, fillStyle: string) => {
	return new Text(0, 0, {
		font: FONT,
		size,
		fillStyle,
		textAlign: "center",
		text: words,
	});
};

/** The credits, on a card over the title screen. */
const showCredits = (app: Application, pack: string, onClose: () => void) => {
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
		borderColor: "#ffffff",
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
	for (const [heading, line] of [
		["ENGINE", "made with melonJS, melonjs.org"],
		["CARS AND TRACK", `${pack} by Kenney, CC0`],
		["SOUNDS", "engine and knocks by Kenney, CC0\ntyres by Landeplage, CC0"],
		["FONT", "Fredoka by The Fredoka Project Authors, OFL"],
	]) {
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
		entry.addChild(text(line, 24, "#ffffff"));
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

/**
 * @param app - the running application
 * @param name - the game's name
 * @param pack - the pack its pictures or models are from
 * @param depth - in front of the scene
 */
export const addTitle = (
	app: Application,
	name: string,
	pack: string,
	depth: number,
) => {
	const { world, viewport } = app;
	const { width, height } = viewport;
	const title = new Label(width / 2, height * 0.3, 120, "center", YELLOW);
	title.show(name);
	world.addChild(title, depth);

	const x = (width - BUTTON_WIDTH) / 2;
	const race = button(x, height * 0.62, {
		text: "RACE!",
		fontSize: 40,
		height: 80,
		hoverOffColor: "#ff7a2f",
		hoverOnColor: "#ff9350",
		pressedColor: "#d95f19",
		onClick: () => {
			state.change(state.PLAY);
		},
	});
	const credits = button(x, height * 0.62 + 100, {
		text: "CREDITS",
		onClick: () => {
			showCredits(app, pack, () => {
				credits.focus();
			});
		},
	});
	for (const item of [race, credits]) {
		item.floating = true;
		world.addChild(item, depth);
	}
	// Enter, or a gamepad's A, presses it, and the arrows go to the other
	race.focus();
	addKenneyCredit(app, "#ffffff", depth);
};
