import { getImage } from "../loader/cache.js";
import { colorPool } from "../math/color.ts";
import { lerpArray } from "../math/math.ts";
import { computeVertexNormal } from "../math/vertex.ts";
import { gradientFromOptions } from "../video/gradient.js";
import Texture2d from "../video/texture/texture2d.ts";
import Renderable from "./renderable.js";

/**
 * @import {Color} from "../math/color.ts";
 * @import {Vector2d} from "../math/vector2d.ts";
 * @import Renderer from "../video/renderer.js";
 */

// how many colors a textured ribbon is tinted with along its length: the
// Canvas renderer keeps a tinted copy of the image for each
const TINT_STEPS = 16;

/**
 * A Trail renderable that draws a fading, tapering ribbon behind a moving object.
 * Points are sampled from a target or added manually, and rendered as connected
 * quads with interpolated width and color.
 * @category Game Objects
 * @example
 * // simple single-color trail following a sprite
 * const trail = new Trail({ target: player, color: "#44aaff", width: 20 });
 * app.world.addChild(trail);
 * @example
 * // gradient trail following a sprite (fire effect)
 * const trail = new Trail({
 *     target: player,
 *     width: 30,
 *     gradient: ["#ffff00", "#ff4400", "#ff000000"],
 * });
 * app.world.addChild(trail);
 * @example
 * // rainbow trail with custom width curve
 * const trail = new Trail({
 *     target: player,
 *     width: 40,
 *     widthCurve: [1, 1, 0.8, 0.4, 0],
 *     gradient: ["#ff0000", "#ff8800", "#ffff00", "#00ff00", "#0088ff", "#8800ff00"],
 * });
 * app.world.addChild(trail);
 * @example
 * // manual mode (e.g. sword slash)
 * const slash = new Trail({ width: 24, lifetime: 200, color: "#ffffff" });
 * app.world.addChild(slash);
 * // call each frame during the attack animation
 * slash.addPoint(swordTip.x, swordTip.y);
 * @example
 * // a tyre mark: as wide and as dark from end to end, gone once it has faded
 * const mark = new Trail({
 *     width: 8, widthCurve: [1, 1], gradient: ["#00000055", "#00000055"],
 *     length: 200, lifetime: 3000, autoDestroyOnComplete: true,
 * });
 * @example
 * // a textured slash: the image runs from the head (its left) to the tail
 * const arc = new Trail({ width: 32, lifetime: 200, texture: "slash" });
 * @example
 * // a chain: a region of an atlas, repeated along the ribbon
 * const chain = new Trail({
 *     target: hook, width: 12, widthCurve: [1, 1], gradient: ["#fff", "#fff"],
 *     texture: atlas, region: "link", textureMode: "tile",
 * });
 * @see {@link Renderable}
 */
