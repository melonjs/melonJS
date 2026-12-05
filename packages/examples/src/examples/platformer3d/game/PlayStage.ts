/**
 * melonJS — 3D Platformer: the PLAY stage.
 *
 * `onResetEvent` builds a run, on entering PLAY and again on each
 * `state.reload()` (PLAY AGAIN), onto a world the state manager has emptied,
 * bodies and all. What a run subscribes to, it gives back when it leaves the
 * world, so the stage has nothing to tear down itself.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type Application, Stage } from "melonjs";
import { Run } from "./Run";

export class PlayStage extends Stage {
	override onResetEvent(app: Application) {
		app.world.addChild(new Run(app), 0);
	}
}
