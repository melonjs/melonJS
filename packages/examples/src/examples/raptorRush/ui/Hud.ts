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
	/**
	 * @param name - what the inspector lists it as
	 * @param size - a ratio of the size the letters have in the picture
	 */
	constructor(
		name: string,
		x: number,
		y: number,
		font: string,
		textAlign: "left" | "center" | "right",
		text: string,
		fillStyle = WHITE,
		size = 1,
	) {
		super(x, y, {
			font,
			size,
			fillStyle,
			textAlign,
			textBaseline: "middle",
			text,
		});
		this.name = name;
		// pinned to the screen
		this.floating = true;
	}
}

export class Hud {
	private readonly score: Label;
	private readonly coins: Label;
	private readonly hop: Tween;
	private best: Label | undefined;
	/** what is said for a while: made when it shows, destroyed when it goes */
	private messages: Label[] = [];
	private fading: Tween | undefined;

	constructor(private readonly app: Application) {
		const { body } = FONTS;
		const { width } = app.viewport;
		this.score = this.add(
			new Label("score", width - 30, TOP, body, "right", ""),
		);
		this.coins = this.add(
			new Label("coins", 30, TOP, body, "left", "", YELLOW, 0.8),
		);
		this.hop = new Tween(this.coins.pos);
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

	/** Nothing until there is a best score. */
	showBest(best: number) {
		if (best > 0) {
			this.best ??= this.add(
				new Label(
					"best",
					this.app.viewport.width - 30,
					82,
					FONTS.small,
					"right",
					"",
				),
			);
			this.best.setText(`best ${best}`);
		}
	}

	showTitle() {
		const { width, height } = this.app.viewport;
		this.write("Raptor Rush", `${JUMP} to run, hold to jump higher`);
		this.messages.push(
			this.add(
				new Label(
					"credits",
					width / 2,
					height - 26,
					FONTS.small,
					"center",
					"made with melonJS · Spine characters by Esoteric Software · music by madmakingmistery",
					WHITE,
					0.65,
				),
			),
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
		this.fading?.stop();
		for (const message of this.messages) {
			this.app.world.removeChildNow(message);
		}
		this.messages = [];
	}

	/** A word that goes away by itself. */
	flash(text: string) {
		const word = this.write(text);
		this.fading = new Tween(word)
			.to({ alpha: 0 }, { duration: 350, delay: 900 })
			.onComplete(() => {
				this.clear();
			})
			.start();
	}

	/** A large word, and a line under it, in place of the ones before. */
	private write(text: string, hint?: string) {
		this.clear();
		const { width, height } = this.app.viewport;
		const banner = this.add(
			new Label(
				"banner",
				width / 2,
				height * 0.24,
				FONTS.title,
				"center",
				text,
			),
		);
		this.messages.push(banner);
		if (hint !== undefined) {
			this.messages.push(
				this.add(
					new Label(
						"hint",
						width / 2,
						height * 0.38,
						FONTS.body,
						"center",
						hint,
						WHITE,
						0.65,
					),
				),
			);
		}
		return banner;
	}

	private add(label: Label) {
		this.app.world.addChild(label, HUD_DEPTH);
		return label;
	}
}
