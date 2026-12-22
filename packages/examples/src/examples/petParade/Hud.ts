/**
 * Pet Parade: the score, the clock, and the messages.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, Text } from "melonjs";
import { addKenneyCredit } from "../kenneyCredit";
import { FONT, INK } from "./constants";

/** in front of the scene: with a `Camera3d`, the smaller depth is closer */
const HUD_DEPTH = 1;

class Label extends Text {
	private shown = "";

	constructor(
		x: number,
		y: number,
		size: number,
		align: "left" | "center" | "right",
	) {
		super(x, y, {
			font: FONT,
			size,
			fillStyle: "#ffffff",
			strokeStyle: INK,
			lineWidth: 6,
			textAlign: align,
			textBaseline: "top",
			text: "",
		});
		// pinned to the screen
		this.floating = true;
	}

	/** Change the text. `setText` draws it again each time, so only if new. */
	show(text: string) {
		if (text !== this.shown) {
			this.shown = text;
			this.setText(text);
		}
	}
}

export class Hud {
	private readonly score: Label;
	private readonly clock: Label;
	private readonly banner: Label;
	private readonly hint: Label;

	constructor(app: Application) {
		const { width, height } = app.renderer;
		this.score = new Label(28, 22, 34, "left");
		this.clock = new Label(width - 28, 22, 34, "right");
		this.banner = new Label(width / 2, height / 2 - 70, 64, "center");
		this.hint = new Label(width / 2, height - 64, 24, "center");
		for (const label of [this.score, this.clock, this.banner, this.hint]) {
			app.world.addChild(label, HUD_DEPTH);
		}
		addKenneyCredit(app, "#ffffff", HUD_DEPTH);
	}

	showScore(found: number, total: number, seconds: number) {
		this.score.show(`Pets: ${found} / ${total}`);
		this.clock.show(`${Math.ceil(seconds)}s`);
	}

	/** A line at the bottom of the screen. */
	showHint(text: string) {
		this.hint.show(text);
	}

	/** Large, in the middle of the screen. */
	showBanner(text: string) {
		this.banner.show(text);
	}
}
