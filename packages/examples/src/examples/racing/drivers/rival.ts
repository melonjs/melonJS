/**
 * A computer driver, the same in the two racing games. It follows the road, slows
 * down for the bends, and goes round what is on its way.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { math } from "melonjs";
import type { Driver, Racer } from "../Race";

/** how far ahead of itself a rival steers for, standing */
const REACH = 90;
/** how much further it does for each pixel a second it goes at */
const REACH_AT_SPEED = 0.2;

/** it looks for a bend at this many places ahead, this far from each other */
const LOOK_AHEAD = 8;
const STEP = 64;
/** this much too slow or too fast, it is flat out on the gas or the brakes */
const FULL_PEDAL_AT = 80;

/** how far before a hazard it starts to go round it */
const DODGE_FROM = 420;
/** how close behind a slower car it pulls out to pass it */
const PASS_FROM = 175;

/** slower than this, a car stands still */
const STANDING = 35;
/** after standing for this long, in ms, it backs off for as long as that */
const STUCK_AFTER = 500;
const BACK_OFF_FOR = 650;
/** after no progress for this long, in ms, it is put back on the road */
const GIVE_UP_AFTER = 3000;

/** How the rivals of a game drive, in pixels and seconds. */
export interface RivalSettings {
	/** how hard they take a bend */
	cornering: number;
	/** how hard they brake for one */
	braking: number;
	/** how hard they steer for where they want to be */
	steering: number;
	/** how far to the other side of the road they go round something */
	dodge: number;
}

/** What a car has to go round: a slower one just ahead, or a hazard. */
const findObstacle = ({ track, progress, speed, others }: Racer) => {
	const length = track.road.getLength();
	const distanceTo = (offset: number) => {
		return math.wrap(offset - progress, 0, length);
	};
	const slowerCar = others.find((other) => {
		return other.speed < speed && distanceTo(other.progress) < PASS_FROM;
	});
	const hazard = track.hazards.find(({ offset }) => {
		return distanceTo(offset) < DODGE_FROM;
	});
	return slowerCar ?? hazard;
};

/** How fast a car can go and still slow down in time for the next bends. */
const speedLimit = (car: Racer, { cornering, braking }: RivalSettings) => {
	const { track, progress, topSpeed } = car;
	let limit = topSpeed;
	let heading = track.headingAt(progress);
	for (let i = 0; i < LOOK_AHEAD; i++) {
		const next = track.headingAt(progress + (i + 1) * STEP);
		// how much the road turns in a pixel, which is 1 / its radius
		const bend = Math.abs(math.angleDifference(heading, next)) / STEP;
		if (bend > 0) {
			const roomToBrake = i * STEP;
			limit = Math.min(
				limit,
				Math.sqrt(cornering / bend + 2 * braking * roomToBrake),
			);
		}
		heading = next;
	}
	return limit;
};

/**
 * Make a computer driver, for one car.
 * @param settings - how the rivals of this game drive
 * @param lane - how far to the right of the middle of the road it keeps
 * @param pace - how fast it dares to go: 1 takes the bends at their limit
 * @returns the driver
 */
export const makeRival = (
	settings: RivalSettings,
	lane: number,
	pace: number,
): Driver => {
	let standingFor = 0;
	let backingOffFor = 0;
	let furthest = -Infinity;
	let noProgressFor = 0;

	/** Boxed in off the road, or knocked round to face the wrong way. */
	const putBackWhenLost = (car: Racer, dt: number) => {
		noProgressFor += dt;
		if (noProgressFor > GIVE_UP_AFTER) {
			car.putAt(car.progress, 0);
			furthest = -Infinity;
		}
		if (car.progress > furthest + STEP) {
			furthest = car.progress;
			noProgressFor = 0;
		}
	};

	/** Whether it stands with its nose against something, and backs off it. */
	const isBackingOff = (car: Racer, dt: number) => {
		standingFor = Math.abs(car.speed) < STANDING ? standingFor + dt : 0;
		if (standingFor > STUCK_AFTER) {
			standingFor = 0;
			backingOffFor = BACK_OFF_FOR;
		}
		backingOffFor -= dt;
		return backingOffFor > 0;
	};

	return (car, dt) => {
		putBackWhenLost(car, dt);

		// steer for a place on the road a little way ahead
		const { progress, speed } = car;
		const obstacle = findObstacle(car);
		const aside = obstacle ? -Math.sign(obstacle.aside) * settings.dodge : lane;
		const reach = REACH + Math.max(0, speed) * REACH_AT_SPEED;
		const turn = math.angleDifference(
			car.heading,
			car.headingTo(progress + reach, aside),
		);

		if (isBackingOff(car, dt)) {
			// in reverse, the wheels turned the other way bring the nose round
			car.drive(-1, -Math.sign(turn), dt);
			return;
		}
		const tooSlow = speedLimit(car, settings) * pace - speed;
		car.drive(
			math.clamp(tooSlow / FULL_PEDAL_AT, -1, 1),
			math.clamp(turn * settings.steering, -1, 1),
			dt,
		);
	};
};
