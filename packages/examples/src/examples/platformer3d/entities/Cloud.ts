/**
 * melonJS — 3D Platformer: a cloud that drifts round the level.
 *
 * Scenery, with no body at all: it drifts back and forth along x.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { AXIS_Y, UNIT, yOf } from "../constants/world";
import type { Spot } from "../level/layout/types";
import { Piece } from "./Piece";

// a drifting cloud turns back this far from where it started, in units
const DRIFT_RANGE = 2;

export class Cloud extends Piece {
	private readonly startX: number;
	private readonly speed: number;
	private time: number;

	/**
	 * @param spot - where it starts; `top` is the height of its top
	 * @param size - how many times the model's size it is
	 * @param drift - how fast it drifts
	 */
	constructor(spot: Spot, size: number, drift: number) {
		super(spot.x * UNIT, yOf(spot.top - size), "cloud", size);
		this.startX = this.pos.x;
		this.speed = drift;
		this.time = spot.z * 700;
		this.rotate(spot.x + spot.z, AXIS_Y);
		// it keeps drifting while out of sight
		this.alwaysUpdate = true;
	}

	override update(dt: number) {
		this.time += dt;
		this.pos.x =
			this.startX +
			Math.sin(this.time * 0.0004 * this.speed * 10) * DRIFT_RANGE * UNIT;
		return super.update(dt) || true;
	}
}
