/**
 * Pet Parade: a pet. It hops on the spot until the hero finds it, then follows.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	audio,
	type BuiltinAdapter,
	Capsule3d,
	Mesh,
	math,
	Sphere,
	Vector3d,
} from "melonjs";
import { COLLISION, GROUND_Y, TOON_STYLE } from "./constants";
import type { Footsteps } from "./Footsteps";

const SIZE = 105;
/** how close the hero has to come */
const REACH = 80;
/** between two pets in the parade */
const GAP = 95;
const TROT_SPEED = 9;
const CATCH_UP = 0.08;
const ARRIVED = 6;
/** closer to its place than this, it moves without turning */
const NUDGE = 25;
/** how quickly it gets up to speed */
const GRIP = 18;
const TURN_RATE = 10;
const HOP_WAITING = 4;
const HOP_TROTTING = 6;
const HOP_JOY = 13;

// reused every frame
const velocity = new Vector3d();

export class Pet extends Mesh {
	onReached?: () => void;
	dancing = false;
	/** its place in the parade, 0 right behind the hero, or -1 while lost */
	private place = -1;
	private joyful = false;

	constructor(
		private readonly adapter: BuiltinAdapter,
		private readonly footsteps: Footsteps,
		name: string,
		x: number,
	) {
		// a little above the grass
		super(x, GROUND_Y - SIZE, {
			...TOON_STYLE,
			model: name,
			material: name,
			texture: "colormap",
			width: SIZE,
			height: SIZE,
		});
		this.name = name.replace("animal-", "");
		// off screen too, or the end of the parade would freeze
		this.alwaysUpdate = true;

		const body = new Capsule3d(0, 0, 0, SIZE * 0.4, SIZE);
		body.collisionMask = COLLISION.petBody;
		// a trigger calls `onCollisionStart`, and pushes nobody
		const reach = new Sphere(0, 0, 0, REACH);
		reach.collisionMask = COLLISION.petReach;
		reach.isTrigger = true;
		this.bodyDef = {
			type: "dynamic",
			...COLLISION.pet,
			shapes: [body, reach],
		};
		// face the camera while it waits
		this.yaw = Math.PI;
	}

	get found() {
		return this.place >= 0;
	}

	onCollisionStart(_response: unknown, other: { name?: string }) {
		if (!this.found && other.name === "hero") {
			this.onReached?.();
		}
	}

	/** Found! Take a place in the parade. */
	join(place: number) {
		this.place = place;
		this.joyful = true;
		// two notes, a little higher for each pet found
		const pitch = 1 + place * 0.08;
		const note = { wave: "triangle", gain: 0.12 } as const;
		audio.tone({ ...note, freq: 660 * pitch, duration: 0.09 });
		audio.tone({ ...note, freq: 990 * pitch, duration: 0.14, delay: 0.08 });
	}

	override update(dt: number) {
		const seconds = dt / 1000;
		let speedX = 0;
		let speedZ = 0;
		let hop = HOP_WAITING;
		if (this.found) {
			const target = this.footsteps.pointBehind((this.place + 1) * GAP);
			const x = target.x - this.pos.x;
			const z = target.y - this.depth;
			const distance = Math.hypot(x, z);
			if (distance > ARRIVED) {
				const speed = Math.min(distance * CATCH_UP, TROT_SPEED);
				speedX = (x / distance) * speed;
				speedZ = (z / distance) * speed;
				hop = HOP_TROTTING;
				if (distance > NUDGE) {
					const share = math.damp(0, 1, TURN_RATE, seconds);
					this.yaw = math.lerpAngle(this.yaw, Math.atan2(x, z), share);
				}
			}
		}

		this.adapter.getVelocity3d(this, velocity);
		velocity.x = math.damp(velocity.x, speedX, GRIP, seconds);
		velocity.z = math.damp(velocity.z, speedZ, GRIP, seconds);
		// landed: hop again
		if (this.adapter.isGrounded(this)) {
			if (this.joyful || this.dancing) {
				hop = HOP_JOY;
				this.joyful = false;
			}
			// a little random, so that no two hop in step
			velocity.y = -hop * math.randomFloat(0.8, 1.2);
		}
		this.adapter.setVelocity(this, velocity);
		return super.update(dt);
	}
}
