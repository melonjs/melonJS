/**
 * Toy Car Race: a car. The physics adapter puts its body on wheels, and a driver, the
 * player or a rival, tells it what to do.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import type { Rapier3dAdapter, Vehicle } from "@melonjs/rapier3d-adapter";
import {
	type CollisionResponse,
	GLTFModel,
	Mesh,
	math,
	Quaternion,
	timer,
	Vector3d,
} from "melonjs";
import { TyreSmoke } from "../../racing/entities/TyreSmoke";
import type { Driver, Racer } from "../../racing/Race";
import { type CarModel, UNIT } from "../constants";
import type { Track } from "../track/Track";
import { carBody, WEIGHT_Y, WHEELS } from "./carBody";

// speeds are in pixels a second, and what changes them in pixels a second²
const ACCELERATION = 11 * UNIT;
const REVERSE = 6 * UNIT;
const BRAKES = 22 * UNIT;
/** what slows it down when nobody touches the pedals */
const COASTING = 1.5 * UNIT;
/** the share of its speed a car loses each second */
const DRAG = 1.15;
/** where the engine and the drag balance out */
const TOP_SPEED = ACCELERATION / DRAG;
/** slower than this, the brake pedal is the reverse */
const REVERSE_FROM = 0.5 * UNIT;

/** how many times harder the engine pushes after an item box, and for how long */
const TURBO = 1.9;
const TURBO_TIME = 1100;

/** how far the front wheels turn, in radians: standing, and at top speed */
const STEERING = 0.5;
const STEERING_AT_TOP_SPEED = 0.2;
/** how soon they do, as a rate for `math.damp` */
const STEERING_RATE = 12;

/** the most the tyres can hold: hit harder, a car is knocked aside */
const FRICTION_SLIP = 1.1;
/** how fast they stop a sideways slide, on the road and on a banana */
const GRIP = 3;
const GRIP_ON_BANANA = 0.05;
/** a tyre that holds by less than this slides */
const SKID_BELOW = 0.9;

/** how long a car spins on a banana, in ms: about once round */
const SPIN_TIME = 800;
/** how fast it begins to, in radians a second */
const SPIN = 11.5;
/** how long it then has to get away before it can spin again, in ms */
const SAFE_TIME = 1500;

/** a car this far from the middle of the road is off it */
const OFF_ROAD = 1.3 * UNIT;
/** one that leans more than this lies on its side: 1 is upright, 0 level */
const TIPPED_OVER = 0.4;
/** after this long, in ms, either is put back on the road */
const LOST_AFTER = 900;
/** how far above the road it is put down */
const DROP = 0.3 * UNIT;
/** nobody gets this far along the road in a frame: it is another part of it */
const LONGEST_STEP = 2 * UNIT;

const UP = new Vector3d(0, 1, 0);

export class Car extends GLTFModel implements Racer {
	driver: Driver | undefined;
	others: Racer[] = [];
	progress = 0;
	aside = 0;
	speed = 0;
	readonly topSpeed = TOP_SPEED;
	onKnock: ((force: number) => void) | undefined;

	private vehicle!: Vehicle;
	private mass = 1;
	/** the model but for its wheels: what casts the car's shadow */
	private readonly coachwork: Mesh | undefined;
	private readonly smoke = new TyreSmoke(0.75, -0.02);
	/** how hard it was hit since the last frame, by all that hit it */
	private impulse = 0;
	private hasTurbo = false;
	private turboTimer = 0;
	/** how long it still spins, and is safe from the next banana, in ms */
	private spinFor = 0;
	private safeFor = 0;
	/** how long it has been off the road, or on its side, in ms */
	private lostFor = 0;

	constructor(
		model: CarModel,
		private readonly adapter: Rapier3dAdapter,
		readonly track: Track,
	) {
		// Kenney's cars are modelled with their nose toward -z
		super(model, { scale: UNIT, lit: true, shadowScale: 1.15, front: "-z" });
		this.name = model;
		this.bodyDef = carBody(model, DRAG);
		// it races off screen too
		this.alwaysUpdate = true;
		// one shadow for the car, not one for each wheel too
		this.coachwork = this.getChildByType(Mesh).find((part) => {
			return !part.name.startsWith("wheel");
		});
		if (this.coachwork) {
			this.coachwork.castGroundShadow = true;
		}
	}

	/** In the world, with a body: put it on its wheels. */
	override onActivateEvent() {
		this.vehicle = this.adapter.addVehicle(this, {
			wheels: WHEELS,
			sideFriction: GRIP,
			frictionSlip: FRICTION_SLIP,
			suspensionLength: 0.12 * UNIT,
			centerOfMass: { y: WEIGHT_Y },
		});
		this.mass = (this.body as Rapier3dAdapter.Body).mass();
		this.track.world.addChild(this.smoke, 0);
	}

	override onDeactivateEvent() {
		timer.clearTimeout(this.turboTimer);
	}

	get heading() {
		return this.yaw;
	}

	get spinning() {
		return this.spinFor > 0;
	}

