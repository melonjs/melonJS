/**
 * Pocket Racers: a car. Its tyres push it forward and hold it sideways, as far
 * as they can; the physics does the bumps. A driver, the player or a rival,
 * tells it what to do.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	math,
	ParticleEmitter,
	type Renderable,
	RoundRect,
	Sprite,
	type TextureAtlas,
	Trail,
	Vector2d,
} from "melonjs";
import { COLLISION } from "../racing/collision";
import type { Driver, Racer } from "../racing/Race";
import type { Track } from "./circuit";
import { type CARS, DEPTH, HALF_ROAD, TILE } from "./constants";

// speeds and accelerations are in pixels, a second
const ACCELERATION = 760;
const REVERSE = 400;
const BRAKES = 1300;
/** the drag that sets the top speed: ACCELERATION / DRAG */
const DRAG = 1.2;
const TOP_SPEED = ACCELERATION / DRAG;
/** and how much more there is on the grass */
const GRASS_DRAG = 1.9;

/** how fast it turns, in radians a second: standing starts, and flat out */
const TURN = 3.5;
const TURN_AT_SPEED = 2.6;
/** the speed from which it turns that fast */
const TURN_FROM = 170;
/** how soon it does: a car hit on the corner spins for a moment */
const TURN_RATE = 22;

/** how hard the tyres hold it sideways, on the road and on oil */
const GRIP = 1500;
const SLIPPERY = 100;
const SPIN_TIME = 750;
/** then this long to get away from the oil, in ms, before it can spin again */
const GRACE = 1500;
/** once round in that time */
const SPIN = (2 * Math.PI) / (SPIN_TIME / 1000);
/** sliding sideways faster than this leaves smoke, and marks */
const SKID = 130;

const BOUNCE = 0.45;

/** how tall it is: its roof is a little narrower than its doors */
const BODYWORK = { height: 18, taper: 0.12 };

/** where the back tyres are, from its middle */
const TYRES = [
	{ x: -14, y: 24 },
	{ x: 14, y: 24 },
];

/** this far from the road, for this long, it is put back */
const OFF_ROAD = 2.6 * TILE;
const LOST_AFTER = 1200;
/** nobody gets this far along the road in a frame: it is another part of it */
const JUMP = 1.5 * TILE;

export class Car extends Sprite implements Racer {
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
	/** what its tyres made of its speed, last time */
	private readonly velocity = new Vector2d();
	/** it has run into something since */
	private touched = false;
	private gas = 0;
	private steer = 0;
	/** in ms: how long it still spins, then how long ago it stopped, below 0 */
	private spinFor = -GRACE;
	private lostFor = 0;
	/** the marks its back tyres are leaving */
	private marks: Trail[] = [];
	private readonly smoke = new ParticleEmitter(0, 0, {
		image: "smoke",
		totalParticles: 40,
		maxParticles: 2,
		frequency: 35,
		minLife: 300,
		maxLife: 700,
		speed: 0.5,
		speedVariation: 0.4,
		angleVariation: Math.PI,
		minStartScale: 0.08,
		maxStartScale: 0.16,
		minEndScale: 0.25,
		maxEndScale: 0.4,
		tint: "#f1efe6",
		// each puff stays where it was let off
		referenceSpace: "world",
	});

