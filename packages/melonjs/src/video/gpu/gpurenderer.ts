import type { Box3d } from "../../geometries/box3d.ts";
import type { Ellipse } from "../../geometries/ellipse.ts";
import type { Line } from "../../geometries/line.ts";
import type { Polygon } from "../../geometries/polygon.ts";
import type { Rect } from "../../geometries/rectangle.ts";
import type { RoundRect } from "../../geometries/roundrect.ts";
import type { Sphere } from "../../geometries/sphere.ts";
import { warnOnce } from "../../lang/console.ts";
import type Light2d from "../../lighting/light2d.ts";
import type { Color } from "../../math/color.ts";
import type { Matrix2d } from "../../math/matrix2d.ts";
import { Matrix3d } from "../../math/matrix3d.ts";
import type { Bounds } from "../../physics/bounds.ts";
import type InstancedMesh from "../../renderable/instanced_mesh.js";
import type Renderable from "../../renderable/renderable.js";
import { emit, RENDER_TARGET_CHANGED } from "../../system/event.ts";
import { isAdvancedBlendMode } from "../blendmodes.js";
import type ShaderEffect from "../effects/shadereffect.js";
import GradientBakes from "../gradientbakes.ts";
import Renderer from "../renderer.js";
import type RenderState from "../renderstate.js";
import RenderTargetPool from "../rendertarget/render_target_pool.js";
import type RenderTarget from "../rendertarget/rendertarget.ts";
// it only does the math, and is the same for every renderer
import {
	createLightUniformScratch,
	type LightUniformScratch,
	type LightUniforms,
	packLights,
} from "../webgl/lighting/pack.ts";
import type AdvancedBlend from "./advancedblend.js";
import type { Batcher } from "./batcher.js";
import { placeClip, placeScreenClip } from "./clipplacement.ts";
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

/**
 * What a renderer knows of the depth it draws with
 * @ignore
 */
export interface DepthState {
	/** the target it is that of, `null` for the one everything else shares */
	owner: RenderTarget | null;
	/** whether it is to be cleared before the next mesh */
	needsClear: boolean;
}

/**
 * What a camera sets for its world, see `GPURenderer#_leaveView`
 * @ignore
 */
export interface ViewState {
	fog: object | null;
	sky: object | null;
	lights: LightUniforms | null;
	lightSpace: Matrix3d;
	hasLightSpace: boolean;
	isOrthographic3d: boolean;
	screenSpaceDepth: number;
}

