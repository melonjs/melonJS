/**
 * melonJS — Solitaire: the sounds, all made by the engine: there is no audio file.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { audio } from "melonjs";

/** A card put on the table, a little different each time. */
export const playCardSound = () => {
	audio.noise({
		duration: 0.07,
		gain: 0.25,
		filter: { type: "bandpass", frequency: 1800 },
		pitchVariation: 0.2,
	});
};

/** A card dealt: a light flick, as many of them follow each other. */
export const playDealSound = () => {
	// The browser may still not allow sounds: the whole deal would then be heard
	// at once, later, as it does.
	if (audio.getAudioContext()?.state !== "running") {
		return;
	}
	audio.noise({
		duration: 0.05,
		gain: 0.3,
		filter: { type: "bandpass", frequency: 2200 },
		pitchVariation: 0.2,
	});
};

/** A card of the stock turned over: it slides off, then snaps on the table. */
export const playFlipSound = () => {
	audio.noise({
		duration: 0.08,
		gain: 0.35,
		filter: { type: "bandpass", frequency: 3200 },
		pitchVariation: 0.15,
	});
	audio.noise({
		duration: 0.06,
		gain: 0.6,
		filter: { type: "bandpass", frequency: 1100 },
		pitchVariation: 0.15,
		delay: 0.08,
	});
};

/** A card that cannot go there: two low notes, the second one lower. */
export const playRefusalSound = () => {
	audio.tone({ freq: 196, duration: 0.09, gain: 0.07, wave: "square" });
	audio.tone({
		freq: 147,
		duration: 0.14,
		gain: 0.07,
		wave: "square",
		delay: 0.1,
	});
};

const RIFFLE_CARDS = 7;

/** The waste goes back to the stock: cards riffled one after the other. */
export const playStockSound = () => {
	for (let i = 0; i < RIFFLE_CARDS; i++) {
		audio.noise({
			duration: 0.05,
			gain: 0.4,
			filter: { type: "bandpass", frequency: 1400 + i * 200 },
			pitchVariation: 0.1,
			delay: i * 0.04,
		});
	}
};

/** the ace's note, in hertz */
const ACE_NOTE = 330;
const SEMITONES = 12;

/** A note that goes up with the rank, an octave from the ace to the king. */
export const playRankNote = (rank: number) => {
	audio.tone({
		freq: ACE_NOTE * 2 ** ((rank - 1) / SEMITONES),
		duration: 0.25,
		gain: 0.12,
		wave: "triangle",
	});
};

/** Two notes, for a column that is empty. */
export const playEmptyColumnNotes = () => {
	audio.tone({ freq: 659, duration: 0.15, gain: 0.1, wave: "triangle" });
	audio.tone({
		freq: 988,
		duration: 0.25,
		gain: 0.1,
		wave: "triangle",
		delay: 0.1,
	});
};

/** One note after the other. */
const playTune = (notes: number[]) => {
	notes.forEach((freq, i) => {
		audio.tone({ freq, duration: 0.3, delay: i * 0.12 });
	});
};

export const playVictoryTune = () => {
	playTune([523, 659, 784, 1047]);
};

export const playDefeatTune = () => {
	playTune([392, 330, 262]);
};
