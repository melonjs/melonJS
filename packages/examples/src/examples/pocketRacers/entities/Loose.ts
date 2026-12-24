/**
 * Pocket Racers: cones, tyres and barrels. A car sends them flying, and the ground stops
 * them.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import type { TMXObject } from "melonjs";
import { COLLISION } from "../../racing/collision";
import { createPicture, shapesOf } from "./picture";

export const createLoose = (settings: TMXObject) => {
	const loose = createPicture(settings);
	loose.bodyDef = {
		type: "dynamic",
		...COLLISION.loose,
		shapes: shapesOf(settings, loose),
		// light, bouncy, and slowed down by the ground
		density: 0.15,
		restitution: 0.6,
		frictionAir: 2.5,
	};
	return loose;
};
