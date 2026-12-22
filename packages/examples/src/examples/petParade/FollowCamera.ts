/**
 * Pet Parade: a camera that glides after the hero.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Camera3d, math, Vector3d } from "melonjs";
import type { Hero } from "./Hero";

const LOOK_HEIGHT = 70;
const PITCH = -0.62;
const FOLLOW_RATE = 4;
/** the lap round a complete parade */
const LAP_SPEED = 0.35;
const LAP_DISTANCE = 900;

export class FollowCamera {
	private yaw = 0;
	private distance = 1050;
	private readonly focus = new Vector3d();
	private readonly target = new Vector3d();

	constructor(
		private readonly camera: Camera3d,
		private readonly hero: Hero,
	) {
		camera.setClipPlanes(10, 9000);
		this.cut();
	}

	/** Jump to the hero. */
	cut() {
		this.follow(1);
	}

	/** Ease after the hero. */
	update(dt: number) {
		this.follow(math.damp(0, 1, FOLLOW_RATE, dt / 1000));
	}

	/** Circle slowly round the parade, a little closer. */
	circle(dt: number) {
		const seconds = dt / 1000;
		this.yaw += LAP_SPEED * seconds;
		this.distance = math.damp(this.distance, LAP_DISTANCE, 2, seconds);
	}

	/** Move part of the way to the hero. */
	private follow(share: number) {
		const { pos, depth } = this.hero;
		this.target.set(pos.x, pos.y - LOOK_HEIGHT, depth);
		this.focus.lerp(this.target, share);
		this.camera.orbit(this.focus, this.yaw, PITCH, this.distance);
	}
}
