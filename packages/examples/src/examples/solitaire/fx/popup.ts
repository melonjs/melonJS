/**
 * melonJS — Solitaire: the points that pop up where a card is put.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { BitmapText, type Renderer, Tween } from "melonjs";
import { BOLD_FONT } from "../constants";

const GAINED_COLOR = "#ffd23f";
const LOST_COLOR = "#ff7a86";

/** dark, for the points to be read over a white card */
const LABEL_COLOR = "#141d1bf0";
const PADDING = 10;

/** Points that rise and fade away. */
export class Popup extends BitmapText {
	constructor(x: number, y: number, points: number) {
		super(x, y, {
			font: BOLD_FONT,
			size: 4,
			textAlign: "center",
			text: points > 0 ? `+${points}` : String(points),
			fillStyle: points > 0 ? GAINED_COLOR : LOST_COLOR,
		});
	}

	override onActivateEvent() {
		new Tween(this).to({ alpha: 0 }, { duration: 250, delay: 600 }).start();
		// the last of the two to end, so that none is left to move it once gone
		new Tween(this.pos)
			.to(
				{ y: this.pos.y - 60 },
				{ duration: 900, easing: Tween.Easing.Cubic.Out },
			)
			.onComplete(() => {
				this.parentApp.world.removeChild(this);
			})
			.start();
	}

	override draw(renderer: Renderer) {
		const { left, top, width, height } = this.getBounds();
		renderer.setColor(LABEL_COLOR);
		renderer.fillRoundRect(
			left - PADDING,
			top - PADDING,
			width + PADDING * 2,
			height + PADDING * 2,
			PADDING,
		);
		super.draw(renderer);
	}
}
