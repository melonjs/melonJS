/**
 * melonJS — 3D Platformer: the settings of the three kinds of particle burst.
 *
 * With an `elevation` spread the particles leave in every direction of the
 * 3D scene rather than across a flat plane facing the camera. The particle
 * itself is the kit's little four-pointed star.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */

// what the three share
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

/** soft white dust, kicked up low */
export const DUST = {
	...BURST,
	tint: "#ffffff",
	totalParticles: 40,
	minLife: 250,
	maxLife: 520,
	speed: 1.6,
	speedVariation: 1,
	minStartScale: 0.2,
	maxStartScale: 0.4,
	gravity: -0.02,
};

/** a ring of gold where a coin was */
export const SPARKLE = {
	...BURST,
	tint: "#ffd84a",
	totalParticles: 60,
	minLife: 300,
	maxLife: 650,
	speed: 3.4,
	speedVariation: 1.5,
	minStartScale: 0.22,
	maxStartScale: 0.45,
};

/** brick-coloured crumbs, which fall */
export const CRUMBS = {
	...BURST,
	tint: "#d97a5b",
	totalParticles: 60,
	minLife: 450,
	maxLife: 900,
	speed: 4.5,
	speedVariation: 2,
	minStartScale: 0.25,
	maxStartScale: 0.55,
	gravity: 0.25,
};
