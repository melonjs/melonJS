/**
 * Who drives in the two racing games. The player reads the controls, and a
 * rival follows the middle of the road, round what is on it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { input, math } from "melonjs";
import type { Driver, Racer } from "./Race";

/** how far ahead a rival steers for, and how much further a second of speed is */
const REACH = 90;
const REACH_AT_SPEED = 0.2;
/** how far ahead it looks for a bend: so many steps, of so many pixels */
const LOOK_AHEAD = 8;
const STEP = 64;
/** how much too fast, or too slow, it is when it brakes, or goes, flat out */
const EASE = 80;
/** how early it goes round a hazard */
const DODGE_FROM = 420;
/** how close behind a slower car it pulls out to pass it */
const PASS_FROM = 175;
/** slower than this it stands: in ms, for how long before it backs off */
const STANDING = 35;
const STUCK = 500;
const BACK_OFF = 650;
/** in ms: getting no further for this long, it is put back on the road */
const NOWHERE = 3000;

/** How the rivals of a game drive, in pixels and seconds. */
export interface RivalSettings {
	/** how hard they take a bend, and brake for one */
	cornering: number;
	braking: number;
	/** how hard they steer for where they want to be */
	steering: number;
	/** how far to the other side of the road they go round something */
	dodge: number;
}

export const player: Driver = (car, dt) => {
	car.drive(input.getAxis("brake", "gas"), input.getAxis("left", "right"), dt);
};

/** What a car has to go round: a slower one just ahead, or a hazard. */
const inTheWay = ({ track, progress, speed, others }: Racer) => {
	const length = track.road.getLength();
	const ahead = (offset: number) => {
		return math.wrap(offset - progress, 0, length);
	};
	return (
		others.find((other) => {
			return other.speed < speed && ahead(other.progress) < PASS_FROM;
		}) ??
		track.hazards.find(({ offset }) => {
			return ahead(offset) < DODGE_FROM;
		})
	);
};

/** As fast as the next bends allow, with the room there is to brake. */
const speedLimit = (car: Racer, { cornering, braking }: RivalSettings) => {
	const { track, progress, topSpeed } = car;
	let limit = topSpeed;
	let here = track.headingAt(progress);
	for (let i = 0; i < LOOK_AHEAD; i++) {
		const there = track.headingAt(progress + (i + 1) * STEP);
		// how much the road turns in a pixel: 1 / its radius
		const bend = Math.abs(math.wrap(there - here, -Math.PI, Math.PI)) / STEP;
		if (bend > 0) {
			const room = i * STEP;
			limit = Math.min(limit, Math.sqrt(cornering / bend + 2 * braking * room));
		}
		here = there;
	}
	return limit;
};

/**
 * A computer driver.
 * @param settings - how the rivals of this game drive
 * @param lane - how far to the right of the middle it keeps
 * @param pace - how fast it dares to go: 1 takes the bends at their limit
 * @returns the driver
 */
export const makeRival = (
	settings: RivalSettings,
	lane: number,
	pace: number,
): Driver => {
	let stuckFor = 0;
	let backFor = 0;
	let furthest = -Infinity;
	let nowhereFor = 0;
	return (car, dt) => {
		const { progress, speed } = car;

		// boxed in off the road, or knocked round to face the wrong way
		nowhereFor += dt;
		if (nowhereFor > NOWHERE) {
			car.putAt(progress, 0);
			furthest = -Infinity;
		}
		if (progress > furthest + STEP) {
			furthest = progress;
			nowhereFor = 0;
		}

		// steer for a place on the road a little way ahead
		const obstacle = inTheWay(car);
		const aside = obstacle ? -Math.sign(obstacle.aside) * settings.dodge : lane;
		const reach = REACH + Math.max(0, speed) * REACH_AT_SPEED;
		const toward = car.headingTo(progress + reach, aside);
		const angle = math.wrap(toward - car.heading, -Math.PI, Math.PI);

		// nose against something: back off it, the wheels turned the other way
		stuckFor = Math.abs(speed) < STANDING ? stuckFor + dt : 0;
		if (stuckFor > STUCK) {
			stuckFor = 0;
			backFor = BACK_OFF;
		}
		backFor -= dt;
		if (backFor > 0) {
			car.drive(-1, -Math.sign(angle), dt);
			return;
		}

		const tooSlow = speedLimit(car, settings) * pace - speed;
		car.drive(
			math.clamp(tooSlow / EASE, -1, 1),
			math.clamp(angle * settings.steering, -1, 1),
			dt,
		);
	};
};