	constructor(
		vehicles: TextureAtlas,
		{ region, weight }: (typeof CARS)[number],
		readonly track: Track,
	) {
		super(0, 0, { image: vehicles, region, extrusion: BODYWORK });
		this.name = region;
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

	/** Oil: no grip for a moment, and a good spin. */
	spin() {
		if (this.spinFor < -GRACE) {
			this.spinFor = SPIN_TIME;
		}
	}

	get spinning() {
		return this.spinFor > 0;
	}

	get skidding() {
		return Math.abs(this.slide) > SKID;
	}

	headingTo(offset: number, aside: number) {
		const { x, y } = this.track.place(offset, aside);
		return Math.atan2(x - this.pos.x, this.pos.y - y);
	}

	putAt(offset: number, aside: number) {
		const { adapter } = this.track.world;
		const { x, y, heading } = this.track.place(offset, aside);
		this.progress = offset;
		adapter.setPosition(this, new Vector2d(x, y));
		adapter.setAngle?.(this, heading);
		adapter.setVelocity(this, this.velocity.set(0, 0));
		adapter.setAngularVelocity?.(this, 0);
		this.lostFor = 0;
		this.spinFor = 0;
	}

	override update(dt: number) {
		this.locate(dt);
		this.spinFor -= dt;
		this.drive(0, 0);
		if (this.spinFor <= 0) {
			this.driver?.(this, dt);
		}
		this.roll(dt / 1000);
		this.leaveMarks();
		return super.update(dt);
	}

	/** How far along the road it is, and whether it is lost. */
	private locate(dt: number) {
		const { track } = this;
		const { x, y } = this.pos;
		// further along the same stretch of road, not on one that runs beside it
		const length = track.road.getLength();
		const step = math.wrap(
			track.road.getClosestOffset(this.pos) - this.progress,
			-length / 2,
			length / 2,
		);
		if (Math.abs(step) < JUMP) {
			this.progress += step;
		}
		this.aside = track.asideOf(x, y, this.progress);
		const away = track.road.sample(this.progress).distance(this.pos);
		this.lostFor = away > OFF_ROAD ? this.lostFor + dt : 0;
		if (this.lostFor > LOST_AFTER) {
			this.putAt(this.progress, 0);
		}
	}

	/** What its tyres do to the speed it has: `seconds` of it. */
	private roll(seconds: number) {
		const { adapter } = this.track.world;
		const velocity = adapter.getVelocity(this, new Vector2d());
		if (this.touched) {
			// a hit is as hard as the change it makes
			this.touched = false;
			const change = velocity.distance(this.velocity);
			this.onKnock?.(math.clamp(change / TOP_SPEED, 0, 1));
		}
		this.heading = adapter.getAngle?.(this) ?? 0;
		const forward = new Vector2d(0, -1).rotate(this.heading);
		const right = new Vector2d(1, 0).rotate(this.heading);
		this.speed = velocity.dot(forward);
		this.slide = velocity.dot(right);

		// along: the engine or the brakes, and what slows it down
		const drag = Math.abs(this.aside) > HALF_ROAD ? DRAG + GRASS_DRAG : DRAG;
		const braking = this.gas < 0 && this.speed > 0;
		const push =
			this.gas * (this.gas > 0 ? ACCELERATION : braking ? BRAKES : REVERSE);
		const speed = this.speed + (push - this.speed * drag) * seconds;
		// across: as much of the slide as they can stop
		const grip = (this.spinFor > 0 ? SLIPPERY : GRIP) * seconds;
		const slide = this.slide - math.clamp(this.slide, -grip, grip);
		this.velocity.copy(forward.scale(speed).add(right.scale(slide)));
		adapter.setVelocity(this, this.velocity);

		// the front wheels turn it as fast as it goes, the other way in reverse
		const flatOut = math.clamp(Math.abs(speed) / TOP_SPEED, 0, 1);
		const wanted =
			this.spinFor > 0
				? SPIN
				: this.steer *
					math.lerp(TURN, TURN_AT_SPEED, flatOut) *
					math.clamp(speed / TURN_FROM, -1, 1);
		const turning = adapter.getAngularVelocity?.(this) ?? 0;
		const change = TURN_RATE * seconds;
		adapter.setAngularVelocity?.(
			this,
			turning + math.clamp(wanted - turning, -change, change),
		);
	}

	/** Smoke, and a mark for each back tyre, for as long as it slides. */
	private leaveMarks() {
		const { smoke, track, skidding } = this;
		smoke.pos.set(this.pos.x, this.pos.y);
		if (!skidding) {
			smoke.stopStream();
			// what is left on the road fades, and goes away by itself
			this.marks = [];
			return;
		}
		if (!smoke.isRunning()) {
			smoke.streamParticles();
		}
		if (this.marks.length === 0) {
			this.marks = TYRES.map(() => {
				const mark = new Trail({
					width: 7,
					widthCurve: [1, 1],
					gradient: ["#2c2f4a50", "#2c2f4a50"],
					length: 120,
					lifetime: 2600,
					minDistance: 8,
					autoDestroyOnComplete: true,
				});
				track.world.addChild(mark, DEPTH.marks);
				return mark;
			});
		}
		TYRES.forEach(({ x, y }, i) => {
			const tyre = new Vector2d(x, y).rotate(this.heading).add(this.pos);
			this.marks[i].addPoint(tyre.x, tyre.y);
		});
	}

	/** Anything it hits makes a knock, apart from oil, which spins it. */
	onCollisionStart(_response: object, other: Renderable) {
		if (other.name === "oil") {
			this.spin();
		} else {
			this.touched = true;
		}
	}
}
