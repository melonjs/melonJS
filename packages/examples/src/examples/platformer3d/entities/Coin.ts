/**
 * melonJS — 3D Platformer: a coin.
 *
 * It turns and bobs over its spot, and is picked up when the hero touches
 * it: its body is a sensor, a `Sphere` that reports the contact
 * (`onCollisionStart`) and stops nothing.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type Container, Sphere, Tween, Vector3d } from "melonjs";
import { BODIES } from "../constants/collision";
import { COIN_RADIUS, COIN_SCALE } from "../constants/pieces";
import { AXIS_Y, UNIT, yOf } from "../constants/world";
import type { Spot } from "../level/layout/types";
import { Piece } from "./Piece";

/** what a coin needs from the run it is in */
export interface CoinHost {
	/** count a coin picked up at this place */
	collect(at: Vector3d): void;
}

// a coin's middle is this far over its model's origin, its lower edge
const MIDDLE = 0.21 * COIN_SCALE * UNIT;
// and it hovers this far over the ground
const HOVER = 0.4 * UNIT;

export class Coin extends Piece {
	private readonly host: CoinHost;
	private readonly restY: number;
	private time: number;
	private taken = false;

	/**
	 * @param spot - the ground it hovers over
	 * @param host - the run it is in
	 */
	constructor(spot: Spot, host: CoinHost) {
		super(spot.x * UNIT, yOf(spot.top) - HOVER, "coin", COIN_SCALE);
		this.host = host;
		this.restY = this.pos.y;
		// each coin turns and bobs out of step with its neighbours
		this.time = (spot.x * 0.37 + spot.z * 0.61) * 1000;
		this.rotate(this.time * 0.003, AXIS_Y);
		this.bodyDef = {
			type: "static",
			isSensor: true,
			...BODIES.pickup,
			shapes: [new Sphere(0, -MIDDLE, 0, COIN_RADIUS)],
		};
	}

	/**
	 * Picked up, once: only the hero's body meets a coin's (see `BODIES`).
	 */
	onCollisionStart() {
		if (this.taken) {
			return;
		}
		this.taken = true;
		this.host.collect(new Vector3d(this.pos.x, this.pos.y, this.depth));
		// it jumps and thins away; `removeChild` waits for the frame's end
		new Tween(this.pos)
			.to(
				{ y: this.pos.y - 70 },
				{ duration: 260, easing: Tween.Easing.Quadratic.Out },
			)
			.start();
		new Tween(this)
			.to({ alpha: 0 }, { duration: 260 })
			.onComplete(() => {
				(this.ancestor as Container | undefined)?.removeChild(this);
			})
			.start();
	}

	override update(dt: number) {
		this.time += dt;
		this.rotate(dt * (this.taken ? 0.02 : 0.003), AXIS_Y);
		if (!this.taken) {
			this.pos.y = this.restY + Math.sin(this.time * 0.004) * 8;
		}
		return super.update(dt) || true;
	}
}
