import { Color } from "../math/color.ts";
import { clamp } from "../math/math.ts";
import { Matrix3d } from "../math/matrix3d.ts";
import { Vector2d } from "../math/vector2d.ts";
import { Bounds } from "../physics/bounds.ts";
import type Renderer from "../video/renderer.js";
import type Sprite from "./sprite.js";

/**
 * Where a 2D camera sees the ground from: what stands on the ground leans
 * away from that place.
 */
export interface Eye {
	/** the place on the ground under the eye */
	x: number;
	y: number;
	/** 1 over how high the eye is */
	near: number;
}

/** What {@link Sprite#extrusion} takes. */
export interface ExtrusionSettings {
	/** how tall it stands, in world units */
	height: number;
	/** how far above the ground its bottom is: for a jump, a canopy, a plane */
	elevation?: number;
	/** how much narrower its top is: 0 for straight sides, 1 for a point */
	taper?: number;
	/** how dark its sides are at the bottom, from 0 to 1 */
	shade?: number;
	/**
	 * how fine its sides are: today, how many times the picture is drawn, one
	 * every 3 units by default. A hint: leave it out unless its sides show
	 * steps, or cost too much
	 */
	layers?: number;
	/** how dark its shadow on the ground is, 0 for none */
	shadowOpacity?: number;
	/** how far its shadow falls for each unit of height, in the world's axes */
	shadowOffset?: { x: number; y: number };
}

/** a layer every so many units of height: closer than a pixel or two apart */
const SPACING = 3;
const MAX_LAYERS = 32;
/** nothing gets this near the eye, as a share of how high it is */
const HIGHEST = 0.9;
/** where the middle of the shadow falls from, as a share of the height */
const SHADOW_FROM = 0.6;

// scratches, reused by every call
const space = new Matrix3d();
const foot = new Vector2d();
const plain = new Color();
const tint = new Color();

/** the layer the renderer is at: so many times larger, and moved */
const at = { size: 1, x: 0, y: 0 };

/**
 * Gives a sprite a height, for a 2D view that leans back: its picture is drawn
 * a few times, each a little higher than the one before, which makes sides out
 * of its edges ("sprite stacking").
 */
export default class Extrusion {
	/** how tall it stands, in world units */
	height: number;
	/** how far above the ground its bottom is */
	elevation: number;
	/** how much narrower its top is: 0 for straight sides, 1 for a point */
	taper: number;
	/** how dark its sides are at the bottom, from 0 to 1 */
	shade: number;
	/** how many times the picture is drawn; `undefined` for one every 3 units */
	layers: number | undefined;
	/** how dark its shadow on the ground is, 0 for none */
	shadowOpacity: number;
	/** how far its shadow falls for each unit of height, in the world's axes */
	readonly shadowOffset: Vector2d;

	private readonly reach = new Bounds();

	/** @param settings - see {@link ExtrusionSettings} */
	constructor(settings: ExtrusionSettings) {
		this.height = settings.height;
		this.elevation = settings.elevation ?? 0;
		this.taper = settings.taper ?? 0;
		this.shade = settings.shade ?? 0.45;
		this.layers = settings.layers;
		this.shadowOpacity = settings.shadowOpacity ?? 0.25;
		const { x, y } = settings.shadowOffset ?? { x: 0.5, y: 0.5 };
		this.shadowOffset = new Vector2d(x, y);
	}

