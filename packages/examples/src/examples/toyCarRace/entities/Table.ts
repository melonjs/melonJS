/**
 * Toy Car Race: the table the track is laid on.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Box3d, Mesh } from "melonjs";
import { COLLISION } from "../../racing/collision";
import { TABLE_MIDDLE, TABLE_SIZE } from "../constants";

const THICKNESS = 40;
/** how many tiles of its picture go along it */
const TILES = 22;

export class Table extends Mesh {
	constructor() {
		// what is drawn is also what the cars stand on: its top is at 0
		const shape = new Box3d(
			0,
			THICKNESS / 2,
			0,
			TABLE_SIZE,
			THICKNESS,
			TABLE_SIZE,
		);
		super(TABLE_MIDDLE.x, TABLE_MIDDLE.y, {
			shape,
			texture: "floor",
			uvScale: TILES,
			lit: true,
			castGroundShadow: false,
		});
		this.depth = TABLE_MIDDLE.z;
		this.name = "table";
		this.bodyDef = { type: "static", ...COLLISION.scenery, shapes: [shape] };
	}
}
