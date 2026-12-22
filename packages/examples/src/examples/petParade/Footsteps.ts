/**
 * Pet Parade: where the hero has walked, for the pets to walk there too.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Vector2d } from "melonjs";

const STEP = 8;
/** enough for the whole parade */
const LENGTH = 200;

export class Footsteps {
	/** oldest first. The y of a `Vector2d` is the world's z here */
	private readonly steps: Vector2d[] = [];
	private readonly here = new Vector2d();
	private readonly point = new Vector2d();

	/** Record where the hero is. */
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

	/** The point this far back along the way the hero came. */
	pointBehind(distance: number) {
		let left = distance;
		for (let i = this.steps.length - 1; i > 0; i--) {
			const newer = this.steps[i];
			const older = this.steps[i - 1];
			const gap = newer.distance(older);
			if (gap >= left) {
				return this.point.copy(newer).lerp(older, left / gap);
			}
			left -= gap;
		}
		return this.point.copy(this.steps[0] ?? this.point);
	}
}
