/**
 * Pocket Racers: everything the game preloads. The pictures are Kenney's, CC0:
 * see `packages/examples/LICENSE.md`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { KENNEY_LOGO } from "../kenneyCredit";
import { RACING_SOUNDS } from "../racing/sounds";
import { FONT_ASSET } from "../racing/ui/theme";

const BASE = `${import.meta.env.BASE_URL}assets/pocketRacers/`;

export const pocketRacersAssets = [
	// the circuit, and the two pictures it is made of
	{ name: "circuit", type: "tmx", src: `${BASE}circuit.tmj` },
	{ name: "tiles", type: "image", src: `${BASE}tiles.png` },
	{ name: "objects", type: "image", src: `${BASE}objects.png` },
	// the cars: a sheet, and where each one is on it
	{ name: "vehicles", type: "image", src: `${BASE}vehicles.png` },
	{ name: "vehicles", type: "xml", src: `${BASE}vehicles.xml` },
	{
		name: "smoke",
		type: "image",
		src: `${import.meta.env.BASE_URL}assets/toyCarRace/smoke.png`,
	},
	...RACING_SOUNDS,
	FONT_ASSET,
	KENNEY_LOGO,
];
