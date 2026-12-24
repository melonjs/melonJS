/**
 * The text over the race in the two racing games: the place, the lap, the clock,
 * and the messages.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, Tween } from "melonjs";
import { addKenneyCredit } from "../../kenneyCredit";
import { LAPS } from "../Race";
import { clockTime, placeName } from "./format";
import { Label } from "./Label";
import { WHITE, YELLOW } from "./theme";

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
		addKenneyCredit(app, WHITE, depth);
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

	/**
	 * A word in large letters in the middle of the screen.
	 * @param text - the word
	 * @param duration - how long it stays, in ms: until the next one when left out
	 */
	showBanner(text: string, duration = Number.POSITIVE_INFINITY) {
		const { banner } = this;
		banner.show(text);
		banner.setOpacity(1);
		if (Number.isFinite(duration)) {
			new Tween(banner).to(
				{ alpha: 0 },
				{ duration: 250, delay: duration, autoStart: true },
			);
		}
	}
}
