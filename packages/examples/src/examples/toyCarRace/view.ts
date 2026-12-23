/**
 * Toy Car Race: the camera, high behind the car in the race, and circling the
 * table on the title screen.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, audio, Camera3d } from "melonjs";
import type { Racer } from "../racing/Race";
import { followCar } from "../racing/view";
import { UNIT } from "./constants";

/** a long lens: the scene looks small, like the toys it is made of */
const FOV = 0.4;
const FAR = 90 * UNIT;
/** beyond the table, which fades into it */
const HORIZON = "#cfe6ea";

const HEIGHT = 13 * UNIT;
const BACK = 17 * UNIT;
const PITCH = -0.56;

export const setUpCamera = ({ viewport, renderer }: Application) => {
	if (!(viewport instanceof Camera3d)) {
		throw new Error("Toy Car Race needs a Camera3d.");
	}
	viewport.fov = FOV;
	viewport.setClipPlanes(UNIT, FAR);
	renderer.backgroundColor.parseCSS(HORIZON);
	viewport.setFog({ near: FAR * 0.45, far: FAR * 0.95 });
	return viewport;
};

export const followFromBehind = (camera: Camera3d, car: Racer) => {
	camera.setFollowOffset(0, -HEIGHT, -BACK);
	followCar(camera, car);
	camera.pitch = PITCH;
	// what is as far as the player's car is heard at its loudest
	audio.setSpatialDefaults({ refDistance: Math.hypot(HEIGHT, BACK) });
};
