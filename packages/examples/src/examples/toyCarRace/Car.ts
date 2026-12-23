/**
 * Toy Car Race: a car. The physics adapter puts its body on wheels, and a
 * driver, the player or a rival, tells it what to do.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import type { Rapier3dAdapter, Vehicle } from "@melonjs/rapier3d-adapter";
import {
	Box3d,
	Capsule3d,
	GLTFModel,
	Mesh,
	math,
	ParticleEmitter,
	Quaternion,
	type Renderable,
	Vector3d,
} from "melonjs";
import { COLLISION } from "../racing/collision";
import type { Driver, Racer } from "../racing/Race";
import { type CarModel, UNIT } from "./constants";
import type { Track } from "./Track";

/** in pixels a second, every second */
const ACCELERATION = 11 * UNIT;
const REVERSE = 6 * UNIT;
const BRAKES = 22 * UNIT;
/** what slows it down when nobody touches the pedals */
const COASTING = 1.5 * UNIT;
/** the drag that sets the top speed: ACCELERATION / DRAG */
const DRAG = 1.15;
const TOP_SPEED = ACCELERATION / DRAG;
const TURBO = 1.9;
const TURBO_TIME = 1100;

/** how far the front wheels turn, in radians, standing and at top speed */
const LOCK = 0.5;
const LOCK_AT_SPEED = 0.2;
const STEER_RATE = 12;

/**
 * How heavy each one is, a truck shoves a racer aside, and how far its sides
 * are from its middle.
 */
const BUILD: Record<CarModel, { weight: number; side: number }> = {
	"vehicle-racer": { weight: 1, side: 0.27 * UNIT },
	"vehicle-speedster": { weight: 1.1, side: 0.27 * UNIT },
	"vehicle-truck": { weight: 1.7, side: 0.27 * UNIT },
	"vehicle-monster-truck": { weight: 2.4, side: 0.31 * UNIT },
};
/** cars bounce off each other, as toys do */
const BOUNCE = 0.5;

/** the most the tyres hold: hit harder than that, a car is knocked aside */
const HOLD = 1.1;
/** how they hold the road, and how they do on a banana */
const GRIP = 3;
const SLIPPERY = 0.05;
const SPIN_TIME = 800;
/** then this long to get away from the banana, in ms, before it can spin again */
const GRACE = 1500;
/** once round in that time, in radians a second at the start */
const SPIN = 11.5;
/** sliding sideways faster than this leaves smoke */
const SKID = 1.6 * UNIT;

/** the kit names the wheels of all its cars alike */
const WHEELS = [
	{ node: "wheel-fl", steering: true },
	{ node: "wheel-fr", steering: true },
	{ node: "wheel-bl", traction: true },
	{ node: "wheel-br", traction: true },
];

/**
 * Its body: a box between its sides, and a capsule standing at each corner,
 * round to glance off the walls. All upright, so that no car slides under
 * another. Its centre of mass is about as high as they are: hit there a car is
 * pushed, hit above it it tips over.
 */
const BUMPER = 0.13 * UNIT;
const BODY_HEIGHT = 0.52 * UNIT;
const BODY_Y = -0.31 * UNIT;
const BUMPER_Z = 0.31 * UNIT;
const LOW = -0.23 * UNIT;

/** this far from the middle of the road, for this long, it is put back */
const OFF_ROAD = 1.3 * UNIT;
const LOST_AFTER = 900;
/** nobody gets this far along the road in a frame: it is another part of it */
const JUMP = 2 * UNIT;

const UP = new Vector3d(0, 1, 0);

// reused every frame
const axis = new Vector3d();

export class Car extends GLTFModel implements Racer {
	driver: Driver | undefined;
	others: Racer[] = [];
	progress = 0;
	aside = 0;
	speed = 0;
	readonly topSpeed = TOP_SPEED;
	heading = 0;
	onKnock: ((force: number) => void) | undefined;

