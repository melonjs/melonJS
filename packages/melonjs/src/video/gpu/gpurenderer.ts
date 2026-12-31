import type { Box3d } from "../../geometries/box3d.ts";
import type { Ellipse } from "../../geometries/ellipse.ts";
import type { Line } from "../../geometries/line.ts";
import type { Polygon } from "../../geometries/polygon.ts";
import type { Rect } from "../../geometries/rectangle.ts";
import type { RoundRect } from "../../geometries/roundrect.ts";
import type { Sphere } from "../../geometries/sphere.ts";
import type { Color } from "../../math/color.ts";
import type { Matrix2d } from "../../math/matrix2d.ts";
import { Matrix3d } from "../../math/matrix3d.ts";
import type { Bounds } from "../../physics/bounds.ts";
import type InstancedMesh from "../../renderable/instanced_mesh.js";
import type Renderable from "../../renderable/renderable.js";
import { emit, RENDER_TARGET_CHANGED } from "../../system/event.ts";
import type ShaderEffect from "../effects/shadereffect.js";
import GradientBakes from "../gradientbakes.ts";
import Renderer from "../renderer.js";
import type RenderState from "../renderstate.js";
import RenderTargetPool from "../rendertarget/render_target_pool.js";
import type RenderTarget from "../rendertarget/rendertarget.ts";
import type AdvancedBlend from "./advancedblend.js";
import type { Batcher } from "./batcher.js";
import EffectSpace from "./effectspace.ts";
import PostEffects from "./posteffects.ts";
import Shapes from "./shapes.ts";
import TargetPass from "./targetpass.ts";

/** a part of a target, in pixels, from its bottom-left corner */
interface Viewport {
	x: number;
	y: number;
	width: number;
	height: number;
}

type Shape =
	Rect | RoundRect | Polygon | Line | Ellipse | Bounds | Box3d | Sphere;

/** a batcher that draws the ground shadows of a set, as the mesh ones do */
interface ShadowBatcher extends Batcher {
	drawInstancedShadow(
		mesh: InstancedMesh,
		shadowMatrix: Matrix3d,
		tint: number,
		quad: ShadowQuad,
		params?: Float32Array,
	): void;
}

/** the square a ground shadow is drawn on */
type ShadowQuad = object & { lit?: boolean };

/** how many gradients that do not change are kept, 256 by 256 pixels each */
const MAX_GRADIENTS = 64;

/** for `transform()` to take six numbers without making a matrix each time */
const sixNumbers = new Matrix3d();

// whether the next `restore()` changes what is clipped
function clipWillChange(state: RenderState) {
	const next = state.peekScissor();
	if (next === null || !state._scissorActive) {
		return (next !== null) !== state._scissorActive;
	}
	const current = state.currentScissor;
	return (
		current[0] !== next[0] ||
		current[1] !== next[1] ||
		current[2] !== next[2] ||
		current[3] !== next[3]
	);
}

/**
 * What the WebGL and WebGPU renderers have in common: they draw by handing
 * triangles and lines to batchers, where the Canvas renderer leaves the shapes
 * to the browser. What they draw follows the HTML standard for a 2D context.
 *
 * Not created directly: see {@link WebGLRenderer} and {@link WebGPURenderer}.
 * @category Rendering
 */
// It stays thin: the public methods and the state they share. The work is left to
// a part of its own, such as Shapes.
export default abstract class GPURenderer extends Renderer {
	/**
	 * The number of the current frame, one more each time it is cleared
	 * @ignore
	 * @internal
	 */
	frameId = 0;

	/**
	 * The canvases gradients are painted on, to be drawn as images
	 * @ignore
	 * @internal
	 */
	override _gradientBakes: GradientBakes = new GradientBakes(
		this,
		MAX_GRADIENTS,
		() => {
			return this.frameId;
		},
	);

	/**
	 * Draws the shapes and the current path
	 * @ignore
	 * @internal
	 */
	_shapes: Shapes = new Shapes(this);

	/**
	 * The current transform, that everything is drawn through. It is the one
	 * {@link Renderer#save} and {@link Renderer#restore} keep.
	 */
	currentTransform: Matrix3d = this.renderState.currentTransform;

	/**
	 * What draws, by name
	 * @ignore
	 * @internal
	 */
	declare batchers: Map<string, Batcher>;

	/**
	 * What draws now, none before the first draw
	 * @ignore
	 * @internal
	 */
	declare currentBatcher: Batcher | undefined;

	/**
	 * Draws what has post effects
	 * @ignore
	 * @internal
	 */
	_postEffects: PostEffects = new PostEffects(this);

