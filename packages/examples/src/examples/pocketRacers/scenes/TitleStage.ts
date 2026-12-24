/**
 * Pocket Racers: the title screen, over a race between four computer drivers.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, level, Stage, state } from "melonjs";
import type { Racer } from "../../racing/Race";
import { addTitle } from "../../racing/ui/title";
import { holdWhileSpinning } from "../../racing/view";
import { buildRace } from "../buildRace";
import { DEPTH } from "../constants";
import { rival } from "../drivers";
import { followFromAbove } from "../view";

export class TitleStage extends Stage {
	private app!: Application;
	/** the car the view follows, as it does the player's in the race */
	private car: Racer | undefined;

	override onResetEvent(app: Application) {
		this.app = app;
		level.load("circuit", {
			container: app.world,
			onLoaded: () => {
				const race = buildRace(app, [
					rival(0, 0.98),
					rival(-30, 0.92),
					rival(30, 0.95),
					rival(0, 0.86),
				]);
				race.start();
				this.car = race.cars[0];
				// in the middle: between the name and the buttons
				followFromAbove(app.viewport, this.car, 0);
				addTitle(app, "Pocket Racers", "Racing Pack", DEPTH.hud);
			},
		});
	}

	override update(dt: number) {
		if (this.car !== undefined && !state.isPaused()) {
			holdWhileSpinning(this.app.viewport, this.car);
		}
		return super.update(dt);
	}

	override onDestroyEvent() {
		this.car = undefined;
	}
}
