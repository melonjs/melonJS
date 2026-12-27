/**
 * Raptor Rush: the sounds, all made by the engine as they are played.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { audio } from "melonjs";

export const sounds = {
	jump() {
		audio.tone({ freq: 330, duration: 0.09, wave: "triangle", gain: 0.12 });
		audio.tone({
			freq: 520,
			duration: 0.12,
			wave: "triangle",
			gain: 0.1,
			delay: 0.05,
		});
	},
	step() {
		audio.noise({
			duration: 0.07,
			gain: 0.12,
			filter: { type: "lowpass", frequency: 260 },
		});
	},
	coin(streak: number) {
		// a run of coins climbs a scale
		const freq = 880 * 2 ** (Math.min(streak, 12) / 12);
		audio.tone({ freq, duration: 0.14, wave: "square", gain: 0.045 });
	},
	shoot() {
		audio.tone({ freq: 1250, duration: 0.08, wave: "sawtooth", gain: 0.07 });
		audio.tone({
			freq: 620,
			duration: 0.16,
			wave: "sawtooth",
			gain: 0.07,
			delay: 0.06,
		});
	},
	squash() {
		audio.noise({
			duration: 0.18,
			gain: 0.25,
			filter: { type: "bandpass", frequency: 700 },
		});
		audio.tone({ freq: 160, duration: 0.2, wave: "sine", gain: 0.25 });
	},
	milestone() {
		[523, 659, 784].forEach((freq, i) => {
			audio.tone({
				freq,
				duration: 0.16,
				wave: "triangle",
				gain: 0.13,
				delay: i * 0.09,
			});
		});
	},
	land() {
		audio.noise({
			duration: 0.16,
			gain: 0.2,
			filter: { type: "lowpass", frequency: 220 },
		});
	},
	impact() {
		audio.tone({
			freq: [38, 47, 55],
			duration: 1.6,
			wave: "sine",
			gain: 0.4,
			pitchSlide: 0.5,
		});
		audio.noise({
			duration: 1.8,
			type: "pink",
			gain: 0.5,
			filter: { type: "lowpass", frequency: 420 },
			filterSweep: 0.2,
		});
	},
	/** @param delay - how long until the jaw opens, in seconds */
	roar(delay: number) {
		// voices a few hertz apart beat against each other: a growl
		audio.tone({
			freq: [92, 99, 107, 184, 201],
			duration: 2.4,
			wave: "sawtooth",
			gain: 0.2,
			attack: 0.35,
			pitchSlide: 0.4,
			delay,
		});
		// and the breath that goes with it
		audio.noise({
			duration: 2.2,
			type: "pink",
			gain: 1.1,
			attack: 0.3,
			filter: { type: "bandpass", frequency: 1100, Q: 0.8 },
			filterSweep: 0.2,
			delay,
		});
	},
	crash() {
		audio.noise({
			duration: 0.5,
			gain: 0.4,
			filter: { type: "lowpass", frequency: 900 },
		});
		[392, 311, 233].forEach((freq, i) => {
			audio.tone({
				freq,
				duration: 0.25,
				wave: "triangle",
				gain: 0.12,
				delay: 0.12 + i * 0.16,
			});
		});
	},
};
