/**
 * melonJS — 3D Platformer: the blocks hung in the air, to bump from below.
 *
 * A coin block gives up its coin the first time it is struck; a brick
 * breaks. Each is a static `Box3d`, which the hero's capsule meets exactly:
 * the contact's `normal` says which side was struck, so a hero standing on a
 * block does not set it off.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	audio,
	Box3d,
	type CollisionResponse,
	type Container,
	Mesh,
	type Renderable,
	Tween,
	Vector3d,
} from "melonjs";
import { piece } from "../assets";
import { COIN_SCALE, UNIT, yOf } from "../constants";
import type { Spot } from "../level/layout";

/** what a block needs from the run it is in */
export interface BlockHost {
	/** count a coin picked up at this place */
	collect(at: Vector3d): void;
	/** a burst of brick crumbs */
	crumble(at: Vector3d): void;
}

export class Block extends Mesh {
	private readonly host: BlockHost;
	private readonly kind: "coin" | "brick";
	private readonly restY: number;
	// a coin block is spent once its coin is out
	private spent = false;
	private bumping = false;

	/**
	 * @param spot - where its underside is
	 * @param kind - a coin block, or a brick
	 * @param host - the run it is in
	 */
	constructor(spot: Spot, kind: "coin" | "brick", host: BlockHost) {
		super(spot.x * UNIT, yOf(spot.top), {
			...piece(kind === "coin" ? "block-coin" : "brick"),
			castGroundShadow: false,
		});
		this.host = host;
		this.kind = kind;
		this.restY = this.pos.y;
		// a cube one unit across, standing on the model's origin
		this.bodyDef = {
			type: "static",
			shapes: [new Box3d(0, -UNIT / 2, 0, UNIT, UNIT, UNIT)],
		};
	}

	/**
	 * Struck from below by the hero.
	 * @param response - the contact
	 * @param other - what touches it
	 */
	onCollisionStart(response: CollisionResponse, other: Renderable) {
		// pushed up out of what struck it: the hero is underneath
		if (other.name !== "hero" || response.normal.y > -0.7 || this.bumping) {
			return;
		}
		if (this.kind === "brick") {
			audio.play("break", false, null, 0.7);
			this.host.crumble(
				new Vector3d(this.pos.x, this.pos.y - UNIT / 2, this.depth),
			);
			// `removeChild` waits for the end of the frame, body and all
			(this.ancestor as Container | undefined)?.removeChild(this);
			return;
		}
		// a hop, and back
		this.bumping = true;
		new Tween(this.pos)
			.to(
				{ y: this.restY - 26 },
				{ duration: 90, easing: Tween.Easing.Quadratic.Out },
			)
			.yoyo(true)
			.repeat(1)
			.onComplete(() => {
				this.pos.y = this.restY;
				this.bumping = false;
			})
			.start();
		if (!this.spent) {
			this.spent = true;
			this.popCoin();
			// used up: it loses its shine
			this.tint.setColor(150, 140, 170);
		}
	}

	/** A coin flies out of the top, and is counted. */
	private popCoin() {
		const coin = new Mesh(this.pos.x, this.restY - UNIT, {
			...piece("coin", COIN_SCALE),
			castGroundShadow: false,
		});
		const world = this.ancestor as Container;
		world.addChild(coin, this.depth);
		this.host.collect(new Vector3d(coin.pos.x, coin.pos.y, this.depth));
		new Tween(coin.pos)
			.to(
				{ y: this.restY - UNIT * 2.1 },
				{ duration: 420, easing: Tween.Easing.Quadratic.Out },
			)
			.start();
		new Tween(coin)
			.to({ alpha: 0 }, { duration: 200, delay: 260 })
			.onComplete(() => {
				world.removeChild(coin);
			})
			.start();
	}
}
