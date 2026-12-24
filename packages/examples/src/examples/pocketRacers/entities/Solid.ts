/**
 * Pocket Racers: what is in the way of the cars: a stand, a tent, a barrier, a rock.
 * Trees are too, but for their leaves: only the trunk is drawn as solid in Tiled.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import type { TMXObject } from "melonjs";
import { COLLISION } from "../../racing/collision";
import { createPicture, shapesOf } from "./picture";

export const createSolid = (settings: TMXObject) => {
	const solid = createPicture(settings);
	solid.bodyDef = {
		type: "static",
		...COLLISION.scenery,
		shapes: shapesOf(settings, solid),
	};
	return solid;
};
