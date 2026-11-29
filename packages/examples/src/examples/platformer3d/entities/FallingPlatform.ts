/**
 * melonJS — 3D Platformer: a platform that falls away under the hero.
 *
 * Stood on, it shakes for a moment, drops out of the sky, and comes back a
 * little later. Its body is the same static `TriangleMesh3d` as any platform:
 * a static body is where its renderable is, so the tweens that move the mesh
 * move the floor under the hero's feet with it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { audio, type CollisionResponse, type Renderable, Tween } from "melonjs";
import { FALL_DELAY, FALL_RETURN } from "../constants";
import type { PlatformDef } from "../level/layout";
import { Platform } from "./Platform";

export class FallingPlatform extends Platform {
	override readonly safe = false;
	// waiting, shaking under the hero, or gone
	private stage: "resting" | "shaking" | "falling" = "resting";
	private shakeTime = 0;

	/**
	 * @param def - which model, and where
	 */
	constructor(def: PlatformDef) {
		super(def);
		// it shakes and falls whether or not the camera sees it
		this.alwaysUpdate = true;
	}

	/**
	 * It starts to give way once the hero stands on it.
	 * @param response - the contact
	 * @param other - what touches it
	 */
	onCollisionActive(response: CollisionResponse, other: Renderable) {
		// pushed down out of what it carries: `other` is on top of it, not
		// against its side
		if (
			this.stage === "resting" &&
			other.name === "hero" &&
			response.normal.y > 0.7
		) {
			this.stage = "shaking";
			this.shakeTime = 0;
		}
	}

	override update(dt: number) {
		if (this.stage === "shaking") {
			this.shakeTime += dt;
			// a tremble about where it rests, growing until it lets go
			const amount = 1 + (this.shakeTime / FALL_DELAY) * 2.5;
			this.pos.x = this.rest.x + Math.sin(this.shakeTime * 0.09) * amount;
			this.depth = this.rest.z + Math.cos(this.shakeTime * 0.07) * amount;
			if (this.shakeTime >= FALL_DELAY) {
				this.drop();
			}
		}
		return super.update(dt) || this.stage !== "resting";
	}

	/** Fall out of the sky, fading, then come back where it was. */
	private drop() {
		this.stage = "falling";
		audio.play("fall", false, null, 0.5);
		this.pos.x = this.rest.x;
		this.depth = this.rest.z;
		new Tween(this.pos)
			.to(
				{ y: this.rest.y + 1100 },
				{ duration: 950, easing: Tween.Easing.Quadratic.In },
			)
			.start();
		new Tween(this)
			.to({ alpha: 0 }, { duration: 500, delay: 450 })
			.onComplete(() => {
				// back in place, out of sight, until it fades in again
				new Tween(this)
					.to({ alpha: 1 }, { duration: 350, delay: FALL_RETURN })
					.onStart(() => {
						this.pos.y = this.rest.y;
					})
					.onComplete(() => {
						this.stage = "resting";
					})
					.start();
			})
			.start();
	}
}