	/**
	 * Draw a sprite's current frame standing up.
	 * @param sprite - the sprite, its own transform applied already
	 * @param renderer - what to draw with
	 * @param eye - where the camera sees the ground from
	 * @ignore
	 */
	draw(sprite: Sprite, renderer: Renderer, eye: Eye): void {
		// the ground as the picture has it: turned, scaled and flipped with it
		const ground = sprite.getWorldTransform(space).invert().val;
		foot.set(
			ground[0] * eye.x + ground[4] * eye.y + ground[12],
			ground[1] * eye.x + ground[5] * eye.y + ground[13],
		);
		if (!Number.isFinite(foot.x) || !Number.isFinite(foot.y)) {
			// scaled to nothing
			return;
		}
		const middleX = sprite.pos.x + sprite.width / 2;
		const middleY = sprite.pos.y + sprite.height / 2;
		plain.copy(renderer.currentTint);
		const [red, green, blue, alpha] = plain.toArray();
		at.size = 1;
		at.x = at.y = 0;

		if (this.shadowOpacity > 0) {
			const far = this.elevation + this.height * SHADOW_FROM;
			const x = this.shadowOffset.x * far;
			const y = this.shadowOffset.y * far;
			this.place(
				renderer,
				1,
				ground[0] * x + ground[4] * y,
				ground[1] * x + ground[5] * y,
			);
			// a picture is as opaque as the renderer's alpha, not its tint's
			const opacity = renderer.getGlobalAlpha();
			renderer.setGlobalAlpha(opacity * this.shadowOpacity);
			tint.setFloat(0, 0, 0, alpha);
			this.layer(sprite, renderer);
			renderer.setGlobalAlpha(opacity);
		}

		const layers = clamp(
			this.layers ?? Math.ceil(this.height / SPACING) + 1,
			1,
			MAX_LAYERS,
		);
		// a picture tinted for each layer costs Canvas a copy of its image
		const flat = renderer.type === "CANVAS";
		for (let i = 0; i < layers; i++) {
			const share = layers > 1 ? i / (layers - 1) : 1;
			const height = this.elevation + this.height * share;
			const narrow = 1 - this.taper * share;
			const size = 1 / (1 - Math.min(height * eye.near, HIGHEST));
			// narrowed about its own middle, then grown from under the eye
			this.place(
				renderer,
				size * narrow,
				foot.x + (middleX * (1 - narrow) - foot.x) * size,
				foot.y + (middleY * (1 - narrow) - foot.y) * size,
			);
			// the sides are in the shade, more so at the bottom, not the top
			const light =
				i === layers - 1 ? 1 : 1 - this.shade * (flat ? 0.75 : 1 - share / 2);
			tint.setFloat(red * light, green * light, blue * light, alpha);
			this.layer(sprite, renderer);
		}
	}

	/**
	 * What a sprite that stands up may cover, from where a camera sees it.
	 * @param bounds - the box of its picture on the ground
	 * @param eye - where the camera sees the ground from, in the world
	 * @returns a box reused by the next call
	 * @ignore
	 */
	getReach(bounds: Bounds, eye: Eye): Bounds {
		const { reach } = this;
		const top = this.elevation + this.height;
		const size = 1 / (1 - Math.min(top * eye.near, HIGHEST));
		const shiftX = eye.x * (1 - size);
		const shiftY = eye.y * (1 - size);
		const shadowX = this.shadowOffset.x * top;
		const shadowY = this.shadowOffset.y * top;
		const { left, right } = bounds;
		reach.setMinMax(
			Math.min(left, left * size + shiftX, left + shadowX),
			Math.min(bounds.top, bounds.top * size + shiftY, bounds.top + shadowY),
			Math.max(right, right * size + shiftX, right + shadowX),
			Math.max(
				bounds.bottom,
				bounds.bottom * size + shiftY,
				bounds.bottom + shadowY,
			),
		);
		return reach;
	}

	// Go from the layer the renderer is at to another: `size` times as large as
	// the picture, and moved.
	private place(renderer: Renderer, size: number, x: number, y: number) {
		const by = size / at.size;
		renderer.transform(
			by,
			0,
			0,
			by,
			(x - at.x) / at.size,
			(y - at.y) / at.size,
		);
		at.size = size;
		at.x = x;
		at.y = y;
	}

	private layer(sprite: Sprite, renderer: Renderer) {
		if (at.size <= 0) {
			return;
		}
		renderer.setTint(tint, 1);
		// an atlas may keep the frame turned, and drawing it turns the renderer
		const turned = (sprite.current as { angle?: number }).angle !== 0;
		if (turned) {
			renderer.save();
		}
		sprite.drawFrame(renderer, sprite.pos.x, sprite.pos.y);
		if (turned) {
			renderer.restore();
		}
	}
}
