/**
 * melonJS — 3D Platformer: the heads-up display.
 *
 * The coins found in one corner, the time in the other, and the controls
 * along the bottom until the hero has moved: floating `Text` and a `Sprite`,
 * drawn over the 3D scene. The view is resized with the window, so the HUD
 * is laid out again whenever it changes (`layout`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Sprite, Text, Tween, type World } from "melonjs";
import { HUD_DEPTH, INK } from "../constants";

/** the look the HUD and the end-of-run card share */
export const HUD_STYLE = {
	font: "sans-serif",
	bold: true,
	size: 30,
	fillStyle: "#ffffff",
	strokeStyle: INK,
	lineWidth: 6,
};

const MARGIN = 18;
const ICON = 44;

/**
 * A time, as minutes and seconds.
 * @param ms - the time, in milliseconds
 * @returns for example "1:07.4"
 */
export const formatTime = (ms: number) => {
	const tenths = Math.floor(ms / 100);
	const minutes = Math.floor(tenths / 600);
	const seconds = Math.floor(tenths / 10) % 60;
	return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths % 10}`;
};

export class Hud {
	private readonly icon: Sprite;
	private readonly coins: Text;
	private readonly time: Text;
	private readonly hint: Text;
	private hintShown = true;

	/**
	 * Add the HUD to the world.
	 * @param world - the game world
	 */
	constructor(world: World) {
		this.icon = new Sprite(MARGIN, MARGIN, {
			image: "coinIcon",
			anchorPoint: { x: 0, y: 0 },
		});
		// the picture is 128 pixels across
		this.icon.scale(ICON / 128);
		this.coins = new Text(0, 0, { ...HUD_STYLE, text: "" });
		this.time = new Text(0, 0, { ...HUD_STYLE, textAlign: "right", text: "" });
		this.hint = new Text(0, 0, {
			...HUD_STYLE,
			size: 20,
			lineWidth: 5,
			textAlign: "center",
			textBaseline: "bottom",
			text: "",
		});
		for (const part of [this.icon, this.coins, this.time, this.hint]) {
			part.floating = true;
			world.addChild(part, HUD_DEPTH);
		}
	}

	/**
	 * Place the HUD for a view of this size.
	 * @param width - the view's width
	 * @param height - the view's height
	 */
	layout(width: number, height: number) {
		// x and y alone: each keeps the depth it was added at
		this.coins.pos.x = MARGIN + ICON + 10;
		this.coins.pos.y = MARGIN + 7;
		this.time.pos.x = width - MARGIN;
		this.time.pos.y = MARGIN + 7;
		this.hint.pos.x = width / 2;
		this.hint.pos.y = height - MARGIN;
	}

	/**
	 * Show the coins found and the time so far.
	 * @param coins - the coins found
	 * @param coinCount - how many there are
	 * @param ms - the time, in milliseconds
	 */
	show(coins: number, coinCount: number, ms: number) {
		this.coins.setText(`${coins} / ${coinCount}`);
		this.time.setText(formatTime(ms));
	}

	/**
	 * Say how the game is played, or nothing: the touch controls say it
	 * themselves.
	 * @param text - the controls, or an empty string
	 */
	setHint(text: string) {
		if (this.hintShown) {
			this.hint.setText(text);
		}
	}

	/** Fade the controls away, once the hero has found its feet. */
	hideHint() {
		if (!this.hintShown) {
			return;
		}
		this.hintShown = false;
		new Tween(this.hint).to({ alpha: 0 }, { duration: 600 }).start();
	}

	/** A coin was found: the counter's coin hops. */
	bump() {
		const hop = { y: MARGIN };
		new Tween(hop)
			.to({ y: MARGIN - 8 }, { duration: 90 })
			.yoyo(true)
			.repeat(1)
			.onUpdate(() => {
				this.icon.pos.y = hop.y;
			})
			.start();
	}
}
