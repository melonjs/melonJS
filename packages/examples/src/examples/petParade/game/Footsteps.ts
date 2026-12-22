/**
 * melonJS — Pet Parade: the hero's footsteps.
 *
 * The parade walks where the hero walked instead of cutting corners: every
 * few steps the hero's place on the ground is recorded, and each pet asks
 * for the point a set distance back along them.
 *
 * A point on the ground is a `Vector2d` holding the world's x and z (as its
 * x and y).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Vector2d } from "melonjs";

/** the distance between two recorded footsteps */
const STEP = 8;
/** how many footsteps are kept: enough for the whole parade */
const LENGTH = 600;

export class Footsteps {
	/** the footsteps, oldest first */
	private readonly steps: Vector2d[] = [];
	/** the point returned by `pointBehind`, reused every call */
	private readonly point = new Vector2d();
	/** where the hero is, to measure against the last footstep */
	private readonly here = new Vector2d();

	/**
	 * Record where the hero is.
	 * @param x - the hero's x
	 * @param z - the hero's z (its depth)
	 */
	record(x: number, z: number) {
		const last = this.steps.at(-1);
		if (last && last.distance(this.here.set(x, z)) < STEP) {
			return;
		}
		this.steps.push(new Vector2d(x, z));
		if (this.steps.length > LENGTH) {
			this.steps.shift();
		}
	}

	/**
	 * The point a distance back along the footsteps.
	 * @param distance - how far back from the newest footstep
	 * @returns the point: x, and z as y. The oldest footstep when they do not
	 * go back that far
	 */
	pointBehind(distance: number) {
		let left = distance;
		for (let i = this.steps.length - 1; i > 0; i--) {
			const newer = this.steps[i];
			const older = this.steps[i - 1];
			const step = newer.distance(older);
			if (step >= left) {
				// between these two footsteps: lerp from the newer one
				return this.point.copy(newer).lerp(older, left / step);
			}
			left -= step;
		}
		return this.point.copy(this.steps[0] ?? this.point.set(0, 0));
	}
}
