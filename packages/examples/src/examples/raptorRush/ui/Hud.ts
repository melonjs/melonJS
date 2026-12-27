/**
 * Raptor Rush: the score, the title, and the messages.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, device, Text, Tween } from "melonjs";
import { FONT, INK } from "../constants";

/** in front of the scene: with a `Camera3d`, the smaller depth is closer */
const HUD_DEPTH = 1;

/** the line the score and the coins are on */
const TOP = 40;

const WHITE = "#ffffff";
const YELLOW = "#ffd23e";
const JUMP = device.touch ? "tap" : "press space";

class Label extends Text {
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
			lineWidth: Math.max(4, size / 8),
			textAlign: align,
			textBaseline: "middle",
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
	private readonly coins: Label;
	private readonly best: Label;
	private readonly banner: Label;
	private readonly hint: Label;
	private readonly credits: Label;
	private readonly hop: Tween;
	private fading: Tween | undefined;

	constructor(app: Application) {
		const { width, height } = app.viewport;
		this.score = new Label(width - 30, TOP, 40, "right");
		this.best = new Label(width - 30, 82, 20, "right");
		this.coins = new Label(30, TOP, 32, "left", YELLOW);
		this.banner = new Label(width / 2, height * 0.24, 96, "center", YELLOW);
		this.hint = new Label(width / 2, height * 0.38, 26, "center");
		this.credits = new Label(width / 2, height - 26, 13, "center");
		this.hop = new Tween(this.coins.pos);
		for (const label of [
			this.score,
			this.best,
			this.coins,
			this.banner,
			this.hint,
			this.credits,
		]) {
			app.world.addChild(label, HUD_DEPTH);
		}
	}

	showScore(score: number, coins: number) {
		this.score.show(`${score}`.padStart(5, "0"));
		this.coins.show(`${coins} ${coins === 1 ? "coin" : "coins"}`);
	}

	/** The coin that was just taken lands in the count. */
	hopCoins() {
		this.coins.pos.y = TOP - 12;
		this.hop.stop().to(
			{ y: TOP },
			{
				duration: 260,
				easing: Tween.Easing.Bounce.Out,
				autoStart: true,
			},
		);
	}

	showBest(best: number) {
		this.best.show(best > 0 ? `best ${best}` : "");
	}

	showTitle() {
		this.write("Raptor Rush", `${JUMP} to run, hold to jump higher`);
		this.credits.show(
			"made with melonJS · Spine characters by Esoteric Software · music by madmakingmistery",
		);
	}

	showResult(score: number, isBest: boolean) {
		this.write(
			isBest ? "New best!" : "Extinct!",
			`${score} points · ${JUMP} to run again`,
		);
	}

	/** Out of the way: the run is on. */
	clear() {
		this.write("", "");
		this.credits.show("");
	}

	/** A word that goes away by itself. */
	flash(text: string) {
		this.write(text, "");
		this.fading = new Tween(this.banner).to(
			{ alpha: 0 },
			{ duration: 350, delay: 900, autoStart: true },
		);
	}

	private write(banner: string, hint: string) {
		// a word that was going away must not take this one with it
		this.fading?.stop();
		this.banner.setOpacity(1);
		this.banner.show(banner);
		this.hint.show(hint);
	}
}
