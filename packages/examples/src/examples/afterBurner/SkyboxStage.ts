/**
 * SkyboxStage — thin lifecycle wrapper that spawns the
 * {@link BackdropContainer} (sky / mountains / ground grid as floating
 * Renderables), the {@link GameController} and the lights into the world, and forwards a couple of game-state
 * signals to it.
 *
 * Previously this class inlined all of the backdrop rendering in its
 * `draw()` override — that ballooned the stage's draw cost into the
 * single-digit ms range because the sky + ground gradients were
 * re-rasterized every frame inside `renderer.createLinearGradient`.
 * The actual visual layers now live in `./backdrop/`, each as its
 * own `Renderable` with its own bake / cache strategy.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Application, Color, Light3d, Stage } from "melonjs";
import {
	BACKDROP_DEPTH,
	BackdropContainer,
} from "./backdrop/BackdropContainer";
import { GameController } from "./GameController";

export class SkyboxStage extends Stage {
	private backdrop: BackdropContainer | null = null;

	override onResetEvent(app: Application): void {
		this.backdrop = new BackdropContainer(app);
		// `addChild(child, z)` — without the second arg the world's
		// `autoDepth = true` would overwrite the backdrop's depth
		// with the running child-count, landing us at z = 1 and
		// painting the backdrop ON TOP of every gameplay element.
		app.world.addChild(this.backdrop, BACKDROP_DEPTH);

		// built here with the rest of the scene, so its shaders are ready
		// before the stage draws its first frame
		const controller = new GameController(app);
		app.world.addChild(controller);

		// Lights for the OBJ craft. They shade against the vertex normals
		// the OBJ loader now supplies (#1572) — without them a `lit` mesh
		// has no surface to shade and reads flat whatever the lighting.
		// A key light plus an ambient fill so the shadowed side stays
		// readable rather than black.
		app.world.addChild(
			new Light3d({
				type: "directional",
				direction: [-0.35, 0.7, -0.6],
				color: new Color(255, 244, 226),
				intensity: 1.2,
			}),
		);
		app.world.addChild(
			new Light3d({
				type: "ambient",
				color: new Color(128, 146, 178),
				intensity: 0.6,
			}),
		);
	}

	/**
	 * Freeze / unfreeze the ground-grid scroll. Called by
	 * `GameController` on death + restart so the world visibly stops
	 * with the player. (Engine-level pause already freezes the grid
	 * via `state.isPaused()` inside `GroundGrid.update`; this flag
	 * covers the game-over case where the engine isn't paused.)
	 */
	/**
	 * Feed the backdrop the horizon bank. Not `Camera3d.roll`: rolling the
	 * real camera also rolls the gameplay layer, which for a behind-the-ship
	 * view swings the player's craft off its anchor. See `GameController`.
	 * @param roll - bank angle in radians
	 */
	setRoll(roll: number): void {
		if (this.backdrop) {
			this.backdrop.roll = roll;
		}
	}

	setScrollPaused(paused: boolean): void {
		if (this.backdrop) {
			this.backdrop.grid.scrollPaused = paused;
		}
	}
}
