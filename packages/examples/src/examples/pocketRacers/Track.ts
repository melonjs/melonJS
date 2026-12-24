/**
 * Pocket Racers: the circuit, `circuit.tmj`, drawn in Tiled. Each thing on it has the
 * class of its tile, and each class has its file in `entities/`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Curve2d,
	registerObjectClass,
	registerObjectFactory,
	type World,
} from "melonjs";
import type { Circuit } from "../racing/Race";
import { createLoose } from "./entities/Loose";
import { createOil, OIL } from "./entities/Oil";
import { createPicture } from "./entities/picture";
import { Road } from "./entities/Road";
import { createSolid } from "./entities/Solid";

/** What the map builds for each class of thing. */
export const registerCircuit = () => {
	registerObjectClass("Road", Road);
	// painted on the road: a picture, and no body
	registerObjectFactory("Paint", createPicture);
	registerObjectFactory("Solid", createSolid);
	registerObjectFactory("Tree", createSolid);
	registerObjectFactory("Loose", createLoose);
	registerObjectFactory("Oil", createOil);
};

export class Track implements Circuit {
	/** the middle of the road, from the start line all the way round */
	readonly road: Curve2d;
	/** the puddles: how far round the road, and how far to its right */
	readonly hazards: { offset: number; aside: number }[];

	/** @param world - the world, once the map is loaded into it */
	constructor(readonly world: World) {
		const [road] = world.getChildByType(Road);
		this.road = road.line;
		this.hazards = world.getChildByName(OIL).map((oil) => {
			const { centerX: x, centerY: y } = oil.getBounds();
			const offset = this.road.getClosestOffset({ x, y });
			return { offset, aside: this.road.getAside({ x, y }, offset) };
		});
	}

	/** Which way the road goes, how far round it: 0 is up, as a car is drawn. */
	headingAt(offset: number) {
		const { x, y } = this.road.sampleDirection(offset);
		return Math.atan2(x, -y);
	}
}
