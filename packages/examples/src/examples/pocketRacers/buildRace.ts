/**
 * Pocket Racers: the cars at the start of the circuit.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, loader, TextureAtlas } from "melonjs";
import { type Driver, Race } from "../racing/Race";
import { CARS, DEPTH } from "./constants";
import { Car } from "./entities/Car";
import { Track } from "./Track";

const GRID = { start: 70, row: 85, aside: 50 };

/**
 * @param app - the application, the circuit loaded into its world
 * @param drivers - who drives each car, the player's first
 */
export const buildRace = ({ world }: Application, drivers: Driver[]) => {
	const track = new Track(world);
	// what is lower on the screen hides what is behind it
	world.sortOn = "y";
	const vehicles = new TextureAtlas(loader.getXML("vehicles"), "vehicles");
	const cars = CARS.map((model) => {
		const car = new Car(vehicles, model, track);
		world.addChild(car, DEPTH.cars);
		return car;
	});
	return new Race(track, cars, GRID, drivers);
};
