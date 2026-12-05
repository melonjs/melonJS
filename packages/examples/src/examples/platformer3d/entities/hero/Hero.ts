/**
 * melonJS — 3D Platformer: the hero.
 *
 * Kenney's character, an animated `GLTFModel`, on a `Capsule3d` body of the
 * built-in physics: no adapter. It is moved with the portable adapter calls
 * (`getVelocity3d`, `setVelocity`) and jumps when `isGrounded()` says there
 * is ground under it, which on the built-in is any surface within 45° of
 * level: it walks up a ramp at walking speed, stands still on it, and stays
 * on the ground walking down.
 *
 * Each frame is read off `update`: where it walks (`walking.ts`), whether
 * it jumps (`Jumping.ts`), which way it faces (`Facing.ts`), the clip and
 * the steps it plays (`Footsteps.ts`), and its shadow (`GroundShadow.ts`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	audio,
	Capsule3d,
	type CollisionResponse,
	GLTFModel,
	loader,
	math,
	type Renderable,
	Vector2d,
	Vector3d,
} from "melonjs";
import { BODIES } from "../../constants/collision";
import {
	AIR_GRIP,
	BOUNCE_SPEED,
	GROUND_GRIP,
	HERO_HEIGHT,
	HERO_RADIUS,
	MAX_FALL,
	WALK_SPEED,
} from "../../constants/hero";
import { UNIT } from "../../constants/world";
import { Platform } from "../Platform";
import { Facing } from "./Facing";
import { Footsteps } from "./Footsteps";
import { GroundShadow } from "./GroundShadow";
import type { HeroHost } from "./HeroHost";
import { Jumping } from "./Jumping";
import { walkAsked } from "./walking";

// scratch
const velocity = new Vector3d();
const feet = new Vector3d();
const want = new Vector2d();

export class Hero extends GLTFModel {
	/** where it is put back after a fall: the last safe platform it stood on */
	checkpoint = new Vector3d();
	/** it stops answering the controls: the run is over, or it is being put back */
	frozen = false;
	/** whether it is on the ground */
	grounded = false;

	private readonly host: HeroHost;
	private readonly jumping = new Jumping();
	private readonly facing = new Facing();
	private readonly footsteps = new Footsteps();
	private readonly shadow: GroundShadow;

	/**
	 * @param host - the run it plays in
	 */
	constructor(host: HeroHost) {
		const data = loader.getGLTF("character");
		if (!data) {
			throw new Error('3D Platformer: "character" did not preload.');
		}
		super(data, {
			scale: UNIT,
			lit: true,
			// every change of clip blends over this long
			crossfade: 120,
			// a soft, wide shadow, which `GroundShadow` lays on the floor
			castGroundShadow: true,
			shadowScale: 1.5,
			shadowOpacity: 0.55,
		});
		this.host = host;
		this.name = "hero";
		// it plays on wherever the camera looks
		this.alwaysUpdate = true;

		// The model's origin is between its feet, and a shape is placed from
		// there: the capsule's middle is half its height up (-Y).
		this.bodyDef = {
			type: "dynamic",
			...BODIES.hero,
			shapes: [new Capsule3d(0, -HERO_HEIGHT / 2, 0, HERO_RADIUS, HERO_HEIGHT)],
			// a cap on the fall keeps it from passing a thin platform
			maxVelocity: { x: WALK_SPEED * 2, y: MAX_FALL },
		};

		this.shadow = new GroundShadow(this);
		this.setCurrentAnimation("idle");
	}

	/**
	 * Put the hero somewhere, at rest.
	 * @param at - where its feet go
	 */
	placeAt(at: Vector3d) {
		this.host.adapter.setPosition(this, at);
		if (this.body !== undefined) {
			this.host.adapter.setVelocity(this, velocity.set(0, 0, 0));
		}
		this.jumping.settle();
	}

	/**
	 * Where the hero stands: its `pos` and its depth, as one vector.
	 * @returns a scratch vector, good until the next call
	 */
	feet() {
		return feet.set(this.pos.x, this.pos.y, this.depth);
	}

	/**
	 * Thrown up by a bouncy cloud, with one jump to use on the way. Only on
	 * its way down: a hero that jumps into the cloud from under it goes on up.
	 * @returns whether it was thrown
	 */
	bounce() {
		const { adapter } = this.host;
		adapter.getVelocity3d?.(this, velocity);
		if (velocity.y <= 0) {
			return false;
		}
		velocity.y = -BOUNCE_SPEED;
		adapter.setVelocity(this, velocity);
		this.jumping.bounced();
		audio.play("jump", false, null, 0.7);
		audio.rate("jump", 0.75);
		return true;
	}

	/**
	 * The last safe platform under its feet is where a fall puts it back.
	 * @param response - the contact
	 * @param other - what it touches
	 */
	onCollisionActive(response: CollisionResponse, other: Renderable) {
		// `grounded` says one of the contacts with the mesh is a floor: it is
		// standing on it, not leaning against its side
		if (other instanceof Platform && other.safe && response.grounded === true) {
			this.checkpoint.copy(other.respawn);
		}
	}

	override onDeactivateEvent() {
		this.footsteps.stop();
	}

	override update(dt: number) {
		const { adapter, cameraForward, cameraRight } = this.host;
		const seconds = dt / 1000;
		const wasGrounded = this.grounded;
		this.grounded = adapter.isGrounded?.(this) === true;
		adapter.getVelocity3d?.(this, velocity);

		if (this.grounded) {
			if (!wasGrounded && this.jumping.airSteps > 8) {
				// back on the ground after a jump or a drop
				audio.play("land", false, null, 0.6);
				this.host.dust(this.feet(), 7);
			}
			this.jumping.touchGround();
		} else {
			this.jumping.stayInAir();
		}

		// walking, along the ground only: the fall is the physics' own
		want.set(0, 0);
		const moving = !this.frozen && walkAsked(cameraForward, cameraRight, want);
		const grip = this.grounded ? GROUND_GRIP : AIR_GRIP;
		velocity.x = math.damp(velocity.x, want.x, grip, seconds);
		velocity.z = math.damp(velocity.z, want.y, grip, seconds);

		// jumping: from the ground, then once more in the air
		const jump = this.jumping.update(velocity, this.grounded, this.frozen);
		if (jump !== null) {
			this.leaveGround(jump === "ground" ? 1 : 1.3);
		}
		adapter.setVelocity(this, velocity);

		if (moving) {
			this.facing.turn(this, want.x, want.y, seconds);
		}
		this.animate(moving);
		this.shadow.lieOn(this.host.groundUnder(this.feet()));
		return super.update(dt) || true;
	}

	/**
	 * A jump has just left: its sound, its dust, and its clip from the start.
	 * @param pitch - how high the sound is played
	 */
	private leaveGround(pitch: number) {
		this.grounded = false;
		audio.play("jump", false, null, 0.7);
		audio.rate("jump", pitch);
		this.host.dust(this.feet(), 5);
		if (this.isCurrentAnimation("jump")) {
			this.setAnimationTime(0);
		}
	}

	/**
	 * The clip for what it is doing, and the footsteps.
	 * @param moving - whether it is asked to walk
	 */
	private animate(moving: boolean) {
		const walking = this.grounded && moving;
		const inAir = !this.grounded && this.jumping.airSteps > 3;
		// a step or two off the ground is not a jump yet: the clip waits
		if (this.grounded || inAir) {
			const clip = inAir ? "jump" : walking ? "walk" : "idle";
			if (!this.isCurrentAnimation(clip)) {
				this.setCurrentAnimation(clip);
			}
		}
		this.footsteps.walk(walking);
	}
}
