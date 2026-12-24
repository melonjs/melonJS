/**
 * Toy Car Race: everything the game preloads, Rapier included. The models and
 * the sounds are Kenney's, CC0: see `packages/examples/LICENSE.md`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Rapier3dAdapter } from "@melonjs/rapier3d-adapter";
import { loader } from "melonjs";
import { KENNEY_LOGO } from "../kenneyCredit";
import { RACING_SOUNDS } from "../racing/sounds";
import { FONT_ASSET } from "../racing/ui/theme";
import { CARS } from "./constants";
import { TRACK_MODELS } from "./track/pieces";

const BASE = `${import.meta.env.BASE_URL}assets/toyCarRace/`;

const PROPS = [
	"supports-wide",
	"gate",
	"gate-finish",
	"tree",
	"tree-pine",
	"item-box",
	"item-banana",
	"item-cone",
];

let registered = false;

/** Let the loading screen wait for Rapier as for any other asset. */
export const registerRapier = () => {
	// once: the example can be started again in the same page
	if (!registered) {
		registered = true;
		loader.setParser(
			"rapier3d",
			(_asset: unknown, onload: () => void, onerror: () => void) => {
				Rapier3dAdapter.load().then(onload, onerror);
				return 1;
			},
		);
	}
};

export const toyCarRaceAssets = () => {
	return [
		{ name: "rapier3d", type: "rapier3d", src: "" },
		...[...CARS, ...TRACK_MODELS, ...PROPS].map((name) => {
			return { name, type: "glb", src: `${BASE}${name}.glb` };
		}),
		{ name: "floor", type: "image", src: `${BASE}floor.png` },
		{ name: "smoke", type: "image", src: `${BASE}smoke.png` },
		...RACING_SOUNDS,
		FONT_ASSET,
		KENNEY_LOGO,
	];
};
