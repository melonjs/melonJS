/**
 * Raptor Rush: something to jump over, some of it older than the raptor and
 * some of it not from this world.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Box3d, GLTFModel } from "melonjs";
import { COLLISION, GROUND_Y, INK, UNIT } from "../constants";

interface Kind {
	model: string;
	/** pixels to a unit of the model */
	scale: number;
	/** how far up the model is moved to stand on the ground, in units */
	lift?: number;
	yaw?: number;
	/** what the raptor must not touch: nearly all that is drawn */
	width: number;
	height: number;
}

export const OBSTACLES = {
	rock: { model: "rock", scale: UNIT * 0.7, width: 155, height: 58 },
	trunk: {
		model: "trunk",
		scale: UNIT * 0.62,
		lift: 0.62,
		yaw: Math.PI / 2,
		width: 76,
		height: 78,
	},
	crystals: { model: "crystals", scale: UNIT * 1.15, width: 140, height: 112 },
	fence: { model: "fence", scale: UNIT * 1.3, width: 50, height: 145 },
} satisfies Record<string, Kind>;

export type ObstacleName = keyof typeof OBSTACLES;

export class Obstacle extends GLTFModel {
	onHit = () => {};

	constructor(readonly kind: ObstacleName) {
		const { model, scale, lift, yaw, width, height }: Kind = OBSTACLES[kind];
		super(model, {
			scale,
			lit: true,
			shadowGroundY: GROUND_Y,
			outlineWidth: 3,
			outlineColor: INK,
		});
		this.name = kind;
		this.pos.y = GROUND_Y - (lift ?? 0) * scale;
		this.yaw = yaw ?? 0;
		this.bodyDef = {
			type: "static",
			isSensor: true,
			...COLLISION.danger,
			shapes: [
				new Box3d(0, GROUND_Y - this.pos.y - height / 2, 0, width, height, 80),
			],
		};
	}

	onCollisionStart() {
		this.onHit();
	}
}
