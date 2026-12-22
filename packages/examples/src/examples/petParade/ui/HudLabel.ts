/**
 * melonJS — Pet Parade: a line of the HUD, white with a dark outline.
 *
 * A `Text` left `floating`: drawn in screen space, pinned there whatever the
 * 3D camera does.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Text } from "melonjs";
import { INK } from "../constants";

export class HudLabel extends Text {
	/**
	 * @param x - where it goes on screen
	 * @param y - where it goes on screen: its top
	 * @param size - its font size, in pixels
	 * @param align - which end of the text `x` is
	 */
	constructor(
		x: number,
		y: number,
		size: number,
		align: "left" | "center" | "right" = "left",
	) {
		super(x, y, {
			font: "Arial Rounded MT Bold, Arial, sans-serif",
			size,
			bold: true,
			fillStyle: "#ffffff",
			strokeStyle: INK,
			lineWidth: 6,
			textAlign: align,
			textBaseline: "top",
			text: "",
		});
		this.floating = true;
	}
}
