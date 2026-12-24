/**
 * The two racing games' buttons.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { UITextButton, type UITextButtonSettings } from "melonjs";
import { FONT, INK, WHITE } from "./theme";

export const BUTTON_WIDTH = 260;

export const button = (
	x: number,
	y: number,
	settings: Partial<UITextButtonSettings>,
) => {
	return new UITextButton(x, y, {
		font: FONT,
		fontSize: 28,
		width: BUTTON_WIDTH,
		height: 58,
		labelFillStyle: WHITE,
		hoverOffColor: "#4a5a8c",
		hoverOnColor: "#6072ab",
		pressedColor: "#3a4770",
		borderColor: INK,
		hoverScale: 1.06,
		pressScale: 0.94,
		...settings,
	});
};
