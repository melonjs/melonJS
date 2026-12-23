/**
 * Pocket Racers: the camera of the race, and of the title screen.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import type { Camera2d } from "melonjs";
import type { Racer } from "../racing/Race";
import { followCar } from "../racing/view";

const ZOOM = 0.8;
/** how far it leans back, to see the road ahead go away from it */
const PITCH = 0.6;

/** @param lookAhead - how far ahead of the car, in pixels: 0 has it in the middle */
export const followFromAbove = (
	camera: Camera2d,
	car: Racer,
	lookAhead: number,
) => {
	camera.zoom = ZOOM;
	camera.pitch = PITCH;
	camera.offset.set(0, -lookAhead);
	followCar(camera, car);
};