	/**
	 * Tells effects where what they are drawn on is
	 * @ignore
	 * @internal
	 */
	_effectSpace: EffectSpace = new EffectSpace(this);

	/**
	 * Draws into a target of the caller's
	 * @ignore
	 * @internal
	 */
	_targetPass: TargetPass = new TargetPass(this);

	/**
	 * The `customShader` that shapes were last drawn under, none of which read
	 * it (see `PostEffects#end`)
	 * @ignore
	 * @internal
	 */
	_effectMissed: Renderer["customShader"] = undefined;

	/**
	 * The targets post effects are drawn through, kept from one frame to the
	 * next
	 * @ignore
	 * @internal
	 */
	override _renderTargetPool: RenderTargetPool = new RenderTargetPool(
		(width, height, options) => {
			return this.createRenderTarget(width, height, options);
		},
	);

	/**
	 * What is drawn into now, for {@link GPURenderer#setRenderTarget} to come
	 * back to. How the screen is told apart is up to the renderer.
	 * @ignore
	 * @internal
	 */
	declare currentRenderTarget: RenderTarget | null;

	/**
	 * What is drawn into now, for its size: the current target, or the canvas
	 * @ignore
	 * @internal
	 */
	get _surface(): { width: number; height: number } {
		return this.currentRenderTarget ?? this.getCanvas();
	}

	/**
	 * The part of the target a camera draws on, from its bottom-left corner,
	 * `null` for the whole of it
	 * @ignore
	 * @internal
	 */
	viewportRect: Viewport | null = null;

	/**
	 * Whether what is captured for effects runs bottom-up
	 * @ignore
	 * @internal
	 */
	_captureFlipsY = false;

	/**
	 * What draws the blend modes that need a shader
	 * @ignore
	 * @internal
	 */
	declare _advancedBlend: AdvancedBlend;

	/**
	 * Make a target to draw into
	 * @param width - its width in pixels
	 * @param height - its height in pixels
	 * @param options - what it is for
	 * @param options.antiAlias - whether shapes and meshes are drawn into it, smooth when the canvas is
	 * @param options.hdr - whether it keeps colors brighter than white, when the renderer does
	 * @ignore
	 * @internal
	 */
	abstract override createRenderTarget(
		width: number,
		height: number,
		options?: { antiAlias?: boolean; hdr?: boolean },
	): RenderTarget;

	/**
	 * Draw into a target from now on. What is waiting is drawn first, where it
	 * was headed.
	 * @param target - the target, or `null` for the screen
	 * @ignore
	 * @internal
	 */
	setRenderTarget(target: RenderTarget | null) {
		this.drawPending();
		this._bindRenderTarget(target);
		emit(RENDER_TARGET_CHANGED, this);
	}

	/**
	 * Have draws land in a target from now on
	 * @ignore
	 * @internal
	 */
	abstract _bindRenderTarget(target: RenderTarget | null): void;

	/**
	 * A target of the caller's is about to be drawn into, with a depth and a
	 * stencil of its own: keep what is to be found again in those of the
	 * target being left, its mask and the depth of its meshes.
	 * @param target - the target
	 * @param kept - where to keep it
	 * @ignore
	 * @internal
	 */
	abstract _enterTarget(target: RenderTarget, kept: unknown[]): void;

	/**
	 * The target left by `_enterTarget` is drawn into again, with its mask and
	 * the depth of its meshes.
	 * @param kept - what `_enterTarget` kept
	 * @ignore
	 * @internal
	 */
	abstract _leaveTarget(kept: unknown[]): void;

	/**
	 * Clear the current target
	 * @param [color] - to this color, its stencil too, or its colors alone, to transparent
	 * @ignore
	 * @internal
	 */
	abstract _clearTarget(color?: Color): void;

	/**
	 * Have the current target hold what was drawn into it, before it is read. It
	 * draws nothing: {@link GPURenderer#drawPending} comes first, and
	 * {@link GPURenderer#setRenderTarget} next.
	 * @ignore
	 * @internal
	 */
	abstract settleRenderTarget(): void;

	/**
	 * Clear the current target to the background color, its stencil too, as a
	 * frame starts
	 * @ignore
	 * @internal
	 */
	clearToBackground() {
		this._clearTarget(this.backgroundColor);
		emit(RENDER_TARGET_CHANGED, this);
	}

	/**
	 * Clear the current render target to transparent black.
	 */
	override clearRenderTarget() {
		this._clearTarget();
		emit(RENDER_TARGET_CHANGED, this);
	}

	/**
	 * Have draws clipped to `currentScissor` from now on, or not at all when
	 * `renderState._scissorActive` says so
	 * @ignore
	 * @internal
	 */
	abstract _applyScissor(): void;

