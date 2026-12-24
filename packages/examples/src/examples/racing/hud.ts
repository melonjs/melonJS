/**
 * The two racing games' text: the place, the lap, the clock, and the messages.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, Text, Tween } from "melonjs";
import { addKenneyCredit } from "../kenneyCredit";
import { LAPS } from "./Race";

/** the name the font is loaded under */
export const FONT = "Fredoka";
/** to add to the preload list */
export const FONT_ASSET = {
	name: FONT,
	type: "fontface",
	src: `${import.meta.env.BASE_URL}assets/petParade/font/Fredoka.woff2`,
};
/** the outline of the text */
export const INK = "#2c2f4a";
export const YELLOW = "#ffd84a";

const PLACES = ["1st", "2nd", "3rd", "4th"];

export const placeName = (place: number) => {
	return PLACES[place - 1];
};

/** Text pinned to the screen. */
export class Label extends Text {
	private shown = "";

	constructor(
		x: number,
		y: number,
		size: number,
		align: "left" | "center" | "right",
		fillStyle = "#ffffff",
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

	/** Change the text. `setText` draws it again each time, so only if new. */
	show(text: string) {
		if (text !== this.shown) {
			this.shown = text;
			this.setText(text);
		}
	}
}

/** A time in ms, as 1:02.3 */
export const clockTime = (ms: number) => {
	// round to tenths first so 59.96s is 1:00.0 and not 0:60.0
	const tenths = Math.round(ms / 100);
	const rest = ((tenths % 600) / 10).toFixed(1).padStart(4, "0");
	return `${Math.floor(tenths / 600)}:${rest}`;
};

export class Hud {
	private readonly place: Label;
	private readonly lap: Label;
	private readonly clock: Label;
	private readonly banner: Label;
	private readonly hint: Label;

	/**
	 * @param app - the running application
	 * @param depth - in front of the scene
	 */
	constructor(app: Application, depth: number) {
		const { width, height } = app.viewport;
		this.place = new Label(30, 58, 72, "left", YELLOW);
		this.lap = new Label(width - 30, 42, 34, "right");
		this.clock = new Label(width - 30, 86, 28, "right");
		this.banner = new Label(width / 2, height * 0.36, 110, "center", YELLOW);
		this.hint = new Label(width / 2, height - 54, 26, "center");
		for (const label of [
			this.place,
			this.lap,
			this.clock,
			this.banner,
			this.hint,
		]) {
			app.world.addChild(label, depth);
		}
		addKenneyCredit(app, "#ffffff", depth);
	}

	showRace(place: number, lap: number, time: number) {
		this.place.show(placeName(place));
		this.lap.show(`Lap ${lap} / ${LAPS}`);
		this.clock.show(clockTime(time));
	}

	/** A line at the bottom of the screen. */
	showHint(text: string) {
		this.hint.show(text);
	}

	/** Large, in the middle of the screen, for a moment or until the next. */
	showBanner(text: string, ms = Number.POSITIVE_INFINITY) {
		const { banner } = this;
		banner.show(text);
		banner.setOpacity(1);
		if (Number.isFinite(ms)) {
			new Tween(banner).to(
				{ alpha: 0 },
				{ duration: 250, delay: ms, autoStart: true },
			);
		}
	}
}
