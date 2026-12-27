/**
 * Raptor Rush: the flying saucer the aliens came in, which searches the jungle
 * with its beam and keeps an eye on the raptor.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { GLTFModel, Mesh, math, Tween } from "melonjs";
import { GROUND_Y, UNIT } from "../constants";

const SCALE = UNIT * 1.15;
const HEIGHT = -760;
const DISTANCE = 1150;
/** how far it drifts, from the raptor */
const DRIFT = { from: -700, to: 980 };

/** The light under it. */
class Beam extends Mesh {
	constructor() {
		super(0, 0, {
			model: "beam",
			scale: SCALE,
			transparent: true,
			// seen from the inside too
			cullBackFaces: false,
			castGroundShadow: false,
		});
		this.name = "beam";
		this.blendMode = "additive";
		this.setTint("#7dff6a");
		this.setOpacity(0.35);
		this.depth = DISTANCE;
	}
}

export class Saucer extends GLTFModel {
	/** where it is, from the raptor: a tween moves it */
	offset = DRIFT.from;
	private readonly beam = new Beam();

	constructor() {
		super("saucer", { scale: SCALE, lit: true, shadowGroundY: GROUND_Y });
		this.name = "saucer";
		this.pos.y = HEIGHT;
		this.depth = DISTANCE;
	}

	override onActivateEvent() {
		super.onActivateEvent();
		this.parentApp.world.addChild(this.beam, DISTANCE);

		const forever = { repeat: Number.POSITIVE_INFINITY, autoStart: true };
		const toAndFro = {
			...forever,
			yoyo: true,
			easing: Tween.Easing.Sinusoidal.InOut,
		};
		new Tween(this).to({ offset: DRIFT.to }, { ...toAndFro, duration: 9000 });
		new Tween(this.pos).to(
			{ y: HEIGHT - 110 },
			{ ...toAndFro, duration: 1700 },
		);
		new Tween(this).to({ yaw: math.TAU }, { ...forever, duration: 5700 });
	}

	/** Hover over there. */
	follow(raptorX: number) {
		this.pos.x = raptorX + this.offset;
		this.beam.pos.x = this.pos.x;
		this.beam.pos.y = this.pos.y;
	}
}
