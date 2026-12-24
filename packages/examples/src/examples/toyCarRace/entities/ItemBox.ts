/**
 * Toy Car Race: a box that gives a push to the car that drives into it, and comes back
 * later.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type CollisionResponse, Sphere, timer, type Vector3d } from "melonjs";
import { COLLISION } from "../../racing/collision";
import { UNIT } from "../constants";
import { Car } from "./Car";
import { KitModel } from "./KitModel";

/** how long it is gone for, in ms */
const BACK_AFTER = 4000;
/** how fast it turns, in radians a second */
const TURN = 1.4;

export class ItemBox extends KitModel {
	private taken = false;
	private backTimer = 0;

	constructor(position: Vector3d) {
		super("item-box", position);
		this.bodyDef = {
			type: "static",
			...COLLISION.item,
			// it stops nothing
			isSensor: true,
			shapes: [new Sphere(0, -0.25 * UNIT, 0, 0.3 * UNIT)],
		};
	}

	override onDeactivateEvent() {
		timer.clearTimeout(this.backTimer);
	}

	onCollisionStart(_response: CollisionResponse, other: unknown) {
		if (other instanceof Car && !this.taken) {
			other.turbo();
			this.setTaken(true);
			this.backTimer = timer.setTimeout(() => {
				this.setTaken(false);
			}, BACK_AFTER);
		}
	}

	override update(dt: number) {
		this.yaw += (TURN * dt) / 1000;
		return super.update(dt) || true;
	}

	private setTaken(taken: boolean) {
		this.taken = taken;
		this.setOpacity(taken ? 0 : 1);
	}
}
