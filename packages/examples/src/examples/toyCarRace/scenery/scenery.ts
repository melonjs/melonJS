/**
 * Toy Car Race: everything but the road and the cars: the table, the light, what stands
 * beside the road, and what lies on it.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Container, Light3d, type Mesh, type Vector3d } from "melonjs";
import { UNIT } from "../constants";
import { Banana } from "../entities/Banana";
import { Cone } from "../entities/Cone";
import { ItemBox } from "../entities/ItemBox";
import { KitModel } from "../entities/KitModel";
import { Table } from "../entities/Table";
import type { Track } from "../track/Track";
import { plantWoods } from "./woods";

/** A place on the road: how far round it, from 0 to 1, and how far to its right. */
interface Spot {
	round: number;
	/** in units of the kit */
	aside: number;
}

const BOXES: Spot[] = [
	{ round: 0.13, aside: -0.4 },
	{ round: 0.13, aside: 0.4 },
	{ round: 0.47, aside: 0 },
	{ round: 0.76, aside: -0.4 },
	{ round: 0.76, aside: 0.4 },
];
/** on the long straights, where there is room to spin */
const BANANAS: Spot[] = [
	{ round: 0.41, aside: -0.35 },
	{ round: 0.5, aside: 0.35 },
	{ round: 0.87, aside: -0.35 },
];
const CONES: Spot[] = [
	{ round: 0.05, aside: 0.75 },
	{ round: 0.07, aside: 0.75 },
	{ round: 0.09, aside: 0.75 },
	{ round: 0.3, aside: -0.7 },
	{ round: 0.32, aside: -0.7 },
	{ round: 0.84, aside: 0.7 },
	{ round: 0.86, aside: 0.7 },
];
/** the start line's arch, and another one half way round */
const GATES = [
	{ model: "gate-finish", round: 0 },
	{ model: "gate", round: 0.5 },
];
/** the kit's arch is a little narrower than its wide road */
const GATE_SCALE = 1.35;

/** the line the cars drive along is this far below the top of the road */
const ROAD_THICKNESS = 0.12 * UNIT;

/** Put a thing in the world where it stands: left out, the world numbers the depths. */
const place = (world: Container, thing: Mesh) => {
	world.addChild(thing, thing.depth);
};

const addLights = (world: Container) => {
	world.addChild(
		new Light3d({
			type: "directional",
			direction: [-0.5, 1, 0.45],
			intensity: 0.72,
			color: "#fff1da",
		}),
	);
	world.addChild(
		new Light3d({ type: "ambient", intensity: 0.5, color: "#d6defa" }),
	);
};

const addGates = (world: Container, track: Track) => {
	for (const { model, round } of GATES) {
		const offset = round * track.road.getLength();
		const gate = new KitModel(
			model,
			track.road.sample(offset),
			track.headingAt(offset),
		);
		gate.scale(GATE_SCALE);
		place(world, gate);
	}
};

/** The bridge crosses the first straight, which runs along x = 0. */
const isOverRoad = ({ x }: Vector3d) => {
	return Math.abs(x) < UNIT;
};

/** What holds the bridge up, but for where a road goes under it. */
const addBridgeSupports = (world: Container, { bridge }: Track) => {
	for (const { position, heading } of bridge) {
		if (!isOverRoad(position)) {
			place(world, new KitModel("supports-wide", position, heading));
		}
	}
};

/** The boxes, the bananas and the cones, on top of the road. */
const addItems = (world: Container, { road, hazards }: Track) => {
	const onRoad = ({ round, aside }: Spot) => {
		const spot = road.sample(round * road.getLength(), aside * UNIT);
		spot.y -= ROAD_THICKNESS;
		return spot;
	};
	for (const spot of BOXES) {
		place(world, new ItemBox(onRoad(spot)));
	}
	for (const spot of CONES) {
		place(world, new Cone(onRoad(spot)));
	}
	for (const spot of BANANAS) {
		place(world, new Banana(onRoad(spot)));
		// the rivals go round them
		hazards.push({
			offset: spot.round * road.getLength(),
			aside: spot.aside * UNIT,
		});
	}
};

export const buildScenery = (world: Container, track: Track) => {
	addLights(world);
	place(world, new Table());
	plantWoods(world, track.road);
	addGates(world, track);
	addBridgeSupports(world, track);
	addItems(world, track);
};
