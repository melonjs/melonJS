/**
 * melonJS — 3D Platformer: the game's bootstrap.
 *
 * Kept apart from the examples site's React wrapper
 * (`ExamplePlatformer3d.tsx`), so that the same function starts the game on
 * a page of its own.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { Application, audio, Camera3d, loader, state, video } from "melonjs";
import { platformerAssets } from "./assets";
import { PlayStage } from "./game/PlayStage";
import { addTouchControls } from "./input/controls";

/**
 * Start the game in the page's `#screen` element.
 * @returns the running application
 */
export const createGame = async () => {
	let app: Application;
	try {
		app = new Application(1280, 720, {
			parent: "screen",
			renderer: video.AUTO,
			// The view keeps its height and takes the width of the page: wide
			// on a desktop, narrow on a phone held upright. The HUD is laid
			// out for whatever it gets (`Run#layout`).
			scaleMethod: "flex-width",
			// the opt-in to 3D. No `physic` adapter is given: the world is
			// the built-in one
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

	// a stick and a jump button on touch screens, as one more gamepad
	addTouchControls();

	// the formats shipped, before any sound is preloaded
	audio.init("ogg,mp3");
	await loader.preload(platformerAssets());

	state.set(state.PLAY, new PlayStage());
	state.change(state.PLAY);
	return app;
};
