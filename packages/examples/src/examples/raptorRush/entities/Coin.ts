/**
 * Raptor Rush: a coin, a spinning Spine skeleton that the raptor picks up.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import Spine from "@melonjs/spine-plugin";
import { Sphere } from "melonjs";
import { COLLISION, GROUND_Y } from "../constants";

const SCALE = 0.26;
const RADIUS = 56;

export class Coin extends Spine {
	onTaken = (_coin: Coin) => {};

	constructor() {
		super(0, 0, {
			atlasFile: "coin-pma.atlas",
			jsonFile: "coin-pro.json",
			billboard: "spherical",
			shadowGroundY: GROUND_Y,
		});
		this.name = "coin";
		this.scale(SCALE);
		this.alwaysUpdate = true;
		this.bodyDef = {
			type: "static",
			isSensor: true,
			...COLLISION.coin,
			shapes: [new Sphere(0, 0, 0, RADIUS)],
		};
		this.setAnimation(0, "animation", true);
	}

	onCollisionStart() {
		this.onTaken(this);
	}
}
