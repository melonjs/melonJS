/**
 * Toy Car Race: the title screen, over a race between four computer drivers.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, type Camera3d, Stage } from "melonjs";
import { addTitle } from "../racing/title";
import { buildRace } from "./buildRace";
import { HUD_DEPTH, TABLE_MIDDLE, UNIT } from "./constants";
import { rival } from "./drivers";
import { setUpCamera } from "./view";

/** how the camera circles the table */
const PITCH = -0.6;
const DISTANCE = 52 * UNIT;
const TURN_RATE = 0.09;

export class TitleStage extends Stage {
	private camera!: Camera3d;
	private yaw = 0;

	override onResetEvent(app: Application) {
		this.camera = setUpCamera(app);
		buildRace(app, [
			rival(0.1, 0.95),
			rival(-0.2, 0.86),
			rival(0.2, 0.92),
			rival(0, 0.98),
		]).start();

		addTitle(app, "Toy Car Race", "Toy Car Kit", HUD_DEPTH);
	}

	override update(dt: number) {
		this.yaw += (TURN_RATE * dt) / 1000;
		this.camera.orbit(TABLE_MIDDLE, this.yaw, PITCH, DISTANCE);
		return super.update(dt);
	}
}
