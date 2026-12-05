/**
 * melonJS — 3D Platformer: the flag at the summit.
 *
 * Touching it ends the run: its body is a sensor `Box3d` round the pole.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Box3d } from "melonjs";
import { BODIES } from "../constants/collision";
import { AXIS_Y, UNIT, yOf } from "../constants/world";
import type { Spot } from "../level/layout/types";
import { Piece } from "./Piece";

/** what the flag needs from the run it is in */
export interface FlagHost {
	/** the hero reached the flag */
	finish(): void;
}

// drawn larger than its model, to be seen from the far end of the level
const FLAG_SIZE = 1.6;

export class Flag extends Piece {
	private readonly host: FlagHost;
	private time = 0;

	/**
	 * @param spot - the ground it stands on
	 * @param host - the run it is in
	 */
	constructor(spot: Spot, host: FlagHost) {
		super(spot.x * UNIT, yOf(spot.top), "flag", FLAG_SIZE);
		this.host = host;
		const height = 1.2 * FLAG_SIZE * UNIT;
		this.bodyDef = {
			type: "static",
			isSensor: true,
			...BODIES.trigger,
			shapes: [new Box3d(0, -height / 2, 0, UNIT * 0.9, height, UNIT * 0.9)],
		};
	}

	/** Reached: only the hero's body meets the flag's (see `BODIES`). */
	onCollisionStart() {
		this.host.finish();
	}

	override update(dt: number) {
		// it swings a little in the wind, about its pole
		const before = Math.sin(this.time * 0.002) * 0.25;
		this.time += dt;
		this.rotate(Math.sin(this.time * 0.002) * 0.25 - before, AXIS_Y);
		return super.update(dt) || true;
	}
}
