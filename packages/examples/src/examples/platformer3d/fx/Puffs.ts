/**
 * melonJS — 3D Platformer: the dust, the sparkles and the brick crumbs.
 *
 * Three `ParticleEmitter`s (their settings are in `bursts.ts`), each made
 * once and moved to where its next burst belongs.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { loader, ParticleEmitter, type Vector3d, type World } from "melonjs";
import { CRUMBS, DUST, SPARKLE } from "./bursts";

export class Puffs {
	private readonly dustEmitter: ParticleEmitter;
	private readonly sparkleEmitter: ParticleEmitter;
	private readonly crumbEmitter: ParticleEmitter;

	/**
	 * Add the emitters to the world.
	 * @param world - the game world
	 */
	constructor(world: World) {
		const image = loader.getImage("particle") as HTMLImageElement | null;
		if (image === null) {
			throw new Error('3D Platformer: "particle" did not preload.');
		}
		this.dustEmitter = new ParticleEmitter(0, 0, { ...DUST, image });
		this.sparkleEmitter = new ParticleEmitter(0, 0, { ...SPARKLE, image });
		this.crumbEmitter = new ParticleEmitter(0, 0, { ...CRUMBS, image });
		for (const emitter of [
			this.dustEmitter,
			this.sparkleEmitter,
			this.crumbEmitter,
		]) {
			world.addChild(emitter, 0);
		}
	}

	/**
	 * A puff of dust.
	 * @param at - where, in the world
	 * @param count - how many particles
	 */
	dust(at: Vector3d, count: number) {
		Puffs.burst(this.dustEmitter, at, count);
	}

	/**
	 * A burst of gold.
	 * @param at - where, in the world
	 */
	sparkle(at: Vector3d) {
		Puffs.burst(this.sparkleEmitter, at, 14);
	}

	/**
	 * A burst of brick crumbs.
	 * @param at - where, in the world
	 */
	crumble(at: Vector3d) {
		Puffs.burst(this.crumbEmitter, at, 22);
	}

	/**
	 * Let off one burst of an emitter somewhere.
	 * @param emitter - the emitter
	 * @param at - where its area is centred
	 * @param count - how many particles
	 */
	private static burst(emitter: ParticleEmitter, at: Vector3d, count: number) {
		// a particle's depth is counted from its emitter's: those of the last
		// burst, still in the air, are moved back by as much as the emitter goes
		const moved = at.z - emitter.depth;
		if (moved !== 0) {
			for (const particle of emitter.getChildren()) {
				particle.depth -= moved;
			}
		}
		// `pos` is the corner of the emitter's area: half of it back
		emitter.pos.set(at.x - emitter.width / 2, at.y - emitter.height / 2);
		emitter.depth = at.z;
		emitter.burstParticles(count);
	}
}
