/**
 * Raptor Rush: the raptor and its rider, a Spine skeleton on a physics body.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import Spine from "@melonjs/spine-plugin";
import {
	Box3d,
	type BuiltinAdapter,
	input,
	math,
	timer,
	Vector3d,
} from "melonjs";
import { COLLISION, GROUND_Y } from "../constants";
import { sounds } from "../sounds";

const SCALE = 0.36;
/** what can be hit: a little less than what is drawn, and not its tail */
const BODY = new Box3d(40, -110, 0, 200, 220, 80);
const HEAD = new Box3d(185, -255, 0, 120, 120, 80);

/** in pixels per frame at 60 frames a second, as the physics counts */
const STROLL_SPEED = 4;
const START_SPEED = 12;
export const TOP_SPEED = 21;
/** how fast a crash throws it back */
const KNOCK_BACK = 15;
/** how soon that stops: the higher, the sooner */
const SLOW_DOWN = 7;
/** how much faster it gets in a second */
const ACCELERATION = 0.16;
const JUMP_SPEED = 25;
const STOMP_BOUNCE = 19;

/** the pull of the ground, and while a jump is held on its way up */
const GRAVITY = 1.45;
const HELD_GRAVITY = 0.85;

/** a jump asked for this long before landing still counts, in ms */
const JUMP_BUFFER = 130;

/** how far into its roar it opens its jaw, in seconds */
const JAW_OPENS = 0.6;

/** the speed at which the walk is played as it was made */
const WALK_SPEED = 6.5;

// Spine's animation tracks: the rider draws a gun while the raptor runs
const BODY_TRACK = 0;
const RIDER_TRACK = 1;

const velocity = new Vector3d();

export class Raptor extends Spine {
	/** a foot has touched the ground */
	onStep = () => {};
	/** it is back on the ground after a jump */
	onLand = () => {};
	speed = STROLL_SPEED;
	grounded = true;
	private mode: "strolling" | "running" | "down" = "strolling";
	/** when a jump was last asked for, until it is made */
	private jumpAskedAt = Number.NEGATIVE_INFINITY;

	constructor(private readonly adapter: BuiltinAdapter) {
		super(0, GROUND_Y, {
			atlasFile: "raptor-pma.atlas",
			jsonFile: "raptor-pro.json",
			mixTime: 0.15,
			// it stands in the 3D world, turned to the camera
			billboard: "cylindrical",
			// its shadow stays on the ground when it jumps
			shadowGroundY: GROUND_Y,
		});
		this.name = "raptor";
		this.scale(SCALE);
		this.alwaysUpdate = true;
		this.bodyDef = {
			type: "dynamic",
			...COLLISION.raptor,
			gravityScale: GRAVITY,
			maxVelocity: { x: 100, y: 60 },
			shapes: [BODY, HEAD],
		};
		this.setAnimation(BODY_TRACK, "walk", true);
		this.addAnimationListener({
			// the skeleton says when a foot lands
			event: (_track: unknown, event: { data: { name: string } }) => {
				if (event.data.name === "footstep" && this.grounded) {
					this.onStep();
				}
			},
		});
	}

	/** Draw the gun, and run. */
	run() {
		this.mode = "running";
		this.speed = START_SPEED;
		this.setAnimation(BODY_TRACK, "walk", true);
		this.setAnimation(RIDER_TRACK, "gun-grab", false);
	}

	/** Bounce off something it landed on. */
	bounce() {
		this.leap(STOMP_BOUNCE);
	}

	/** Whether it is coming down onto something this high. */
	isAbove(height: number) {
		this.adapter.getVelocity3d(this, velocity);
		return velocity.y > 0 && this.pos.y < GROUND_Y - height;
	}

	/** The run is over: it is thrown back by what it ran into. */
	fall() {
		this.mode = "down";
		this.speed = -KNOCK_BACK;
		this.setAnimation(BODY_TRACK, "roar", false);
		sounds.roar(JAW_OPENS);
		this.setEmptyAnimation(RIDER_TRACK, 0.3);
	}

	private leap(speed: number) {
		this.adapter.getVelocity3d(this, velocity);
		velocity.y = -speed;
		this.adapter.setVelocity(this, velocity);
		this.jumpAskedAt = Number.NEGATIVE_INFINITY;
		const jump = this.setAnimation(BODY_TRACK, "jump", false);
		// past the crouch, and in step with the time it spends in the air
		jump.trackTime = 0.45;
		jump.timeScale = 1.15;
		this.addAnimation(BODY_TRACK, "walk", true);
	}

	override update(dt: number) {
		const wasGrounded = this.grounded;
		this.grounded = this.adapter.isGrounded(this);
		if (this.mode === "running") {
			this.speed = math.moveTowards(
				this.speed,
				TOP_SPEED,
				(ACCELERATION * dt) / 1000,
			);
			this.readJump();
		} else if (this.mode === "down") {
			this.speed = math.damp(this.speed, 0, SLOW_DOWN, dt / 1000);
		}
		this.move();
		if (this.grounded && this.mode !== "down") {
			this.walk(wasGrounded);
		}
		return super.update(dt);
	}

	/** Jump when asked to, or as it lands when asked a little too early. */
	private readJump() {
		if (input.isKeyJustPressed("jump")) {
			this.jumpAskedAt = timer.getTime();
		}
		if (this.grounded && timer.getTime() - this.jumpAskedAt < JUMP_BUFFER) {
			this.leap(JUMP_SPEED);
			sounds.jump();
		}
	}

	/** Go on at its speed. Up and down is for the physics. */
	private move() {
		const { adapter } = this;
		adapter.getVelocity3d(this, velocity);
		velocity.x = this.speed;
		adapter.setVelocity(this, velocity);
		// a jump that is held goes higher
		const isHeld = velocity.y < 0 && input.isKeyPressed("jump");
		adapter.setGravityScale(this, isHeld ? HELD_GRAVITY : GRAVITY);
	}

	/** Its legs go as fast as it does. */
	private walk(wasGrounded: boolean) {
		if (!wasGrounded) {
			this.onLand();
			if (!this.isCurrentAnimation("walk")) {
				this.setAnimation(BODY_TRACK, "walk", true);
			}
		}
		const track = this.animationState.getTrack(BODY_TRACK);
		if (track?.animation?.name === "walk") {
			track.timeScale = this.speed / WALK_SPEED;
		}
	}
}
