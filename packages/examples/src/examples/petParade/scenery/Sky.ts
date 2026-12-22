/**
 * melonJS — Pet Parade: the sky, all round the meadow.
 *
 * `Camera3d.setSky()` draws an equirectangular panorama (twice as wide as it
 * is high, covering every direction) behind the scene, and turns it with the
 * camera. Ours is painted, not photographed: a `Gradient` from the top of the
 * sky to a pale horizon and on down into more sky (the meadow floats: there
 * is sky below it too), baked into a `CanvasRenderTarget`.
 *
 * At sunset the colours slide from midday to the evening ones: the panorama
 * is painted again, and `invalidate()` sends the new picture to the GPU.
 * That happens a few dozen times a round, not every frame. The fog takes the
 * horizon's colour, so the far side of the meadow fades into the sky.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	type Camera3d,
	CanvasRenderTarget,
	Color,
	Gradient,
	type Renderer,
} from "melonjs";

/** the colours: straight up, the horizon, and straight down */
const NOON = ["#6cbcef", "#fdf3dc", "#8fd0f4"].map((c) => new Color(c));
const EVENING = ["#5a4b9e", "#ffc98a", "#e0849a"].map((c) => new Color(c));
/** the panorama's size: twice as wide as high. A gradient needs few pixels */
const WIDTH = 64;
const HEIGHT = 32;
/** the sky is painted again each time the evening comes this much closer */
const REPAINT_STEP = 1 / 32;

export class Sky {
	private readonly panorama = new CanvasRenderTarget(WIDTH, HEIGHT);
	/** the colours being painted, between midday and evening */
	private readonly colors = NOON.map((c) => c.clone());
	/** the evening, as last painted: -1 before the first time */
	private painted = -1;

	/**
	 * @param camera - the camera that draws the sky
	 * @param renderer - the renderer the panorama is uploaded to
	 */
	constructor(
		private readonly camera: Camera3d,
		private readonly renderer: Renderer,
	) {
		this.set(0);
		camera.setSky({ panorama: this.panorama.canvas });
	}

	/**
	 * Set how far the evening has come.
	 * @param dusk - 0 at midday, 1 at sunset
	 */
	set(dusk: number) {
		if (Math.abs(dusk - this.painted) < REPAINT_STEP) {
			return;
		}
		this.colors.forEach((color, i) => {
			color.copy(NOON[i]).lerp(EVENING[i], dusk);
		});
		this.paint();
		this.camera.setFog({
			near: 2400,
			far: 6000,
			color: this.colors[1].toHex(),
		});
		if (this.painted >= 0) {
			// the canvas changed: upload it again
			this.panorama.invalidate(this.renderer);
		}
		this.painted = dusk;
	}

	/** paint the panorama: the top row is straight up, the middle the horizon */
	private paint() {
		const [up, horizon, down] = this.colors;
		const gradient = new Gradient("linear", [0, 0, 0, HEIGHT]);
		// a thin pale band at the horizon, and sky colour quickly either side:
		// looking down at the meadow, the camera sees just below the horizon
		gradient.addColorStop(0, up.toHex());
		gradient.addColorStop(0.47, horizon.toHex());
		gradient.addColorStop(0.53, horizon.toHex());
		gradient.addColorStop(0.62, down.toHex());
		gradient.addColorStop(1, down.toHex());
		const context = this.panorama.context as CanvasRenderingContext2D;
		context.fillStyle = gradient.toCanvasGradient(context);
		context.fillRect(0, 0, WIDTH, HEIGHT);
		gradient.destroy();
	}

	/** take the sky off the camera */
	destroy() {
		this.camera.setSky(null);
		this.panorama.destroy();
	}
}
