/**
 * Raptor Rush: a ring that spreads on the ground from a hard landing.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Sprite3d, Tween, Vector3d } from "melonjs";
import { GROUND_Y } from "../constants";

const SIZE = 256;
/** in milliseconds */
const SPREAD_TIME = 420;

export class Shockwave extends Sprite3d {
	private readonly spread = new Tween(this);
	private readonly fade = new Tween(this);

	constructor() {
		super(0, GROUND_Y, {
			image: "ring",
			width: SIZE,
			height: SIZE,
			transparent: true,
			// a mark on the floor
			overlay: true,
		});
		this.name = "shockwave";
		this.blendMode = "additive";
		this.rotate(Math.PI / 2, new Vector3d(1, 0, 0));
		this.setOpacity(0);
	}

	/** Spread from here. */
	start(x: number, color: string) {
		const timing = {
			duration: SPREAD_TIME,
			easing: Tween.Easing.Quadratic.Out,
			autoStart: true,
		};
		this.pos.x = x;
		this.setTint(color);
		this.meshScale = 0.3;
		this.setOpacity(1);
		this.spread.stop().to({ meshScale: 2.4 }, timing);
		this.fade.stop().to({ alpha: 0 }, timing);
	}
}
