/**
 * Pocket Racers: a car. Its tyres push it forward and hold it sideways, as far as they
 * can, and the physics does the bumps. A driver, the player or a rival, tells it
 * what to do.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type CollisionResponse,
	math,
	type Renderable,
	RoundRect,
	Sprite,
	type TextureAtlas,
	Vector2d,
} from "melonjs";
import { COLLISION } from "../../racing/collision";
import { TyreSmoke } from "../../racing/entities/TyreSmoke";
import type { Driver, Racer } from "../../racing/Race";
import { type CARS, DEPTH, HALF_ROAD, TILE } from "../constants";
import type { Track } from "../Track";
import { OIL } from "./Oil";
import { SkidMarks } from "./SkidMarks";

// speeds are in pixels a second, and what changes them in pixels a second²
const ACCELERATION = 760;
const REVERSE = 400;
const BRAKES = 1300;
/** the share of its speed a car loses each second, on the road and on grass */
const DRAG = 1.2;
const DRAG_ON_GRASS = 3.1;
/** where the engine and the drag balance out */
const TOP_SPEED = ACCELERATION / DRAG;

/** how fast it turns, in radians a second: slowly driven, and flat out */
const TURN = 3.5;
const TURN_AT_TOP_SPEED = 2.6;
/** the speed from which it turns that fast: a car that stands does not turn */
const TURN_FROM = 170;
/** how soon it gets to turn as fast as it is steered, in radians a second² */
const TURN_ACCELERATION = 22;

/** how hard the tyres stop a sideways slide, on the road and on oil */
const GRIP = 1500;
const GRIP_ON_OIL = 100;
/** sliding sideways faster than this leaves smoke, and marks */
const SKID_FROM = 130;

/** how long a car spins on oil, in ms, and how fast: once round in that time */
const SPIN_TIME = 750;
const SPIN = math.TAU / (SPIN_TIME / 1000);
/** how long it then has to get away from the oil before it can spin again */
const SAFE_TIME = 1500;

const BOUNCE = 0.45;
/** the impulse that stops a car of weight 1 from its top speed */
const HARDEST_HIT = 390;

/** how tall it stands: its roof is a little narrower than its doors */
const BODYWORK = { height: 18, taper: 0.12 };

/** a car this far from the road, for this long, in ms, is put back on it */
const OFF_ROAD = 2.6 * TILE;
const LOST_AFTER = 1200;
/** nobody gets this far along the road in a frame: it is another part of it */
const LONGEST_STEP = 1.5 * TILE;

export class Car extends Sprite implements Racer {
	driver: Driver | undefined;
	others: Racer[] = [];
	progress = 0;
	aside = 0;
	speed = 0;
	readonly topSpeed = TOP_SPEED;
	heading = 0;
	onKnock: ((force: number) => void) | undefined;

	/** how fast it slides sideways, to its right */
	private slide = 0;
	/** what the driver asked for in this frame */
	private gas = 0;
	private steer = 0;
	/** how hard it was hit since the last frame */
	private impulse = 0;
	/** how long it still spins, and is safe from the next puddle, in ms */
	private spinFor = 0;
	private safeFor = 0;
	/** how long it has been off the road, in ms */
	private lostFor = 0;
	private readonly smoke = new TyreSmoke(1, 0);
	private readonly marks: SkidMarks;

	constructor(
		vehicles: TextureAtlas,
		{ region, weight }: (typeof CARS)[number],
		readonly track: Track,
	) {
		super(0, 0, { image: vehicles, region, extrusion: BODYWORK });
		this.name = region;
		this.marks = new SkidMarks(track.world);
		// it races off screen too
		this.alwaysUpdate = true;
		this.bodyDef = {
			type: "dynamic",
			...COLLISION.car,
			shapes: [new RoundRect(0, 0, this.width, this.height, 8)],
			density: weight,
			friction: 0.2,
			restitution: BOUNCE,
		};
	}

	override onActivateEvent() {
		super.onActivateEvent();
		this.track.world.addChild(this.smoke, DEPTH.smoke);
	}

	drive(gas: number, steer: number) {
		this.gas = gas;
		this.steer = steer;
	}

	get spinning() {
		return this.spinFor > 0;
	}

	get skidding() {
		return Math.abs(this.slide) > SKID_FROM;
	}

	headingTo(offset: number, aside: number) {
		const { x, y } = this.track.road.sample(offset, aside);
		return Math.atan2(x - this.pos.x, this.pos.y - y);
	}

