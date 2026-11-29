/**
 * melonJS — 3D Platformer: the hero.
 *
 * Kenney's character, an animated `GLTFModel`, on a `Capsule3d` body of the
 * built-in physics: no adapter. It is moved with the portable adapter calls
 * (`getVelocity3d`, `setVelocity`) and jumps when `isGrounded()` says there
 * is ground under it, which on the built-in is any surface within 45° of
 * level: it walks up a ramp at walking speed, stands still on it, and stays
 * on the ground walking down. A body never turns, so the model is turned by
 * hand to face the way it walks.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	audio,
	Capsule3d,
	type CollisionResponse,
	GLTFModel,
	input,
	loader,
	Mesh,
	math,
	type PhysicsAdapter,
	type Renderable,
	Vector3d,
} from "melonjs";
import {
	AIR_GRIP,
	AXIS_Y,
	BOUNCE_SPEED,
	COYOTE_STEPS,
	DOUBLE_JUMP_SPEED,
	GROUND_GRIP,
	HERO_HEIGHT,
	HERO_RADIUS,
	JUMP_BUFFER_STEPS,
	JUMP_CUT,
	JUMP_SPEED,
	MAX_FALL,
	TURN_GRIP,
	UNIT,
	WALK_SPEED,
} from "../constants";
import { Platform } from "./Platform";

/** what the hero needs from the run it plays in */
export interface HeroHost {
	adapter: PhysicsAdapter;
	// the camera's forward and right along the ground: the stick is read
	// against them, so "up" walks away from the camera wherever it looks
	cameraForward: Vector3d;
	cameraRight: Vector3d;
	/** a puff of dust at the hero's feet */
	dust(at: Vector3d, count: number): void;
	/** the floor under a point, for the hero's shadow */
	groundUnder(at: Vector3d): { point: Vector3d; normal: Vector3d } | null;
}

// the model faces the camera as it is loaded: toward -Z
const REST_HEADING = Math.PI;
// scratch
const velocity = new Vector3d();
const feet = new Vector3d();

export class Hero extends GLTFModel {
	/** where it is put back after a fall: the last safe platform it stood on */
	checkpoint = new Vector3d();
	/** it stops answering the controls: the run is over, or it is being put back */
	frozen = false;
	/** whether it is on the ground */
	grounded = false;