	/** how fast it goes sideways */
	private slide = 0;
	/** in pixels a second, as of its last update */
	private readonly velocity = new Vector3d();
	/** it has run into something since */
	private touched = false;
	private readonly coachwork: Mesh | undefined;
	private vehicle!: Vehicle;
	private mass = 1;
	private steering = 0;
	private turboFor = 0;
	/** in ms: how long it still spins, then how long ago it stopped, below 0 */
	private spinFor = -GRACE;
	private lostFor = 0;
	private readonly smoke = new ParticleEmitter(0, 0, {
		image: "smoke",
		totalParticles: 40,
		maxParticles: 2,
		frequency: 40,
		minLife: 300,
		maxLife: 700,
		speed: 0.6,
		speedVariation: 0.4,
		angleVariation: Math.PI,
		gravity: -0.02,
		minStartScale: 0.06,
		maxStartScale: 0.12,
		minEndScale: 0.2,
		maxEndScale: 0.3,
		tint: "#f3f3f7",
		// each puff stays where it was let off
		referenceSpace: "world",
	});

	constructor(
		model: CarModel,
		private readonly adapter: Rapier3dAdapter,
		readonly track: Track,
	) {
		// Kenney's cars are modelled with their nose toward -z
		super(model, { scale: UNIT, lit: true, shadowScale: 1.15, front: "-z" });
		this.name = model;
		// one shadow for the car, not one for each wheel too
		this.coachwork = this.getChildren().find((part): part is Mesh => {
			return part instanceof Mesh && !part.name.startsWith("wheel");
		});
		if (this.coachwork) {
			this.coachwork.castGroundShadow = true;
		}
		// it races off screen too
		this.alwaysUpdate = true;
		const { weight, side } = BUILD[model];
		const corner = side - BUMPER;
		this.bodyDef = {
			type: "dynamic",
			...COLLISION.car,
			shapes: [
				new Box3d(0, BODY_Y, 0, 2 * side, BODY_HEIGHT, 2 * BUMPER_Z),
				...[
					[-corner, BUMPER_Z],
					[corner, BUMPER_Z],
					[-corner, -BUMPER_Z],
					[corner, -BUMPER_Z],
				].map(([x, z]) => {
					return new Capsule3d(x, BODY_Y, z, BUMPER, BODY_HEIGHT);
				}),
			],
			density: weight,
			friction: 0.05,
			restitution: BOUNCE,
			frictionAir: DRAG,
		};
	}

	/** In the world, with a body: put it on its wheels. */
	override onActivateEvent() {
		this.vehicle = this.adapter.addVehicle(this, {
			wheels: WHEELS.map((wheel) => {
				return { ...wheel, sideFriction: GRIP, frictionSlip: HOLD };
			}),
			suspensionLength: 0.12 * UNIT,
			centerOfMass: { y: LOW },
		});
		this.mass = (this.body as Rapier3dAdapter.Body).mass();
		this.track.world.addChild(this.smoke, 0);
	}

	drive(gas: number, steer: number, dt: number) {
		const { vehicle, mass, speed } = this;
		const braking = gas < 0 && speed > 0.5 * UNIT;
		vehicle.brake = mass * (braking ? BRAKES : gas === 0 ? COASTING : 0);
		vehicle.engineForce =
			gas > 0
				? mass * gas * ACCELERATION * (this.turboFor > 0 ? TURBO : 1)
				: braking
					? 0
					: mass * gas * REVERSE;
		// the faster it goes, the less its wheels turn
		const lock = math.lerp(
			LOCK,
			LOCK_AT_SPEED,
			math.clamp(Math.abs(speed) / TOP_SPEED, 0, 1),
		);
		this.steering = math.damp(
			this.steering,
			steer * lock,
			STEER_RATE,
			dt / 1000,
		);
		vehicle.steering = this.steering;
	}

