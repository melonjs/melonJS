/**
 * melonJS — Pet Parade: the hero, Kenney's blocky kid.
 *
 * A `GLTFModel`: one glTF file with the mesh, the skeleton and the clips. Its
 * clips are switched with `setCurrentAnimation()`, the call a 2D sprite uses,
 * and blended into each other by `crossfade`.
 *
 * It stands on the meadow through the built-in physics: a dynamic body with
 * a `Capsule3d` shape. The controls set how fast it walks along the ground;
 * gravity does the rest, so it stands on the grass, and falls when it walks
 * off the edge.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type BuiltinAdapter,
	Capsule3d,
	GLTFModel,
	input,
	loader,
	math,
	Vector3d,
} from "melonjs";
import {
	BODIES,
	GROUND_Y,
	HERO_HEIGHT,
	HERO_RADIUS,
	RUN_SPEED,
	TOON_STYLE,
	WALK_SPEED,
} from "../constants";
import { axis } from "../input/controls";
import { Heading } from "./Heading";

/** how quickly the hero gets up to speed, and stops */
const GRIP = 18;
/** the velocity read from the physics and given back, reused every frame */
const velocity = new Vector3d();

export class Hero extends GLTFModel {
	/** whether it walked this frame */
	moving = false;
	/** whether it runs */
	running = false;
	/** whether it stands on something */
	grounded = false;
	/** set when the round is over: the hero stops listening to the controls */
	frozen = false;
	/** how far below its origin its feet are (y is down) */
	private readonly feetOffset: number;
	/** the way it faces: as loaded, toward the camera */
	private readonly heading = new Heading(this, Math.PI);

	/**
	 * @param adapter - the physics the hero moves with
	 */
	constructor(private readonly adapter: BuiltinAdapter) {
		const data = loader.getGLTF("hero");
		if (!data) {
			throw new Error('Pet Parade: "hero" did not preload.');
		}
		// scaled to a set height, whatever the model's own units
		const { min, max } = data.bounds;
		const scale = HERO_HEIGHT / (max[1] - min[1]);
		super(data, {
			...TOON_STYLE,
			scale,
			// every change of clip blends over 150 ms
			crossfade: 150,
			// the shadow stays on the grass, and is gone over the void
			shadowGroundY: GROUND_Y,
		});
		this.name = "hero";
		this.feetOffset = min[1] * scale;

		// a capsule as tall as the hero, standing on its feet
		this.bodyDef = {
			type: "dynamic",
			...BODIES.hero,
			shapes: [
				new Capsule3d(
					0,
					this.feetOffset - HERO_HEIGHT / 2,
					0,
					HERO_RADIUS,
					HERO_HEIGHT,
				),
			],
		};
		this.setCurrentAnimation("idle");
	}

	/** the y of the hero's feet */
	get feetY() {
		return this.pos.y + this.feetOffset;
	}

	/**
	 * Put the hero somewhere, at rest.
	 * @param x - where its feet go
	 * @param y - where its feet go
	 * @param z - where its feet go
	 */
	placeAt(x: number, y: number, z: number) {
		this.adapter.setPosition(this, new Vector3d(x, y - this.feetOffset, z));
		this.adapter.setVelocity(this, velocity.set(0, 0, 0));
	}

	override update(dt: number) {
		const seconds = dt / 1000;
		this.grounded = this.adapter.isGrounded(this);
		this.adapter.getVelocity3d(this, velocity);

		// left/right walk along x, forward/back along z
		const x = this.frozen ? 0 : axis("left", "right");
		const z = this.frozen ? 0 : axis("back", "forward");
		this.moving = x !== 0 || z !== 0;
		this.running = this.moving && input.isKeyPressed("run");

		// the speed it wants along the ground, the same in a diagonal; the
		// fall is gravity's, and left alone
		const speed = this.moving
			? (this.running ? RUN_SPEED : WALK_SPEED) / Math.hypot(x, z)
			: 0;
		velocity.x = math.damp(velocity.x, x * speed, GRIP, seconds);
		velocity.z = math.damp(velocity.z, z * speed, GRIP, seconds);
		this.adapter.setVelocity(this, velocity);

		if (this.moving) {
			this.heading.face(x, z, 14, seconds);
		}
		// in the air (there is no clip for a fall), it keeps the one it had
		if (!this.frozen && this.grounded) {
			const clip = this.running ? "sprint" : this.moving ? "walk" : "idle";
			this.switchClip(clip);
		}
		// a model with a clip playing redraws every frame
		return super.update(dt) || true;
	}

	/**
	 * Play a clip, unless it is the one playing already.
	 * @param clip - the clip's name in the glTF file
	 */
	switchClip(clip: string) {
		if (!this.isCurrentAnimation(clip)) {
			this.setCurrentAnimation(clip);
		}
	}

	/**
	 * Where the camera looks: a little above the hero's feet.
	 * @param out - the vector to write it in
	 * @returns `out`
	 */
	focus(out: Vector3d) {
		return out.set(this.pos.x, this.feetY - 70, this.depth);
	}
}
