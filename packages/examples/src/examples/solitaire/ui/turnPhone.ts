/**
 * melonJS — Solitaire: what hides the table while a phone is held upright.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { BitmapText, UIPanel } from "melonjs";
import { BOLD_FONT } from "../constants";

/** The table is wide: it is played with the phone on its side. */
export class TurnPhone extends UIPanel {
	constructor(width: number, height: number) {
		super(0, 0, {
			width,
			height,
			fillColor: "#1f2b28",
			borderColor: null,
			modal: true,
		});
		const words = new BitmapText(width / 2, height / 2, {
			font: BOLD_FONT,
			// the whole table is as wide as the phone: only large words can be read
			size: 12,
			fillStyle: "#8fd14f",
			textAlign: "center",
			textBaseline: "middle",
			text: "PLEASE TURN\nYOUR PHONE",
		});
		this.addChild(words);
	}
}
