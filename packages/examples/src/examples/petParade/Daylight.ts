/**
 * Pet Parade: the sun, the sky, and the sunset.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Camera3d,
	CanvasRenderTarget,
	Color,
	type Container,
	Gradient,
	Light3d,
	math,
} from "melonjs";

/** the sky's colours are up, at the horizon, and down */
const MIDDAY = {
	sun: new Color(255, 241, 220),
	ambient: new Color(169, 198, 255),
	sky: [
		new Color(108, 188, 239),
		new Color(253, 243, 220),
		new Color(143, 208, 244),
	],
};
const SUNSET = {
	sun: new Color(255, 150, 90),
	ambient: new Color(150, 110, 190),
	sky: [
		new Color(90, 75, 158),
		new Color(255, 201, 138),
		new Color(224, 132, 154),
	],
};

const panorama = new CanvasRenderTarget(64, 32);
/** how much later it gets between two paintings of the sky */
const PAINT_EVERY = 1 / 32;

export class Daylight {
	private readonly sun = new Light3d({
		type: "directional",
		direction: [-0.45, 0.8, 0.4],
		intensity: 1.05,
	});
	private readonly ambient = new Light3d({ type: "ambient", intensity: 0.55 });
	private readonly sky = MIDDAY.sky.map((color) => {
		return color.clone();
	});
	private painted = -1;

	constructor(
		world: Container,
		private readonly camera: Camera3d,
	) {
		world.addChild(this.sun);
		world.addChild(this.ambient);
		this.set(0);
	}

	/** Set the time of day, from 0 at midday to 1 at sunset. */
	set(time: number) {
		// slowly at first, then the evening comes quickly
		const dusk = time ** 2;
		this.sun.color.copy(MIDDAY.sun).lerp(SUNSET.sun, dusk);
		this.sun.intensity = math.lerp(1.05, 0.8, dusk);
		this.ambient.color.copy(MIDDAY.ambient).lerp(SUNSET.ambient, dusk);
		if (this.painted < 0 || dusk - this.painted >= PAINT_EVERY) {
			this.painted = dusk;
			this.paintSky(dusk);
		}
	}

	private paintSky(dusk: number) {
		this.sky.forEach((color, i) => {
			color.copy(MIDDAY.sky[i]).lerp(SUNSET.sky[i], dusk);
		});
		const [up, horizon, down] = this.sky.map((color) => {
			return color.toHex();
		});

		// a panorama: its top is straight up, its middle the horizon
		const { canvas, context, width, height } = panorama;
		const gradient = new Gradient("linear", [0, 0, 0, height]);
		gradient.addColorStop(0, up);
		gradient.addColorStop(0.47, horizon);
		gradient.addColorStop(0.53, horizon);
		gradient.addColorStop(0.62, down);
		gradient.addColorStop(1, down);
		context.fillStyle = gradient.toCanvasGradient(context);
		context.fillRect(0, 0, width, height);

		this.camera.setSky({ panorama: canvas });
		// the far side of the meadow fades into the horizon
		this.camera.setFog({ near: 2400, far: 6000, color: horizon });
	}
}