	/**
	 * Clip to what was clipped at the last `save()`, for what an effect gives to
	 * land inside it: a camera's view on the screen, a clipping container. The
	 * effect took the clip off, to draw on the whole of its target, and the
	 * `restore()` that brings it back comes after.
	 * @ignore
	 * @internal
	 */
	_resumeSavedClip() {
		const saved = this.renderState.peekScissor();
		if (saved !== null) {
			this.drawPending();
			this.currentScissor.set(saved);
			this.renderState._scissorActive = true;
			this._applyScissor();
		}
	}

	override save() {
		this.renderState.save();
	}

	override restore() {
		const { renderState } = this;
		const clipChanges = clipWillChange(renderState);
		if (clipChanges) {
			// what is waiting was drawn under the current clip
			this.drawPending();
		}
		const { width, height } = this.getCanvas();
		const restored = renderState.restore(width, height);
		if (restored !== null) {
			this.setBlendMode(restored.blendMode);
			if (clipChanges) {
				this._applyScissor();
			}
		}
	}

	override resetTransform() {
		this.currentTransform.identity();
	}

	override translate(x: number, y: number) {
		// not snapped here: a draw is snapped once, where it lands (see
		// _pixelSnapBegin)
		this.currentTransform.translate(x, y);
	}

	override rotate(angle: number) {
		this.currentTransform.rotate(angle);
	}

	override scale(x: number, y: number) {
		this.currentTransform.scale(x, y, 1);
	}

	override transform(
		a: Matrix2d | Matrix3d | number,
		b = 0,
		c = 0,
		d = 0,
		e = 0,
		f = 0,
	) {
		this.currentTransform.multiply(
			typeof a === "object"
				? a
				: sixNumbers.setTransform(
						a,
						b,
						0,
						0,
						c,
						d,
						0,
						0,
						0,
						0,
						1,
						0,
						e,
						f,
						0,
						1,
					),
		);
	}

	/**
	 * Reset the current transform to the identity matrix, then multiply it by a
	 * matrix, or by the six components of one.
	 * @param a - a matrix, or the a component
	 * @param [b] - the b component
	 * @param [c] - the c component
	 * @param [d] - the d component
	 * @param [e] - the e component
	 * @param [f] - the f component
	 */
	setTransform(
		a: Matrix2d | Matrix3d | number,
		b?: number,
		c?: number,
		d?: number,
		e?: number,
		f?: number,
	) {
		this.resetTransform();
		this.transform(a, b, c, d, e, f);
	}

	/**
	 * Erase the pixels in the given rectangular area by setting them to transparent black (rgba(0,0,0,0)).
	 * @param x - x axis of the coordinate for the rectangle starting point.
	 * @param y - y axis of the coordinate for the rectangle starting point.
	 * @param width - The rectangle's width.
	 * @param height - The rectangle's height.
	 */
	clearRect(x: number, y: number, width: number, height: number) {
		this.save();
		this.clipRect(x, y, width, height);
		// given, as the default is opaque black
		this.clearColor("rgba(0,0,0,0)");
		this.restore();
	}

	override toFrameTexture(
		options: Parameters<Renderer["toFrameTexture"]>[0] = {},
	) {
		// a copy, not a draw of the game: what it draws must not be blended as
		// one, or it would copy the target that was just cleared
		this._advancedBlend.suspend();
		try {
			return this._toFrameTexture(options);
		} finally {
			this._advancedBlend.resume();
		}
	}

	/**
	 * Copy the current target into a texture
	 * @ignore
	 * @internal
	 */
	abstract _toFrameTexture(
		options: Parameters<Renderer["toFrameTexture"]>[0],
	): ReturnType<Renderer["toFrameTexture"]>;

	/**
	 * Draw what is waiting in a batch, or to be blended, where it is headed
	 * @ignore
	 * @internal
	 */
	drawPending() {
		if (!this._advancedBlend.drain()) {
			this.currentBatcher?.flush();
		}
	}

	/**
	 * Have draws land on `viewportRect` from now on
	 * @ignore
	 * @internal
	 */
	abstract applyViewport(): void;

	/**
	 * Draw a target, or a texture, through an effect, over the current target
	 * @ignore
	 * @internal
	 */
	abstract _blit(
		source: object,
		x: number,
		y: number,
		width: number,
		height: number,
		effect: ShaderEffect,
		keepBlend: boolean,
		alpha: number,
	): void;

