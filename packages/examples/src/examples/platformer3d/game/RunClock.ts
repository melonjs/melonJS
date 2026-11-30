/**
 * melonJS — 3D Platformer: the run's clock.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { input } from "melonjs";
import { HERO_ACTIONS } from "../input/actions";

export class RunClock {
	/** the time played so far, in milliseconds */
	time = 0;
	// it starts with the hero's first move
	private started = false;

	/**
	 * Count a frame of play.
	 * @param dt - the time since the last frame, in milliseconds
	 * @returns whether the clock has just started
	 */
	update(dt: number) {
		let justStarted = false;
		if (!this.started) {
			// any of the game's keys, pads or touch controls sets it off
			this.started = HERO_ACTIONS.some((action) => {
				return input.keyStatus(action);
			});
			justStarted = this.started;
		}
		if (this.started) {
			this.time += dt;
		}
		return justStarted;
	}
}
