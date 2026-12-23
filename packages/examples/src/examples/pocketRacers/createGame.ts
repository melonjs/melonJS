/**
 * Pocket Racers, a tiny 2D racing game: three laps of a circuit drawn in Tiled
 * against three computer drivers. Read this first, then `PocketRaceStage.ts`,
 * `buildRace.ts`, `circuit.ts` and `Car.ts`. The race itself, the rivals and
 * the text are in `racing/`, shared with Toy Car Race, its 3D sister.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { InspectorPlugin } from "@melonjs/inspector-plugin";
import { PlanckAdapter } from "@melonjs/planck-adapter";
import { Application, audio, loader, plugin, state, video } from "melonjs";
import { bindControls } from "../racing/controls";
import { pocketRacersAssets } from "./assets";
import { registerCircuit } from "./circuit";
import { PocketRaceStage } from "./PocketRaceStage";
import { TitleStage } from "./TitleStage";

export const createGame = async () => {
	const app = new Application(1280, 720, {
		parent: "screen",
		// WebGPU, or else WebGL 2, or else Canvas
		renderer: video.AUTO,
		scale: "auto",
		antiAlias: true,
		// a view that turns is never on whole pixels
		subPixel: true,
		// seen from above: nothing falls
		physic: await PlanckAdapter.create({
			gravity: { x: 0, y: 0 },
			pixelsPerMeter: 64,
			subSteps: 2,
		}),
	});
	await app.init();
	// where there is no GPU, each layer of the map is drawn as one picture: the
	// tiles of a tilted one would show their edges
	app.world.preRender = true;

	bindControls();

	// press I to look inside the running game
	plugin.register(InspectorPlugin, "inspector");

	audio.init("ogg,mp3");
	registerCircuit();
	await loader.preload(pocketRacersAssets);

	state.set(state.MENU, new TitleStage());
	state.set(state.PLAY, new PocketRaceStage());
	state.transition("fade", "#2c2f4a", 250);
	state.change(state.MENU);
};