	/**
	 * Sets the part of the current target that is drawn on, the whole of it by
	 * default.
	 * @param [x=0] - the left of it, in pixels
	 * @param [y=0] - the bottom of it, in pixels, from the bottom of the target
	 * @param [w] - its width, in pixels, that of the canvas by default
	 * @param [h] - its height, in pixels, that of the canvas by default
	 */
	override setViewport(
		x = 0,
		y = 0,
		w = this.getCanvas().width,
		h = this.getCanvas().height,
	) {
		// what is waiting was meant for the previous one
		this.currentBatcher?.flush();
		const { width, height } = this.getCanvas();
		const isWhole = x === 0 && y === 0 && w === width && h === height;
		this.viewportRect = isWhole ? null : { x, y, width: w, height: h };
		this.applyViewport();
	}

	/**
	 * Draw a texture through an effect, over the current target: on the whole of
	 * it, whatever part a camera draws on, and not through the camera.
	 * @param source - the texture to draw
	 * @param x - where to draw it, in pixels
	 * @param y - where to draw it, in pixels
	 * @param width - its width, in pixels
	 * @param height - its height, in pixels
	 * @param effect - the effect
	 * @param [keepBlend=false] - whether it is blended over what is there, or replaces it
	 * @param [alpha=1] - the opacity it is drawn at
	 */
	override blitEffect(
		source: object,
		x: number,
		y: number,
		width: number,
		height: number,
		effect: ShaderEffect,
		keepBlend = false,
		alpha = 1,
	) {
		// not a draw of the game: the blend mode set is not for it
		this._advancedBlend.suspend();
		const viewport = this.viewportRect;
		try {
			if (viewport !== null) {
				this.setViewport();
			}
			this._blit(source, x, y, width, height, effect, keepBlend, alpha);
		} finally {
			if (viewport !== null) {
				this.setViewport(
					viewport.x,
					viewport.y,
					viewport.width,
					viewport.height,
				);
			}
			this._advancedBlend.resume();
		}
	}

	/**
	 * A frame starts: on the whole of the screen, even after one that failed in
	 * the middle of an effect or of a blend mode that takes a shader.
	 * @ignore
	 * @internal
	 */
	_startFrame() {
		this.frameId++;
		if (this._postEffects.depth > 0 || this._advancedBlend.isBusy) {
			this._advancedBlend.cancel();
			this._postEffects.reset();
			this._effectSpace.end();
			this.setRenderTarget(null);
			this.setViewport();
		}
	}

	override beginPostEffect(renderable: Renderable): boolean {
		return this._postEffects.begin(renderable);
	}

	override endPostEffect(renderable: Renderable) {
		this._postEffects.end(renderable);
	}

	/**
	 * Set the active batcher for this renderer
	 * @param name - a batcher name
	 * @returns the batcher, now the active one
	 */
	abstract setBatcher(name?: string): Batcher;

	/**
	 * Add a batcher to this renderer.
	 * @param batcher - a batcher made for this renderer
	 * @param [name="default"] - a name of its own
	 * @param [activate=false] - whether it is the active one from now on
	 */
	addBatcher(batcher: Batcher, name = "default", activate = false) {
		if (this.batchers.has(name)) {
			throw new Error("Invalid Batcher name");
		}
		this.batchers.set(name, batcher);
		if (activate) {
			this.setBatcher(name);
		}
	}

	/**
	 * Draw one ground shadow per instance of an `InstancedMesh` (#1515), in a
	 * single call over the same instance buffer the mesh drew from.
	 * @param mesh - the mesh casting the shadows
	 * @param shadowMatrix - the group matrix flattened onto the ground
	 * @param quad - the shared shadow quad
	 * @param [params] - the values the blobs are built from, the set's own
	 * unless a queued copy is replayed
	 * @ignore
	 * @internal
	 */
	drawInstancedShadow(
		mesh: InstancedMesh,
		shadowMatrix: Matrix3d,
		quad: ShadowQuad,
		params: Float32Array | undefined = mesh._shadowParams,
	) {
		const tint = this.currentTint.toUint32(this.getGlobalAlpha());
		// kept for the transparent pass, as the shadow of one mesh is
		if (this._transparentFlushing !== true) {
			this.queueTransparent(quad, shadowMatrix, tint, "normal", mesh);
			return;
		}
		const batcher = this.setBatcher(quad.lit === true ? "litMesh" : "mesh");
		(batcher as ShadowBatcher).drawInstancedShadow(
			mesh,
			shadowMatrix,
			tint,
			quad,
			params,
		);
	}

	/**
	 * Release any GPU geometry retained for the given mesh. Called when a mesh
	 * is destroyed; harmless if it never had any.
	 * @param mesh - the mesh whose geometry should be freed
	 */
	deleteMeshGeometry(mesh: object) {
		// one that goes between being queued and the transparent pass must not
		// be drawn there: its geometry would be sent again
		this.removeQueuedTransparent(mesh);
		for (const batcher of this.batchers.values()) {
			batcher.releaseRetained(mesh);
		}
	}

