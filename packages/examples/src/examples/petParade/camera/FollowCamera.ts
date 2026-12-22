/**
 * melonJS — Pet Parade: a third-person camera that eases after the hero.
 *
 * `Camera3d.orbit()` places the camera at a yaw, a pitch and a distance from
 * the point it looks at. That point eases after the hero with `math.damp`,
 * so the camera glides instead of jerking with every step.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type Camera3d, math, Vector3d } from "melonjs";
import type { Hero } from "../entities/Hero";

export class FollowCamera {
	/** looking down +z, the way "forward" walks */
	yaw = 0;
	/** looking down at the meadow */
	pitch = -0.62;
	/** how far the camera is from the point it looks at */
	distance = 1050;
	/** the point it looks at, easing after the hero */
	private readonly focus = new Vector3d();
	/** where the hero would have it look */
	private readonly target = new Vector3d();

	/**
	 * @param camera - the game's camera
	 */
	constructor(private readonly camera: Camera3d) {
		camera.setClipPlanes(10, 9000);
	}

	/**
	 * Look at the hero straight away, with no easing.
	 * @param hero - the hero
	 */
	snapTo(hero: Hero) {
		hero.focus(this.focus);
		this.camera.orbit(this.focus, this.yaw, this.pitch, this.distance);
	}

	/**
	 * Ease after the hero.
	 * @param hero - the hero
	 * @param dt - the time since the last frame, in ms
	 */
	update(hero: Hero, dt: number) {
		const seconds = dt / 1000;
		hero.focus(this.target);
		this.focus.set(
			math.damp(this.focus.x, this.target.x, 4, seconds),
			math.damp(this.focus.y, this.target.y, 4, seconds),
			math.damp(this.focus.z, this.target.z, 4, seconds),
		);
		this.camera.orbit(this.focus, this.yaw, this.pitch, this.distance);
	}
}
