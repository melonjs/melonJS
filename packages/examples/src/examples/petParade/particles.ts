/**
 * Pet Parade: sparkles, confetti and dust.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Container,
	ParticleEmitter,
	type ParticleEmitterSettings,
} from "melonjs";
import type { Hero } from "./Hero";

type Settings = Partial<ParticleEmitterSettings>;

/** what they all share: a round puff */
const PUFF: Settings = {
	image: "particle",
	angleVariation: Math.PI,
	elevationVariation: Math.PI / 2,
	minStartScale: 0.35,
	maxStartScale: 0.6,
	minEndScale: 0.02,
	maxEndScale: 0.08,
	// each stays where it was let off when the emitter moves
	referenceSpace: "world",
};

const SPARKLES: Settings = {
	...PUFF,
	totalParticles: 48,
	minLife: 350,
	maxLife: 750,
	speed: 7,
	speedVariation: 3,
	gravity: 0.12,
	tintOverLife: ["#ffd84a", "#ff8fc8"],
};

const CONFETTI: Settings = {
	...PUFF,
	totalParticles: 80,
	minLife: 900,
	maxLife: 1800,
	speed: 13,
	speedVariation: 5,
	gravity: 0.3,
	angleVariation: 0.9,
	elevationVariation: 0.8,
};
const CONFETTI_COLORS = ["#ff6fae", "#ffd84a", "#6fd3ff", "#9dff7a", "#c58bff"];

const DUST: Settings = {
	...PUFF,
	totalParticles: 40,
	// 3 of them every 90 ms
	maxParticles: 3,
	frequency: 90,
	minLife: 250,
	maxLife: 500,
	speed: 2.5,
	speedVariation: 1.5,
	gravity: -0.04,
	tint: "#f4f1e4",
};

const burst = (
	world: Container,
	settings: Settings,
	x: number,
	y: number,
	z: number,
) => {
	const emitter = new ParticleEmitter(x, y, {
		...settings,
		autoDestroyOnComplete: true,
	});
	world.addChild(emitter, z);
	emitter.burstParticles();
};

export const sparkle = (world: Container, x: number, y: number, z: number) => {
	burst(world, SPARKLES, x, y, z);
};

/** Confetti around the hero, a fountain of each colour. */
export const celebrate = (world: Container, hero: Hero) => {
	CONFETTI_COLORS.forEach((tint, i) => {
		const x = hero.pos.x + (i - 2) * 60;
		burst(world, { ...CONFETTI, tint }, x, hero.pos.y - 60, hero.depth);
	});
};

/** The dust kicked up by the running hero. */
export class Dust extends ParticleEmitter {
	constructor() {
		super(0, 0, DUST);
	}

	follow(hero: Hero) {
		this.pos.set(hero.pos.x, hero.pos.y - 10);
		this.depth = hero.depth;
		if (!hero.running || !hero.grounded) {
			this.stopStream();
		} else if (!this.isRunning()) {
			this.streamParticles();
		}
	}
}