	/**
	 * Draw something where a shape is, and nowhere else: mark the pixels of the
	 * shape, then draw over them. How to mark them is up to the graphics API.
	 * @param drawShape - draws the shape, in any color, called once or twice
	 * @param drawInside - draws what shows through it
	 * @ignore
	 * @internal
	 */
	abstract gradientMask(drawShape: () => void, drawInside: () => void): void;

	/**
	 * Draw a shape that only marks pixels, for a mask: it is not seen, so the
	 * effect of the renderable being drawn has nothing to do with it.
	 * @param drawShape - draws the shape
	 * @ignore
	 * @internal
	 */
	drawMaskShape(drawShape: () => void) {
		const effect = this.customShader;
		this.customShader = undefined;
		drawShape();
		this.customShader = effect;
	}

	override stroke(shape?: Shape, fill?: boolean) {
		if (shape !== undefined) {
			// calls the method of that shape, `strokeRect`, `fillPolygon`…
			super.stroke(shape, fill);
		} else if (fill === true) {
			this._shapes.fillPath();
		} else {
			this._shapes.strokePath();
		}
	}

	override beginPath() {
		this.path2D.beginPath();
	}

	override moveTo(x: number, y: number) {
		this.path2D.moveTo(x, y);
	}

	override lineTo(x: number, y: number) {
		this.path2D.lineTo(x, y);
	}

	override quadraticCurveTo(cpx: number, cpy: number, x: number, y: number) {
		this.path2D.quadraticCurveTo(cpx, cpy, x, y);
	}

	override bezierCurveTo(
		cp1x: number,
		cp1y: number,
		cp2x: number,
		cp2y: number,
		x: number,
		y: number,
	) {
		this.path2D.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
	}

	override arcTo(
		x1: number,
		y1: number,
		x2: number,
		y2: number,
		radius: number,
	) {
		this.path2D.arcTo(x1, y1, x2, y2, radius);
	}

	override arc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this.path2D.arc(x, y, radius, start, end, antiClockwise);
	}

	override ellipse(
		x: number,
		y: number,
		w: number,
		h: number,
		rotation: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this.path2D.ellipse(x, y, w, h, rotation, start, end, antiClockwise);
	}

	override rect(x: number, y: number, width: number, height: number) {
		this.path2D.rect(x, y, width, height);
	}

	override roundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radii: number,
	) {
		this.path2D.roundRect(x, y, width, height, radii);
	}

	override closePath() {
		this.path2D.closePath();
	}

	override strokeLine(
		startX: number,
		startY: number,
		endX: number,
		endY: number,
	) {
		this._shapes.strokeLine(startX, startY, endX, endY);
	}

	override strokeRect(
		x: number,
		y: number,
		width: number,
		height: number,
		fill = false,
	) {
		if (fill) {
			this.fillRect(x, y, width, height);
		} else {
			this._shapes.strokeRect(x, y, width, height);
		}
	}

	override fillRect(x: number, y: number, width: number, height: number) {
		this._shapes.fillRect(x, y, width, height);
	}

	override strokeRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
		fill = false,
	) {
		if (fill) {
			this.fillRoundRect(x, y, width, height, radius);
		} else {
			this._shapes.strokeRoundRect(x, y, width, height, radius);
		}
	}

	override fillRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
	) {
		this._shapes.fillRoundRect(x, y, width, height, radius);
	}

	override strokeArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
		fill = false,
	) {
		if (fill) {
			this.fillArc(x, y, radius, start, end, antiClockwise);
		} else {
			this._shapes.strokeArc(x, y, radius, start, end, antiClockwise);
		}
	}

	override fillArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this._shapes.fillArc(x, y, radius, start, end, antiClockwise);
	}

	override strokeEllipse(
		x: number,
		y: number,
		w: number,
		h: number,
		fill = false,
	) {
		if (fill) {
			this.fillEllipse(x, y, w, h);
		} else {
			this._shapes.strokeEllipse(x, y, w, h);
		}
	}

	override fillEllipse(x: number, y: number, w: number, h: number) {
		this._shapes.fillEllipse(x, y, w, h);
	}

	override strokePolygon(poly: Polygon, fill = false) {
		if (fill) {
			this.fillPolygon(poly);
		} else {
			this._shapes.strokePolygon(poly);
		}
	}

	override fillPolygon(poly: Polygon) {
		this._shapes.fillPolygon(poly);
	}
}