/** the batcher of lit sprites, which takes the lights */
interface LitBatcher extends Batcher {
	setLightUniforms(lights: LightUniforms): void;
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

/** where a clip being set lands: left, top, width and height, in pixels */
const clipBox = new Int32Array(4);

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

/** the masks that fit in the stencil, below `MARK` */
const MAX_MASKS = 0x7f;

/** the bit of the stencil that marks a shape: see `GPURenderer#gradientMask` */
const MARK = 0x80;

/** how big the stencil's values are drawn over: see `GPURenderer#setMask` */
export type StencilStep =
	/** where it is this value: one more */
	| "grow"
	/** where it is this value: one less */
	| "shrink"
	/** where it is more than this value: this value */
	| "trim"
	/** where it is this value, `MARK` aside: this value, `MARK` included */
	| "mark";

/** the masks around a capture: see `GPURenderer#_suspendMasks` */
interface SuspendedMasks {
	level: number;
	base: number;
	bases: number[];
	inverted: boolean;
}

// how many captures have masks around them, each to be found again
function stencilInUse(suspended: SuspendedMasks[]) {
	return suspended.filter(({ level }) => {
		return level > 0;
	}).length;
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
	 * stencil of its own: keep what is known of the depth being left.
	 * @param target - the target
	 * @param depth - where to keep it
	 * @ignore
	 * @internal
	 */
	abstract _leaveDepth(target: RenderTarget, depth: DepthState): void;

	/**
	 * Draw with the depth left by `_leaveDepth` again, as it was
	 * @param depth - what was kept
	 * @ignore
	 * @internal
	 */
	abstract _resumeDepth(depth: DepthState): void;

	/**
	 * The lights of the camera drawing, as the lit shaders take them
	 * @ignore
	 * @internal
	 */
	_lights: LightUniforms | null = null;

	/**
	 * What they are written in
	 * @ignore
	 * @internal
	 */
	_lightScratch: LightUniformScratch | null = null;

	/**
	 * Light the sprites drawn next, those with a normal map. Called by each
	 * camera, for its view.
	 * @param lights - the lights, none when left out
	 * @param ambient - the light there is everywhere, black when left out
	 * @param [translateX=0] - how far the camera moves the world, across
	 * @param [translateY=0] - how far the camera moves the world, down
	 * @param [turn] - how a turned camera turns its view
	 */
	override setLightUniforms(
		lights?: Iterable<object>,
		ambient?: object,
		translateX = 0,
		translateY = 0,
		turn: Matrix3d | null = null,
	) {
		this._lightScratch ??= createLightUniformScratch();
		this._applyLights(
			packLights(
				lights as Iterable<Light2d> | undefined,
				ambient as Color | undefined,
				translateX,
				translateY,
				this._lightScratch,
				turn,
			),
		);
	}

	/**
	 * Give these lights to what draws lit sprites
	 * @param lights - the lights
	 * @ignore
	 * @internal
	 */
	_applyLights(lights: LightUniforms) {
		this._lights = lights;
		this.activeLightCount = lights.count;
		const batcher = this.batchers.get("litQuad") as LitBatcher | undefined;
		batcher?.setLightUniforms?.(lights);
	}

	/**
	 * What is drawn from now on is not in the world of the camera drawing: keep
	 * its fog, its sky and its lights, and draw without them.
	 * @param view - where to keep them
	 * @ignore
	 * @internal
	 */
	_leaveView(view: ViewState) {
		view.fog = this._fog3d;
		view.sky = this._sky3d;
		view.lights = this._lights;
		view.hasLightSpace = this._lightSpaceValid;
		view.lightSpace.copy(this._lightSpace);
		view.isOrthographic3d = this._orthographic3d;
		view.screenSpaceDepth = this._screenSpaceDepth ?? 0;
		if (view.lights !== null && view.lights.count > 0) {
			// not to be written over by a camera drawn meanwhile
			this._lightScratch = null;
		}
		this._lights = null;
		this.activeLightCount = 0;
		this._fog3d = null;
		this._sky3d = null;
		this._lightSpaceValid = false;
		this._orthographic3d = false;
		this._screenSpaceDepth = 0;
	}

	/**
	 * Draw in the world left by `_leaveView` again
	 * @param view - what was kept
	 * @ignore
	 * @internal
	 */
	_resumeView(view: ViewState) {
		this._fog3d = view.fog;
		this._sky3d = view.sky;
		this._lightSpaceValid = view.hasLightSpace;
		this._lightSpace.copy(view.lightSpace);
		this._orthographic3d = view.isOrthographic3d;
		this._screenSpaceDepth = view.screenSpaceDepth;
		const { lights } = view;
		view.lights = null;
		if (lights !== null && lights.count > 0) {
			this._lightScratch = lights;
			this._applyLights(lights);
		} else {
			this._lights = null;
			this.activeLightCount = 0;
		}
	}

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
	 * Clip what is drawn next to a rectangle, where anything drawn in its
	 * place would be: it is moved, scaled and zoomed with the transform and the
	 * camera. Turned, it is the box around it. Inside another clip, what is
	 * left is what is in both.
	 * `save()` keeps the current clip, and `restore()` brings it back.
	 * @param x - the left of the rectangle
	 * @param y - the top of the rectangle
	 * @param width - its width
	 * @param height - its height
	 */
	override clipRect(x: number, y: number, width: number, height: number) {
		// with a size that has no end, as that of a `ColorLayer`, it is nowhere:
		// what is clipped already stays so, as a clip only takes away
		const snap = this._snapsToPixels();
		if (placeClip(clipBox, this, x, y, width, height, snap)) {
			this._clipInside(clipBox);
		}
	}

	/**
	 * Clip to a rectangle of the screen, which the whole of what is drawn into
	 * shows: that of a camera, whatever the camera shows in it.
	 * @param x - the left of the rectangle
	 * @param y - the top of the rectangle
	 * @param width - its width
	 * @param height - its height
	 * @ignore
	 * @internal
	 */
	override _clipScreen(x: number, y: number, width: number, height: number) {
		if (placeScreenClip(clipBox, this, x, y, width, height)) {
			this._clipInside(clipBox);
		}
	}

	/**
	 * Clip to these pixels, inside what is clipped already
	 * @param box - its left, top, width and height
	 * @ignore
	 * @internal
	 */
	_clipInside(box: Int32Array) {
		let left = box[0];
		let top = box[1];
		let right = left + box[2];
		let bottom = top + box[3];
		if (this.renderState._scissorActive) {
			const outer = this.currentScissor;
			left = Math.max(left, outer[0]);
			top = Math.max(top, outer[1]);
			// with nothing in both, nothing is drawn
			right = Math.max(left, Math.min(right, outer[0] + outer[2]));
			bottom = Math.max(top, Math.min(bottom, outer[1] + outer[3]));
		}
		const { width, height } = this._surface;
		if (left <= 0 && top <= 0 && right >= width && bottom >= height) {
			this.disableScissor();
			return;
		}
		this._setScissor(left, top, right - left, bottom - top);
	}

	/**
	 * Enable the scissor test with the given rectangle, placed as `clipRect()`
	 * places it, but in place of what is clipped already.
	 * @param x - x coordinate of the scissor rectangle
	 * @param y - y coordinate of the scissor rectangle
	 * @param width - width of the scissor rectangle
	 * @param height - height of the scissor rectangle
	 */
	override enableScissor(x: number, y: number, width: number, height: number) {
		if (placeClip(clipBox, this, x, y, width, height, false)) {
			this._setScissor(clipBox[0], clipBox[1], clipBox[2], clipBox[3]);
		}
	}

	/**
	 * Clip to these pixels, from the top-left corner of what is drawn into
	 * @ignore
	 * @internal
	 */
	_setScissor(left: number, top: number, width: number, height: number) {
		const current = this.currentScissor;
		if (
			this.renderState._scissorActive &&
			current[0] === left &&
			current[1] === top &&
			current[2] === width &&
			current[3] === height
		) {
			return;
		}
		// what is waiting was drawn under the previous clip
		this.drawPending();
		current[0] = left;
		current[1] = top;
		current[2] = width;
		current[3] = height;
		this.renderState._scissorActive = true;
		this._applyScissor();
	}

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
		const { width, height } = this._surface;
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
	 * Draw a target as one quad, in the current transform, blend mode and mask
	 * @param target - the target to draw, not the one drawn into
	 * @param x - the left of the quad
	 * @param y - its top
	 * @param width - its width
	 * @param height - its height
	 * @param alpha - the opacity it is drawn at
	 * @ignore
	 * @internal
	 */
	abstract _drawTarget(
		target: RenderTarget,
		x: number,
		y: number,
		width: number,
		height: number,
		alpha: number,
	): void;

	/**
	 * Sets the part of the screen that is drawn on, the whole of it by default.
	 * Drawn into a target, it is the same part of that target.
	 * @param [x=0] - the left of it, in pixels of the screen
	 * @param [y=0] - the bottom of it, in pixels, from the bottom of the screen
	 * @param [w] - its width, in pixels, that of the canvas by default
	 * @param [h] - its height, in pixels, that of the canvas by default
	 */
	override setViewport(
		x = 0,
		y = 0,
		w = this.getCanvas().width,
		h = this.getCanvas().height,
	) {
		const { width, height } = this.getCanvas();
		if (x === 0 && y === 0 && w === width && h === height) {
			this._setViewportRect(null);
			return;
		}
		const surface = this._surface;
		if (surface.width === width && surface.height === height) {
			this._setViewportRect({ x, y, width: w, height: h });
			return;
		}
		// the whole screen is over the whole of what is drawn into. Its edges go
		// to whole pixels, for those next to one another to leave no gap
		const left = Math.round((x * surface.width) / width);
		const bottom = Math.round((y * surface.height) / height);
		this._setViewportRect({
			x: left,
			y: bottom,
			width: Math.round(((x + w) * surface.width) / width) - left,
			height: Math.round(((y + h) * surface.height) / height) - bottom,
		});
	}

	/**
	 * Draw on a part of the current target from now on
	 * @param rect - the part, in pixels of the target, `null` for the whole
	 * @ignore
	 * @internal
	 */
	_setViewportRect(rect: Viewport | null) {
		// what is waiting was meant for the previous one
		this.currentBatcher?.flush();
		this.viewportRect = rect;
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
				this._setViewportRect(null);
			}
			this._blit(source, x, y, width, height, effect, keepBlend, alpha);
		} finally {
			if (viewport !== null) {
				this._setViewportRect(viewport);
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
	 * Draw something where a shape is, and nowhere else, inside the masks there
	 * are: the pixels of the shape are marked in the stencil, then drawn over.
	 * @param drawShape - draws the shape, in any color, called once or twice
	 * @param drawInside - draws what shows through it
	 * @ignore
	 * @internal
	 */
	gradientMask(drawShape: () => void, drawInside: () => void) {
		// Each of these draws would be mixed on its own, and the ones that mark
		// have nothing to mix: it is drawn as "normal", and that is said.
		if (isAdvancedBlendMode(this.currentBlendMode)) {
			this._advancedBlend.warnFallback("gradient fills");
		}
		this.drawPending();
		this._advancedBlend.suspend();

		const level = this.maskLevel;
		if (level === 0) {
			// what the last one marked
			this._clearStencil(0);
		}
		this._writeStencil("mark", MARK | level);
		drawShape();
		this.drawPending();

		this._testStencil(MARK | level);
		drawInside();
		this.drawPending();

		if (level > 0) {
			// the masks are still in use: take the mark off
			this._writeStencil("mark", level);
			drawShape();
			this.drawPending();
		}
		this._testStencil(level);
		this._advancedBlend.resume();
	}

	/**
	 * Whether the last mask set is an inverted one
	 * @ignore
	 * @internal
	 */
	_maskInverted = false;

	/**
	 * The masks around each capture in progress
	 * @ignore
	 * @internal
	 */
	_suspendedMasks: SuspendedMasks[] = [];

	/**
	 * The projection while the stencil is trimmed, and the one it is put back to
	 * @ignore
	 * @internal
	 */
	_coverProjections = [new Matrix3d(), new Matrix3d()] as const;

	/**
	 * A mask limits rendering elements to the shape and position of the given mask object.
	 * So, if the renderable is larger than the mask, only the intersecting part of the renderable will be visible.
	 * Set inside another mask, it leaves what is in both, or with `invert` what is in the first one only.
	 * (Note Mask are not preserved through renderer context save and restore and need so be manually cleared)
	 *
	 * The stencil holds, for each pixel, how many of the masks it shows through,
	 * from the outermost in: what is drawn lands where it shows through them all,
	 * which is where the stencil is `maskLevel`.
	 * @param [mask] - the shape defining the mask to be applied, the current path if omitted
	 * @param [invert=false] - either the given shape should define what is visible (default) or the opposite
	 * @see {@link GPURenderer#clearMask}
	 */
	override setMask(mask?: Shape, invert = false) {
		// what is waiting was drawn under the masks there are
		this.drawPending();

		// one more hole in an inverted mask is not one more mask
		const isHole =
			invert && this._maskInverted && this.maskLevel > this._maskBase;
		const outer = this.maskLevel;
		if (!isHole) {
			if (outer === MAX_MASKS) {
				warnOnce(`melonJS: a mask inside ${MAX_MASKS} others: it is ignored`);
				return;
			}
			if (outer === 0) {
				this._clearStencil(invert ? 1 : 0);
			} else if (invert) {
				// all that shows, then less the shape
				this.#drawStencil("grow", outer, () => {
					this.#cover();
				});
			}
			this.maskLevel++;
		}
		this.#drawStencil(
			invert ? "shrink" : "grow",
			invert ? this.maskLevel : outer,
			() => {
				this.fill(mask);
			},
		);
		this._maskInverted = invert;
		this._testStencil(this.maskLevel);
	}

	/**
	 * disable (remove) the rendering masks set through setMask. In the `draw()`
	 * of a renderable, the masks of what contains it, and its own, go on.
	 * @see {@link GPURenderer#setMask}
	 */
	override clearMask() {
		if (this.maskLevel <= this._maskBase) {
			return;
		}
		this.drawPending();
		this.maskLevel = this._maskBase;
		this._maskInverted = false;
		if (this.maskLevel > 0) {
			// where the masks that go left more
			this.#drawStencil("trim", this.maskLevel, () => {
				this.#cover();
			});
		}
		this._testStencil(this.maskLevel);
	}

	/**
	 * Draw without the current masks, in a target of its own: what they leave of
	 * it is decided when that target is drawn, after `_resumeMasks()`. What is
	 * drawn in between can set masks as well.
	 * @ignore
	 * @internal
	 */
	_suspendMasks() {
		this._suspendedMasks.push({
			level: this.maskLevel,
			base: this._maskBase,
			bases: this._maskBases,
			inverted: this._maskInverted,
		});
		this.maskLevel = this._maskBase = 0;
		this._maskBases = [];
		this._maskInverted = false;
		this._useStencil(stencilInUse(this._suspendedMasks));
		this._testStencil(0);
	}

	/**
	 * Have the masks there were at the last `_suspendMasks()` again
	 * @ignore
	 * @internal
	 */
	_resumeMasks() {
		const masks = this._suspendedMasks.pop();
		if (masks !== undefined) {
			this.maskLevel = masks.level;
			this._maskBase = masks.base;
			this._maskBases = masks.bases;
			this._maskInverted = masks.inverted;
			this._useStencil(stencilInUse(this._suspendedMasks));
			this._testStencil(this.maskLevel);
		}
	}

	override _forgetMasks() {
		this._suspendedMasks.length = 0;
		this._useStencil(0);
		super._forgetMasks();
	}

	/**
	 * Draw into the stencil, and nowhere else
	 * @param step - what it does to the values in the stencil
	 * @param value - the value it compares them with
	 * @param draw - draws where
	 */
	#drawStencil(step: StencilStep, value: number, draw: () => void) {
		// a shape is where it is, whatever it would be painted with
		this.save();
		this.setColor("#ffffff");
		this.setGlobalAlpha(1);
		this.setBlendMode("normal");
		this._writeStencil(step, value);
		this.drawMaskShape(draw);
		this.drawPending();
		this.restore();
	}

	/** fill the whole target, whatever the view and the clip */
	#cover() {
		const { width, height } = this._surface;
		const [whole, current] = this._coverProjections;
		current.copy(this.projectionMatrix);
		this.disableScissor();
		this.resetTransform();
		this.setDepth(0);
		this.setProjection(whole.ortho(0, width, height, 0, -1, 1));
		this.fillRect(0, 0, width, height);
		this.setProjection(current);
	}

	/**
	 * Set the whole stencil to a value
	 * @param value - the value
	 * @ignore
	 * @internal
	 */
	abstract _clearStencil(value: number): void;

	/**
	 * Have draws change the stencil from now on, and nothing else
	 * @param step - what they do to the values in the stencil
	 * @param value - the value they compare them with
	 * @ignore
	 * @internal
	 */
	abstract _writeStencil(step: StencilStep, value: number): void;

	/**
	 * Have draws land where the stencil is a value from now on
	 * @param value - the value, 0 for everywhere
	 * @ignore
	 * @internal
	 */
	abstract _testStencil(value: number): void;

	/**
	 * Have a stencil of its own for what is captured inside masks, which are in
	 * the one before. Nothing to do when each target has its own.
	 * @param _index - which, 0 for the one there always is
	 * @ignore
	 * @internal
	 */
	_useStencil(_index: number) {}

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
