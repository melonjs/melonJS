/**
 * melonJS — a 3D platformer on the built-in physics.
 *
 * Cross a handful of islands in the sky: up a ramp, over a gap, across two
 * platforms that fall away, under the blocks, up a steeper ramp to the flag.
 * Twenty coins to find on the way, a clock running, and no physics adapter:
 * the engine's own world carries a character over a level.
 *
 * What it shows, and where:
 *
 * - **A level made of meshes** (`entities/Platform.ts`). Each platform is a
 *   static body whose shape is `TriangleMesh3d.fromMesh()` of its own model,
 *   taken once the mesh is turned and tilted: a tilted platform IS a ramp.
 * - **A character on it** (`entities/hero/`): a dynamic `Capsule3d`, moved
 *   with the portable adapter calls (`getVelocity3d`, `setVelocity`) and
 *   jumping when `isGrounded()` says so. Ground is any surface within 45° of
 *   level: the hero walks up both ramps at walking speed, stands still on
 *   them (let go of the keys half way up), and stays grounded walking down.
 *   A double jump, a short jump on a short press, and a moment's grace at an
 *   edge are a few lines on top (`entities/hero/Jumping.ts`).
 * - **Sensors and contacts** (`entities/Coin.ts`, `Flag.ts`,
 *   `BouncyCloud.ts`, `Block.ts`). A coin is a sensor `Sphere`, the flag and the bouncy cloud
 *   sensor `Box3d`s; a block is a solid `Box3d`, and its `onCollisionStart`
 *   reads the contact's `normal` to tell a bump from below from a landing.
 *   On a mesh, where a body touches a floor and walls at once, the contact's
 *   `grounded` says whether it is stood on (`hero/Hero.ts`,
 *   `FallingPlatform.ts`).
 * - **Collision types and masks** (`constants/collision.ts`): every body
 *   says what it is and what it meets, so only the hero reaches a coin's or
 *   the flag's handler.
 * - **A static body that moves** (`entities/FallingPlatform.ts`): chained
 *   tweens move the mesh, and the floor goes with it.
 * - **A follow camera** (`camera/FollowCamera.ts`): `Camera3d#orbit` round a
 *   point that chases the hero with `math.damp`, turning behind it; distance
 *   fog fades the far end of the level into the sky.
 * - **The hero's shadow on any floor** (`level/GroundProbe.ts`,
 *   `entities/hero/GroundShadow.ts`):
 *   one ray cast down through the physics world (`adapter.raycast3d`, kept
 *   to the level by its collision type) names the floor, and the engine's
 *   ground shadow lies on it (`shadowGroundPoint` / `shadowGroundNormal`),
 *   ramp included.
 * - **One set of actions, three ways to press them** (`input/`):
 *   keys, a gamepad, and on a touch screen the stick and button of
 *   `@melonjs/gamepad-plugin`, which answer to the same `bindGamepad` calls.
 * - **A view for any screen** (`createGame.ts`): a square design under
 *   `scaleMethod: "fill-min"` keeps the same number of pixels across the
 *   shorter side of the page, a wide desktop or a phone held upright.
 * - **Built-in juice**: an animated `GLTFModel` crossfading between its
 *   clips, `ParticleEmitter` bursts in 3D (`fx/Puffs.ts`), `Tween`s, the
 *   camera's `shake` and fades, grass drawn as one `InstancedMesh`
 *   (`level/grass.ts`), a `UIPanel` card that lays itself out, with a
 *   `UITextButton` bound to the jump action (`ui/EndCard.ts`), and
 *   `state.reload()` to play again.
 *
 * How the code is laid out, one job to a file:
 *
 * - `createGame.ts` starts the application; `game/` holds the stage and the
 *   run with its rules (the clock, the respawn, the finish);
 * - `level/` builds the level, from the data in `level/layout/`;
 * - `entities/` is one file per kind of piece, and `entities/hero/` the hero;
 * - `camera/`, `input/`, `fx/` and `ui/` are what their names say;
 * - `constants/` is the tuning, one file per subject, and `assets/` what is
 *   preloaded.
 *
 * The models, sounds and sprites are Kenney's Starter Kit 3D Platformer
 * (CC0, see `packages/examples/LICENSE.md`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { DebugPanelPlugin } from "@melonjs/debug-plugin";
import { plugin } from "melonjs";
import { createExampleComponent } from "../utils";
import { createGame } from "./createGame";

export const ExamplePlatformer3d = createExampleComponent(async () => {
	const app = await createGame();
	plugin.register(DebugPanelPlugin, "debugPanel");
	// in development, let a test harness read the game's state
	if (import.meta.env.DEV) {
		Object.assign(globalThis, { app, plugin });
	}
});
