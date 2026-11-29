/**
 * melonJS — 3D Platformer: the dust, the sparkles and the brick crumbs.
 *
 * Three `ParticleEmitter`s, each made once and moved to where its next burst
 * belongs. With an `elevation` spread the particles leave in every direction
 * of the 3D scene rather than across a flat plane facing the camera.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { loader, ParticleEmitter, type Vector3d, type World } from "melonjs";

// what the three kinds of burst share (the particle is the kit's little
// four-pointed star)
const BURST = {
	// an emitter's area is centred where it is put
	width: 24,
	height: 8,
	angle: Math.PI / 2,
	angleVariation: Math.PI,
	elevationVariation: Math.PI / 2,
	minEndScale: 0.02,
	maxEndScale: 0.06,
	// they keep their colour where they overlap
	textureAdditive: false,
	// each burst stays where it was let off
	referenceSpace: "world" as const,
	autoDestroyOnComplete: false,
};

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
		// soft white dust, kicked up low
		this.dustEmitter = new ParticleEmitter(0, 0, {
			...BURST,
			image,
			tint: "#ffffff",
			totalParticles: 40,
			minLife: 250,
			maxLife: 520,
			speed: 1.6,
			speedVariation: 1,
			minStartScale: 0.2,
			maxStartScale: 0.4,
			gravity: -0.02,
		});
		// a ring of gold where a coin was
		this.sparkleEmitter = new ParticleEmitter(0, 0, {
			...BURST,
			image,
			tint: "#ffd84a",
			totalParticles: 60,
			minLife: 300,
			maxLife: 650,
			speed: 3.4,
			speedVariation: 1.5,
			minStartScale: 0.22,
			maxStartScale: 0.45,
		});
		// brick-coloured crumbs, which fall
		this.crumbEmitter = new ParticleEmitter(0, 0, {
			...BURST,
			image,
			tint: "#d97a5b",
			totalParticles: 60,
			minLife: 450,
			maxLife: 900,
			speed: 4.5,
			speedVariation: 2,
			minStartScale: 0.25,
			maxStartScale: 0.55,
			gravity: 0.25,
		});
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
		// `pos` is the corner of the emitter's area: half of it back
		emitter.pos.set(at.x - emitter.width / 2, at.y - emitter.height / 2);
		emitter.depth = at.z;
		emitter.burstParticles(count);
	}
}