export default class Trail extends Renderable {
	/**
	 * @param {object} [options] - trail options
	 * @param {Renderable|Vector2d} [options.target] - auto-follow target
	 * @param {number} [options.length=20] - max number of points
	 * @param {number} [options.lifetime=500] - point lifetime in ms
	 * @param {number} [options.minDistance=4] - min distance between samples in px
	 * @param {number} [options.width=10] - max trail width in px
	 * @param {number[]} [options.widthCurve=[1, 0]] - width multiplier curve (0=head, 1=tail)
	 * @param {Color|string} [options.color="#ffffff"] - single trail color. Ignored if `gradient` is set.
	 * @param {(Color|string|{pos: number, color: Color|string})[]} [options.gradient] - color gradient. Overrides `color`.
	 * @param {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas|ImageBitmap|Texture2d|string} [options.texture] - an image drawn along the ribbon in place of the plain color, tinted by `color` or `gradient`: an image, a canvas, a {@link Texture2d} asset (e.g. a {@link TextureAtlas}) or a loader key. See {@link Trail#setTexture}
	 * @param {string} [options.region] - the name of the region to draw, when `texture` is a {@link TextureAtlas}
	 * @param {string} [options.textureMode="stretch"] - how the texture is laid along the ribbon: `"stretch"`, `"tile"` or `"fit"`. See {@link Trail#textureMode}
	 * @param {number} [options.opacity=1.0] - trail opacity (0.0–1.0)
	 * @param {string} [options.blendMode="normal"] - blend mode
	 * @param {boolean} [options.autoDestroyOnComplete=false] - remove the trail from its container, which destroys it, once its last point has faded: for one fed with {@link Trail#addPoint}, a slash or a tyre mark. One that follows a target stays until `target` is `null`
	 */
	constructor(options = {}) {
		super(0, 0, 1, 1);

		/** @type {Renderable|Vector2d|null} */
		this.target = options.target ?? null;
		/** @type {number} */
		this.maxPoints = options.length ?? 20;
		/** @type {number} */
		this.lifetime = options.lifetime ?? 500;
		/** @type {number} */
		this.minDistance = options.minDistance ?? 4;
		/** @type {number} */
		this.width = options.width ?? 10;
		/** @type {number[]} */
		this.widthCurve =
			Array.isArray(options.widthCurve) && options.widthCurve.length > 0
				? options.widthCurve
				: [1, 0];

		/**
		 * Remove the trail from its container, which destroys it, once its
		 * last point has faded. Not while it follows a target.
		 * @type {boolean}
		 * @default false
		 */
		this.autoDestroyOnComplete = options.autoDestroyOnComplete ?? false;

		/**
		 * How the texture is laid along the ribbon, its left edge towards
		 * the head:
		 * - `"stretch"`: once over the whole ribbon, however long it is
		 * - `"tile"`: repeated at its own proportions for the trail's
		 * `width`, and held where it was laid as the trail moves on (so
		 * the head is not on its left edge, and a change of `width` moves
		 * it along)
		 * - `"fit"`: repeated as `"tile"`, a whole number of times: resized
		 * a little so that the ribbon ends on the edge of the texture
		 *
		 * A texture too thin to repeat (less than a pixel of ribbon for each
		 * repeat) is stretched.
		 * @type {string}
		 * @default "stretch"
		 */
		this.textureMode = options.textureMode ?? "stretch";
		if (!["stretch", "tile", "fit"].includes(this.textureMode)) {
			throw new Error(
				`Trail: unknown textureMode "${this.textureMode}", expected "stretch", "tile" or "fit"`,
			);
		}

		/**
		 * @ignore
		 * @internal
		 */
		// Every segment is a path filled through `renderer.fill()`, which goes
		// to the primitive batcher. That batcher never reads `customShader`,
		// so the renderer's single-effect shader-swap would apply to nothing
		// at all: a trail with one post effect has to be captured instead.
		// (With a texture, it would apply to each segment on its own.)
		this.postEffectNeedsCapture = true;

		/**
		 * the image of the texture, and the part of it to draw
		 * @ignore
		 * @internal
		 */
		this._image = null;
		/**
		 * @ignore
		 * @internal
		 */
		this._frame = { x: 0, y: 0, width: 0, height: 0 };
		this.setTexture(options.texture, options.region);

		this._gradient = this._buildGradient(options);
		/**
		 * @ignore
		 * @internal
		 */
		this._points = [];
		/**
		 * @ignore
		 * @internal
		 */
		this._segmentColor = colorPool.get();
		/**
		 * @ignore
		 * @internal
		 */
		this._n0 = { x: 0, y: 0 };
		/**
		 * @ignore
		 * @internal
		 */
		this._n1 = { x: 0, y: 0 };

		this.alwaysUpdate = true;
		this.anchorPoint.set(0, 0);

		if (typeof options.opacity === "number") {
			this.setOpacity(options.opacity);
		}
		if (options.blendMode) {
			this.blendMode = options.blendMode;
		}
	}

	/**
	 * add a point to the trail
	 * @param {number} x - x position
	 * @param {number} y - y position
	 */
	addPoint(x, y) {
		// how far the trail has come, which a tiled texture is laid by
		let dist = 0;
		if (this._points.length > 0) {
			const last = this._points[this._points.length - 1];
			const dx = x - last.x;
			const dy = y - last.y;
			if (dx * dx + dy * dy < this.minDistance * this.minDistance) {
				return;
			}
			dist = last.dist + Math.sqrt(dx * dx + dy * dy);
		}
		this._points.push({ x, y, age: 0, dist });
		if (this._points.length > this.maxPoints) {
			this._points.shift();
		}
	}

