/**
 * Raptor Rush: the ground, and the trail the raptor runs on. Both go along with
 * the camera, but their picture is laid on the world, so it stays put as they
 * move.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Box3d, Mesh } from "melonjs";
import { COLLISION, GROUND_Y, UNIT } from "../constants";

/** the grass is a little lower than the lane, which it would hide */
const GRASS_Y = GROUND_Y + 4;
const LANE = { length: 26000, width: 330, thickness: 40 };

/** Flat ground, whose picture is repeated every so many pixels. */
class Floor extends Mesh {
	constructor(model: string, y: number, pictureSize: number) {
		super(0, y, {
			model,
			scale: UNIT,
			uvMapping: "world",
			uvScale: 1 / pictureSize,
			lit: true,
			castGroundShadow: false,
		});
		this.name = model;
	}
}

export class Ground extends Floor {
	constructor() {
		super("ground", GRASS_Y, 1500);
	}
}

export class Lane extends Floor {
	constructor() {
		super("lane", GROUND_Y, 700);
		const { length, width, thickness } = LANE;
		this.bodyDef = {
			type: "static",
			...COLLISION.ground,
			shapes: [new Box3d(0, thickness / 2, 0, length, thickness, width)],
		};
	}
}
