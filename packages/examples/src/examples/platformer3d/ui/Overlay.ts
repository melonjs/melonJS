/**
 * melonJS — 3D Platformer: everything drawn over the scene.
 *
 * The HUD, the credit in its corner and, once the flag is reached, the card.
 * The view is resized with the window, so they are placed again whenever it
 * changes (`layout`).
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import type { Application, World } from "melonjs";
import { addKenneyCredit } from "../../kenneyCredit";
import { CARD_DEPTH, HUD_DEPTH, INK } from "../constants/look";
import { touchControlsShown } from "../input/touch";
import { EndCard, type RunResult } from "./EndCard";
import { Hud } from "./Hud";

const KEYS_HINT = "arrows / WASD  move     SPACE  jump, twice     Q  E  turn";
// the touch controls are not drawn until they are touched
const TOUCH_HINT = "left thumb  move     right thumb  jump, twice";
// a view narrower than this has no room for the keys' hint
const HINT_MIN_WIDTH = 620;
// The game fills a phone's screen, whose corners are rounded: the credit
// keeps far enough from the corner for none of it to be cut.
const CREDIT_MARGIN = { x: 60, y: 20 };

export class Overlay {
	readonly hud: Hud;
	private card: EndCard | null = null;
	private readonly world: World;
	// the size of the view it was last laid out for
	private width = 0;
	private height = 0;

	/**
	 * Add the HUD and the credit to the world.
	 * @param app - the running application
	 */
	constructor(app: Application) {
		this.world = app.world;
		this.hud = new Hud(app.world);
		// the credit keeps to its corner by itself; it is given the HUD's
		// depth, since under a Camera3d the small depth is the one in front
		addKenneyCredit(app, INK, HUD_DEPTH, CREDIT_MARGIN);
		this.layout(app.viewport.width, app.viewport.height);
	}

	/**
	 * Place everything for a view of this size.
	 * @param width - the view's width
	 * @param height - the view's height
	 */
	layout(width: number, height: number) {
		this.width = width;
		this.height = height;
		this.hud.layout(width, height);
		if (touchControlsShown()) {
			this.hud.setHint(TOUCH_HINT);
		} else {
			this.hud.setHint(width < HINT_MIN_WIDTH ? "" : KEYS_HINT);
		}
		this.card?.place(width, height);
	}

	/**
	 * The run is over: its card drops in.
	 * @param result - how the run ended
	 */
	showCard(result: RunResult) {
		this.card = new EndCard(result);
		this.card.place(this.width, this.height);
		this.world.addChild(this.card, CARD_DEPTH);
		this.card.dropIn();
	}
}
