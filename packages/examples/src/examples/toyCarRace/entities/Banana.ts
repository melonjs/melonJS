/**
 * Toy Car Race: a banana. A car that drives over it spins.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type CollisionResponse, math, Sphere, type Vector3d } from "melonjs";
import { COLLISION } from "../../racing/collision";
import { UNIT } from "../constants";
import { Car } from "./Car";
import { KitModel } from "./KitModel";

export class Banana extends KitModel {
	constructor(position: Vector3d) {
		super("item-banana", position, math.randomFloat(0, math.TAU));
		this.bodyDef = {
			type: "static",
			...COLLISION.item,
			// it stops nothing
			isSensor: true,
			shapes: [new Sphere(0, -0.1 * UNIT, 0, 0.14 * UNIT)],
		};
	}

	onCollisionStart(_response: CollisionResponse, other: unknown) {
		if (other instanceof Car) {
			other.spin();
		}
	}
}
