/**
 * Raptor Rush: the smoke of a volcano, lit by the fire at first.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { math, ParticleEmitter } from "melonjs";

export class Smoke extends ParticleEmitter {
	constructor(x: number, y: number) {
		super(x, y, {
			image: "puff",
			width: 160,
			height: 40,
			frequency: 260,
			maxParticles: 1,
			totalParticles: 24,
			minLife: 3800,
			maxLife: 5200,
			angle: math.ETA,
			angleVariation: 0.25,
			speed: 4.4,
			speedVariation: 1,
			minStartScale: 4,
			maxStartScale: 6,
			minEndScale: 12,
			maxEndScale: 18,
			tintOverLife: ["#ff8a4a", "#7a5f78", "#8d7a94"],
			referenceSpace: "world",
		});
		this.name = "smoke";
	}
}
