/**
 * Raptor Rush, an endless runner with Spine characters in a 3D world. Read this
 * first, then `scenes/PlayStage.ts`, `entities/Raptor.ts` and `world/Course.ts`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { InspectorPlugin } from "@melonjs/inspector-plugin";
import { SpinePlugin } from "@melonjs/spine-plugin";
import {
	Application,
	audio,
	Camera3d,
	device,
	loader,
	plugin,
	state,
	video,
} from "melonjs";
import { raptorRushAssets } from "./assets";
import { bindControls } from "./controls";
import { PlayStage } from "./scenes/PlayStage";

export const createGame = async () => {
	try {
		const app = new Application(1280, 720, {
			parent: "screen",
			// WebGPU, or else WebGL 2
			renderer: video.AUTO,
			scale: "auto",
			// this is what makes it a 3D game
			cameraClass: Camera3d,
			// smooth edges cost a lot in Safari, and a phone that gets hot slows down
			antiAlias: !device.isMobile,
			// the textures stay smooth either way
			textureFilter: "linear",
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

	// it loads the Spine files, so before the preload
	plugin.register(SpinePlugin, "spine");
	bindControls();
	audio.init("mp3");

	// press I to look inside the running game
	plugin.register(InspectorPlugin, "inspector");

	await loader.preload(raptorRushAssets());

	state.set(state.PLAY, new PlayStage());
	state.change(state.PLAY);
};
