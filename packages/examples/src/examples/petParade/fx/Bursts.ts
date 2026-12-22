/**
 * melonJS — Pet Parade: bursts of particles in 3D.
 *
 * Each burst is a `ParticleEmitter` of its own, made where it goes off and
 * removed by the engine once its last particle is gone
 * (`autoDestroyOnComplete`). `elevationVariation` sends the particles out of
 * the screen's plane too, so a burst is round in 3D, and `referenceSpace:
 * "world"` leaves them where they were let off.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type Container, loader, ParticleEmitter } from "melonjs";

/** the settings a `ParticleEmitter` takes */
type BurstSettings = NonNullable<
	ConstructorParameters<typeof ParticleEmitter>[2]
>;

/** what every burst shares: a puff from a point, in all directions */
const BURST: BurstSettings = {
	width: 40,
	height: 16,
	angle: Math.PI / 2,
	angleVariation: Math.PI,
	elevationVariation: Math.PI / 2,
	minEndScale: 0.02,
	maxEndScale: 0.08,
	// keep the colours where particles overlap
	textureAdditive: false,
	referenceSpace: "world",
	autoDestroyOnComplete: true,
};

/** a pet is found: gold and pink sparkles */
const SPARKLES: BurstSettings = {
	...BURST,
	minLife: 350,
	maxLife: 750,
	speed: 7,
	speedVariation: 3,
	minStartScale: 0.4,
	maxStartScale: 0.8,
	gravity: 0.12,
	tintOverLife: ["#ffd84a", "#ff8fc8"],
};

/** dust kicked up by a running hero */
const DUST: BurstSettings = {
	...BURST,
	minLife: 250,
	maxLife: 500,
	speed: 2.5,
	speedVariation: 1.5,
	minStartScale: 0.35,
	maxStartScale: 0.6,
	// it drifts up a little
	gravity: -0.04,
	tint: "#f4f1e4",
};

/** the parade is complete: a fountain of confetti, up and out */
const CONFETTI: BurstSettings = {
	...BURST,
	minLife: 900,
	maxLife: 1800,
	speed: 13,
	speedVariation: 5,
	minStartScale: 0.35,
	maxStartScale: 0.6,
	gravity: 0.3,
	angleVariation: 0.9,
	elevationVariation: 0.8,
};
const CONFETTI_COLORS = ["#ff6fae", "#ffd84a", "#6fd3ff", "#9dff7a", "#c58bff"];

export class Bursts {
	/**
	 * @param world - the world the bursts go off in
	 */
	constructor(private readonly world: Container) {}

	/**
	 * Let off a burst.
	 * @param settings - the kind of burst
	 * @param x - where, in the world
	 * @param y - where, in the world
	 * @param z - where, in the world
	 * @param count - how many particles
	 */
	private burst(
		settings: BurstSettings,
		x: number,
		y: number,
		z: number,
		count: number,
	) {
		const emitter = new ParticleEmitter(x, y, {
			...settings,
			// a soft round dot (Kenney)
			image: loader.getImage("particle") as HTMLImageElement,
			totalParticles: count,
		});
		emitter.name = "burst";
		this.world.addChild(emitter, z);
		emitter.burstParticles(count);
	}

	/**
	 * A pet is found.
	 * @param x - where the pet is
	 * @param y - where the pet is
	 * @param z - where the pet is
	 */
	sparkle(x: number, y: number, z: number) {
		this.burst(SPARKLES, x, y, z, 48);
	}

	/**
	 * A puff of dust behind a running hero.
	 * @param x - where the hero's feet are
	 * @param y - where the hero's feet are
	 * @param z - where the hero's feet are
	 */
	kick(x: number, y: number, z: number) {
		this.burst(DUST, x, y - 10, z, 3);
	}

	/**
	 * Confetti round the parade: one fountain of each colour, side by side.
	 * @param x - where the hero is
	 * @param y - where the hero's feet are
	 * @param z - where the hero is
	 */
	party(x: number, y: number, z: number) {
		CONFETTI_COLORS.forEach((tint, i) => {
			this.burst({ ...CONFETTI, tint }, x + (i - 2) * 60, y - 60, z, 80);
		});
	}
}
