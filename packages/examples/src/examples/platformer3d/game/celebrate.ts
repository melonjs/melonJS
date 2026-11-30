/**
 * melonJS — 3D Platformer: the flag is reached.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { audio, type Camera3d, Vector3d } from "melonjs";
import type { Hero } from "../entities/hero/Hero";
import type { Puffs } from "../fx/Puffs";

// where the sparkles go off, from the hero's feet: across, and up (-Y)
const SPARKLES = [
	[-60, -150],
	[60, -190],
	[0, -110],
];

const at = new Vector3d();

/**
 * Confetti, of a sort, and a cheer.
 * @param hero - the hero, at the flag
 * @param puffs - the particles
 * @param camera - the stage's camera, which shakes
 */
export const celebrate = (hero: Hero, puffs: Puffs, camera: Camera3d) => {
	for (const [dx, dy] of SPARKLES) {
		puffs.sparkle(at.set(hero.pos.x + dx, hero.pos.y + dy, hero.depth));
	}
	audio.play("coin", false, null, 0.7);
	audio.rate("coin", 1.5);
	camera.shake(4, 220);
};
