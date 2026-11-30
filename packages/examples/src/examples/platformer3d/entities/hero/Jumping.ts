/**
 * melonJS — 3D Platformer: the rules of the hero's jump.
 *
 * A jump from the ground, then one more in the air. A moment's grace after
 * walking off an edge (coyote time), a press just before landing remembered
 * (a jump buffer), and a short jump on a short press.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { input, type Vector3d } from "melonjs";
import {
	COYOTE_STEPS,
	DOUBLE_JUMP_SPEED,
	JUMP_BUFFER_STEPS,
	JUMP_CUT,
	JUMP_SPEED,
} from "../../constants/hero";

/** the jump that left: from the ground, or the second one, in the air */
export type Jump = "ground" | "air";

export class Jumping {
	/** steps since the hero left the ground */
	airSteps = 0;
	// jumps it still has
	private jumpsLeft = 2;
	// steps a pressed jump is still remembered for
	private buffer = 0;
	// whether the rise of the last jump can still be cut short
	private canCut = false;

	/** A step on the ground: both jumps are back. */
	touchGround() {
		this.airSteps = 0;
		this.jumpsLeft = 2;
		this.canCut = false;
	}

	/** A step off the ground. */
	stayInAir() {
		this.airSteps++;
	}

	/** Put somewhere at rest: nothing asked is remembered. */
	settle() {
		this.airSteps = 0;
		this.buffer = 0;
	}

	/** Thrown up by a bouncy cloud: one jump to use on the way. */
	bounced() {
		this.jumpsLeft = 1;
		this.canCut = false;
	}

	/**
	 * Read the jump action, and change the hero's vertical speed for it.
	 * @param velocity - the hero's velocity, changed in place
	 * @param grounded - whether it is on the ground
	 * @param frozen - whether it has stopped answering the controls
	 * @returns the jump that leaves in this step, or `null`
	 */
	update(velocity: Vector3d, grounded: boolean, frozen: boolean): Jump | null {
		let jump: Jump | null = null;
		if (!frozen && input.isKeyPressed("jump")) {
			this.buffer = JUMP_BUFFER_STEPS;
		}
		if (this.buffer > 0) {
			this.buffer--;
			const onGround =
				grounded || (this.airSteps <= COYOTE_STEPS && this.jumpsLeft === 2);
			if (onGround) {
				velocity.y = -JUMP_SPEED;
				this.jumpsLeft = 1;
				jump = "ground";
			} else if (this.jumpsLeft > 0) {
				velocity.y = -DOUBLE_JUMP_SPEED;
				this.jumpsLeft = 0;
				jump = "air";
			}
			if (jump !== null) {
				this.buffer = 0;
				this.canCut = true;
				// past the grace time: a second press is the jump in the air
				this.airSteps = COYOTE_STEPS + 1;
			}
		}
		// letting go early makes a shorter jump
		if (this.canCut && velocity.y < 0 && !input.keyStatus("jump")) {
			velocity.y *= JUMP_CUT;
			this.canCut = false;
		}
		return jump;
	}
}
