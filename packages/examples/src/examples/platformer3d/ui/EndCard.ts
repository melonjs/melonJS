/**
 * melonJS — 3D Platformer: the card shown at the flag.
 *
 * The time, the coins found, and a PLAY AGAIN button, which builds the stage
 * again with `state.reload()`. A `UIPanel` that lays its own children out
 * (`layout: "column"`) and sizes itself to them (`autoSize`); it is blocking,
 * so a press on it never reaches the game behind. The button is pressed by a
 * click, a touch, or the jump key or button it is bound to (`bindKey`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { state, Text, Tween, UIPanel, UITextButton } from "melonjs";
import { INK } from "../constants/look";
import { formatTime } from "./formatTime";

/** how a run ended */
export interface RunResult {
	time: number;
	coins: number;
	coinCount: number;
	falls: number;
}

// a view this wide has room for the card beside the hero
const WIDE_VIEW = 860;

export class EndCard extends UIPanel {
	/**
	 * @param result - how the run ended
	 */
	constructor(result: RunResult) {
		super(0, 0, {
			// the panel lays its children out in a column, centred, and takes
			// the size they need: these two are where it starts from
			width: 0,
			height: 0,
			layout: "column",
			align: "center",
			padding: 22,
			gap: 12,
			autoSize: true,
			fillColor: "#5a4fcf",
			borderColor: "#ffd84a",
			borderWidth: 4,
			radius: 22,
			shadowColor: "rgba(40, 20, 90, 0.35)",
			shadowOffsetY: 8,
			shadowBlur: 16,
			blocking: true,
		});
		const { time, coins, coinCount, falls } = result;
		// the flag alone, every coin, or every coin and never a fall
		let title = "YOU MADE IT!";
		if (coins === coinCount) {
			title = falls === 0 ? "PERFECT RUN!" : "EVERY COIN!";
		}

		// added top to bottom: the layout places them in that order
		this.line(title, 32);
		this.line(formatTime(time), 46, "#ffd84a");
		this.line(`coins ${coins} / ${coinCount}`, 22);
		this.line(
			falls === 0 ? "without a fall" : `${falls} fall${falls > 1 ? "s" : ""}`,
			17,
			"#d6d0ff",
		);
		this.addChild(
			new UITextButton(0, 0, {
				width: 230,
				height: 50,
				font: "sans-serif",
				fontSize: 22,
				text: "PLAY AGAIN",
				labelFillStyle: "#ffffff",
				hoverOffColor: "#f08a3c",
				hoverOnColor: "#f6a23f",
				pressedColor: "#c86e1c",
				borderColor: "#8a4310",
				hoverScale: 1.05,
				pressScale: 0.95,
				// the jump key, and so the pad's and the touch button too
				bindKey: "jump",
				// the stage is built again, once this frame is done with the world
				onClick: () => {
					state.reload();
				},
			}),
		);
	}

	/**
	 * Place the card in a view of this size, clear of the hero in the middle
	 * of it: to its right in a wide view, above it in a narrow one.
	 * @param width - the view's width
	 * @param height - the view's height
	 */
	place(width: number, height: number) {
		// `width` and `height` are what the layout sized the card to
		if (width >= WIDE_VIEW) {
			this.pos.x = width / 2 + 120;
			this.pos.y = (height - this.height) / 2;
		} else {
			this.pos.x = (width - this.width) / 2;
			this.pos.y = 84;
		}
	}

	/** Drop in from above the view. */
	dropIn() {
		const to = this.pos.y;
		this.pos.y = -this.height;
		new Tween(this.pos)
			.to({ y: to }, { duration: 520, easing: Tween.Easing.Back.Out })
			.start();
	}

	/**
	 * A line of text, the next one down the card.
	 * @param text - what it says
	 * @param size - its size, in pixels
	 * @param fill - its colour
	 */
	private line(text: string, size: number, fill = "#ffffff") {
		this.addChild(
			new Text(0, 0, {
				font: "sans-serif",
				bold: true,
				size,
				fillStyle: fill,
				strokeStyle: INK,
				// an outline on the big lines only
				lineWidth: size > 30 ? 6 : 0,
				text,
			}),
		);
	}
}
