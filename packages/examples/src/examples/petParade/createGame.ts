/**
 * Pet Parade, a tiny 3D game: find eight lost pets before the sun sets, and
 * lead them home. Read this first, then `PlayStage.ts`, `Hero.ts` and `Pet.ts`.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { Application, Camera3d, loader, plugin, state, video } from "melonjs";
import { petParadeAssets } from "./assets";
import { bindControls } from "./controls";
import { PlayStage } from "./PlayStage";

export const createGame = async () => {
	try {
		const app = new Application(1280, 720, {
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

	// while developing, press I to inspect the scene
	if (import.meta.env.DEV) {
		const { InspectorPlugin } = await import("@melonjs/inspector-plugin");
		plugin.register(InspectorPlugin, "inspector");
	}

	await loader.preload(petParadeAssets());

	state.set(state.PLAY, new PlayStage());
	state.change(state.PLAY);
};
