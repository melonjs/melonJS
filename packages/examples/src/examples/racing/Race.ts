/**
 * The two racing games' rules: the grid, the laps and the places. A car is a
 * 3D model on wheels in one and a sprite in the other: `Racer` is what both
 * can do, and `Circuit` what both roads are.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { math, type Renderable } from "melonjs";

export const LAPS = 3;

/** Who drives a car: called each frame, to tell it what to do. */
export type Driver = (car: Racer, dt: number) => void;

/** A car. Lengths are in pixels, and speeds in pixels a second. */
export interface Racer extends Renderable {
	/** nobody until the race starts */
	driver: Driver | undefined;
	/** the cars it races */
	others: Racer[];
	readonly track: Circuit;
	/** how far it is along the road, counted on from lap to lap */
	progress: number;
	/** and how far to the right of its middle */
	aside: number;
	/** how fast it goes forward: below 0, backward */
	speed: number;
	readonly topSpeed: number;
	/** which way it faces, as `Circuit#headingAt` has it */
	heading: number;
	/** out of control for a moment */
	readonly spinning: boolean;
	/** its tyres slide */
	readonly skidding: boolean;
	/** told how hard it was hit, from 0 to 1 */
	onKnock: ((force: number) => void) | undefined;
	/**
	 * What a driver does each frame.
	 * @param gas - from 1, flat out, to -1, brakes and then reverse
	 * @param steer - from -1, left, to 1, right
	 * @param dt - the frame's length in ms
	 */
	drive(gas: number, steer: number, dt: number): void;
	/** The way from it to a place on the road. */
	headingTo(offset: number, aside: number): number;
	/** Stand it on the road, stopped, facing the right way. */
	putAt(offset: number, aside: number): void;
}

/** A road that closes on itself. */
export interface Circuit {
	/** the line down its middle, from the start line all the way round */
	readonly road: { getLength(): number };
	/** what to drive round: how far along the road, and to the right of it */
	readonly hazards: { offset: number; aside: number }[];
	/** Which way the road goes, how far round it. */
	headingAt(offset: number): number;
}

/** Where the cars wait: one behind the other, left and right, in pixels. */
export interface Grid {
	/** how far behind the line the first one stands */
	start: number;
	/** and each one behind the one before */
	row: number;
	/** how far from the middle of the road */
	aside: number;
}

export class Race {
	/** the cars that have done all their laps, in the order they came in */
	readonly finished: Racer[] = [];

	/**
	 * @param track - the road
	 * @param cars - on it already; the player's is the first, and starts last
	 * @param grid - where they line up
	 * @param drivers - who drives each car
	 */
	constructor(
		private readonly track: Circuit,
		readonly cars: Racer[],
		grid: Grid,
		private readonly drivers: Driver[],
	) {
		cars.forEach((car, i) => {
			const row = cars.length - 1 - i;
			const side = row % 2 === 0 ? -1 : 1;
			car.putAt(-(grid.start + row * grid.row), side * grid.aside);
			car.others = cars.filter((other) => {
				return other !== car;
			});
		});
	}

	/** Go! */
	start() {
		this.cars.forEach((car, i) => {
			car.driver = this.drivers[i];
		});
	}

	/** Which lap a car is on, from 1. */
	lapOf(car: Racer) {
		const lap = Math.floor(car.progress / this.track.road.getLength()) + 1;
		return math.clamp(lap, 1, LAPS);
	}

	/** Which place a car is in, from 1. */
	placeOf(car: Racer) {
		const over = this.finished.indexOf(car);
		if (over >= 0) {
			return over + 1;
		}
		return (
			1 +
			car.others.filter((other) => {
				return this.finished.includes(other) || other.progress > car.progress;
			}).length
		);
	}

	/** See who has crossed the line for the last time. */
	update() {
		for (const car of this.cars) {
			if (
				car.progress >= LAPS * this.track.road.getLength() &&
				!this.finished.includes(car)
			) {
				this.finished.push(car);
			}
		}
	}
}
