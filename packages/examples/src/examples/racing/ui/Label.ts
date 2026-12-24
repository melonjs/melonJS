/**
 * Text pinned to the screen: the HUD of the two racing games, and their names.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Text } from "melonjs";
import { FONT, INK, WHITE } from "./theme";

export class Label extends Text {
	private shown = "";

	constructor(
		x: number,
		y: number,
		size: number,
		align: "left" | "center" | "right",
		fillStyle = WHITE,
	) {
		super(x, y, {
			font: FONT,
			size,
			fillStyle,
			strokeStyle: INK,
			lineWidth: Math.max(5, size / 9),
			textAlign: align,
			textBaseline: "middle",
			text: "",
		});
		this.floating = true;
	}

	/** Change the text. `setText` draws it again each time, so only when it is new. */
	show(text: string) {
		if (text !== this.shown) {
			this.shown = text;
			this.setText(text);
		}
	}
}
