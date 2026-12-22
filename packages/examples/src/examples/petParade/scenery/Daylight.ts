/**
 * melonJS — Pet Parade: the light of the day, and the sunset.
 *
 * Two `Light3d`s light the scene: a warm directional sun, and a cool ambient
 * fill so the shadowed sides are not black. As the clock runs down, `set()`
 * slides both colours from midday to golden hour with `Color.lerp`, and the
 * sky with them.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import { type Application, type Camera3d, Color, Light3d, math } from "melonjs";
import { Sky } from "./Sky";

const SUN_NOON = new Color(255, 241, 220);
const SUN_DUSK = new Color(255, 150, 90);
const FILL_NOON = new Color(169, 198, 255);
const FILL_DUSK = new Color(150, 110, 190);

export class Daylight {
	private readonly sky: Sky;
	private readonly sun = new Light3d({
		type: "directional",
		direction: [-0.45, 0.8, 0.4],
		color: SUN_NOON.clone(),
		intensity: 1.05,
	});
	private readonly fill = new Light3d({
		type: "ambient",
		color: FILL_NOON.clone(),
		intensity: 0.55,
	});

	/**
	 * @param app - the running application: the lights go in its world, the
	 * sky on its camera
	 */
	constructor(app: Application) {
		this.sky = new Sky(app.viewport as Camera3d, app.renderer);
		this.sun.name = "sun";
		this.fill.name = "fill";
		app.world.addChild(this.sun);
		app.world.addChild(this.fill);
	}

	/**
	 * Set the time of day.
	 * @param t - 0 at midday, 1 at sunset
	 */
	set(t: number) {
		// slow at first, then the evening comes quickly
		const k = math.clamp(t, 0, 1) ** 2;
		this.sky.set(k);
		this.sun.color.copy(SUN_NOON).lerp(SUN_DUSK, k);
		this.sun.intensity = math.lerp(1.05, 0.8, k);
		this.fill.color.copy(FILL_NOON).lerp(FILL_DUSK, k);
	}

	/** take the sky off the camera, when the round is over */
	destroy() {
		this.sky.destroy();
	}
}
