/**
 * Toy Car Race: the race. What happens in it is in `racing/scenes/RaceStage.ts`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import type { Application } from "melonjs";
import { player } from "../../racing/drivers/player";
import { RaceStage } from "../../racing/scenes/RaceStage";
import { buildRace } from "../buildRace";
import { HUD_DEPTH } from "../constants";
import { rival } from "../drivers";
import { followFromBehind, setUpCamera } from "../view";

export class ToyRaceStage extends RaceStage {
	constructor() {
		super(HUD_DEPTH, rival(0, 0.8));
	}

	override onResetEvent(app: Application) {
		const race = buildRace(app, [
			player,
			rival(-0.2, 0.86),
			rival(0.2, 0.92),
			rival(0, 0.98),
		]);
		followFromBehind(setUpCamera(app), race.cars[0]);
		this.lineUp(app, race);
	}
}
