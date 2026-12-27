/**
 * Raptor Rush: what an alien shoots, a ball of plasma that flies low along the
 * lane. Jump over it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Mesh, Sphere, Trail3d } from "melonjs";
import { COLLISION, GROUND_Y, UNIT } from "../constants";

const RADIUS = 24;
/** in pixels per frame, as the physics counts */
const SPEED = 14;
/** where the mouth of an alien is */
const HEIGHT = 68;

export class Bolt extends Mesh {
	onHit = () => {};
	private tail: Trail3d | undefined;

	constructor() {
		super(0, GROUND_Y - HEIGHT, {
			model: "bolt",
			scale: UNIT,
			shadowGroundY: GROUND_Y,
		});
		this.name = "bolt";
		this.alwaysUpdate = true;
		this.bodyDef = {
			// it goes by its speed alone
			type: "dynamic",
			gravityScale: 0,
			isSensor: true,
			...COLLISION.danger,
			shapes: [new Sphere(0, 0, 0, RADIUS)],
		};
	}

	/** Fly at the raptor. */
	fly() {
		this.body.setVelocity(-SPEED, 0);
	}

	override onActivateEvent() {
		super.onActivateEvent();
		this.tail = new Trail3d(0, 0, {
			target: this,
			length: 14,
			lifetime: 240,
			width: RADIUS * 1.7,
			gradient: ["#d8ff8a", "#6dff4a", "#22c94a00"],
			blendMode: "additive",
			autoDestroyOnComplete: true,
		});
		this.parentApp.world.addChild(this.tail, 0);
	}

	override onDeactivateEvent() {
		super.onDeactivateEvent();
		// it fades away by itself
		if (this.tail) {
			this.tail.target = null;
		}
	}

	onCollisionStart() {
		this.onHit();
	}
}
