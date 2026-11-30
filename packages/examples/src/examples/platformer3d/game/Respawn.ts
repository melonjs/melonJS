/**
 * melonJS — 3D Platformer: putting back a hero that fell off the level.
 *
 * Through a fade of the camera's, to the last safe platform it stood on.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { audio, type Camera3d } from "melonjs";
import type { FollowCamera } from "../camera/FollowCamera";
import { SKY_HORIZON } from "../constants/look";
import { FALLEN_Y } from "../constants/world";
import type { Hero } from "../entities/hero/Hero";

/** what a respawn needs from the run */
export interface RespawnHost {
	/** whether the run is over: the hero then stays frozen */
	over: boolean;
}

export class Respawn {
	/** a hero is being put back: the camera stays where it is meanwhile */
	returning = false;

	private readonly camera: Camera3d;
	private readonly follow: FollowCamera;
	private readonly host: RespawnHost;

	/**
	 * @param camera - the stage's camera, which fades
	 * @param follow - the follow camera, cut to the hero once it is back
	 * @param host - the run
	 */
	constructor(camera: Camera3d, follow: FollowCamera, host: RespawnHost) {
		this.camera = camera;
		this.follow = follow;
		this.host = host;
	}

	/**
	 * Put the hero back if it has fallen off the level.
	 * @param hero - the hero
	 * @returns whether it has just fallen off
	 */
	check(hero: Hero) {
		if (hero.pos.y <= FALLEN_Y || this.returning) {
			return false;
		}
		this.returning = true;
		hero.frozen = true;
		audio.play("fall", false, null, 0.7);
		// to the sky's colour, the hero moved while nothing shows, and back
		this.camera.fadeIn(SKY_HORIZON, 220, () => {
			hero.placeAt(hero.checkpoint);
			this.follow.snapTo(hero.feet());
			hero.frozen = this.host.over;
			this.returning = false;
			this.camera.fadeOut(SKY_HORIZON, 320);
		});
		return true;
	}
}
