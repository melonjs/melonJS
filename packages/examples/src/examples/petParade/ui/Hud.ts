/**
 * melonJS — Pet Parade: the HUD. The pets found and the time left at the top,
 * a banner in the middle at the end of a round, and a hint at the bottom.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Application } from "melonjs";
import { addKenneyCredit } from "../../kenneyCredit";
import { HudLabel } from "./HudLabel";

/**
 * Under a `Camera3d` a SMALL depth is the nearest: the HUD goes in front of
 * the 3D scene at depth 1.
 */
const HUD_DEPTH = 1;

export class Hud {
	private readonly score: HudLabel;
	private readonly clock: HudLabel;
	private readonly banner: HudLabel;
	private readonly hint: HudLabel;

	/**
	 * @param app - the running application: the HUD goes in its world
	 */
	constructor(app: Application) {
		const { width, height } = app.renderer;
		this.score = new HudLabel(28, 22, 34);
		this.clock = new HudLabel(width - 28, 22, 34, "right");
		this.banner = new HudLabel(width / 2, height / 2 - 70, 64, "center");
		this.hint = new HudLabel(width / 2, height - 64, 24, "center");
		for (const label of [this.score, this.clock, this.banner, this.hint]) {
			app.world.addChild(label, HUD_DEPTH);
		}
		addKenneyCredit(app, "#ffffff", HUD_DEPTH);
	}

	/**
	 * Show the pets found and the time left.
	 * @param found - how many pets are found
	 * @param total - how many pets there are
	 * @param secondsLeft - the time before sunset
	 */
	show(found: number, total: number, secondsLeft: number) {
		this.score.setText(`Pets: ${found} / ${total}`);
		this.clock.setText(`${Math.ceil(secondsLeft)}s`);
	}

	/**
	 * Show a hint at the bottom of the screen.
	 * @param text - the hint, or "" for none
	 */
	showHint(text: string) {
		this.hint.setText(text);
	}

	/**
	 * Show the end of the round.
	 * @param title - the banner, in the middle of the screen
	 * @param hint - what to do next, at the bottom
	 */
	showEnd(title: string, hint: string) {
		this.banner.setText(title);
		this.hint.setText(hint);
	}
}