	private readonly host: HeroHost;
	// the parts that cast the shadow
	private readonly parts: Mesh[] = [];
	// which way the model faces, as an angle about the vertical axis
	private heading = REST_HEADING;
	// steps since it left the ground, and jumps it still has
	private airSteps = 0;
	private jumpsLeft = 2;
	// steps a pressed jump is still remembered for
	private jumpBuffer = 0;
	// whether the rise of the last jump can still be cut short
	private canCut = false;
	// the looping footsteps, once started
	private steps: number | null = null;
	private stepping = false;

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
			castGroundShadow: true,
		});
		this.host = host;
		this.name = "hero";
		// it plays on wherever the camera looks
		this.alwaysUpdate = true;

		// The model's origin is between its feet, and a shape is placed from
		// there: the capsule's middle is half its height up (-Y).
		this.bodyDef = {
			type: "dynamic",
			shapes: [new Capsule3d(0, -HERO_HEIGHT / 2, 0, HERO_RADIUS, HERO_HEIGHT)],
			// a cap on the fall keeps it from passing a thin platform
			maxVelocity: { x: WALK_SPEED * 2, y: MAX_FALL },
		};

		// one soft shadow under it, from the torso alone
		for (const part of this.getChildren()) {
			if (part instanceof Mesh) {
				part.castGroundShadow = part.name === "torso";
				part.shadowScale = 1.5;
				part.shadowOpacity = 0.4;
				this.parts.push(part);
			}
		}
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
		this.airSteps = 0;
		this.jumpBuffer = 0;
	}

	/**
	 * Where the hero stands: its `pos` and its depth, as one vector.
	 * @returns a scratch vector, good until the next call
	 */
	feet() {
		return feet.set(this.pos.x, this.pos.y, this.depth);
	}

	/** Thrown up by a bouncy cloud, with both jumps to use on the way. */
	bounce() {
		const { adapter } = this.host;
		adapter.getVelocity3d?.(this, velocity);
		velocity.y = -BOUNCE_SPEED;
		adapter.setVelocity(this, velocity);
		this.jumpsLeft = 1;
		this.canCut = false;
		audio.play("jump", false, null, 0.7);
		audio.rate("jump", 0.75);
	}

	/**
	 * The last safe platform under its feet is where a fall puts it back.
	 * @param response - the contact
	 * @param other - what it touches
	 */
	onCollisionActive(response: CollisionResponse, other: Renderable) {
		if ((globalThis as any).__n === undefined) (globalThis as any).__n = 0;
		if ((globalThis as any).__n++ < 12)
			console.log(
				"COLL",
				other.name,
				JSON.stringify(response.normal),
				(response as any).normalZ,
				response.depth,
				(response as any).floor,
				this.pos.x,
				this.pos.y,
				this.depth,
			);
		// pushed up out of it: it is standing on it
		if (other instanceof Platform && other.safe && response.normal.y < -0.7) {
			this.checkpoint.copy(other.respawn);
		}
	}

	override onDeactivateEvent() {
		if (this.steps !== null) {
			audio.stop("walking", this.steps);
			this.steps = null;
		}
	}

	override update(dt: number) {
		const { adapter, cameraForward: forward, cameraRight: right } = this.host;
		const seconds = dt / 1000;
		if ((globalThis as any).__u === undefined) (globalThis as any).__u = 0;
		if ((globalThis as any).__u++ < 8)
			console.log(
				"UPD",
				dt,
				this.pos.x,
				this.pos.y,
				this.depth,
				JSON.stringify(this.host.adapter.getVelocity3d?.(this)),
			);
		const wasGrounded = this.grounded;
		this.grounded = adapter.isGrounded?.(this) === true;
		adapter.getVelocity3d?.(this, velocity);

		if (this.grounded) {
			if (!wasGrounded && this.airSteps > 8) {
				// back on the ground after a jump or a drop
				audio.play("land", false, null, 0.6);
				this.host.dust(this.feet(), 7);
			}
			this.airSteps = 0;
			this.jumpsLeft = 2;
			this.canCut = false;
		} else {
			this.airSteps++;
		}

		// ── the stick, read against the camera ───────────────────────────
		let across = 0;
		let away = 0;
		if (!this.frozen) {
			across =
				(input.isKeyPressed("right") ? 1 : 0) -
				(input.isKeyPressed("left") ? 1 : 0);
			away =
				(input.isKeyPressed("up") ? 1 : 0) -
				(input.isKeyPressed("down") ? 1 : 0);
		}
		const moving = across !== 0 || away !== 0;
		let wantX = 0;
		let wantZ = 0;
		if (moving) {
			const speed = WALK_SPEED / Math.hypot(across, away);
			wantX = (right.x * across + forward.x * away) * speed;
			wantZ = (right.z * across + forward.z * away) * speed;
		}
		// along the ground only: the fall is the physics' own
		const grip = this.grounded ? GROUND_GRIP : AIR_GRIP;
		velocity.x = math.damp(velocity.x, wantX, grip, seconds);
		velocity.z = math.damp(velocity.z, wantZ, grip, seconds);

		// ── jumping: from the ground, then once more in the air ──────────
		if (!this.frozen && input.isKeyPressed("jump")) {
			this.jumpBuffer = JUMP_BUFFER_STEPS;
		}
		if (this.jumpBuffer > 0) {
			this.jumpBuffer--;
			const onGround =
				this.grounded ||
				(this.airSteps <= COYOTE_STEPS && this.jumpsLeft === 2);
			if (onGround) {
				velocity.y = -JUMP_SPEED;
				this.jumpsLeft = 1;
				this.jumped(1);
			} else if (this.jumpsLeft > 0) {
				velocity.y = -DOUBLE_JUMP_SPEED;
				this.jumpsLeft = 0;
				this.jumped(1.3);
			}
		}
		// letting go early makes a shorter jump
		if (this.canCut && velocity.y < 0 && !input.keyStatus("jump")) {
			velocity.y *= JUMP_CUT;
			this.canCut = false;
		}
		adapter.setVelocity(this, velocity);

		this.face(moving, wantX, wantZ, seconds);
		this.animate(moving);
		this.castShadow();
		return super.update(dt) || true;
	}

	/**
	 * A jump has just left: its sound, its dust, and its clip from the start.
	 * @param pitch - how high the sound is played
	 */
	private jumped(pitch: number) {
		this.jumpBuffer = 0;
		this.canCut = true;
		this.grounded = false;
		// past the grace time: a second press is the jump in the air
		this.airSteps = COYOTE_STEPS + 1;
		audio.play("jump", false, null, 0.7);
		audio.rate("jump", pitch);
		this.host.dust(this.feet(), 5);
		if (this.isCurrentAnimation("jump")) {
			this.setAnimationTime(0);
		}
	}

	/**
	 * Turn the model toward the way it walks, the short way round.
	 * @param moving - whether it is asked to walk
	 * @param x - the way it is asked to walk, along x
	 * @param z - and along z
	 * @param seconds - the time since the last frame
	 */
	private face(moving: boolean, x: number, z: number, seconds: number) {
		if (!moving) {
			return;
		}
		// the angle from +Z toward +X, as the camera's yaw is measured
		const target = Math.atan2(x, z);
		let turn = target - this.heading;
		turn = Math.atan2(Math.sin(turn), Math.cos(turn));
		const step = turn * (1 - Math.exp(-TURN_GRIP * seconds));
		this.heading += step;
		// `rotate` is relative, and the body does not turn with the model
		this.rotate(step, AXIS_Y);
	}

	/**
	 * The clip for what it is doing, and the footsteps.
	 * @param moving - whether it is asked to walk
	 */
	private animate(moving: boolean) {
		const walking = this.grounded && moving;
		const clip =
			!this.grounded && this.airSteps > 3 ? "jump" : walking ? "walk" : "idle";
		if (this.grounded || this.airSteps > 3) {
			if (!this.isCurrentAnimation(clip)) {
				this.setCurrentAnimation(clip);
			}
		}
		if (walking !== this.stepping) {
			this.stepping = walking;
			if (walking) {
				if (this.steps === null) {
					this.steps = audio.play("walking", true, null, 0.45);
				} else {
					audio.resume("walking", this.steps);
				}
			} else if (this.steps !== null) {
				audio.pause("walking", this.steps);
			}
		}
	}

	/** Lay the shadow on whatever is under the hero, level or not. */
	private castShadow() {
		const ground = this.host.groundUnder(this.feet());
		for (const part of this.parts) {
			if (part.castGroundShadow !== true) {
				continue;
			}
			if (ground === null) {
				// nothing below but sky
				part.shadowScale = 0;
			} else {
				part.shadowScale = 1.5;
				part.shadowGroundPoint = ground.point;
				part.shadowGroundNormal = ground.normal;
			}
		}
	}
}
