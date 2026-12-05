/**
 * melonJS — 3D Platformer: the platform models of the kit, measured.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */

/**
 * How wide each platform model is, and how high the surface the hero walks
 * on is over the model's origin (the pebbles on it rise a little more).
 */
export const PLATFORMS = {
	"platform-grass-large-round": { size: 5, top: 0.5 },
	"platform-large": { size: 5, top: 0.5 },
	"platform-medium": { size: 3, top: 0.5 },
	platform: { size: 2, top: 0.5 },
	"platform-falling": { size: 2.2, top: 0.5 },
} as const;

export type PlatformModel = keyof typeof PLATFORMS;