	/**
	 * Set the texture drawn along the ribbon, or remove it.
	 *
	 * The texture is tinted by the trail's `color` or `gradient`, and fades
	 * with them: `gradient: ["#fff", "#fff"]` draws it as it is from end to
	 * end. Each segment draws a straight piece of it, as wide from one end to
	 * the other: a wide ribbon shows small gaps on the outside of a tight
	 * turn and draws twice on the inside, and its width changes in steps. A
	 * smaller `minDistance` makes both smaller. A region packed turned in
	 * its atlas is refused, and one packed trimmed is drawn without its
	 * transparent border.
	 * @param {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas|ImageBitmap|Texture2d|string|null} [texture] - an image, a canvas, a {@link Texture2d} asset (e.g. a {@link TextureAtlas}) or a loader key. `null` goes back to the plain color
	 * @param {string} [region] - the name of the region to draw, when `texture` is a {@link TextureAtlas}
	 * @returns {Trail} this, for chaining
	 * @throws {Error} when the image or the region is not found, or the region is packed turned
	 */
	setTexture(texture, region) {
		if (texture === undefined || texture === null) {
			this._image = null;
			return this;
		}

		let image;
		let frame;
		if (texture instanceof Texture2d) {
			if (texture.isAtlas && region !== undefined) {
				frame = texture.getRegion(region);
				if (frame === undefined) {
					throw new Error(`Trail: region "${region}" not found`);
				}
				if (frame.angle !== 0) {
					throw new Error(
						`Trail: region "${region}" is packed turned in its atlas, which a trail cannot draw`,
					);
				}
			}
			// the page the region is on
			image = texture.getTexture(frame);
		} else if (typeof texture === "object") {
			image = texture;
		} else {
			image = getImage(texture);
			if (!image) {
				throw new Error(`Trail: "${texture}" image/texture not found!`);
			}
		}

		this._image = image;
		this._frame.x = frame?.offset.x ?? 0;
		this._frame.y = frame?.offset.y ?? 0;
		this._frame.width = frame?.width ?? image.width;
		this._frame.height = frame?.height ?? image.height;
		return this;
	}

	/**
	 * @ignore
	 * @internal
	 */
	update(dt) {
		if (this.target) {
			const pos = this.target.pos ?? this.target;
			this.addPoint(pos.x, pos.y);
		}

		const pts = this._points;
		let expired = 0;
		for (let i = 0; i < pts.length; i++) {
			pts[i].age += dt;
			// oldest points are at the front, count the contiguous expired block
			if (i === expired && pts[i].age >= this.lifetime) {
				expired++;
			}
		}
		if (expired > 0) {
			pts.splice(0, expired);
		}

		// a finished trail: nothing left to draw, and nobody to follow
		if (
			expired > 0 &&
			pts.length === 0 &&
			this.autoDestroyOnComplete &&
			!this.target &&
			this.ancestor
		) {
			this.ancestor.removeChild(this);
		}

		this.inViewport = this._points.length > 1;
		this.isDirty = this._points.length > 1;
		return super.update(dt);
	}

	/**
	 * @ignore
	 * @internal
	 */
	draw(renderer) {
		const points = this._points;
		const count = points.length;
		if (count < 2) {
			return;
		}

		// capture base alpha set by preDraw (includes trail + parent opacity)
		const baseAlpha = renderer.getGlobalAlpha();

		if (this._image !== null) {
			this._drawTextured(renderer, baseAlpha);
			return;
		}

		const invCount = 1 / (count - 1);
		const halfWidth = this.width * 0.5;
		const invLifetime = 1 / this.lifetime;

		for (let i = 0; i < count - 1; i++) {
			const p0 = points[i];
			const p1 = points[i + 1];

			// position ratio: 0 = head (newest), 1 = tail (oldest)
			const t = 1 - i * invCount;
			const t1 = 1 - (i + 1) * invCount;

			// width at both ends of this segment
			const hw0 = lerpArray(this.widthCurve, t) * halfWidth;
			const hw1 = lerpArray(this.widthCurve, t1) * halfWidth;

			// color by position, alpha by age
			this._gradient.getColorAt(t, this._segmentColor);
			this._segmentColor.alpha *= 1.0 - p0.age * invLifetime;
			if (this._segmentColor.alpha <= 0) {
				continue;
			}
			// reset renderer alpha so setColor doesn't compound across segments
			renderer.setGlobalAlpha(baseAlpha);
			renderer.setColor(this._segmentColor);

			// perpendicular normals at both endpoints
			const n0 = computeVertexNormal(points, i, this._n0);
			const n1 = computeVertexNormal(points, i + 1, this._n1);

			// draw quad
			renderer.beginPath();
			renderer.moveTo(p0.x - n0.x * hw0, p0.y - n0.y * hw0);
			renderer.lineTo(p0.x + n0.x * hw0, p0.y + n0.y * hw0);
			renderer.lineTo(p1.x + n1.x * hw1, p1.y + n1.y * hw1);
			renderer.lineTo(p1.x - n1.x * hw1, p1.y - n1.y * hw1);
			renderer.closePath();
			renderer.fill();
		}
	}

