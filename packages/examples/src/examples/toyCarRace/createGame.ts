/**
 * Toy Car Race, a tiny 3D racing game: three laps of a toy track against three
 * computer drivers. Read this first, then `buildRace.ts`, `track/Track.ts` and
 * `entities/Car.ts`. The race itself, the rivals and the text are in `racing/`,
 * shared with Pocket Racers, its 2D sister.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { InspectorPlugin } from "@melonjs/inspector-plugin";
import { Rapier3dAdapter } from "@melonjs/rapier3d-adapter";
import {
	Application,
	audio,
	Camera3d,
	loader,
	plugin,
	state,
	video,
} from "melonjs";
import { bindControls } from "../racing/controls";
import { registerRapier, toyCarRaceAssets } from "./assets";
import { UNIT } from "./constants";
import { TitleStage } from "./scenes/TitleStage";
import { ToyRaceStage } from "./scenes/ToyRaceStage";

/** in units of the kit a second²: strong, as small things fall fast */
const GRAVITY = 35;

export const createGame = async () => {
	let app: Application;
	try {
		app = new Application(1280, 720, {
			parent: "screen",
			// WebGPU, or else WebGL 2
			renderer: video.AUTO,
			scale: "auto",
			// this is what makes it a 3D game
			cameraClass: Camera3d,
			antiAlias: true,
		});
		await app.init();
		if (!app.renderer.supportsDepthBuffer) {
			throw new Error("no GPU backend available (Canvas fallback)");
		}
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		globalThis.alert(
			"This example couldn't start: it needs WebGL 2 or WebGPU.\n\n" +
				`Details: ${reason}`,
		);
		throw err;
	}

	bindControls();

	// press I to look inside the running game
	plugin.register(InspectorPlugin, "inspector");

	audio.init("ogg,mp3");
	registerRapier();
	await loader.preload(toyCarRaceAssets());

	// a unit of the kit is a metre to the physics
	app.world.setAdapter(
		new Rapier3dAdapter({
			gravity: { x: 0, y: GRAVITY * UNIT, z: 0 },
			pixelsPerMeter: UNIT,
			subSteps: 2,
		}),
	);

	state.set(state.MENU, new TitleStage());
	state.set(state.PLAY, new ToyRaceStage());
	state.transition("fade", "#2c2f4a", 250);
	state.change(state.MENU);
};
