/**
 * The two racing games' camera. It turns with the car, which always drives up
 * the screen: its left is on the left, whichever way it goes.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import type { Camera2d } from "melonjs";
import type { Racer } from "./Race";

/** how soon it moves, and turns, with the car: 1 is at once */
const DAMPING = 0.2;
const TURN_DAMPING = 0.04;

export const followCar = (camera: Camera2d, car: Racer) => {
	camera.followRotation = true;
	camera.rotationDamping = TURN_DAMPING;
	camera.follow(car, camera.AXIS.BOTH, DAMPING);
};

/** While the car spins out of control, the view holds still. */
export const holdWhileSpinning = (camera: Camera2d, car: Racer) => {
	camera.rotationDamping = car.spinning ? 0 : TURN_DAMPING;
};
