/**
 * The player drives a car with the controls.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { input } from "melonjs";
import type { Driver } from "../Race";

export const player: Driver = (car, dt) => {
	car.drive(input.getAxis("brake", "gas"), input.getAxis("left", "right"), dt);
};
