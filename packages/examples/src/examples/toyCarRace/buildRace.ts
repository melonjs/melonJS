/**
 * Toy Car Race: the track, its scenery, and the cars at the start.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Rapier3dAdapter } from "@melonjs/rapier3d-adapter";
import type { Application } from "melonjs";
import { type Driver, Race } from "../racing/Race";
import { CARS, UNIT } from "./constants";
import { Car } from "./entities/Car";
import { buildScenery } from "./scenery/scenery";
import { Track } from "./track/Track";

const GRID = { start: UNIT, row: 1.2 * UNIT, aside: 0.4 * UNIT };

/** @param drivers - who drives each car, the player's first */
export const buildRace = ({ world }: Application, drivers: Driver[]) => {
	const { adapter } = world;
	if (!(adapter instanceof Rapier3dAdapter)) {
		throw new Error("Toy Car Race needs Rapier 3D.");
	}
	const track = new Track(world);
	buildScenery(world, track);
	const cars = CARS.map((model) => {
		const car = new Car(model, adapter, track);
		world.addChild(car, 0);
		return car;
	});
	return new Race(track, cars, GRID, drivers);
};
