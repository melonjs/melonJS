/**
 * melonJS — Solitaire: what the panel and the dialogs are made of.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	BitmapText,
	type Renderable,
	state,
	UIPanel,
	UITextButton,
} from "melonjs";
import { BOLD_FONT, FONT } from "../constants";

export const createLabel = (
	text: string,
	size: number,
	color: string,
	font = FONT,
) => {
	return new BitmapText(0, 0, { font, size, fillStyle: color, text });
};

/** A red button, for what the player most likely wants. */
export const createButton = (
	text: string,
	width: number,
	onClick: () => void,
) => {
	return new UITextButton(0, 0, {
		font: BOLD_FONT,
		fontSize: 20,
		text,
		width,
		height: 50,
		hoverOffColor: "#d1655b",
		hoverOnColor: "#e57f74",
		borderColor: "#00000000",
		onClick,
	});
};

/** One that deals the cards again. */
export const createNewGameButton = (text: string, width: number) => {
	return createButton(text, width, () => {
		state.reload();
	});
};

/** A dark button, for what is not about the game itself. */
export const createSmallButton = (
	text: string,
	width: number,
	onClick: () => void,
) => {
	return new UITextButton(0, 0, {
		font: FONT,
		fontSize: 20,
		text,
		width,
		height: 38,
		hoverOffColor: "#3a4d47",
		hoverOnColor: "#4d655e",
		borderColor: "#00000000",
		onClick,
	});
};

/** Things next to each other, or under each other. */
export const createGroup = (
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