	/**
	 * Draw the ribbon with its texture: each segment is a piece of the
	 * image, as long as the segment and as wide as the ribbon is there.
	 * @param {Renderer} renderer - the renderer to draw with
	 * @param {number} baseAlpha - the alpha set by preDraw
	 * @ignore
	 * @internal
	 */
	_drawTextured(renderer, baseAlpha) {
		const points = this._points;
		const count = points.length;
		const last = count - 1;
		const frame = this._frame;
		const color = this._segmentColor;

		const invCount = 1 / last;
		const halfWidth = this.width * 0.5;
		const invLifetime = 1 / this.lifetime;

		const total = points[last].dist - points[0].dist;
		if (!(total > 0)) {
			return;
		}
		// U at a point is `(origin - dist) * scale`: it grows from the head
		// to the tail, by the length of the ribbon
		let origin = points[last].dist;
		let scale = 1 / total;
		// the length of a repeat. One shorter than a pixel is not repeated:
		// the texture is stretched
		const period = (this.width * frame.width) / frame.height;
		if (period >= 1) {
			if (this.textureMode === "tile") {
				origin = 0;
				scale = 1 / period;
			} else if (this.textureMode === "fit") {
				scale = Math.max(1, Math.round(total / period)) / total;
			}
		}

		for (let i = 0; i < last; i++) {
			const p0 = points[i];
			const p1 = points[i + 1];
			const dx = p0.x - p1.x;
			const dy = p0.y - p1.y;
			const len = Math.sqrt(dx * dx + dy * dy);
			if (len === 0) {
				continue;
			}

			// position ratio: 0 = head (newest), 1 = tail (oldest)
			const t = 1 - i * invCount;
			const t1 = 1 - (i + 1) * invCount;

			// one width for the segment: a drawn image has parallel edges
			const hw =
				(lerpArray(this.widthCurve, t) + lerpArray(this.widthCurve, t1)) *
				0.5 *
				halfWidth;

			// alpha by position and age, as without a texture
			this._gradient.getColorAt(t, color);
			const alpha = color.alpha * (1.0 - p0.age * invLifetime);
			if (alpha <= 0 || hw <= 0) {
				continue;
			}
			// the tint in steps: see TINT_STEPS
			this._gradient.getColorAt(Math.round(t * TINT_STEPS) / TINT_STEPS, color);

			const u0 = (origin - p0.dist) * scale;
			const u1 = (origin - p1.dist) * scale;
			const invU = len / (u0 - u1);

			renderer.save();
			renderer.setGlobalAlpha(baseAlpha * alpha);
			renderer.setTint(color, 1.0);
			// x from the newer point to the older one, as U grows, and y
			// across the ribbon, V = 0 on the side the solid one starts from
			renderer.transform(dx / len, dy / len, dy / len, -dx / len, p1.x, p1.y);
			// one piece per repeat of the texture this segment crosses
			for (let k = Math.floor(u1); k < u0; k++) {
				const from = Math.max(u1, k);
				const to = Math.min(u0, k + 1);
				if (to > from) {
					renderer.drawImage(
						this._image,
						frame.x + (from - k) * frame.width,
						frame.y,
						(to - from) * frame.width,
						frame.height,
						(from - u1) * invU,
						-hw,
						(to - from) * invU,
						hw * 2,
					);
				}
			}
			renderer.restore();
		}
	}

	/** clear all trail points */
	clear() {
		this._points.length = 0;
	}

	/**
	 * Build a Gradient from trail constructor options.
	 * @param {object} options - trail constructor options
	 * @returns {object} the gradient the ribbon is coloured by
	 * @ignore
	 * @internal
	 */
	_buildGradient(options) {
		// Shared with `Trail3d`, which documents the same option format.
		return gradientFromOptions(options);
	}

	/**
	 * @ignore
	 * @internal
	 */
	destroy() {
		this._gradient.destroy();
		colorPool.release(this._segmentColor);
		this._points.length = 0;
		this.target = null;
		this._image = null;
		super.destroy();
	}
}
