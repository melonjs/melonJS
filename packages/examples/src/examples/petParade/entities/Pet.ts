/**
 * melonJS — Pet Parade: a lost pet, one of Kenney's Cube Pets.
 *
 * A `Mesh` made from an OBJ model and its material, on a dynamic body with a
 * `Capsule3d` shape (the built-in physics meets a mesh exactly with a
 * capsule or a sphere): gravity keeps it on the meadow, and every move it makes is a
 * hop. It waits, hopping on the spot, until the hero walks close; then it
 * jumps for joy and trots after the hero's footsteps, at its own place in the
 * line, bumping into the pets around it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	audio,
	type BuiltinAdapter,
	Capsule3d,
	Mesh,
	math,
	Vector3d,
} from "melonjs";
import {
	BODIES,
	FIND_DISTANCE,
	GROUND_Y,
	HOP_JOY,
	HOP_TROTTING,
	HOP_WAITING,
	PARADE_GAP,
	PET_SIZE,
	TOON_STYLE,
} from "../constants";
import type { Footsteps } from "../game/Footsteps";
import { Heading } from "./Heading";
import type { Hero } from "./Hero";

/** how fast a pet trots after the parade, at most, in units per step */
const TROT_SPEED = 9;
/** how quickly a pet gets up to speed, and stops */
const GRIP = 9;
/** the velocity read from the physics and given back, reused every call */
const velocity = new Vector3d();

/**
 * A happy two-note chirp, made by the engine: no sound file needed.
 * @param pitch - 1 for the first pet found, a little higher for each next one
 */
const chirp = (pitch: number) => {
	audio.tone({
		freq: 660 * pitch,
		duration: 0.09,
		wave: "triangle",
		gain: 0.12,
	});
	audio.tone({
		freq: 990 * pitch,
		duration: 0.14,
		wave: "triangle",
		gain: 0.12,
		delay: 0.08,
	});
};

export class Pet extends Mesh {
	/** whether the hero has found it */
	found = false;
	/** its place in the parade, once found: 0 is right behind the hero */
	place = -1;
	/** whether the parade is complete, and the pet dances */
	dancing = false;
	/** the way it faces: Cube Pets face +z as loaded */
	private readonly heading = new Heading(this);
	/** set by `join`: a jump for joy at its next step on the grass */
	private joyful = false;

	/**
	 * @param adapter - the physics the pet moves with
	 * @param name - the name its model and material were loaded under
	 * @param x - where it waits on the meadow
	 * @param z - where it waits on the meadow
	 */
	constructor(
		private readonly adapter: BuiltinAdapter,
		name: string,
		x: number,
		z: number,
	) {
		// a mesh is placed by its middle: this one is dropped onto the grass
		super(x, GROUND_Y - PET_SIZE, {
			...TOON_STYLE,
			model: name,
			material: name,
			texture: "colormap",
			width: PET_SIZE,
			height: PET_SIZE,
			// the shadow stays on the grass while the pet hops above it
			shadowGroundY: GROUND_Y,
		});
		this.name = name.replace("animal-", "");
		this.depth = z;
		this.bodyDef = {
			type: "dynamic",
			...BODIES.pet,
			shapes: [new Capsule3d(0, 0, 0, PET_SIZE * 0.4, PET_SIZE)],
		};
		// look toward the camera while waiting
		this.heading.turn(Math.PI);
	}

	/**
	 * Whether the hero is close enough to find this pet.
	 * @param hero - the hero
	 * @returns true within the find distance
	 */
	near(hero: Hero) {
		const dx = hero.pos.x - this.pos.x;
		const dz = hero.depth - this.depth;
		return Math.hypot(dx, dz) < FIND_DISTANCE;
	}

	/**
	 * Found! A chirp, a jump for joy, then off to the back of the line.
	 * @param place - its place in the parade
	 */
	join(place: number) {
		this.found = true;
		this.place = place;
		this.joyful = true;
		chirp(1 + place * 0.08);
	}

	/**
	 * Put the pet back on the meadow, after a fall.
	 * @param x - where it lands
	 * @param z - where it lands
	 */
	placeAt(x: number, z: number) {
		this.adapter.setPosition(this, new Vector3d(x, GROUND_Y - PET_SIZE, z));
		this.adapter.setVelocity(this, velocity.set(0, 0, 0));
	}

	/**
	 * One step of the pet's life: hop on the spot while it waits, or trot
	 * after the hero's footsteps once found. Each pet aims for a point
	 * further back along them for its place in the line.
	 * @param footsteps - where the hero has walked
	 * @param dt - the time since the last frame, in ms
	 */
	step(footsteps: Footsteps, dt: number) {
		const seconds = dt / 1000;
		this.adapter.getVelocity3d(this, velocity);
		const grounded = this.adapter.isGrounded(this);

		let hop = HOP_WAITING;
		let wantX = 0;
		let wantZ = 0;
		if (this.found) {
			const target = footsteps.pointBehind((this.place + 1) * PARADE_GAP);
			const dx = target.x - this.pos.x;
			const dz = target.y - this.depth;
			const distance = Math.hypot(dx, dz);
			if (distance > 6) {
				// faster the further behind it is, up to its best trot
				const speed = Math.min(distance * 0.08, TROT_SPEED) / distance;
				wantX = dx * speed;
				wantZ = dz * speed;
				hop = HOP_TROTTING;
				this.heading.face(dx, dz, 10, seconds);
			}
		}
		velocity.x = math.damp(velocity.x, wantX, GRIP, seconds);
		velocity.z = math.damp(velocity.z, wantZ, GRIP, seconds);

		// every move is a hop: off the grass again as soon as it lands
		if (grounded && velocity.y >= 0) {
			if (this.joyful || this.dancing) {
				hop = HOP_JOY;
				this.joyful = false;
			}
			// a little more or less each time, so the pets never hop in step
			velocity.y = -hop * math.randomFloat(0.8, 1.2);
		}
		this.adapter.setVelocity(this, velocity);
	}
}
