/**
 * Raptor Rush: dust, sparkles and slime, and what floats in the air.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Container,
	ParticleEmitter,
	type ParticleEmitterSettings,
} from "melonjs";

/** what they all share: they fly off in every direction, each on its own */
const BURST: Partial<ParticleEmitterSettings> = {
	image: "particle",
	angleVariation: Math.PI,
	elevationVariation: Math.PI / 2,
	referenceSpace: "world",
};

const EFFECTS = {
	dust: {
		image: "puff",
		totalParticles: 14,
		// kicked up behind the foot
		angle: Math.PI * 0.8,
		angleVariation: 0.6,
		elevationVariation: 0.5,
		minLife: 380,
		maxLife: 760,
		speed: 3.4,
		speedVariation: 2.4,
		gravity: -0.02,
		minStartScale: 0.6,
		maxStartScale: 1.15,
		minEndScale: 1.1,
		maxEndScale: 1.9,
		tint: "#f0d9b0",
	},
	sparkle: {
		totalParticles: 24,
		// mostly forwards: they go along with the raptor, see `burst`
		angle: 0,
		angleVariation: 0.7,
		elevationVariation: 0.35,
		minLife: 380,
		maxLife: 760,
		speedVariation: 8,
		gravity: 0.12,
		minStartScale: 0.5,
		maxStartScale: 1.05,
		minEndScale: 0.05,
		maxEndScale: 0.15,
		tintOverLife: ["#fff27a", "#ffd21f", "#ff9a1f"],
	},
	zap: {
		totalParticles: 18,
		minLife: 160,
		maxLife: 340,
		speed: 7,
		speedVariation: 3,
		minStartScale: 0.4,
		maxStartScale: 0.8,
		minEndScale: 0.02,
		maxEndScale: 0.06,
		tintOverLife: ["#f2ffd0", "#6dff4a"],
	},
	slime: {
		totalParticles: 36,
		minLife: 400,
		maxLife: 800,
		speed: 9,
		speedVariation: 5,
		gravity: 0.45,
		minStartScale: 0.35,
		maxStartScale: 0.8,
		minEndScale: 0.05,
		maxEndScale: 0.1,
		tintOverLife: ["#b8ff5a", "#3fbf6a"],
	},
} satisfies Record<string, Partial<ParticleEmitterSettings>>;

/** Pollen by day, fireflies by night: they glow in the light there is. */
const MOTES: Partial<ParticleEmitterSettings> = {
	image: "puff",
	// a box that holds what the camera sees nearby
	width: 3200,
	height: 620,
	depth: 1300,
	frequency: 45,
	maxParticles: 1,
	totalParticles: 90,
	minLife: 2600,
	maxLife: 4600,
	speed: 0.7,
	speedVariation: 0.5,
	angleVariation: Math.PI,
	elevationVariation: Math.PI / 2,
	minStartScale: 0.14,
	maxStartScale: 0.34,
	minEndScale: 0.05,
	maxEndScale: 0.1,
	tint: "#fff0a8",
	textureAdditive: true,
	referenceSpace: "world",
};

export type EffectName = keyof typeof EFFECTS;

export class Effects {
	private readonly emitters = new Map<EffectName, ParticleEmitter>();
	private readonly motes = new ParticleEmitter(0, -330, MOTES);

	constructor(world: Container) {
		for (const name of Object.keys(EFFECTS) as EffectName[]) {
			const emitter = new ParticleEmitter(0, 0, {
				...BURST,
				...EFFECTS[name],
			});
			emitter.name = name;
			world.addChild(emitter, 0);
			this.emitters.set(name, emitter);
		}
		this.motes.name = "motes";
		world.addChild(this.motes, 250);
		this.motes.streamParticles();
	}

	/** Fill the air ahead of here. */
	follow(x: number) {
		this.motes.pos.x = x + 900;
	}

	/**
	 * Let one off, in front of what is on the lane.
	 * @param along - how fast it goes along with the raptor, in pixels a frame
	 */
	burst(name: EffectName, x: number, y: number, along?: number) {
		const emitter = this.emitters.get(name);
		if (emitter) {
			emitter.settings.speed = along ?? emitter.settings.speed;
			emitter.pos.set(x, y, -45);
			emitter.burstParticles();
		}
	}
}
