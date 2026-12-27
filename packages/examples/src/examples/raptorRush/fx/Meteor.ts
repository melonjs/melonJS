/**
 * Raptor Rush: a meteor, which falls behind the mountains with a tail of fire.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Mesh, Trail3d, Tween } from "melonjs";
import { GROUND_Y, UNIT } from "../constants";

const SIZE = 1.1;
const DISTANCE = 7000;
/** where it falls from, and where it lands, from the camera's side */
const FROM = { x: 7200, y: -4200 };
const TO = { x: 2300, y: GROUND_Y - 200 };
/** in milliseconds */
const FALL_TIME = 1300;

export class Meteor extends Mesh {
	private readonly fall = new Tween(this.pos);
	private readonly tail = new Trail3d(0, 0, {
		target: this,
		length: 40,
		lifetime: 620,
		width: SIZE * UNIT * 2,
		gradient: ["#fff3c4", "#ff9a3d", "#ff4a1f00"],
		blendMode: "additive",
	});

	constructor() {
		super(0, FROM.y, {
			model: "meteor",
			scale: UNIT * SIZE,
			// beyond the haze
			fog: false,
			castGroundShadow: false,
		});
		this.name = "meteor";
		this.depth = DISTANCE;
		this.alwaysUpdate = true;
		this.setOpacity(0);
		this.tail.fog = false;
	}

	override onActivateEvent() {
		super.onActivateEvent();
		this.parentApp.world.addChild(this.tail, 0);
	}

	/**
	 * Fall, out there.
	 * @param x - where the camera is
	 * @param onLand - called as it hits the ground
	 */
	launch(x: number, onLand: () => void) {
		this.pos.x = x + FROM.x;
		this.pos.y = FROM.y;
		this.tail.clear();
		this.setOpacity(1);
		this.fall
			.stop()
			.to(
				{ x: x + TO.x, y: TO.y },
				{ duration: FALL_TIME, easing: Tween.Easing.Quadratic.In },
			)
			.onComplete(() => {
				this.setOpacity(0);
				onLand();
			})
			.start();
	}
}
