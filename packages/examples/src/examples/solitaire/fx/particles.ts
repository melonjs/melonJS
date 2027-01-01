/**
 * melonJS — Solitaire: the sparks, the gold dust and the confetti.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { math, ParticleEmitter } from "melonjs";
import { CARD_HEIGHT, CARD_WIDTH } from "../constants";
import type { Pile } from "../entities/piles";

/** A card reached its foundation: sparks fly out of it. */
export const createSparks = (pile: Pile, tint: string, count: number) => {
	return new ParticleEmitter(
		pile.pos.x + CARD_WIDTH / 2,
		pile.pos.y + CARD_HEIGHT / 2,
		{
			tint,
			textureSize: 9,
			width: CARD_WIDTH,
			height: CARD_HEIGHT,
			totalParticles: count,
			angleVariation: math.TAU,
			speed: 6,
			speedVariation: 4,
			minLife: 300,
			maxLife: 800,
			autoDestroyOnComplete: true,
		},
	);
};

/** A column is empty: gold dust rises from its place. */
export const createGoldDust = (pile: Pile) => {
	return new ParticleEmitter(
		pile.pos.x + CARD_WIDTH / 2,
		pile.pos.y + CARD_HEIGHT / 2,
		{
			tintOverLife: ["#fff6c8", "#ffd23f", "#c98a1b"],
			textureSize: 9,
			width: CARD_WIDTH,
			height: CARD_HEIGHT,
			totalParticles: 40,
			angleVariation: 0.5,
			speed: 3,
			speedVariation: 2,
			minLife: 500,
			maxLife: 1200,
			autoDestroyOnComplete: true,
		},
	);
};

/** how long the confetti falls, in milliseconds */
const CONFETTI_TIME = 5000;
const CONFETTI_COLORS = ["#ff5a6e", "#ffd23f", "#8fd14f", "#5ab4ff"];

/** The game is won: confetti falls over the whole table, one emitter a color. */
export const createConfetti = (tableWidth: number) => {
	return CONFETTI_COLORS.map((tint) => {
		return new ParticleEmitter(tableWidth / 2, 0, {
			tint,
			textureSize: 12,
			width: tableWidth,
			totalParticles: 120,
			maxParticles: 3,
			frequency: 60,
			duration: CONFETTI_TIME,
			// down, each at its own pace, turning as it goes
			angle: -math.ETA,
			angleVariation: 0.4,
			speed: 4,
			speedVariation: 2,
			gravity: 0.03,
			maxRotation: math.TAU,
			minLife: 2000,
			maxLife: 4000,
			minEndScale: 1,
			maxEndScale: 1,
			autoDestroyOnComplete: true,
		});
	});
};
