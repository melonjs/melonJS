/**
 * Raptor Rush: the score, the title, and the messages.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, BitmapText, device, Tween } from "melonjs";
import { FONTS } from "../constants";

/** in front of the scene: with a `Camera3d`, the smaller depth is closer */
const HUD_DEPTH = 1;

/** the line the score and the coins are on */
const TOP = 40;

const WHITE = "#ffffff";
const YELLOW = "#ffd23e";
const JUMP = device.touch ? "tap" : "press space";

/** Text from a picture of its letters: cheap to change, as a score does. */
class Label extends BitmapText {
	/** @param size - a ratio of the size the letters have in the picture */
	constructor(
		x: number,
		y: number,
		font: string,
		textAlign: "left" | "center" | "right",
		fillStyle = WHITE,
		size = 1,
	) {
		super(x, y, {
			font,
			size,
			fillStyle,
			textAlign,
			textBaseline: "middle",
			text: "",
		});
		// pinned to the screen
		this.floating = true;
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
		const middle = width / 2;
		const { title, body, small } = FONTS;
		this.score = new Label(width - 30, TOP, body, "right");
		this.best = new Label(width - 30, 82, small, "right");
		this.coins = new Label(30, TOP, body, "left", YELLOW, 0.8);
		this.banner = new Label(middle, height * 0.24, title, "center");
		this.hint = new Label(middle, height * 0.38, body, "center", WHITE, 0.65);
		this.credits = new Label(middle, height - 26, small, "center", WHITE, 0.65);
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
		this.score.setText(`${score}`.padStart(5, "0"));
		this.coins.setText(`${coins} ${coins === 1 ? "coin" : "coins"}`);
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
		this.best.setText(best > 0 ? `best ${best}` : "");
	}

	showTitle() {
		this.write("Raptor Rush", `${JUMP} to run, hold to jump higher`);
		this.credits.setText(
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
		this.credits.setText("");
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
		this.banner.setText(banner);
		this.hint.setText(hint);
	}
}