	/** Whether it slides: one tyre alone lets go in any bend. */
	get skidding() {
		const sliding = this.vehicle.wheels.filter((wheel) => {
			return wheel.skidInfo < SKID_BELOW;
		});
		return this.spinning || sliding.length > 1;
	}

	drive(gas: number, steer: number, dt: number) {
		const { vehicle, mass } = this;
		const isBraking = gas < 0 && this.speed > REVERSE_FROM;
		vehicle.brake = 0;
		vehicle.engineForce = 0;
		if (isBraking) {
			vehicle.brake = mass * BRAKES;
		} else if (gas === 0) {
			vehicle.brake = mass * COASTING;
		} else if (gas < 0) {
			vehicle.engineForce = mass * gas * REVERSE;
		} else {
			vehicle.engineForce =
				mass * gas * ACCELERATION * (this.hasTurbo ? TURBO : 1);
		}

		// the faster it goes, the less its wheels turn
		const flatOut = math.clamp(Math.abs(this.speed) / TOP_SPEED, 0, 1);
		const furthest = math.lerp(STEERING, STEERING_AT_TOP_SPEED, flatOut);
		vehicle.steering = math.damp(
			vehicle.steering,
			steer * furthest,
			STEERING_RATE,
			dt / 1000,
		);
	}

	/** An item box: a push for a moment. */
	turbo() {
		timer.clearTimeout(this.turboTimer);
		this.hasTurbo = true;
		this.turboTimer = timer.setTimeout(() => {
			this.hasTurbo = false;
		}, TURBO_TIME);
	}

	/** A banana: no grip for a moment, and a good spin. */
	spin() {
		if (this.safeFor <= 0) {
			this.spinFor = SPIN_TIME;
			this.safeFor = SPIN_TIME + SAFE_TIME;
			const side = this.vehicle.steering < 0 ? -1 : 1;
			this.adapter.setAngularVelocity(this, new Vector3d(0, side * SPIN, 0));
		}
	}

	headingTo(offset: number, aside: number) {
		const { x, z } = this.track.road.sample(offset, aside);
		return Math.atan2(x - this.pos.x, z - this.depth);
	}

	putAt(offset: number, aside: number) {
		const { adapter, track } = this;
		const place = track.road.sample(offset, aside);
		place.y -= DROP;
		const turn = new Quaternion().rotate(track.headingAt(offset), UP);
		adapter.setPosition(this, place);
		adapter.setRotation(this, turn);
		adapter.setVelocity(this, new Vector3d());
		adapter.setAngularVelocity(this, new Vector3d());
		this.progress = offset;
		this.lostFor = 0;
		this.spinFor = 0;
		this.safeFor = SAFE_TIME;
	}

	override update(dt: number) {
		this.speed = this.vehicle.speed;
		this.spinFor -= dt;
		this.safeFor -= dt;
		this.locate();
		this.placeShadow();
		this.putBackWhenLost(dt);
		this.setGrip(this.spinning ? GRIP_ON_BANANA : GRIP);
		this.askDriver(dt);
		this.reportKnock();
		this.smoke.follow(this, this.skidding || this.hasTurbo);
		this.smoke.depth = this.depth;
		return super.update(dt);
	}

	/** Each of its shapes that hits something tells how hard, once. */
	onCollisionStart(response: CollisionResponse) {
		this.impulse += response.impulse ?? 0;
	}

	/** Measure how far along the road it is, and how far to its side. */
	private locate() {
		const { road } = this.track;
		const here = new Vector3d(this.pos.x, this.pos.y, this.depth);
		// further along the same stretch of road, not on one that crosses it
		this.progress = road.getClosestOffset(here, this.progress, LONGEST_STEP);
		this.aside = road.getAside(here, this.progress);
	}

	/** Its shadow is on the road below it, up on the bridge too. */
	private placeShadow() {
		if (this.coachwork) {
			const road = this.track.road.sample(this.progress);
			this.coachwork.shadowGroundY = Math.min(0, road.y) - 0.1 * UNIT;
		}
	}

	private putBackWhenLost(dt: number) {
		const up = this.adapter.getRotation(this).apply(new Vector3d(0, 1, 0));
		const isLost = Math.abs(this.aside) > OFF_ROAD || up.y < TIPPED_OVER;
		this.lostFor = isLost ? this.lostFor + dt : 0;
		if (this.lostFor > LOST_AFTER) {
			this.putAt(this.progress, 0);
		}
	}

	private setGrip(grip: number) {
		for (const wheel of this.vehicle.wheels) {
			wheel.sideFriction = grip;
		}
	}

	/** Nobody drives a car that spins, or before the race. */
	private askDriver(dt: number) {
		if (this.driver && !this.spinning) {
			this.driver(this, dt);
		} else {
			this.vehicle.engineForce = 0;
			this.vehicle.brake = 0;
		}
	}

	private reportKnock() {
		if (this.impulse > 0) {
			// 1 is what it takes to stop it from its top speed
			const force = this.impulse / (this.mass * TOP_SPEED);
			this.onKnock?.(math.clamp(force, 0, 1));
			this.impulse = 0;
		}
	}
}
