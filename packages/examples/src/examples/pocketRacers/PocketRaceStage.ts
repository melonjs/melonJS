/**
 * Pocket Racers: the race. What happens in it is in `racing/RaceStage.ts`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, level } from "melonjs";
import { player } from "../racing/drivers";
import { RaceStage } from "../racing/RaceStage";
import { buildRace } from "./buildRace";
import { DEPTH } from "./constants";
import { rival } from "./drivers";
import { followFromAbove } from "./view";

/** how far ahead of the car the camera looks */
const LOOK_AHEAD = 190;

export class PocketRaceStage extends RaceStage {
	constructor() {
		super(DEPTH.hud, rival(0, 0.8));
	}

	override onResetEvent(app: Application) {
		level.load("circuit", {
			container: app.world,
			onLoaded: () => {
				const race = buildRace(app, [
					player,
					rival(-30, 0.86),
					rival(30, 0.92),
					rival(0, 0.98),
				]);
				followFromAbove(app.viewport, race.cars[0], LOOK_AHEAD);
				this.lineUp(app, race);
			},
		});
	}
}
