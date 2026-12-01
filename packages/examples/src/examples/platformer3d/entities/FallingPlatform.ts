/**
 * melonJS — 3D Platformer: a platform that falls away under the hero.
 *
 * Stood on, it trembles for a moment, drops out of the sky, and comes back a
 * little later: four tweens, chained. Its body is the same static
 * `TriangleMesh3d` as any platform: a static body is where its renderable
 * is, so the tweens that move the mesh move the floor under the hero's feet
 * with it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { audio, type CollisionResponse, Tween } from "melonjs";
import { FALL_DELAY, FALL_RETURN } from "../constants/pieces";
import { Platform } from "./Platform";

export class FallingPlatform extends Platform {
	override readonly safe = false;
	// at rest, until the hero stands on it; again once it is back
	private resting = true;

	/**
	 * It starts to give way once the hero stands on it. Only the hero's body
	 * meets a platform's (see `BODIES`), and `grounded` says the contact is one
	 * it stands on, not one it leans against.
	 * @param response - the contact
	 */
	onCollisionActive(response: CollisionResponse) {
		if (this.resting && response.grounded === true) {
			this.resting = false;
			this.giveWay();
		}
	}

	/** Tremble, fall out of the sky fading, then come back where it was. */
	private giveWay() {
		const { rest } = this;

		// a tremble about where it rests, growing until it lets go
		const shake = { time: 0 };
		const tremble = new Tween(shake)
			.to({ time: FALL_DELAY }, { duration: FALL_DELAY })
			.onUpdate(() => {
				const amount = 1 + (shake.time / FALL_DELAY) * 2.5;
				this.pos.x = rest.x + Math.sin(shake.time * 0.09) * amount;
				this.depth = rest.z + Math.cos(shake.time * 0.07) * amount;
			})
			.onComplete(() => {
				this.pos.x = rest.x;
				this.depth = rest.z;
				audio.play("fall", false, null, 0.5);
			});

		// the drop, slower than a free fall so the hero rides it down and can
		// still jump off, and far enough to be out of the way; and the fade
		// that goes with it
		const drop = new Tween(this.pos).to(
			{ y: rest.y + 1700 },
			{ duration: 1250, easing: Tween.Easing.Quadratic.In },
		);
		const fade = new Tween(this).to(
			{ alpha: 0 },
			{ duration: 500, delay: 450 },
		);

		// back in place, out of sight, until it fades in again
		const back = new Tween(this)
			.to({ alpha: 1 }, { duration: 350, delay: FALL_RETURN })
			.onStart(() => {
				this.pos.y = rest.y;
			})
			.onComplete(() => {
				this.resting = true;
			});

		// each starts as the one before it ends
		tremble.chain(drop, fade);
		fade.chain(back);
		tremble.start();
	}
}
