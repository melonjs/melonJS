/**
 * Pet Parade: the hero, an animated glTF model on a physics body.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type BuiltinAdapter,
	Capsule3d,
	GLTFModel,
	input,
	math,
	Vector2d,
	Vector3d,
} from "melonjs";
import { COLLISION, TOON_STYLE } from "./constants";
import { Footsteps } from "./Footsteps";

const SCALE = 70;
const HEIGHT = 190;
const RADIUS = 40;
const WALK_SPEED = 5.5;
const RUN_SPEED = 9.3;
/** how quickly it gets up to speed */
const GRIP = 18;
const TURN_RATE = 14;

// reused every frame
const push = new Vector2d();
const velocity = new Vector3d();

export class Hero extends GLTFModel {
	readonly footsteps = new Footsteps();
	moving = false;
	running = false;
	grounded = false;
	/** the round is over: the controls do nothing */
	private posing = false;

	constructor(private readonly adapter: BuiltinAdapter) {
		super("hero", {
			...TOON_STYLE,
			scale: SCALE,
			crossfade: 150,
		});
		this.name = "hero";
		// off screen too, or it would stop falling
		this.alwaysUpdate = true;
		this.bodyDef = {
			type: "dynamic",
			...COLLISION.hero,
			// from its feet up
			shapes: [new Capsule3d(0, -HEIGHT / 2, 0, RADIUS, HEIGHT)],
		};
		this.setCurrentAnimation("idle");
	}

	override update(dt: number) {
		// y is along the world's z
		input.getVector("left", "right", "back", "forward", push);
		if (this.posing) {
			push.set(0, 0);
		}
		this.moving = push.length() > 0;
		this.running = this.moving && input.isKeyPressed("run");
		this.grounded = this.adapter.isGrounded(this);

		// ease toward the speed asked for, and leave y to gravity
		const speed = this.running ? RUN_SPEED : WALK_SPEED;
		const seconds = dt / 1000;
		this.adapter.getVelocity3d(this, velocity);
		velocity.x = math.damp(velocity.x, push.x * speed, GRIP, seconds);
		velocity.z = math.damp(velocity.z, push.y * speed, GRIP, seconds);
		this.adapter.setVelocity(this, velocity);

		if (this.moving) {
			// face the way it walks
			const share = math.damp(0, 1, TURN_RATE, seconds);
			this.yaw = math.lerpAngle(this.yaw, Math.atan2(push.x, push.y), share);
		}
		if (this.grounded) {
			// on the grass only: the pets do not follow it off the edge
			this.footsteps.record(this.pos.x, this.depth);
			if (!this.posing) {
				this.setCurrentAnimation(
					this.running ? "sprint" : this.moving ? "walk" : "idle",
				);
			}
		}
		return super.update(dt);
	}

	/** Stop, and hold a pose from the model's animations. */
	pose(clip: string) {
		this.posing = true;
		this.setCurrentAnimation(clip);
	}
}
