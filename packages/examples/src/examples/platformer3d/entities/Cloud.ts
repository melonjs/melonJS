/**
 * melonJS — 3D Platformer: the clouds.
 *
 * Most drift round the level as scenery, with no body at all. One is bouncy:
 * its body is a sensor `Box3d`, and a hero coming down onto it is thrown
 * back up, high enough to reach the ledge above.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Box3d, Mesh, type Renderable, Tween } from "melonjs";
import { piece } from "../assets";
import { AXIS_Y, UNIT, yOf } from "../constants";
import type { Spot } from "../level/layout";
import type { Hero } from "./Hero";

// a drifting cloud turns back this far from where it started, in units
const DRIFT_RANGE = 6;

/** A cloud that drifts back and forth along x: scenery. */
export class Cloud extends Mesh {
	private readonly startX: number;
	private readonly speed: number;
	private time: number;

	/**
	 * @param spot - where it starts; `top` is the height of its top
	 * @param size - how many times the model's size it is
	 * @param drift - how fast it drifts
	 */
	constructor(spot: Spot, size: number, drift: number) {
		super(spot.x * UNIT, yOf(spot.top - size), {
			...piece("cloud", size),
			castGroundShadow: false,
		});
		this.startX = this.pos.x;
		this.speed = drift;
		this.time = spot.z * 700;
		this.rotate(spot.x + spot.z, AXIS_Y);
		// it keeps drifting while out of sight
		this.alwaysUpdate = true;
	}

	override update(dt: number) {
		this.time += dt;
		this.pos.x =
			this.startX +
			Math.sin(this.time * 0.0004 * this.speed * 10) * DRIFT_RANGE * UNIT;
		return super.update(dt) || true;
	}
}

// how many times the model's size the bouncy cloud is, across and in height
const BOUNCY_SIZE = 1.7;

/** The cloud that throws the hero up. */
export class BouncyCloud extends Mesh {
	private squashing = false;

	/**
	 * @param spot - where it is; `top` is the height of its top
	 */
	constructor(spot: Spot) {
		super(spot.x * UNIT, yOf(spot.top - BOUNCY_SIZE * 0.6), {
			...piece("cloud", BOUNCY_SIZE),
			castGroundShadow: false,
		});
		// a little flatter than the others: a cushion
		this.scale(1, 0.6, 1);
		// rosy, to tell it from the scenery
		this.tint.setColor(255, 205, 225);
		const across = BOUNCY_SIZE * UNIT;
		const height = BOUNCY_SIZE * 0.6 * UNIT;
		this.bodyDef = {
			type: "static",
			isSensor: true,
			shapes: [
				new Box3d(0, -height / 2, 0, across * 0.9, height, across * 0.9),
			],
		};
	}

	/**
	 * Throw the hero back up as it comes down onto the cloud.
	 * @param _response - the contact
	 * @param other - what touches it
	 */
	onCollisionActive(_response: unknown, other: Renderable) {
		if (other.name !== "hero" || this.squashing) {
			return;
		}
		(other as Hero).bounce();
		// squashed by the landing, and springing back
		this.squashing = true;
		const squash = { amount: 1 };
		let last = 1;
		new Tween(squash)
			.to(
				{ amount: 0.6 },
				{ duration: 110, easing: Tween.Easing.Quadratic.Out },
			)
			.yoyo(true)
			.repeat(1)
			.onUpdate(() => {
				// `scale` multiplies what is there: apply the change only
				this.scale(1, squash.amount / last, 1);
				last = squash.amount;
			})
			.onComplete(() => {
				this.scale(1, 1 / last, 1);
				this.squashing = false;
			})
			.start();
	}
}
