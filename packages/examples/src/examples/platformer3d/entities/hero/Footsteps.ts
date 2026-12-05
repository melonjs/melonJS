/**
 * melonJS — 3D Platformer: the sound of the hero's steps.
 *
 * One looping sound, paused while the hero stands or is in the air.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { audio } from "melonjs";

export class Footsteps {
	// the looping sound, once started
	private sound: number | null = null;
	private walking = false;

	/**
	 * Say whether the hero is walking on the ground.
	 * @param walking - whether it is
	 */
	walk(walking: boolean) {
		if (walking === this.walking) {
			return;
		}
		this.walking = walking;
		if (!walking) {
			if (this.sound !== null) {
				audio.pause("walking", this.sound);
			}
		} else if (this.sound === null) {
			this.sound = audio.play("walking", true, null, 0.45);
		} else {
			audio.resume("walking", this.sound);
		}
	}

	/** The hero leaves the world: the sound ends. */
	stop() {
		if (this.sound !== null) {
			audio.stop("walking", this.sound);
			this.sound = null;
		}
		this.walking = false;
	}
}