	/** An item box: a push for a moment. */
	turbo() {
		this.turboFor = TURBO_TIME;
	}

	/** A banana: no grip for a moment, and a good spin. */
	spin() {
		if (this.spinFor < -GRACE) {
			this.spinFor = SPIN_TIME;
			const side = this.steering < 0 ? -1 : 1;
			this.adapter.setAngularVelocity(this, new Vector3d(0, side * SPIN, 0));
		}
	}

	get spinning() {
		return this.spinFor > 0;
	}

	get skidding() {
		return this.vehicle.isInContact && Math.abs(this.slide) > SKID;
	}

	headingTo(offset: number, aside: number) {
		const { x, z } = this.track.place(offset, aside);
		return Math.atan2(x - this.pos.x, z - this.depth);
	}

	putAt(offset: number, aside: number) {
		const { adapter, track } = this;
		const { x, y, z, heading } = track.place(offset, aside);
		this.progress = offset;
		adapter.setPosition(this, new Vector3d(x, y - 0.3 * UNIT, z));
		adapter.setRotation(this, new Quaternion().rotate(heading, UP));
		adapter.setVelocity(this, this.velocity.set(0, 0, 0));
		adapter.setAngularVelocity(this, new Vector3d());
		this.lostFor = 0;
		this.spinFor = 0;
	}

	override update(dt: number) {
		const { adapter, track, vehicle, velocity } = this;
		this.speed = vehicle.speed;
		const turn = adapter.getRotation(this);
		const before = velocity.clone();
		adapter.getVelocity3d(this, velocity);
		if (this.touched) {
			// a hit is as hard as the change it makes
			this.touched = false;
			const change = velocity.distance(before);
			this.onKnock?.(math.clamp(change / TOP_SPEED, 0, 1));
		}
		this.slide = velocity.dot(turn.apply(axis.set(1, 0, 0)));
		turn.apply(axis.set(0, 0, 1));
		this.heading = Math.atan2(axis.x, axis.z);
		const upright = -turn.apply(axis.set(0, -1, 0)).y;

		// further along the same stretch of road, not on one that crosses it
		const { x, y } = this.pos;
		const length = track.road.getLength();
		const step = math.wrap(
			track.road.getClosestOffset({ x, y, z: this.depth }) - this.progress,
			-length / 2,
			length / 2,
		);
		if (Math.abs(step) < JUMP) {
			this.progress += step;
		}
		const place = track.place(this.progress, 0);
		if (this.coachwork) {
			this.coachwork.shadowGroundY = Math.min(0, place.y) - 0.1 * UNIT;
		}

		this.turboFor -= dt;
		this.spinFor -= dt;
		for (const wheel of vehicle.wheels) {
			wheel.sideFriction = this.spinFor > 0 ? SLIPPERY : GRIP;
		}

		// off the road, or on its roof
		this.aside =
			(x - place.x) * Math.cos(place.heading) -
			(this.depth - place.z) * Math.sin(place.heading);
		this.lostFor =
			Math.abs(this.aside) > OFF_ROAD || upright < 0.4 ? this.lostFor + dt : 0;
		if (this.lostFor > LOST_AFTER) {
			this.putAt(this.progress, 0);
		}

		if (this.spinFor > 0 || !this.driver) {
			vehicle.engineForce = 0;
			vehicle.brake = 0;
		} else {
			this.driver(this, dt);
		}

		this.smoke.pos.set(this.pos.x, this.pos.y);
		this.smoke.depth = this.depth;
		if (!this.skidding && this.turboFor <= 0) {
			this.smoke.stopStream();
		} else if (!this.smoke.isRunning()) {
			this.smoke.streamParticles();
		}
		return super.update(dt);
	}

	/** Walls, cones and other cars: what it drives through makes no knock. */
	onCollisionStart(_response: object, other: Renderable) {
		if (other.body.collisionType !== COLLISION.item.collisionType) {
			this.touched = true;
		}
	}
}