	putAt(offset: number, aside: number) {
		const { road, world } = this.track;
		const { adapter } = world;
		adapter.setPosition(this, road.sample(offset, aside));
		adapter.setAngle?.(this, this.track.headingAt(offset));
		adapter.setVelocity(this, new Vector2d());
		adapter.setAngularVelocity?.(this, 0);
		this.progress = offset;
		this.lostFor = 0;
		this.spinFor = 0;
		this.safeFor = SAFE_TIME;
	}

	override update(dt: number) {
		this.locate();
		this.putBackWhenLost(dt);
		this.spinFor -= dt;
		this.safeFor -= dt;
		this.askDriver(dt);
		this.reportKnock();
		this.move(dt / 1000);
		this.leaveTraces();
		return super.update(dt);
	}

	/** Oil spins it. Anything else it hits makes a knock. */
	onCollisionStart(response: CollisionResponse, other: Renderable) {
		if (other.name === OIL) {
			this.spin();
		} else {
			this.impulse += response.impulse ?? 0;
		}
	}

	/** No grip for a moment, and a good spin. */
	private spin() {
		if (this.safeFor <= 0) {
			this.spinFor = SPIN_TIME;
			this.safeFor = SPIN_TIME + SAFE_TIME;
		}
	}

	/** Measure how far along the road it is, and how far to its side. */
	private locate() {
		const { road } = this.track;
		// further along the same stretch of road, not on one that runs beside it
		this.progress = road.getClosestOffset(
			this.pos,
			this.progress,
			LONGEST_STEP,
		);
		this.aside = road.getAside(this.pos, this.progress);
	}

	private putBackWhenLost(dt: number) {
		const onRoad = this.track.road.sample(this.progress);
		const isOff = onRoad.distance(this.pos) > OFF_ROAD;
		this.lostFor = isOff ? this.lostFor + dt : 0;
		if (this.lostFor > LOST_AFTER) {
			this.putAt(this.progress, 0);
		}
	}

	private askDriver(dt: number) {
		this.drive(0, 0);
		if (!this.spinning) {
			this.driver?.(this, dt);
		}
	}

	private reportKnock() {
		if (this.impulse > 0) {
			this.onKnock?.(math.clamp(this.impulse / HARDEST_HIT, 0, 1));
			this.impulse = 0;
		}
	}

	/** Change the speed the physics gave it by what its tyres do. */
	private move(seconds: number) {
		const { adapter } = this.track.world;
		this.heading = adapter.getAngle?.(this) ?? 0;
		const forward = new Vector2d(0, -1).rotate(this.heading);
		const right = new Vector2d(1, 0).rotate(this.heading);
		const velocity = adapter.getVelocity(this, new Vector2d());
		this.speed = velocity.dot(forward);
		this.slide = velocity.dot(right);

		const speed = this.speed + this.getAcceleration() * seconds;
		const grip = this.spinning ? GRIP_ON_OIL : GRIP;
		const slide = math.moveTowards(this.slide, 0, grip * seconds);
		adapter.setVelocity(this, forward.scale(speed).add(right.scale(slide)));

		const turning = adapter.getAngularVelocity?.(this) ?? 0;
		adapter.setAngularVelocity?.(
			this,
			math.moveTowards(
				turning,
				this.getTurn(speed),
				TURN_ACCELERATION * seconds,
			),
		);
	}

	/** What the pedals and the ground do to its speed. */
	private getAcceleration() {
		const { speed } = this;
		const onGrass = Math.abs(this.aside) > HALF_ROAD;
		const drag = speed * (onGrass ? DRAG_ON_GRASS : DRAG);
		if (this.gas > 0) {
			return this.gas * ACCELERATION - drag;
		}
		return this.gas * (speed > 0 ? BRAKES : REVERSE) - drag;
	}

	/** How fast the front wheels turn it: the other way round in reverse. */
	private getTurn(speed: number) {
		if (this.spinning) {
			return SPIN;
		}
		const flatOut = math.clamp(Math.abs(speed) / TOP_SPEED, 0, 1);
		return (
			this.steer *
			math.lerp(TURN, TURN_AT_TOP_SPEED, flatOut) *
			math.clamp(speed / TURN_FROM, -1, 1)
		);
	}

	/** Smoke, and marks on the road, for as long as it slides. */
	private leaveTraces() {
		this.smoke.follow(this, this.skidding);
		if (this.skidding) {
			this.marks.draw(this, this.heading);
		} else {
			this.marks.stop();
		}
	}
}
