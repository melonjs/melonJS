import { frameToUVs } from "../geometries/uv.ts";
import { getImage } from "../loader/cache.js";
import { Color, colorPool } from "../math/color.ts";
import { clamp, lerp, lerpArray } from "../math/math.ts";
import { computeVertexNormal } from "../math/vertex.ts";
import { gradientFromOptions } from "../video/gradient.js";
import Texture2d from "../video/texture/texture2d.ts";
import Renderable from "./renderable.js";

/**
 * @import {Vector2d} from "../math/vector2d.ts";
 * @import Renderer from "../video/renderer.js";
 * @import {Bounds} from "../physics/bounds.ts";
 * @import Frustum from "../camera/frustum.ts";
 */

// how many colors a textured ribbon is tinted with along its length on
// Canvas, whose renderer keeps a tinted copy of the image for each
const TINT_STEPS = 16;

const WHITE = new Color(255, 255, 255);
// the UVs of a texture drawn as a whole: [left, top, right, bottom]
const WHOLE_IMAGE = [0, 0, 1, 1];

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
	 * @param {boolean} [options.autoDestroyOnComplete=false] - remove the trail from its container, which destroys it, once its last point has faded: for one fed with {@link Trail#addPoint}, a slash or a tyre mark. One that follows a target stays until `target` is `null` or destroyed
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
		 * @ignore
		 * @internal
		 */
		this._textureMode = "stretch";
		this.textureMode = options.textureMode ?? "stretch";

		/**
		 * @ignore
		 * @internal
		 */
		// Without a texture, every segment is a path filled through
		// `renderer.fill()`, which goes to the primitive batcher. That batcher never reads `customShader`,
		// so the renderer's single-effect shader-swap would apply to nothing
		// at all: a trail with one post effect has to be captured instead.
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
		this._frame = { width: 0, height: 0 };
		/**
		 * the same part, as UVs: `[left, top, right, bottom]`
		 * @ignore
		 * @internal
		 */
		this._frameUVs = WHOLE_IMAGE;
		/**
		 * the mesh a textured ribbon is drawn from (see `_reserve`), and how
		 * many pairs of vertices it holds
		 * @ignore
		 * @internal
		 */
		this._ribbon = null;
		/**
		 * @ignore
		 * @internal
		 */
		this._indices = null;
		/**
		 * @ignore
		 * @internal
		 */
		this._pairs = 0;
		this.setTexture(options.texture, options.region);

		this._gradient = this._buildGradient(options);
		/**
		 * @ignore
		 * @internal
		 */
		this._points = [];
		/**
		 * whether it was fed since it was created or cleared: an empty trail
		 * is a finished one only then
		 * @ignore
		 * @internal
		 */
		this._fed = false;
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
	get textureMode() {
		return this._textureMode;
	}

	set textureMode(value) {
		if (!["stretch", "tile", "fit"].includes(value)) {
			throw new Error(
				`Trail: unknown textureMode "${value}", expected "stretch", "tile" or "fit"`,
			);
		}
		this._textureMode = value;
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
		this._fed = true;
		if (this._points.length > this.maxPoints) {
			this._points.shift();
		}
	}

	/**
	 * Set the texture drawn along the ribbon, or remove it.
	 *
	 * The texture is tinted by the trail's `color` or `gradient`, and fades
	 * with them: `gradient: ["#fff", "#fff"]` draws it as it is from end to
	 * end. A ribbon wider than the turn it takes overlaps itself on the
	 * inside, as one without a texture. A region packed turned in its atlas
	 * is refused, and one packed trimmed is drawn without its transparent
	 * border.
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
		this._frame.width = frame?.width ?? image.width;
		this._frame.height = frame?.height ?? image.height;
		this._frameUVs =
			frame === undefined
				? WHOLE_IMAGE
				: (frame.uvs ?? frameToUVs(frame, image.width, image.height));
		return this;
	}

	/**
	 * @ignore
	 * @internal
	 */
	update(dt) {
		// a target removed from the game is destroyed and has no place any
		// more: what is laid fades, as when `target` is set to `null`
		if (this.target instanceof Renderable && this.target.pos === undefined) {
			this.target = null;
		}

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
			this._fed &&
			pts.length === 0 &&
			this.autoDestroyOnComplete &&
			!this.target &&
			this.ancestor
		) {
			this.ancestor.removeChild(this);
		}

		this.updateBounds();
		this.inViewport = this._points.length > 1;
		this.isDirty = this._points.length > 1;
		return super.update(dt);
	}

	/**
	 * Bounds built from the ribbon's own points: its declared size is its
	 * thickness, and it is drawn where its points are, wherever `pos` is.
	 * @param {boolean} [absolute=true] - in world coordinates
	 * @returns {Bounds} this renderable's bounding box
	 * @ignore
	 * @internal
	 */
	updateBounds(absolute = true) {
		const points = this._points;
		// runs during `super()` too, before the fields exist
		if (points === undefined || points.length === 0) {
			return super.updateBounds(absolute);
		}
		let minX = Infinity;
		let minY = Infinity;
		let maxX = -Infinity;
		let maxY = -Infinity;
		for (let i = 0; i < points.length; i++) {
			const { x, y } = points[i];
			minX = Math.min(minX, x);
			minY = Math.min(minY, y);
			maxX = Math.max(maxX, x);
			maxY = Math.max(maxY, y);
		}
		let widest = 0;
		for (let i = 0; i < this.widthCurve.length; i++) {
			widest = Math.max(widest, Math.abs(this.widthCurve[i]));
		}
		const pad = Math.abs(this.width) * 0.5 * widest;
		// from `pos`, which a transform turns it about
		const x = this.pos.x + this.width * this.anchorPoint.x;
		const y = this.pos.y + this.height * this.anchorPoint.y;
		const bounds = this.getBounds();
		bounds.clear();
		bounds.addFrame(
			minX - pad - x,
			minY - pad - y,
			maxX + pad - x,
			maxY + pad - y,
			this.autoTransform === true ? this.currentTransform : undefined,
		);
		if (absolute === true) {
			const { x: absX, y: absY } = this.getAbsolutePosition();
			bounds.translate(absX, absY);
		}
		return bounds;
	}

	/**
	 * Asked by a `Camera3d`, whose own test is a sphere round `pos`: the
	 * ribbon is round its points.
	 * @param {Frustum} frustum - the camera's
	 * @returns {boolean} true if the ribbon may be in view
	 * @ignore
	 * @internal
	 */
	_isInFrustum(frustum) {
		const { centerX, centerY, width, height } = this.getBounds();
		return frustum.intersectsSphere(
			centerX,
			centerY,
			this.getAbsolutePosition().z,
			Math.hypot(width, height) * 0.5,
		);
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
	 * Draw the ribbon with its texture, as one mesh: a pair of vertices
	 * across the ribbon at each point, and two pairs where the texture
	 * starts again.
	 * @param {Renderer} renderer - the renderer to draw with
	 * @param {number} baseAlpha - the alpha set by preDraw
	 * @ignore
	 * @internal
	 */
	_drawTextured(renderer, baseAlpha) {
		const points = this._points;
		const last = points.length - 1;
		const frame = this._frame;
		const image = this._image;
		const [left, top, right, bottom] = this._frameUVs;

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

		// the Canvas renderer keeps a tinted copy of the image per color
		const steps = renderer.supportsRetainedMesh ? 0 : TINT_STEPS;
		// Keep the samples inside the image: half a texel, so an atlas does
		// not show its next region, and half a pixel, by which the Canvas
		// renderer draws a triangle larger to close the seams.
		const insetU = Math.min(
			Math.max(
				0.5 / (image.width * (right - left)),
				steps > 0 ? scale * 0.5 : 0,
			),
			0.25,
		);
		const insetV = Math.min(
			Math.max(
				0.5 / (image.height * (bottom - top)),
				steps > 0 ? 0.5 / this.width : 0,
			),
			0.25,
		);

		this._pairs = 0;
		for (let i = 0; i < last; i++) {
			const u0 = (origin - points[i].dist) * scale;
			const u1 = (origin - points[i + 1].dist) * scale;
			const span = u0 - u1;
			if (!(span > 0)) {
				continue;
			}
			// across the ribbon, at both ends of this segment
			computeVertexNormal(points, i, this._n0);
			computeVertexNormal(points, i + 1, this._n1);
			// from the older point to the newer one, U goes down: one piece
			// per repeat of the texture this segment crosses
			for (let k = Math.ceil(u0) - 1; k >= Math.floor(u1); k--) {
				const from = Math.min(u0, k + 1);
				const to = Math.max(u1, k);
				if (from > to) {
					this._addPair(i, (u0 - from) / span, from - k, insetU, insetV, steps);
					this._addPair(i, (u0 - to) / span, to - k, insetU, insetV, steps);
				}
			}
		}
		if (this._pairs === 0) {
			return;
		}

		const mesh = this._ribbon;
		// where a drawn image would be, under a camera that sees depth
		const depth = renderer.currentDepth;
		for (let j = 2; j < this._pairs * 6; j += 3) {
			mesh.vertices[j] = depth;
		}
		mesh.texture = renderer.cache.get(image);
		mesh.vertexCount = this._pairs * 2;
		// two triangles for every two pairs
		const indexCount = this._pairs * 3;
		if (mesh.indices.length !== indexCount) {
			mesh.indices = this._indices.subarray(0, indexCount);
		}
		renderer.setGlobalAlpha(baseAlpha);
		// `tint` does not color a trail, with or without a texture
		renderer.setTint(WHITE, 1.0);
		renderer.drawMesh(mesh);
	}

	/**
	 * Add a pair of vertices to the ribbon, one on each of its edges.
	 * @param {number} i - the older point of the segment they are on
	 * @param {number} f - how far along the segment, from 0 to 1
	 * @param {number} u - how far into the texture, from 0 to 1
	 * @param {number} insetU - the part of the texture's length left out at each end
	 * @param {number} insetV - the part of its height left out at each edge
	 * @param {number} steps - how many colors the gradient is cut into, 0 for all
	 * @ignore
	 * @internal
	 */
	_addPair(i, f, u, insetU, insetV, steps) {
		const points = this._points;
		const p0 = points[i];
		const p1 = points[i + 1];
		const area = this._frameUVs;
		const color = this._segmentColor;
		const mesh = this._reserve(this._pairs + 1);

		// position ratio: 0 = head (newest), 1 = tail (oldest)
		const t = 1 - (i + f) / (points.length - 1);
		const hw = lerpArray(this.widthCurve, t) * this.width * 0.5;

		const nx = lerp(this._n0.x, this._n1.x, f) * hw;
		const ny = lerp(this._n0.y, this._n1.y, f) * hw;
		const x = lerp(p0.x, p1.x, f);
		const y = lerp(p0.y, p1.y, f);

		const v = this._pairs * 2;
		const { vertices, uvs, vertexColors } = mesh;
		vertices[v * 3] = x - nx;
		vertices[v * 3 + 1] = y - ny;
		vertices[v * 3 + 3] = x + nx;
		vertices[v * 3 + 4] = y + ny;

		const s = lerp(area[0], area[2], clamp(u, insetU, 1 - insetU));
		uvs[v * 2] = s;
		uvs[v * 2 + 1] = lerp(area[1], area[3], insetV);
		uvs[v * 2 + 2] = s;
		uvs[v * 2 + 3] = lerp(area[1], area[3], 1 - insetV);

		// alpha by position and age, as without a texture
		this._gradient.getColorAt(t, color);
		const alpha =
			color.alpha * clamp(1 - lerp(p0.age, p1.age, f) / this.lifetime, 0, 1);
		if (steps > 0) {
			this._gradient.getColorAt(Math.round(t * steps) / steps, color);
		}
		vertexColors[v] = vertexColors[v + 1] = color.toUint32(alpha);
		this._pairs++;
	}

	/**
	 * The mesh the textured ribbon is drawn from, with room for a number of
	 * pairs of vertices.
	 * @param {number} pairs - how many pairs it must hold
	 * @returns {object} the mesh
	 * @ignore
	 * @internal
	 */
	_reserve(pairs) {
		const mesh = this._ribbon;
		if (mesh !== null && mesh.vertices.length >= pairs * 6) {
			return mesh;
		}
		const room = Math.max(32, pairs * 2);
		const vertices = new Float32Array(room * 6);
		const uvs = new Float32Array(room * 4);
		const vertexColors = new Uint32Array(room * 2);
		const indices = new Uint32Array(room * 3);
		if (mesh !== null) {
			vertices.set(mesh.vertices);
			uvs.set(mesh.uvs);
			vertexColors.set(mesh.vertexColors);
		}
		for (let v = 0, j = 0; j < indices.length; v += 4, j += 6) {
			indices[j] = v;
			indices[j + 1] = v + 1;
			indices[j + 2] = v + 2;
			indices[j + 3] = v + 1;
			indices[j + 4] = v + 3;
			indices[j + 5] = v + 2;
		}
		this._indices = indices;
		this._ribbon = {
			vertices,
			uvs,
			vertexColors,
			indices: indices.subarray(0, 0),
			vertexCount: 0,
			texture: null,
			cullBackFaces: false,
			// what a drawn image is: blended, over what is already there,
			// down to its faintest pixel, and in no fog
			transparent: true,
			depthTest: false,
			alphaCutoff: 0,
			fog: false,
		};
		return this._ribbon;
	}

	/** clear all trail points */
	clear() {
		this._points.length = 0;
		this._fed = false;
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
		this._ribbon = null;
		this._indices = null;
		super.destroy();
	}
}
