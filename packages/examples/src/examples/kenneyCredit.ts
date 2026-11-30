/**
 * melonJS — the "assets by Kenney" credit shared by the examples built on
 * Kenney's CC0 packs: the word "assets by" over Kenney's logo, pinned to the
 * bottom-right corner as a floating (screen-space) renderable, so it stays put
 * whatever the camera does, a perspective `Camera3d` included, and follows
 * the corner when the view is resized.
 *
 * Crediting Kenney is not required by the CC0 licence; it is a courtesy. The
 * logo itself is Kenney's (see `packages/examples/LICENSE.md`).
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Application,
	event,
	type Renderable,
	Sprite,
	Text,
} from "melonjs";

/** the logo, to add to an example's preload list */
export const KENNEY_LOGO = {
	name: "kenneyLogo",
	type: "image",
	src: `${import.meta.env.BASE_URL}assets/mesh3d/kenney/kenney_logo.png`,
};

// the logo is 288 × 112; drawn at this scale it sits small in the corner
const LOGO_SCALE = 0.4;
const LOGO_W = 288 * LOGO_SCALE;
const LOGO_H = 112 * LOGO_SCALE;
const MARGIN = 14;

/**
 * The logo, which keeps the credit in its corner: while it is in the world it
 * hears the view being resized (a `flex` or `fill` scale method), and puts
 * itself and its label back.
 */
class CreditLogo extends Sprite {
	/** places the credit for a view of a width and a height */
	place: (width: number, height: number) => void = () => {};

	override onActivateEvent() {
		super.onActivateEvent();
		event.on(event.VIEWPORT_ONRESIZE, this.place);
	}

	override onDeactivateEvent() {
		super.onDeactivateEvent();
		event.off(event.VIEWPORT_ONRESIZE, this.place);
	}
}

/**
 * Pin the credit to the bottom-right corner of the app's view, where it stays
 * when the view is resized.
 * @param app - the running application (its world receives the credit)
 * @param color - the label colour, chosen against the example's background
 * @param depth - the depth it is added at. Under a `Camera3d` a floating
 * renderable with the smaller depth is the one in front: give it the HUD's.
 * @param margin - how far the logo keeps from the corner, in view pixels. A
 * game that fills a phone's screen gives more: the screen's own corner is
 * rounded, and cuts what is drawn into it.
 * @param margin.x - from the right edge
 * @param margin.y - from the bottom edge
 * @returns what was added to the world, the logo and its label
 */
export function addKenneyCredit(
	app: Application,
	color = "#ffffff",
	depth = 1000,
	margin = { x: MARGIN, y: MARGIN },
): Renderable[] {
	const logo = new CreditLogo(0, 0, {
		image: "kenneyLogo",
		anchorPoint: { x: 1, y: 1 },
	});
	logo.scale(LOGO_SCALE);
	const label = new Text(0, 0, {
		font: "sans-serif",
		size: 13,
		fillStyle: color,
		textAlign: "center",
		textBaseline: "bottom",
		text: "assets by",
	});
	// x and y alone: each keeps the depth it is added at
	logo.place = (width, height) => {
		logo.pos.x = width - margin.x;
		logo.pos.y = height - margin.y;
		label.pos.x = width - margin.x - LOGO_W / 2;
		label.pos.y = height - margin.y - LOGO_H - 2;
	};
	logo.place(app.viewport.width, app.viewport.height);

	const parts = [logo, label];
	for (const part of parts) {
		part.floating = true;
		part.setOpacity(0.85);
		app.world.addChild(part, depth);
	}
	return parts;
}
