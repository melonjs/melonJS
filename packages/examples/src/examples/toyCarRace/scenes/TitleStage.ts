/**
 * Toy Car Race: the title screen, over a race between four computer drivers.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, type Camera3d, math, Stage, Tween } from "melonjs";
import { addTitle } from "../../racing/ui/title";
import { buildRace } from "../buildRace";
import { HUD_DEPTH, TABLE_MIDDLE, UNIT } from "../constants";
import { rival } from "../drivers";
import { setUpCamera } from "../view";

/** how the camera circles the table */
const PITCH = -0.6;
const DISTANCE = 52 * UNIT;
/** once round the table, in ms */
const ROUND = 70000;

export class TitleStage extends Stage {
	private camera!: Camera3d;
	/** how far round the table the camera is */
	yaw = 0;

	override onResetEvent(app: Application) {
		this.camera = setUpCamera(app);
		// a tween stops while the game is paused, as the cars do
		this.yaw = 0;
		new Tween(this).to(
			{ yaw: math.TAU },
			{ duration: ROUND, repeat: Number.POSITIVE_INFINITY, autoStart: true },
		);
		buildRace(app, [
			rival(0.1, 0.95),
			rival(-0.2, 0.86),
			rival(0.2, 0.92),
			rival(0, 0.98),
		]).start();

		addTitle(app, "Toy Car Race", "Toy Car Kit", HUD_DEPTH);
	}

	override update(dt: number) {
		this.camera.orbit(TABLE_MIDDLE, this.yaw, PITCH, DISTANCE);
		return super.update(dt);
	}
}
