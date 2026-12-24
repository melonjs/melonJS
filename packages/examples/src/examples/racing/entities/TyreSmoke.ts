/**
 * The smoke of tyres that slide, in the two racing games.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { ParticleEmitter, type Renderable } from "melonjs";

export class TyreSmoke extends ParticleEmitter {
	/**
	 * @param size - how large the puffs are: 1 as they are in the 2D game
	 * @param gravity - below 0, they rise: 0 for a game seen from above
	 */
	constructor(size: number, gravity: number) {
		super(0, 0, {
			image: "smoke",
			tint: "#f3f3f7",
			totalParticles: 40,
			maxParticles: 2,
			frequency: 35,
			minLife: 300,
			maxLife: 700,
			speed: 0.5,
			speedVariation: 0.4,
			angleVariation: Math.PI,
			gravity,
			minStartScale: 0.08 * size,
			maxStartScale: 0.16 * size,
			minEndScale: 0.25 * size,
			maxEndScale: 0.4 * size,
			// each puff stays where it was let off
			referenceSpace: "world",
		});
	}

	/**
	 * Stay with a car, and smoke or not.
	 * @param car - the car
	 * @param smoking - whether its tyres make smoke now
	 */
	follow(car: Renderable, smoking: boolean) {
		this.pos.set(car.pos.x, car.pos.y);
		if (!smoking) {
			this.stopStream();
		} else if (!this.isRunning()) {
			this.streamParticles();
		}
	}
}
