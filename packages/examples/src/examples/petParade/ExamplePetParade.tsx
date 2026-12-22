/**
 * melonJS — Pet Parade, a tiny 3D game.
 *
 * Eight Cube Pets are lost on a floating meadow. Walk up to one and it hops
 * into line behind you; find all eight before the sun sets and the parade
 * dances. It is written like a 2D melonJS game: a `Stage`, the loader, named
 * input actions, tweens and particles. Only the camera is a `Camera3d`.
 *
 * What it shows, and where:
 *
 * - **Turning on 3D** (below): `cameraClass: Camera3d` on the `Application`.
 * - **An animated glTF hero** (`entities/Hero.ts`): a `GLTFModel` whose
 *   clips are played with `setCurrentAnimation()`, as a sprite's are, blended
 *   with `crossfade`, and drawn with `toonBands`, an outline and a rim light.
 * - **OBJ models** (`entities/Pet.ts`): the pets are `Mesh`es, each with its
 *   `.mtl` material and one shared colour map, cel-shaded like the hero.
 * - **The built-in 3D physics** (`entities/`, `scenery/Meadow.ts`): the hero
 *   and each pet is a `Capsule3d` body, under gravity; the
 *   island is a static body whose shape is its own model
 *   (`TriangleMesh3d.fromMesh()`). They stand on the meadow, hop on it, bump
 *   into each other, and fall off its edge. No physics adapter is given to
 *   the `Application`: the built-in one needs no setup.
 * - **A third-person camera** (`camera/FollowCamera.ts`): `Camera3d.orbit()`,
 *   eased after the hero with `math.damp`.
 * - **The parade** (`game/Footsteps.ts`): the hero's footsteps are recorded, and
 *   each pet trots toward a point further back along them.
 * - **The scenery** (`scenery/`): Kenney's glTF models for the island and
 *   the clouds; seventy tufts of grass drawn in one call as an
 *   `InstancedMesh`; a painted 360° sky on the camera (`Camera3d.setSky`);
 *   a sun and a fill `Light3d` whose colours, and the sky's, slide to golden
 *   hour.
 * - **3D particles** (`fx/Bursts.ts`): one-shot `ParticleEmitter`s that go
 *   out of the screen's plane too, and remove themselves when done.
 * - **Post effects** (`fx/postEffects.ts`): `BloomEffect` and
 *   `VignetteEffect` on the camera.
 * - **No sound files** (`entities/Pet.ts`, `game/PlayStage.ts`): every chirp
 *   and fanfare is made by `audio.tone()`.
 * - **Controls for everyone** (`input/controls.ts`): the keyboard, any
 *   gamepad and, on a touch screen, the stick and button of
 *   `@melonjs/gamepad-plugin` all press the same actions.
 * - **The inspector** (press I): with two debug buttons of the game's own,
 *   "Find every pet" and "+30 seconds", in its Actions tab.
 *
 * The hero (Blocky Characters), the pets (Cube Pets) and the scenery
 * (Starter Kit 3D Platformer) are Kenney's, CC0 (see
 * `packages/examples/LICENSE.md`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { InspectorPlugin } from "@melonjs/inspector-plugin";
import { Application, Camera3d, loader, plugin, state, video } from "melonjs";
import { createExampleComponent } from "../utils";
import { petParadeAssets } from "./assets";
import { PlayStage } from "./game/PlayStage";
import { addTouchControls } from "./input/controls";

const createGame = async () => {
	let app: Application;
	try {
		app = new Application(1280, 720, {
			parent: "screen",
			// WebGPU, then WebGL 2
			renderer: video.AUTO,
			scale: "auto",
			// the one line that turns on 3D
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

	// a stick and a run button on touch screens, as one more gamepad
	addTouchControls();

	// the inspector, opened with the I key. Registered before the preload, it
	// learns where each asset came from by seeing it load
	plugin.register(InspectorPlugin, "inspector");

	// everything the game needs, loaded before the first frame
	await loader.preload(petParadeAssets());

	const stage = new PlayStage();
	state.set(state.PLAY, stage);
	state.change(state.PLAY);

	// two debug buttons in the inspector's Actions tab
	const inspector = plugin.cache.inspector as InspectorPlugin;
	inspector.addAction("Find every pet", () => {
		stage.findAll();
	});
	inspector.addAction("+30 seconds", () => {
		stage.addTime(30);
	});
};

export const ExamplePetParade = createExampleComponent(createGame);
