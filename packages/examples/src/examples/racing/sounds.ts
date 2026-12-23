/**
 * The two racing games' sounds. The engine is one loop, played faster with the
 * speed.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { audio, math, type Renderable } from "melonjs";
import type { Racer } from "./Race";

const BASE = `${import.meta.env.BASE_URL}assets/toyCarRace/sfx/`;

/** to add to the preload list */
export const RACING_SOUNDS = ["engine", "skid", "impact"].map((name) => {
	return { name, type: "audio", src: BASE };
});

/** softer than this, nobody hears a knock */
const SOFTEST = 0.08;

/**
 * A knock, louder the harder it is, and the closer.
 * @param force - from 0 to 1
 * @param car - the car that was hit
 */
export const playImpact = (force: number, car: Renderable) => {
	if (force > SOFTEST) {
		const { x, y } = car.pos;
		audio.play("impact", {
			volume: math.clamp(force * 1.4, 0, 1) * 0.5,
			at: { x, y, z: car.depth },
		});
	}
};

/** how loud the tyres get, and how fast they do */
const SCREECH = 0.25;
const SCREECH_RATE = 14;

/** The player's engine and tyres. */
export class CarSound {
	private readonly engine = audio.play("engine", { loop: true, volume: 0.18 });
	private readonly tyres = audio.play("skid", { loop: true, volume: 0 });
	private screech = 0;

	update({ speed, topSpeed, skidding }: Racer, dt: number) {
		const pace = Math.abs(speed) / topSpeed;
		audio.rate("engine", 0.6 + pace * 1.1, this.engine);
		this.screech = math.damp(
			this.screech,
			skidding ? SCREECH : 0,
			SCREECH_RATE,
			dt / 1000,
		);
		audio.volume("skid", this.screech, this.tyres);
	}

	stop() {
		audio.stop("engine", this.engine);
		audio.stop("skid", this.tyres);
	}
}

/** The countdown's beeps: the last one is higher, and longer. */
export const beep = (go: boolean) => {
	audio.tone({
		freq: go ? 880 : 440,
		duration: go ? 0.5 : 0.18,
		wave: "square",
		gain: 0.05,
	});
};
