/**
 * Toy Car Race: a cone, light enough to be sent flying.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { ConvexHull3d, type Vector3d } from "melonjs";
import { COLLISION } from "../../racing/collision";
import { KitModel } from "./KitModel";

export class Cone extends KitModel {
	constructor(position: Vector3d) {
		super("item-cone", position);
		this.bodyDef = {
			type: "dynamic",
			...COLLISION.loose,
			shapes: [ConvexHull3d.fromMesh(this)],
			density: 0.15,
			friction: 0.6,
		};
	}
}
