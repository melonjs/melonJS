/**
 * Raptor Rush: everything the game preloads. The Spine characters are Esoteric
 * Software's, the music is madmakingmistery's: see `packages/examples/LICENSE.md`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { FONTS } from "./constants";

const BASE = `${import.meta.env.BASE_URL}assets/`;

const model = (folder: string) => {
	return (name: string) => {
		return { name, type: "glb", src: `${BASE}${folder}/${name}.glb` };
	};
};

const picture = (folder: string) => {
	return (name: string) => {
		return {
			name,
			type: "image",
			src: `${BASE}raptorRush/${folder}/${name}.webp`,
		};
	};
};

/** a bitmap font: where each letter is, and the picture they are in */
const font = (name: string) => {
	const src = `${BASE}raptorRush/font/${name}`;
	return [
		{ name, type: "binary", src: `${src}.fnt` },
		{ name, type: "image", src: `${src}.webp` },
	];
};

const spine = (name: string) => {
	return { name, type: "spine", src: `${BASE}spine/data/${name}` };
};

export const raptorRushAssets = () => {
	return [
		...[
			"raptor-pma.atlas",
			"raptor-pro.json",
			"alien.atlas",
			"alien-ess.json",
			"coin-pma.atlas",
			"coin-pro.json",
		].map(spine),
		...["palm", "fern", "bigleaf", "flower-red", "flower-pink", "rock"].map(
			model("jungleRabbit"),
		),
		...[
			"volcano",
			"mountain",
			"ribs",
			"monolith",
			"crystals",
			"fence",
			"trunk",
			"saucer",
			"beam",
			"meteor",
			"bolt",
			"ground",
			"lane",
			"grass",
			"horsetail",
			"treefern",
		].map(model("raptorRush")),
		...["day", "sunset", "night", "dawn"].map(picture("sky")),
		...["puff", "ring"].map(picture("img")),
		{
			name: "particle",
			type: "image",
			src: `${BASE}platformer3d/particle.png`,
		},
		...Object.values(FONTS).flatMap(font),
		{
			name: "jungle-confusion",
			type: "audio",
			src: `${BASE}raptorRush/bgm/`,
		},
	];
};
