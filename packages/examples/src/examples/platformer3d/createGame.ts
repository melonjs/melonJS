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
import { InspectorPlugin } from "@melonjs/inspector-plugin";
import {
	Application,
	audio,
	Camera3d,
	loader,
	plugin,
	state,
	video,
} from "melonjs";
import { platformerAssets } from "./assets/manifest";
import { PlayStage } from "./game/PlayStage";
import { addTouchControls } from "./input/touch";

// how many pixels the view has across its shorter side
const SHORT_SIDE = 720;

/**
 * Start the game in the page's `#screen` element.
 * @returns the running application
 */
export const createGame = async () => {
	let app: Application;
	try {
		app = new Application(SHORT_SIDE, SHORT_SIDE, {
			parent: "screen",
			renderer: video.AUTO,
			// A square design that "fill-min" grows along the longer side of
			// the page: the view keeps `SHORT_SIDE` pixels across its
			// shorter side, wide on a desktop and tall on a phone held
			// upright, and as sharp one way up as the other. The HUD is laid
			// out for whatever it gets (`ui/Overlay.ts`).
			scaleMethod: "fill-min",
			// the opt-in to 3D. No `physic` adapter is given: the world is
			// the built-in one
			cameraClass: Camera3d,
			// Off, for a crisp picture. `antiAlias` is three things at once:
			// it smooths the models' edges (MSAA), it makes the default
			// texture filter linear, and it has the browser SMOOTH the frame
			// as the canvas is stretched to the page, which blurs the whole
			// game on any screen larger or denser than the design size. Off,
			// the frame is stretched with hard edges, as the pixel-art
			// examples are. The textures stay linear, asked for by name.
			antiAlias: false,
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

	// a stick and a jump button on touch screens, as one more gamepad
	addTouchControls();

	// the inspector, opened with the I key: the scene as a tree, each piece's
	// values, the lights. Registered before the preload, it learns where each
	// asset came from by seeing it load
	plugin.register(InspectorPlugin, "inspector");

	// the formats shipped, before any sound is preloaded
	audio.init("ogg,mp3");
	await loader.preload(platformerAssets());

	state.set(state.PLAY, new PlayStage());
	state.change(state.PLAY);
	return app;
};
