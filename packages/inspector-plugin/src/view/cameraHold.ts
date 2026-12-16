import type { Application } from "melonjs";
import { Store } from "../util/store.ts";
import { createView, type ViewControl } from "./viewControl.ts";

/**
 * The game's camera, while the inspector has it. The camera is the
 * inspector's to move while the game is paused, and the game's while it
 * runs: a game that places its camera every frame would otherwise fight the
 * inspector over it, one frame each.
 *
 * Whoever listens is told each time the view was moved through it: the
 * game is drawn again then, and what follows the view with it.
 */
export class CameraHold extends Store {
	private readonly app: Application;
	private held: ViewControl | null = null;

	/** @param app - the application whose camera is taken */
	constructor(app: Application) {
		super();
		this.app = app;
	}

	/** the control that moves the camera, or `null` while it is the game's */
	get view(): ViewControl | null {
		return this.held;
	}

	/**
	 * Move the view: every way of moving it goes through here. Nothing is
	 * moved while the camera is the game's; whoever listens is told either
	 * way.
	 * @param act - what to do with the control that moves the camera
	 */
	move(act: (view: ViewControl) => void): void {
		if (this.held !== null) {
			act(this.held);
		}
		this.changed();
	}

	/**
	 * Give the camera back to the game for as long as a call takes, then
	 * hold it again, the view where it was: for a frame the game is stepped
	 * by, which is the game's to run with its own camera.
	 * @param run - what runs with the game's camera
	 * @returns what `run` returned
	 */
	lend<T>(run: () => T): T {
		if (this.held === null) {
			return run();
		}
		const results: T[] = [];
		this.held.lend(() => {
			results.push(run());
		});
		this.changed();
		return results[0];
	}

	/** take the camera, as it is now: does nothing when it is held already */
	take(): void {
		this.held ??= createView(this.app.viewport, this.app.world);
	}

	/** give the camera back as it was when it was taken */
	release(): void {
		this.held?.release();
		this.held = null;
	}

	/**
	 * Another stage, which reset the camera or brought its own: let go of
	 * the one that was held, giving back only what a reset leaves alone.
	 */
	abandon(): void {
		this.held?.abandon(this.app.viewport);
		this.held = null;
	}
}
