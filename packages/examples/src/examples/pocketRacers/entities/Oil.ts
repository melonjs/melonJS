/**
 * Pocket Racers: a puddle of oil. A car that drives into it spins.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import type { TMXObject } from "melonjs";
import { COLLISION } from "../../racing/collision";
import { createPicture, shapesOf } from "./picture";

/** what a car knows it by */
export const OIL = "oil";

export const createOil = (settings: TMXObject) => {
	const oil = createPicture(settings);
	oil.name = OIL;
	oil.bodyDef = {
		type: "static",
		...COLLISION.item,
		// it stops nothing
		isSensor: true,
		shapes: shapesOf(settings, oil),
	};
	return oil;
};
