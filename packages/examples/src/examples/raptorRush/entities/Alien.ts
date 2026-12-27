/**
 * Raptor Rush: an alien, which runs at the raptor. Landed on, it is squashed;
 * met head on, it ends the run. An armed one shoots first, then runs away.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import Spine from "@melonjs/spine-plugin";
import { Box3d } from "melonjs";
import { COLLISION, GROUND_Y } from "../constants";
import type { Raptor } from "./Raptor";

const SCALE = 0.46;
/** it is stomped by a raptor whose feet are above this */
const STOMP_HEIGHT = 60;
/** in pixels per frame, as the physics counts */
const RUN_SPEED = 4;
const FLEE_SPEED = 2;
/** it shoots from this far: on the screen, with time to jump */
const RANGE = 1950;

export class Alien extends Spine {
	onStomped = (_alien: Alien) => {};
	onHit = () => {};
	private alive = false;
	private armed = false;

	constructor() {
		super(0, GROUND_Y, {
			atlasFile: "alien.atlas",
			jsonFile: "alien-ess.json",
			mixTime: 0.1,
			billboard: "cylindrical",
			shadowGroundY: GROUND_Y,
		});
		this.name = "alien";
		this.scale(SCALE);
		this.alwaysUpdate = true;
		this.bodyDef = {
			// it goes by its speed alone
			type: "dynamic",
			gravityScale: 0,
			isSensor: true,
			...COLLISION.danger,
			shapes: [new Box3d(0, -80, 0, 130, 150, 80)],
		};
	}

	/** Run at the raptor. */
	run(armed: boolean) {
		this.alive = true;
		this.armed = armed;
		this.body.setVelocity(-RUN_SPEED, 0);
		this.flipX(true);
		this.setToSetupPose();
		this.setAnimation(0, "run", true);
	}

	/** The raptor is down: jump for joy. */
	celebrate() {
		if (this.alive) {
			this.armed = false;
			this.body.setVelocity(0, 0);
			this.setAnimation(0, "jump", true);
		}
	}

	/** Shoot, once, if it can reach that far. */
	shootsAt(x: number) {
		if (!this.alive || !this.armed || this.pos.x - x > RANGE) {
			return false;
		}
		this.armed = false;
		// thrown back by the shot, it turns round and runs
		this.body.setVelocity(FLEE_SPEED, 0);
		this.flipX(false);
		this.setAnimation(0, "hit", false);
		this.addAnimation(0, "run", true);
		return true;
	}

	onCollisionStart(_response: unknown, other: Raptor) {
		if (!this.alive) {
			return;
		}
		if (other.isAbove(STOMP_HEIGHT)) {
			this.alive = false;
			this.body.setVelocity(0, 0);
			const death = this.setAnimation(0, "death", false);
			// its head comes off, and lands with a splat
			death.timeScale = 1.6;
			this.onStomped(this);
		} else {
			this.onHit();
		}
	}
}
