import Path2D from "./../geometries/path2d.ts";
import { warnOnce } from "../lang/console.ts";
import { Color } from "./../math/color.ts";
import { Matrix3d } from "../math/matrix3d.ts";
import { Vector2d } from "../math/vector2d.ts";
import state from "../state/state.ts";
import { CANVAS_ONRESIZE, emit } from "../system/event.ts";
import { isAdvancedBlendMode } from "./blendmodes.js";
import { createCanvas } from "./canvas_factory.js";
import { LOCAL_MODE } from "./effects/local_space.js";
import ToneMappingEffect, { CURVES } from "./effects/tonemap.ts";
import WarmProgress from "./gpu/warm_progress.ts";
import { Gradient } from "./gradient.js";
import GradientBakes from "./gradientbakes.ts";
import RenderState from "./renderstate.js";
import CanvasRenderTarget from "./rendertarget/canvasrendertarget.js";
import { is2dTransform, pixelSnap } from "./utils/pixel_snap.js";

// scratch: the transform a renderable is drawn through (see
// Renderer#_drawnTransform), `[a, b, c, d, e, f]`
const drawnTransform = new Float64Array(6);

/** the scale of what is not drawn in pieces (see `Renderable#_pieceScale`) */
const UNSCALED = Object.freeze({ x: 1, y: 1 });

/**
 * @import RenderTargetPool from "./rendertarget/render_target_pool.js";
 * @import Application from "../application/application.ts";
 * @import {ApplicationSettings} from "../application/settings.ts";
 * @import {Box3d} from "../geometries/box3d.ts";
 * @import {Capsule3d} from "../geometries/capsule3d.ts";
 * @import {TriangleMesh3d} from "../geometries/trianglemesh3d.ts";
 * @import {Matrix2d} from "../math/matrix2d.ts";
 * @import Mesh from "../renderable/mesh.js";
 * @import ShaderEffect from "./effects/shadereffect.js";
 * @import {Sphere} from "../geometries/sphere.ts";
 */

/**
 * @import {Rect} from "./../geometries/rectangle.ts";
 * @import {RoundRect} from "./../geometries/roundrect.ts";
 * @import {Polygon} from "../geometries/polygon.ts";
 * @import {Line} from "./../geometries/line.ts";
 * @import {Ellipse} from "./../geometries/ellipse.ts";
 * @import {Bounds} from "./../physics/bounds.ts";
 * @import {default as Texture2d} from "./texture/texture2d.ts";
 */

/**
 * The drain site's own view, held while the transparent pass installs each
 * entry's. One for the whole engine — the pass is never re-entered, which
 * `_transparentFlushing` enforces.
 * @ignore
 * @internal
 */
const _savedView = new Matrix3d();

/**
 * The effect chain of a renderable that has none, shared rather than built
 * for each one drawn; frozen, as it is handed out to every caller.
 * @ignore
 * @internal
 */
const NO_EFFECTS = Object.freeze([]);

/**
 * a base renderer object
 * @category Rendering
 */
export default class Renderer {
	/**
	 * @param {ApplicationSettings} [options] - optional parameters for the renderer
	 */
	constructor(options) {
		/**
		 * The renderer renderTarget
		 * @type {CanvasRenderTarget}
		 */
		this.renderTarget = new CanvasRenderTarget(
			options.width,
			options.height,
			// with no canvas given, a global one is used: WeChat's adapter has
			// its on-screen canvas there. A given canvas wins, as a page's
			// `<canvas id="canvas">` is a global `canvas` too
			typeof options.canvas === "undefined" &&
				typeof globalThis.canvas !== "undefined"
				? Object.assign(options, { canvas: globalThis.canvas })
				: options,
		);

		/**
		 * The given constructor options
		 * @public
		 * @type {object}
		 */
		this.settings = options;

		/**
		 * how far {@link Renderer#prewarm} is, for the loader to report
		 * @type {WarmProgress}
		 * @ignore
		 * @internal
		 */
		this._warmProgress = new WarmProgress();

		/**
		 * the requested video size ratio
		 * @public
		 * @type {number}
		 */
		this.designRatio = this.settings.width / this.settings.height;

		/**
		 * the scaling ratio to be applied to the main canvas
		 * @type {Vector2d}
		 * @default <1,1>
		 */
		this.scaleRatio = new Vector2d(this.settings.scale, this.settings.scale);

		/**
		 * true if the current rendering context is valid
		 * @default true
		 * @type {boolean}
		 */
		this.isContextValid = true;

		/**
		 * The GPU device identifier string (set by GPU renderers — WebGL today,
		 * WebGPU once it lands; undefined for Canvas).
		 * @type {string|undefined}
		 */
		this.GPURenderer = undefined;

		/**
		 * an optional custom shader to use instead of the default one.
		 * Set by a renderable's preDraw when a shader is assigned.
		 * (GPU renderers only; ignored by Canvas renderer)
		 * @type {GLShader|ShaderEffect|undefined}
		 * @ignore
		 * @internal
		 */
		this.customShader = undefined;

		/**
		 * the `customShader` that shapes were last drawn under, none of which
		 * read it (see `_endEffectSpace`)
		 * @type {GLShader|ShaderEffect|undefined}
		 * @ignore
		 * @internal
		 */
		this._effectMissed = undefined;

		/**
		 * Where each renderable whose effect chain is under way is, for its
		 * passes to read (see `_setEffectSpace`); keyed by the renderable.
		 * @type {WeakMap<object, object>}
		 * @ignore
		 * @internal
		 */
		this._effectSpaces = new WeakMap();

		/**
		 * Where the renderable whose chain is being composited is, for the
		 * blits of that chain to hand its effects; `null` otherwise.
		 * @type {object|null}
		 * @ignore
		 * @internal
		 */
		this._chainSpace = null;

		/**
		 * How many of the target's pixels each pixel of a renderable whose
		 * chain is under way covers, across and down (see
		 * `_setEffectSpace`); keyed by the renderable.
		 * @type {WeakMap<object, number[]>}
		 * @ignore
		 * @internal
		 */
		this._effectScales = new WeakMap();

		/**
		 * How many of the target's pixels each pixel of the renderable whose
		 * chain is being composited covers, for the blits of that chain to
		 * measure its effects in; `null` otherwise.
		 * @type {number[]|null}
		 * @ignore
		 * @internal
		 */
		this._chainScale = null;

		/**
		 * Whether an effect pass's capture runs bottom-up (WebGL's
		 * framebuffers), which the space of a chain's passes accounts for.
		 * @type {boolean}
		 * @ignore
		 * @internal
		 */
		this._captureFlipsY = false;

		/**
		 * The render target pool for post-effect processing (ping-pong FBOs).
		 * Initialized by GPU renderers (WebGL, WebGPU). Null on Canvas renderer.
		 * @type {RenderTargetPool|null}
		 * @ignore
		 * @internal
		 */
		this._renderTargetPool = null;

		/**
		 * The Path2D instance used by the renderer to draw primitives
		 * @type {Path2D}
		 */
		this.path2D = new Path2D();
		this.path2D._getScale = () => {
			return this._getPixelScale();
		};

		/**
		 * The renderer backend identity — the built-in renderers report
		 * `"CANVAS"`, `"WebGL2"` and `"WebGPU"`. Use it for identity
		 * checks (code coupled to one backend's machinery); prefer the
		 * capability flags (`shaderLanguage`, `supportsDepthBuffer`,
		 * `supportsRetainedMesh`, `supportsShaderTileLayers`) when the
		 * requirement is a capability rather than a specific backend.
		 * (override this property with a specific value when implementing
		 * a custom renderer)
		 * @type {string}
		 */
		this.type = "Generic";

		/**
		 * The {@link Application} this renderer belongs to, set by
		 * `Application.init()` — engine code holding a renderer reference
		 * must use this rather than the global game instance.
		 * @type {Application|undefined}
		 */
		this.parentApplication = undefined;

		/**
		 * Whether this renderer backend can draw tile layers through a
		 * GPU shader path (see the `gpuTilemap` application setting).
		 * `false` here on the base/Canvas renderer; GPU backends flip it.
		 * A capability flag rather than a version/class check so future
		 * backends advertise support without consumers growing type checks.
		 * @type {boolean}
		 * @default false
		 */
		this.supportsShaderTileLayers = false;

		/**
		 * The largest texture this renderer can make, in pixels a side: no
		 * limit on Canvas. A tile layer drawn by the GPU keeps a texel per
		 * cell, so a layer with more columns or rows than this is drawn
		 * tile by tile.
		 * @type {number}
		 * @ignore
		 */
		this.maxTextureSize = Infinity;

		/**
		 * Whether this backend can render into a half-float color buffer.
		 * Renderability alone; {@link Renderer#supportsHDR} is the one to
		 * branch on.
		 * @type {boolean}
		 * @default false
		 * @ignore
		 * @internal
		 */
		this.supportsFloatTargets = false;

		/**
		 * Whether the effect chain is carrying color values above 1 instead
		 * of clamping at every write. This is what the `hdr` application
		 * setting asked for and what it actually GOT: a GPU backend sets it
		 * when the setting is on and the driver can honour it, and leaves it
		 * `false` when either is missing. `false` always on the base/Canvas
		 * renderer, which has no render targets.
		 *
		 * Branch on this rather than on `settings.hdr` when a grade depends
		 * on it, because a look tuned for headroom applied to a chain that
		 * clamps is not a lesser version of that look, it is a dark picture.
		 *
		 * **Headroom through the chain, not HDR output.** The frame is
		 * presented in SDR by default, so anything still above 1 clamps on
		 * the final blit; what this buys is that nothing clamped BEFORE
		 * then, which is what makes a bloom threshold and a tone curve
		 * meaningful. To remove that last clamp as well, see
		 * {@link Renderer#supportsHDROutput} and the `hdrOutput` setting.
		 * @type {boolean}
		 * @default false
		 */
		this.supportsHDR = false;

		/**
		 * Whether the frame is PRESENTED in the display's full dynamic range
		 * rather than clamped to SDR on the way to the screen.
		 *
		 * The difference from {@link Renderer#supportsHDR}: that one is
		 * headroom through the effect chain, which still ends in a clamp;
		 * this one removes that clamp. Granted, not supported, and expect it
		 * to differ per backend on the same machine — only the WebGPU
		 * backend can do it, because the WebGL2 equivalent is an unapproved
		 * specification change no browser implements.
		 * @type {boolean}
		 * @default false
		 */
		this.supportsHDROutput = false;

		/**
		 * Whether this renderer backend can keep mesh geometry resident on the
		 * GPU, letting a mesh supply a model matrix instead of vertices it has
		 * already positioned itself. `false` here on the base/Canvas renderer.
		 * @type {boolean}
		 * @default false
		 */
		this.supportsRetainedMesh = false;

		/**
		 * Whether this renderer backend can draw one geometry many times in a
		 * single call from per-instance data — what {@link InstancedMesh}
		 * needs. `false` here on the base/Canvas renderer, which falls back to
		 * drawing each instance individually.
		 * @type {boolean}
		 * @default false
		 */
		this.supportsInstancing = false;

		/**
		 * The source language this backend accepts for user-supplied shaders,
		 * or `null` when it has no programmable pipeline at all (the Canvas
		 * backend). `"glsl"` on the WebGL backend, `"wgsl"` on the WebGPU
		 * backend.
		 *
		 * Consumers that need a *specific* language — `ShaderEffect` and the
		 * loader's `{vertex, fragment}` shader assets both hand GLSL source
		 * straight to the driver — must compare against the language rather
		 * than test for a GPU backend, or they would accept a backend that
		 * cannot read what they are about to give it.
		 * @type {"glsl"|"wgsl"|null}
		 * @default null
		 */
		this.shaderLanguage = null;

		/**
		 * Whether this backend has a depth buffer, and with it the 3D
		 * projection and mesh paths a depth-sorted scene needs (`Camera3d`
		 * and any camera declaring `defaultSortOn = "depth"`). `false` here
		 * on the base/Canvas renderer.
		 * @type {boolean}
		 * @default false
		 */
		this.supportsDepthBuffer = false;

		/**
		 * The color each frame is cleared with, before anything is drawn.
		 * Its alpha is 0 when the application is created with `transparent: true`,
		 * so the page shows where nothing is drawn, and 1 otherwise.
		 *
		 * Not the `backgroundColor` of the application's settings, which is the
		 * CSS background of the element holding the canvas, nor the one of a
		 * {@link Container} such as `app.world`, which is painted over this one.
		 * @default black
		 * @type {Color}
		 */
		this.backgroundColor = new Color(
			0,
			0,
			0,
			this.settings.transparent ? 0.0 : 1.0,
		);

		/**
		 * The renderer state container (color, tint, transform, scissor, blend mode)
		 * with a zero-allocation save/restore stack.
		 * @type {RenderState}
		 */
		this.renderState = new RenderState();

		/**
		 * the canvases gradients are painted on, to be drawn as images
		 * @type {GradientBakes}
		 * @ignore
		 * @internal
		 */
		this._gradientBakes = new GradientBakes(this, 0);

		// expose renderState properties directly (same references)
		this.currentColor = this.renderState.currentColor;
		this.currentTint = this.renderState.currentTint;
		this.currentScissor = this.renderState.currentScissor;

		/**
		 * The thickness of lines for shape drawing operations like
		 * {@link Renderer#strokeRect}, {@link Renderer#strokeEllipse}
		 * and {@link Renderer#strokeLine}. Subclasses override the
		 * storage — `CanvasRenderer` proxies it to the underlying 2D
		 * context via a getter/setter, while `WebGLRenderer` treats it
		 * as a regular field consumed by its shape-stroke routines. On
		 * every renderer it is part of the state {@link Renderer#save}
		 * and {@link Renderer#restore} keep.
		 * @type {number}
		 * @default 1
		 */
		this.lineWidth = 1;

		/**
		 * @ignore
		 * @internal
		 */
		this.maskLevel = 0;

		// the projectionMatrix (set through setProjection)
		this.projectionMatrix = new Matrix3d();

		/**
		 * The transform the world's direct children are drawn under, which
		 * is the frame `Light3d` positions and directions are authored in.
		 * Recorded by {@link Renderer#_setLightSpace}; see
		 * {@link Renderer#_lightSpaceInverse}.
		 * @ignore
		 * @internal
		 */
		this._lightSpace = new Matrix3d();
		/**
		 * whether `_lightSpace` describes the walk being drawn
		 * @ignore
		 * @internal
		 */
		this._lightSpaceValid = false;
		/**
		 * scratch returned by {@link Renderer#_lightSpaceInverse}
		 * @ignore
		 * @internal
		 */
		this._lightSpaceScratch = new Matrix3d();

		/**
		 * what each nested {@link Renderer#_pixelSnapBegin} changed, to put
		 * it back
		 * @ignore
		 */
		this._pixelSnapStack = [];
		this._pixelSnapDepth = 0;

		/**
		 * The distance fog installed by the camera currently drawing, or
		 * `null` for none. Written once per camera by `Camera2d.draw`; read
		 * per draw by the mesh batchers. Null for every camera that is not a
		 * `Camera3d` with fog enabled, which is the default.
		 * @ignore
		 * @internal
		 */
		this._fog3d = null;
		// the sky installed by the camera drawing (Camera3d#setSky), or null
		this._sky3d = null;

		/**
		 * true while a tile layer draws its tiles one by one, between
		 * `beginTileLayer` and `endTileLayer`
		 * @type {boolean}
		 * @ignore
		 * @internal
		 */
		this.drawingTiles = false;

		/**
		 * The normal-map texture associated with the next `drawImage` call,
		 * if any. Set by `Sprite.draw` (and any other normal-map-aware
		 * renderable) just before calling `drawImage`, then cleared back
		 * to `null` after. The WebGL renderer reads this state and routes
		 * lit quads through the shader's lighting path; the Canvas
		 * renderer ignores it entirely.
		 * @type {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas|ImageBitmap|null}
		 */
		this.currentNormalMap = null;

		/**
		 * Specular exponent for the sprite currently being drawn, paired with
		 * `currentNormalMap` and cleared with it. `0` is "matte", which is
		 * every sprite that does not opt in.
		 * @type {number}
		 * @ignore
		 * @internal
		 */
		this.currentShininess = 0;

		/**
		 * Number of active `Light2d` instances for the camera drawing, set by
		 * `setLightUniforms`. The GPU renderers' `drawImage` reads it to
		 * choose between the unlit batcher (default) and the lit one (only
		 * when lights AND a normal map are both in play); the Canvas renderer,
		 * to say when a normal-mapped sprite is drawn unlit.
		 * @type {number}
		 */
		this.activeLightCount = 0;
	}

	/**
	 * @type {string}
	 */
	get currentBlendMode() {
		return this.renderState.currentBlendMode;
	}

	set currentBlendMode(value) {
		this.renderState.currentBlendMode = value;
	}

	/**
	 * Current per-renderable depth value. The GPU batchers (WebGL and
	 * WebGPU) push it into the vertex stream as the `z`
	 * component of each vertex — a no-op under the default orthographic
	 * projection, used by perspective (Camera3d) to
	 * scale and parallax sprites by distance. Mirrors `renderable.depth`,
	 * set automatically by `Renderable.preDraw` via {@link Renderer#setDepth}.
	 * @type {number}
	 * @default 0
	 */
	get currentDepth() {
		return this.renderState.currentDepth;
	}

	set currentDepth(value) {
		this.renderState.currentDepth = value;
	}

	/**
	 * return the height of the canvas which this renderer draws to
	 * @returns {number} height of the system Canvas
	 */
	get height() {
		return this.getCanvas().height;
	}

	set height(value) {
		this.resize(this.width, value);
	}

	/**
	 * return the width of the canvas which this renderer draws to
	 * @returns {number} width of the system Canvas
	 */
	get width() {
		return this.getCanvas().width;
	}

	set width(value) {
		this.resize(value, this.height);
	}

	/**
	 * Acquire whatever the backend cannot acquire synchronously — awaited by
	 * {@link Application#init} right after the renderer is constructed, and
	 * the reason `Application#init` is asynchronous at all. The Canvas and
	 * WebGL backends have their context by the end of the constructor and
	 * resolve immediately (this default); the WebGPU backend performs its
	 * adapter/device negotiation here.
	 * @returns {Promise<void>} resolves once the renderer is ready to draw
	 */
	init() {
		return Promise.resolve();
	}

	/**
	 * prepare the framebuffer for drawing a new frame
	 */
	clear() {}

	/**
	 * render the main framebuffer on screen
	 */
	flush() {}

	/**
	 * Compile the backend's built-in shader programs up front, so the first
	 * frame that draws them does not stall while the driver builds them.
	 *
	 * A GPU backend does not finish a shader when you hand it the source. It
	 * finishes it the first time something is actually drawn with it, which
	 * puts the whole cost on the frame a scene first appears — the moment a
	 * level or stage comes up and its geometry arrives a beat late. Calling
	 * this while a loading screen is still on screen moves that cost to where
	 * nobody is waiting on a frame.
	 *
	 * Resolves immediately on a backend with nothing to compile (Canvas).
	 * On both GPU backends a resolved promise means that the engine's own
	 * shaders and the preloaded effects are built, in the states a scene
	 * commonly draws them in. WebGPU compiles their pipelines off the main
	 * thread. WebGL links its programs, several at once where the browser has
	 * `KHR_parallel_shader_compile`, one after the other (each blocking for
	 * that long) where it does not. It then draws once with each into a small
	 * target off the screen, which is what makes a driver finish it; that part
	 * stops after 2 seconds, on a device too slow for all of them.
	 *
	 * **You normally do not call this.** `loader.preload()` calls it for you,
	 * once the assets are in and before `LOADER_COMPLETE` fires — so it runs
	 * while the loading screen is still up — whenever the application's
	 * `prewarm` setting is on, which it is by default. Every `preload()` warms,
	 * not just the first, so a per-level preload warms whatever that level
	 * brought with it.
	 *
	 * Two consequences worth knowing:
	 *
	 * - **A game that never calls `loader.preload()` never gets this part.**
	 *   Call it yourself if you load assets some other way and still want it.
	 * - It is deliberately NOT called from `Application.init()`. That runs
	 *   before anything is on screen, so warming there would only lengthen a
	 *   blank page instead of hiding behind a progress bar.
	 *
	 * This is the part that needs no renderable, and all that most scenes
	 * draw with. The rest depends on the renderable drawing: an effect made
	 * in code, an unusual blend mode, an effect chain. So, behind the same
	 * `prewarm` setting, the renderer also warms a renderable when it gains
	 * a post effect ({@link Renderable#addPostEffect}) and when it is added
	 * to the world ({@link Container#addChild}): its effect pipelines, its
	 * own draw, the render targets its effect chain composites through, and
	 * the advanced blend machinery if its blend mode needs it. That work is
	 * started after the caller's code has run and finishes off the frame, so
	 * it pays off when a renderable is set up at least a frame before it is
	 * first drawn: build pools and attach their effects when a stage starts,
	 * not when the object is first shown.
	 * @returns {Promise<void>} settles when the built-in programs are ready
	 * @example
	 * // the usual case: nothing to write. `preload()` warms on the way through
	 * await loader.preload(resources);
	 * @example
	 * // only needed if you do not use the preloader, or want a second warm-up
	 * // at a point of your own choosing
	 * await app.renderer.prewarm();
	 * state.change(state.PLAY);
	 */
	prewarm() {
		return Promise.resolve();
	}

	/**
	 * Mark the start of a screen-space (`floating`) draw, during which the
	 * camera's screen projection is installed and world-space geometry cannot
	 * be replayed. Balanced by {@link Renderer#endScreenSpace}.
	 * @ignore
	 * @internal
	 */
	beginScreenSpace() {
		/** @ignore @internal */
		this._screenSpaceDepth = (this._screenSpaceDepth ?? 0) + 1;
	}

	/**
	 * Close the frame, once everything in it is drawn and flushed. Called by
	 * the application; a renderer with something to do then overrides it.
	 * @ignore
	 */
	endFrame() {}

	/**
	 * Put per-frame renderer state back to a known-good baseline.
	 *
	 *
	 * `Container.draw` opens the bracket around a floating child without a
	 * `finally`, so a child that throws never closes it — and while it stays
	 * open every drain of the transparent queue is skipped, which would
	 * silently disable the pass for the rest of the session and grow the queue
	 * a frame at a time. Called once per frame, where the count is always zero
	 * in normal operation.
	 * @ignore
	 * @internal
	 */
	resetFrameState() {
		this._screenSpaceDepth = 0;
		this._lightSpaceValid = false;
		// Purge anything a previous frame left queued. Only `reset()` did this,
		// and that runs on a stage change, not per frame — so a frame abandoned
		// between `beginPostEffect` and `endPostEffect` left entries keyed to a
		// render target whose key the pool then hands to a LATER pass, which
		// would replay a dead frame's geometry into its own buffer. Empty in
		// normal operation: every queue is drained by the frame that filled it.
		for (const queue of this._transparentQueues ?? []) {
			if (queue === undefined || queue.count === 0) {
				continue;
			}
			for (let i = 0; i < queue.count; i++) {
				queue.pool[i].mesh = null;
				queue.pool[i].instanced = null;
				queue.pool[i].shader = null;
			}
			queue.count = 0;
		}
	}

	/**
	 * Record the current transform as the frame 3D lights live in. Called by
	 * the world container ({@link Container#draw} on a `root` container) once
	 * it has applied its own placement, so the transform is exactly the one
	 * its direct children draw under. `false` (an orthographic projection,
	 * which never lights a mesh) forgets it instead.
	 * @param {boolean} enabled - whether this walk can light a mesh at all
	 * @ignore
	 * @internal
	 */
	_setLightSpace(enabled) {
		if (enabled === true && this.currentTransform !== undefined) {
			this._lightSpace.copy(this.currentTransform);
			this._lightSpaceValid = true;
		} else {
			this._lightSpaceValid = false;
		}
	}

	/**
	 * The matrix taking the lights' frame (see {@link Renderer#_setLightSpace})
	 * to the frame of the mesh being drawn now, or `null` when they are the
	 * same frame or no world walk recorded one.
	 *
	 * The lit mesh shaders shade in the frame of the mesh's PARENT: they take
	 * `uModelMatrix` as the world, and `Container#draw` folds every ancestor
	 * into the view. That is the world itself for a mesh added straight to it,
	 * and `null` here, which leaves its lighting exactly as authored. One
	 * container down it is not, and lights uploaded as authored lit the mesh
	 * as though its container had not moved or turned. Both frames draw
	 * through the current transform, `C · p = W · q`, so `p = C⁻¹ · W · q`.
	 * @returns {Matrix3d|null} a scratch matrix, valid until the next call
	 * @ignore
	 * @internal
	 */
	_lightSpaceInverse() {
		if (this._lightSpaceValid !== true) {
			return null;
		}
		const c = this.currentTransform.val;
		const w = this._lightSpace.val;
		for (let i = 0; i < 16; i++) {
			if (c[i] !== w[i]) {
				return this._lightSpaceScratch
					.copy(this.currentTransform)
					.invert()
					.multiply(this._lightSpace);
			}
		}
		return null;
	}

	/**
	 * Mark the end of a screen-space draw.
	 * @ignore
	 * @internal
	 */
	endScreenSpace() {
		const depth = (this._screenSpaceDepth ?? 0) - 1;
		this._screenSpaceDepth = depth > 0 ? depth : 0;
	}

	/**
	 * Hold one draw back for the transparent pass.
	 *
	 * The mesh tier renders in two phases. The **opaque pass** writes depth and
	 * runs in whatever order the container sorted; the **transparent pass**
	 * replays this queue afterwards, back-to-front, with blending on and depth
	 * writes off. Depth *testing* stays on throughout, so a transparent object
	 * is still correctly hidden behind opaque geometry in front of it.
	 *
	 * Both halves are necessary. Blending needs back-to-front order to
	 * composite correctly, and a draw that writes no depth has nothing to
	 * defend itself with — any opaque mesh drawn afterwards simply paints over
	 * it. A ground plane does exactly that whenever it sorts after the props
	 * standing on it, which is the common case, because a large plane's single
	 * sort key says nothing about where it sits relative to what stands on it.
	 * @param {object} mesh - the renderable to replay
	 * @param {Matrix3d} modelMatrix - where it sits (COPIED, not retained: the
	 * decal clients share one quad whose matrix the next caster overwrites long
	 * before this entry is drawn)
	 * @param {number} tint - packed ARGB tint for the draw
	 * @param {string} [blend] - blend mode for this entry alone
	 * @param {object} [instanced] - the `InstancedMesh` whose instance buffer
	 * supplies one draw per instance, for the instanced tier; the values its
	 * shadows are built from (`_shadowParams`) are COPIED with the matrix
	 * @ignore
	 * @internal
	 */
	queueTransparent(mesh, modelMatrix, tint, blend, instanced) {
		const queue = this.transparentQueue();
		const pool = queue.pool;
		const at = queue.count;
		// Slots are reused frame to frame, so a steady scene allocates nothing
		// after its first.
		let entry = pool[at];
		if (entry === undefined) {
			entry = {
				mesh: null,
				matrix: new Matrix3d(),
				view: new Matrix3d(),
				tint: 0,
				blend: "normal",
				key: 0,
				instanced: null,
				shadowParams: null,
				shader: null,
				uniforms: new Map(),
			};
			pool[at] = entry;
		}
		entry.mesh = mesh;
		entry.matrix.copy(modelMatrix);
		// The view the entry was queued UNDER, captured because the replay
		// happens somewhere else entirely. Both backends read the view live off
		// `currentTransform` at draw time, and `Container.draw` translates by
		// its own position before walking its children — so a mesh queued
		// inside a positioned container and replayed after that bracket closed
		// would draw at the container's offset from where it belongs. Visible
		// as a jump the instant a mesh starts fading.
		entry.view.copy(this.currentTransform);
		entry.tint = tint;
		entry.blend = blend ?? "normal";
		entry.instanced = instanced ?? null;
		// the values an instanced set's blobs are built from, copied for the
		// same reason the matrix is: the set writes them again when it next
		// draws, which may be before this entry is
		const params = instanced?._shadowParams;
		if (params !== undefined) {
			entry.shadowParams ??= new Float32Array(16);
			entry.shadowParams.set(params);
		}
		// The custom shader hosted on this draw, for the same reason the blend
		// mode is held here: both backends read it LIVE off the renderer, and
		// by the time the replay runs the renderable's `postDraw` has restored
		// it to whatever was current before. A mesh with a custom shader was
		// silently losing it the moment it faded — drawn with the built-in
		// shading instead, at full opacity too under `transparent: true`.
		entry.shader = this.customShader ?? null;
		// and the values it holds: shared with other meshes, or animated, an
		// effect has others by the replay
		entry.shader?._captureUniforms?.(entry.uniforms);
		// Squared distance from the camera, taken once here rather than per
		// comparison. Radial rather than view-space z for the same reason the
		// fog distance is: no sign-convention trap, and stable as the camera
		// turns.
		//
		// Measured by pushing the position THROUGH the view, not by extracting
		// the eye from it. The eye is recoverable as -Rᵀ·t only when the upper
		// 3×3 is orthonormal, and the accumulated transform here is not just
		// the camera's: `Container.draw` folds every ancestor into it, so one
		// scaled container makes that extraction wrong and silently mis-orders
		// the pass. The length of the view-space position needs no such
		// assumption, and agrees exactly with the old form whenever the view
		// really is rigid — a rotation preserves length.
		// Measured at the GEOMETRY's centre, not at the model matrix's
		// translation. The translation is the mesh's ORIGIN, and a mesh whose
		// vertices run away from its origin sits nowhere near it — a ground
		// plane authored from one corner, or a river plane parented to the
		// boat it trails behind. Keyed on the origin, two meshes occupying the
		// identical world volume sort differently depending on where their
		// author put it, and a long plane whose origin sits at the near end
		// keys as the nearest thing in the scene and is replayed over
		// everything inside its own span.
		//
		// `_updateLocalCenter` caches per geometry edit, and resolves to the
		// origin for an origin-centred mesh, which is most of them.
		const v = this.currentTransform.val;
		const m = modelMatrix.val;
		let cx = 0;
		let cy = 0;
		let cz = 0;
		if (typeof mesh?._updateLocalCenter === "function") {
			mesh._updateLocalCenter();
			cx = mesh._lcx;
			cy = mesh._lcy;
			cz = mesh._lcz;
		}
		// that centre through the model matrix, giving its world position
		const mx = m[0] * cx + m[4] * cy + m[8] * cz + m[12];
		const my = m[1] * cx + m[5] * cy + m[9] * cz + m[13];
		const mz = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
		const dx = v[0] * mx + v[4] * my + v[8] * mz + v[12];
		const dy = v[1] * mx + v[5] * my + v[9] * mz + v[13];
		const dz = v[2] * mx + v[6] * my + v[10] * mz + v[14];
		entry.key = dx * dx + dy * dy + dz * dz;
		queue.count = at + 1;
	}

	/**
	 * The render target a queued entry belongs to, as a stable small integer
	 * (`-1` for the screen).
	 *
	 * Both GPU backends run their post-effect passes through the shared
	 * {@link RenderTargetPool}, whose `activeBase` names the innermost active
	 * pass — so this is one number that means the same thing on both, and on
	 * the Canvas renderer (which has no pool, and never queues) it is
	 * constant.
	 * @returns {number} the current target's key
	 * @ignore
	 * @internal
	 */
	transparentTarget() {
		return this._renderTargetPool?.activeBase ?? -1;
	}

	/**
	 * The transparent queue belonging to one render target, created on first
	 * use.
	 *
	 * There is one queue **per target**, not one per renderer, and that is the
	 * whole point: a queue can only ever be replayed into the target its
	 * entries were recorded for. A post effect binds its own target part-way
	 * through a scene, and a drain that fires inside that bracket used to
	 * replay the *world's* queued geometry into the effect's offscreen buffer
	 * — baking the scene's transparent objects into one renderable's texture.
	 * Keyed this way the two never meet: the effect's drain sees only what was
	 * queued inside the effect, and the world's queue waits for the camera.
	 * @param {number} [key] - the target, defaulting to the current one
	 * @returns {{pool: object[], count: number}} that target's queue
	 * @ignore
	 * @internal
	 */
	transparentQueue(key = this.transparentTarget()) {
		/** @ignore @internal */
		const queues = (this._transparentQueues ??= []);
		// `-1` is the screen, so shift into a dense array rather than a Map:
		// the key is a small integer and this runs per queued draw
		const at = key + 1;
		let queue = queues[at];
		if (queue === undefined) {
			queue = { pool: [], count: 0 };
			queues[at] = queue;
		}
		return queue;
	}

	/**
	 * The pooled entries of the current target's queue.
	 * @type {object[]}
	 * @ignore
	 * @internal
	 */
	get _transparentPool() {
		return this.transparentQueue().pool;
	}

	/**
	 * How many entries the current target has queued.
	 * @type {number}
	 * @ignore
	 * @internal
	 */
	get _transparentCount() {
		return this.transparentQueue().count;
	}

	/**
	 * Queue one ground-shadow decal.
	 *
	 * A blob shadow is a decal, and decals are the transparent pass's first
	 * client rather than a feature of their own.
	 * @param {object} quad - the shared shadow quad
	 * @param {Matrix3d} modelMatrix - where the blob sits
	 * @param {number} tint - packed ARGB tint for the draw
	 * @param {object} [instanced] - the instanced tier's source mesh
	 * @deprecated since 20.4.0, use {@link Renderer#queueTransparent}
	 * @ignore
	 * @internal
	 */
	queueGroundShadow(quad, modelMatrix, tint, instanced) {
		this.queueTransparent(quad, modelMatrix, tint, "normal", instanced);
	}

	/**
	 * Run the transparent pass: draw everything the CURRENT render target has
	 * queued since its last drain, back-to-front, then empty that queue.
	 *
	 * Called at the three points where the world draw is genuinely finished —
	 * `Container.draw` just before a floating child, `Camera2d.draw` once the
	 * container is down, and `Application.draw` at end of frame. Deliberately
	 * NOT on a batcher transition: anything non-mesh sorting mid-scene raises
	 * one, and every mesh still to come would then paint over what was just
	 * replayed.
	 *
	 * Only the current target's queue is touched — see
	 * {@link Renderer#transparentQueue}. A post effect binds an offscreen
	 * target part-way through a scene, and a drain fired in there must not
	 * reach the world's queued geometry; each pass drains its own on the way
	 * out.
	 *
	 * Inert on a backend that never queues — the Canvas renderer has no depth
	 * buffer, and composites through the 2D context instead.
	 */
	flushTransparent() {
		if (
			this._transparentFlushing === true ||
			// A queued entry is WORLD-space geometry, and replaying it needs the
			// world projection. `Container.draw` installs the camera's screen
			// projection around a `floating` child, so a drain triggered from
			// inside that window feeds every entry screen-space clip coordinates
			// and lands it off-screen — one HUD silently deleted every ground
			// shadow in the scene. Skipping is safe rather than lossy: the
			// queue survives, and `Container.draw` drains it just BEFORE
			// opening the window, which is also where these belong — over the
			// world, under the overlay.
			(this._screenSpaceDepth ?? 0) > 0
		) {
			return;
		}
		this.flushTransparentPass();
	}

	/**
	 * Replay one target's queue, without the screen-projection guard above.
	 *
	 * Called directly when a render pass is ending: the pass owns both its
	 * target and the projection its entries were recorded under, so replaying
	 * them right there is correct whether that projection is the world's or a
	 * floating child's screen space. Left queued they would be stranded — the
	 * target is about to be unbound and its key reused by a later pass, which
	 * would then replay them somewhere they never belonged.
	 * @ignore
	 * @internal
	 */
	flushTransparentPass() {
		const queue = this.transparentQueue();
		const count = queue.count;
		if (count === 0 || this._transparentFlushing === true) {
			return;
		}
		const pool = queue.pool;
		// Back-to-front, because blending is order-dependent. Sorted over the
		// LIVE range only — pooled slots past `count` hold stale entries that
		// must not be dragged into it. Binary insertion: stable, allocation
		// free, and near-linear on the nearly-sorted input a depth-sorted
		// container already produces. If a scene ever proves that wrong, sort
		// an index scratch with typed keys rather than reaching for
		// `Array.prototype.sort` over the pool.
		for (let i = 1; i < count; i++) {
			const entry = pool[i];
			const key = entry.key;
			let lo = 0;
			let hi = i;
			while (lo < hi) {
				const mid = (lo + hi) >> 1;
				// descending: farthest first
				if (pool[mid].key < key) {
					hi = mid;
				} else {
					lo = mid + 1;
				}
			}
			for (let j = i; j > lo; j--) {
				pool[j] = pool[j - 1];
			}
			pool[lo] = entry;
		}
		// emptied BEFORE the replay, not after: a queue still holding entries
		// when the draws below run would recurse if anything on that path
		// drained again. `_transparentFlushing` guards the same door from the
		// other side, and covers the re-entry into `drawMesh`.
		queue.count = 0;
		// every opaque draw lands before the pass blends over it, held mesh
		// draws included (automatic instancing, #1890)
		this.currentBatcher?.flush();
		/** @ignore @internal */
		this._transparentFlushing = true;
		try {
			// The colour the entry was queued WITH has to be put back, because
			// both backends rebuild the draw tint from `currentTint` +
			// `getGlobalAlpha()` — long since restored to the scene's values by
			// the time this replay runs.
			const tint = this.currentTint;
			const savedR = tint.r;
			const savedG = tint.g;
			const savedB = tint.b;
			// the colour's OWN alpha, which `setColor(r, g, b)` resets to 1
			const savedTintAlpha = tint.alpha;
			const savedAlpha = this.getGlobalAlpha();
			const savedShader = this.customShader;
			// `currentTransform` is one object for the frame — `save()`/
			// `restore()` push copies onto a stack rather than swapping it —
			// so each entry's view can be installed in place and the drain
			// site's own transform put back at the end.
			_savedView.copy(this.currentTransform);
			try {
				for (let i = 0; i < count; i++) {
					const entry = pool[i];
					const packed = entry.tint;
					tint.setColor(
						(packed >>> 16) & 0xff,
						(packed >>> 8) & 0xff,
						packed & 0xff,
					);
					this.setGlobalAlpha(((packed >>> 24) & 0xff) / 255);
					// read by the batchers instead of a per-mesh flag: the same
					// mesh can be queued twice under different modes, and the
					// entry is the only thing that knows which is which
					/** @ignore @internal */
					this._replayBlend = entry.blend;
					this.customShader = entry.shader ?? undefined;
					this.currentTransform.copy(entry.view);
					if (entry.instanced !== null) {
						this.drawInstancedShadow(
							entry.instanced,
							entry.matrix,
							entry.mesh,
							entry.shadowParams,
						);
					} else if (entry.shader?._drawWithUniforms !== undefined) {
						entry.shader._drawWithUniforms(entry.uniforms, () => {
							this.drawMesh(entry.mesh, entry.matrix);
						});
					} else {
						this.drawMesh(entry.mesh, entry.matrix);
					}
					// drop the references, so a destroyed mesh is not held alive by
					// a pooled slot until that slot is next reused
					entry.mesh = null;
					entry.instanced = null;
					entry.shader = null;
					entry.uniforms.clear();
				}
			} finally {
				this._replayBlend = null;
				this.customShader = savedShader;
				this.currentTransform.copy(_savedView);
				tint.setColor(savedR, savedG, savedB, savedTintAlpha);
				this.setGlobalAlpha(savedAlpha);
			}
		} finally {
			this._transparentFlushing = false;
		}
	}

	/**
	 * Run the transparent pass.
	 * @deprecated since 20.4.0, use {@link Renderer#flushTransparent}
	 */
	flushGroundShadows() {
		this.flushTransparent();
	}

	/**
	 * Drop any queued entry belonging to this mesh, so a destroyed renderable
	 * is never replayed — which would re-upload geometry for something the
	 * caller has finished with.
	 * @param {object} mesh - the renderable being torn down
	 * @ignore
	 * @internal
	 */
	removeQueuedTransparent(mesh) {
		// every target, not just the current one: a mesh destroyed during a
		// post-effect pass can still be queued in the world's queue outside it
		for (const queue of this._transparentQueues ?? []) {
			if (queue !== undefined && queue.count > 0) {
				this._removeQueuedFrom(queue, mesh);
			}
		}
	}

	/**
	 * Drop one mesh's entries from a single target's queue.
	 * @param {{pool: object[], count: number}} queue - the queue to compact
	 * @param {object} mesh - the renderable being torn down
	 * @ignore
	 * @internal
	 */
	_removeQueuedFrom(queue, mesh) {
		const count = queue.count;
		const pool = queue.pool;
		let write = 0;
		for (let read = 0; read < count; read++) {
			const entry = pool[read];
			if (entry.mesh === mesh || entry.instanced === mesh) {
				entry.mesh = null;
				entry.instanced = null;
				entry.shader = null;
				entry.uniforms.clear();
				continue;
			}
			if (write !== read) {
				// order-preserving compaction: swap so no live entry is lost
				// and the emptied slot stays in the pool for reuse
				pool[read] = pool[write];
				pool[write] = entry;
			}
			write++;
		}
		queue.count = write;
	}

	/**
	 * Draw a textured triangle mesh.
	 * The mesh object must provide: `vertices` (Float32Array, x/y/z triplets),
	 * `uvs` (Float32Array, u/v pairs), `indices` (Uint16Array, triangle indices),
	 * `texture` (TextureAtlas), `vertexCount` (number), and optionally
	 * `cullBackFaces` (boolean, default true).
	 *
	 * On the GPU backends (WebGL and WebGPU — hardware depth testing),
	 * passing a `modelMatrix` selects the **retained** path: the mesh's
	 * model-space geometry stays resident on the GPU and the matrix
	 * places it, so redrawing never re-uploads vertices (see
	 * {@link Renderer#supportsRetainedMesh}). Without a matrix the
	 * vertices are taken as already CPU-projected (the 2D-camera path —
	 * the only path the Canvas renderer supports, using painter's
	 * algorithm). `Mesh.draw` selects the right form automatically.
	 * @param {Mesh} mesh - a Mesh renderable or compatible object
	 * @param {Matrix3d} [modelMatrix] - the mesh's placement, for the retained path (GPU backends)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	drawMesh(mesh, modelMatrix) {}

	/**
	 * Reset context state
	 */
	reset() {
		// Drop any ground shadows still queued (#1515) BEFORE anything below
		// can trip a drain. A reset re-inits every batcher and then switches
		// batcher, which is itself a drain point — replaying entries from the
		// frame we are abandoning would paint them after `clear()`, and on the
		// context-lost branch would draw geometry belonging to the dead
		// context. The frame is being thrown away; its shadows go with it.
		// null the references as well as the count: a discarded queue would
		// otherwise keep every queued renderable reachable until its pooled
		// slot happened to be reused
		for (const queue of this._transparentQueues ?? []) {
			if (queue === undefined) {
				continue;
			}
			for (let i = 0; i < queue.count; i++) {
				const entry = queue.pool[i];
				entry.mesh = null;
				entry.instanced = null;
				entry.shader = null;
				entry.uniforms.clear();
			}
			queue.count = 0;
		}
		// belt and braces with `resetFrameState`, which is what actually
		// bounds an unbalanced bracket — `reset()` runs on a stage change and
		// on context restore, NOT once per frame
		this._screenSpaceDepth = 0;
		this._lightSpaceValid = false;
		this.renderState.reset(this.width, this.height);
		this.resetTransform();
		this.setBlendMode(this.settings.blendMode);
		this.setColor("#000000");
		this.clearTint();
		this.cache.clear();
		this.clearMask();
	}

	/**
	 * Release any renderer-owned resources. Default is a no-op;
	 * subclasses override to tear down batchers, FBO pools, GL
	 * programs, etc. Called by {@link Application#destroy}.
	 */
	destroy() {}

	/**
	 * Release everything this renderer derived from an image that is going
	 * away: its texture cache entries and its tinted copies, and on a GPU
	 * renderer (which overrides this) the texture uploaded from it. Called by
	 * the loader when an image asset is unloaded; an image never drawn costs
	 * nothing. Should the image be drawn again afterwards, it is simply
	 * uploaded again.
	 * @param {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas|ImageBitmap|object} image - the image source
	 * @ignore
	 * @internal
	 */
	releaseImage(image) {
		this.cache?.delete(image);
		this.cache?.tinted?.delete(image);
	}

	/**
	 * return a reference to the current render target corresponding canvas which this renderer draws to
	 * @returns {HTMLCanvasElement}
	 */
	getCanvas() {
		return this.renderTarget.canvas;
	}

	/**
	 * Create and return a new Canvas element, sized as requested.
	 *
	 * The instance form of {@link Renderer.createCanvas}. `app.renderer` is
	 * the renderer entry point, and a static is not reachable through an
	 * instance — so this is what user code actually calls.
	 * @param {number} width - width in pixels
	 * @param {number} height - height in pixels
	 * @param {boolean} [returnOffscreenCanvas=false] - return an OffscreenCanvas where supported
	 * @returns {HTMLCanvasElement|OffscreenCanvas} the new canvas
	 */
	createCanvas(width, height, returnOffscreenCanvas = false) {
		return createCanvas(width, height, returnOffscreenCanvas);
	}

	/**
	 * Create and return a new canvas: the allocator to use in place of
	 * `document.createElement("canvas")`, which throws where there is no
	 * document (a Web Worker).
	 *
	 * On a page it is an `HTMLCanvasElement`, unless `returnOffscreenCanvas`
	 * is true and the platform has `OffscreenCanvas`. Without a document it
	 * is an `OffscreenCanvas` whatever was asked for. Either one can be drawn
	 * on with a 2D context and given to a {@link Sprite}, a {@link Mesh} or a
	 * {@link TextureAtlas} as an image.
	 *
	 * In TypeScript the result is the union of the two: code that runs on a
	 * page only, and needs the element's own members, narrows it with
	 * `as HTMLCanvasElement`.
	 * @param {number} width - canvas width in pixels
	 * @param {number} height - canvas height in pixels
	 * @param {boolean} [returnOffscreenCanvas=false] - return an
	 *   `OffscreenCanvas` if the platform supports it
	 * @returns {HTMLCanvasElement|OffscreenCanvas} a new canvas of the given size
	 * @throws {Error} when `width` or `height` is 0
	 * @example
	 * const canvas = Renderer.createCanvas(64, 64);
	 * const context = canvas.getContext("2d");
	 * context.fillStyle = "#39d0ff";
	 * context.fillRect(0, 0, 64, 64);
	 * const tile = new Sprite(0, 0, { image: canvas });
	 */
	static createCanvas(width, height, returnOffscreenCanvas = false) {
		return createCanvas(width, height, returnOffscreenCanvas);
	}

	/**
	 * Shared 1×1 fully-white canvas used as a no-op texture fallback.
	 * Renderers and renderables that need a "blank" texture binding
	 * (e.g. to satisfy a shader's sampler input when there's no real
	 * image — Kd-only `Mesh` materials, solid-color quad fills, etc.)
	 * should use this rather than allocating their own.
	 *
	 * Lazily created on first call; shared across every caller; uses
	 * `OffscreenCanvas` where supported (worker-safe). Static so it's
	 * accessible without a renderer instance (e.g. from a `Mesh`
	 * constructor that runs before the active renderer is set).
	 * @returns {HTMLCanvasElement|OffscreenCanvas} the shared 1×1 white canvas
	 */
	static getWhitePixel() {
		if (Renderer._whitePixel === null) {
			const c = Renderer.createCanvas(1, 1, true);
			const ctx = c.getContext("2d");
			if (ctx === null) {
				throw new Error(
					"Renderer.getWhitePixel: 2D context unavailable on the allocated canvas",
				);
			}
			ctx.fillStyle = "#ffffff";
			ctx.fillRect(0, 0, 1, 1);
			Renderer._whitePixel = c;
		}
		return Renderer._whitePixel;
	}

	/**
	 * return a reference to the current render target corresponding Context
	 * @returns {CanvasRenderingContext2D|WebGLRenderingContext|GPUCanvasContext}
	 */
	getContext() {
		return this.renderTarget.context;
	}

	/**
	 * return the list of supported compressed texture formats.
	 * The base implementation returns null for all formats (no GPU
	 * compressed texture support). GPU renderers (WebGL today, WebGPU
	 * once it lands) override this with the backend-specific extension /
	 * feature query.
	 * @returns {Object} an object with one key per extension family, each value is the backend's compressed-texture handle or null
	 */
	getSupportedCompressedTextureFormats() {
		return {
			astc: null,
			bptc: null,
			s3tc: null,
			s3tc_srgb: null,
			pvrtc: null,
			etc1: null,
			etc2: null,
		};
	}

	/**
	 * return true if the given compressed texture format is supported
	 * @param {number} format - a WebGL compressed texture format constant
	 * @returns {boolean}
	 */
	hasSupportedCompressedFormats(format) {
		const supportedFormats = this.getSupportedCompressedTextureFormats();
		for (const supportedFormat in supportedFormats) {
			const entry = supportedFormats[supportedFormat];
			if (entry === null || typeof entry === "undefined") {
				continue;
			}
			for (const extension in entry) {
				if (format === entry[extension]) {
					return true;
				}
			}
		}
		return false;
	}

	/**
	 * Whether ONE post effect on this renderable can be applied by swapping the
	 * shader the draw uses, rather than capturing the renderable offscreen and
	 * post-processing what it drew.
	 *
	 * The swap is the cheap path and costs no render target, but it is only
	 * equivalent when everything the renderable draws is a textured quad: the
	 * effect's own program stands in for the quad shader and samples the same
	 * texture. A renderable that draws with primitives goes through a batcher
	 * that never reads `customShader`, so its effect would silently do nothing.
	 * Such a renderable has `postEffectNeedsCapture` set: by its own class, or
	 * by `_endEffectSpace` the first time it draws a shape.
	 *
	 * Nor is it when the renderable is drawn in several quads and the effect
	 * draws around what it covers: the shadow of a letter would be cut off at
	 * the edge of that letter.
	 *
	 * Asked at BOTH ends from this one place on purpose. `beginPostEffect` and
	 * `endPostEffect` have to reach the same answer, and a `begin` that opens a
	 * render target which `end` then declines to resolve leaves the renderable
	 * drawn into a buffer nobody reads: it simply disappears.
	 * @param {Renderable} renderable - the renderable being drawn
	 * @param {object[]} effects - its enabled effect chain
	 * @returns {boolean} true to take the shader-swap path
	 * @ignore
	 * @internal
	 */
	_usesPostEffectFastPath(renderable, effects) {
		return (
			effects.length === 1 &&
			!renderable._postEffectManaged &&
			renderable.postEffectNeedsCapture !== true &&
			!(renderable._pieceScale && effects[0]._reachesOut)
		);
	}

	/**
	 * Tell a renderable's effects where it is, for those that place a
	 * pattern on it (see effects/local_space.js). Called at the end of
	 * `Renderable#preDraw`, once its own transform and anchor are applied,
	 * so the transform maps its own rectangle (`pos`, `width`, `height`)
	 * onto the target.
	 *
	 * Drawn with its one effect, the effect is told now, for the draws that
	 * follow; with a chain, its passes are, as each one is composited (see
	 * `_endEffectSpace`), along with the size of its pixels on the target
	 * (see `_effectScaleOf`). A renderable this cannot place (no finite size, a
	 * perspective view, a transform that is not 2D) leaves its effects in
	 * the space `uv` always was.
	 * @param {Renderable} renderable - the renderable about to draw
	 * @ignore
	 * @internal
	 */
	_setEffectSpace(renderable) {
		// effects only run where there are shaders (not on Canvas)
		if (this.shaderLanguage === null) {
			return;
		}
		const effects = this._effectChainFor(renderable);
		if (effects.length === 0) {
			return;
		}
		if (this._usesPostEffectFastPath(renderable, effects)) {
			const space = this._effectSpaceOf(renderable, LOCAL_MODE.sprite);
			if (space !== null) {
				effects[0]._setLocalSpace?.(space);
			}
			return;
		}
		const space = this._effectSpaceOf(renderable, LOCAL_MODE.chain);
		if (space !== null) {
			this._effectSpaces.set(renderable, space);
		}
		const scale = this._effectScaleOf(renderable);
		if (scale !== null) {
			this._effectScales.set(renderable, scale);
		}
	}

	/**
	 * The other end of `_setEffectSpace`, from `endPostEffect`, for a
	 * renderable drawn with its one effect: that effect is put back to the
	 * space `uv` always was, for whatever draws with it next. If shapes were
	 * drawn, which it did not apply to, the renderable is captured from its
	 * next draw on: not sooner, as both ends of a draw have to agree.
	 * @param {Renderable} renderable - the renderable done drawing
	 * @param {object[]} effects - its enabled effect chain
	 * @returns {boolean} true when it was drawn with its one effect
	 * @ignore
	 * @internal
	 */
	_endEffectSpace(renderable, effects) {
		if (this._usesPostEffectFastPath(renderable, effects)) {
			effects[0]._setLocalSpace?.(null);
			if (this._effectMissed === effects[0]) {
				this._effectMissed = undefined;
				renderable.postEffectNeedsCapture = true;
				this._queueWarm(renderable);
			}
			return true;
		}
		return false;
	}

	/**
	 * A chain is about to be composited: its blits hand its effects where
	 * the renderable is (`_chainSpace`) and the size of its pixels
	 * (`_chainScale`), until `_clearChainSpace`. A camera's chain has
	 * neither: its effects measure in the screen's pixels.
	 * @param {Renderable} renderable - the renderable whose chain it is
	 * @ignore
	 * @internal
	 */
	_beginChainSpace(renderable) {
		const own = renderable._postEffectManaged !== true;
		this._chainSpace = own
			? (this._effectSpaces.get(renderable) ?? null)
			: null;
		this._chainScale = own
			? (this._effectScales.get(renderable) ?? null)
			: null;
		this._effectSpaces.delete(renderable);
		this._effectScales.delete(renderable);
	}

	/**
	 * Done compositing a chain: blits are back to the space `uv` always was.
	 * @ignore
	 * @internal
	 */
	_clearChainSpace() {
		this._chainSpace = null;
		this._chainScale = null;
	}

	/**
	 * How many pixels a unit is drawn with, along its longest axis: the scale of
	 * the current transform, times the zoom of the camera. In a view in
	 * perspective, it is measured at the origin of that transform.
	 * @returns {number} the number of pixels
	 * @ignore
	 * @internal
	 */
	_getPixelScale() {
		const v = this.currentTransform.val;
		const p = this.projectionMatrix.val;
		const canvas = this.getCanvas();
		const w = p[3] * v[12] + p[7] * v[13] + p[11] * v[14] + p[15];
		const x = (canvas.width / 2) * (p[0] / w);
		const y = (canvas.height / 2) * (p[5] / w);
		// `Math.hypot` is slow, for what each curve asks
		return Math.sqrt(
			Math.max(
				(v[0] * x) ** 2 + (v[1] * y) ** 2,
				(v[4] * x) ** 2 + (v[5] * y) ** 2,
			),
		);
	}

	/**
	 * The transform the renderable about to draw is drawn through, as
	 * `[a, b, c, d, e, f]` (x' = a x + c y + e, y' = b x + d y + f): its
	 * transform, to the vertices it draws, or with `toTarget`, on to the
	 * target's pixels (from its top-left corner) through the projection as
	 * well: a camera's zoom, and where the camera sits on the screen.
	 * `null` when it is not drawn onto a pixel grid (a perspective view, a
	 * 3D transform) or is squashed to no area at all. The array is reused.
	 * @param {boolean} toTarget - on to the target's pixels
	 * @returns {Float64Array|null} the transform
	 * @ignore
	 * @internal
	 */
	_drawnTransform(toTarget) {
		// a perspective view (Camera3d) has no pixel grid to be placed on
		const p = this.projectionMatrix.val;
		// (nor has a Camera2d that leans)
		if (p[11] !== 0 || p[7] !== 0) {
			return null;
		}
		// target x and y must come from the 2D part alone: a 3D view
		// matrix mixes the depth in
		const v = this.currentTransform.val;
		if (v[8] !== 0 || v[9] !== 0) {
			return null;
		}
		let a = v[0];
		let b = v[1];
		let c = v[4];
		let d = v[5];
		let e = v[12];
		let f = v[13];
		if (toTarget) {
			// clip space to the target's pixels, y down
			const canvas = this.getCanvas();
			const hw = (canvas.width || 1) / 2;
			const hh = (canvas.height || 1) / 2;
			const pa = hw * p[0];
			const pc = hw * p[4];
			const pb = -hh * p[1];
			const pd = -hh * p[5];
			const pe = hw * (p[12] + 1);
			const pf = hh * (1 - p[13]);
			const ta = pa * a + pc * b;
			const tb = pb * a + pd * b;
			const tc = pa * c + pc * d;
			const td = pb * c + pd * d;
			const te = pa * e + pc * f + pe;
			f = pb * e + pd * f + pf;
			a = ta;
			b = tb;
			c = tc;
			d = td;
			e = te;
		}
		if (Math.abs(a * d - b * c) < 1e-12) {
			return null;
		}
		const out = drawnTransform;
		out[0] = a;
		out[1] = b;
		out[2] = c;
		out[3] = d;
		out[4] = e;
		out[5] = f;
		return out;
	}

	/**
	 * How many of the target's pixels each pixel of the renderable about to
	 * draw covers, across and down the target: what a pass of its chain
	 * measures an effect's width, offset or size in (see
	 * `ShaderEffect#_clearFrameRect`), so they come out in its own pixels
	 * (a sprite's texels) as they do with one effect, at any scale or zoom.
	 * `null` when it cannot be measured (see `_drawnTransform`).
	 * @param {Renderable} renderable - the renderable
	 * @returns {number[]|null} `[across, down]`, reused per renderable
	 * @ignore
	 * @internal
	 */
	_effectScaleOf(renderable) {
		const m = this._drawnTransform(true);
		if (m === null) {
			return null;
		}
		let scale = renderable._effectScale;
		if (scale === undefined) {
			scale = [1, 1];
			/**
			 * @ignore
			 * @internal
			 */
			renderable._effectScale = scale;
		}
		// the length of a pixel of its own, along each axis of the target
		const { x, y } = renderable._pieceScale ?? UNSCALED;
		scale[0] = Math.hypot(m[0] * x, m[2] * y);
		scale[1] = Math.hypot(m[1] * x, m[3] * y);
		return scale;
	}

	/**
	 * Where a renderable is, as the effects that place a pattern on it read
	 * it (see effects/local_space.js): rows taking a target pixel to 0..1
	 * across its rectangle, following its art; how a displacement there
	 * moves the coordinate the effect samples at; and, for a chain, its
	 * frame in its texture. `null` when it cannot be placed.
	 * @param {Renderable} renderable - the renderable
	 * @param {number} mode - LOCAL_MODE.sprite or LOCAL_MODE.chain
	 * @returns {object|null} the space, reused per renderable
	 * @ignore
	 * @internal
	 */
	_effectSpaceOf(renderable, mode) {
		const w = renderable.width;
		const h = renderable.height;
		if (!Number.isFinite(w) || !Number.isFinite(h) || w === 0 || h === 0) {
			return null;
		}
		// with its one effect, it is placed by the vertices it draws, which
		// the projection has not touched yet; a pass runs over the target
		const m = this._drawnTransform(mode === LOCAL_MODE.chain);
		if (m === null) {
			return null;
		}
		const a = m[0];
		const b = m[1];
		const c = m[2];
		const d = m[3];
		const e = m[4];
		const f = m[5];
		const det = a * d - b * c;
		// the frame drawn, for a sprite: its texture, and where in it
		const frame = renderable.current;
		const image = renderable.image;
		const sprite =
			frame?.offset !== undefined &&
			image !== undefined &&
			image !== null &&
			renderable.offset !== undefined;
		if (mode === LOCAL_MODE.sprite && !sprite) {
			// drawn with its one effect, a renderable that is not a sprite
			// samples what it draws in no way this can describe
			return null;
		}

		let space = renderable._effectSpace;
		if (space === undefined) {
			space = {
				mode,
				localX: [0, 0, 0],
				localY: [0, 0, 0],
				toUV: [0, 0, 0, 0],
				art: [0, 0, 1, 1],
			};
			/**
			 * @ignore
			 * @internal
			 */
			renderable._effectSpace = space;
		}
		space.mode = mode;

		// the inverse of the transform, then across the rectangle at `pos`
		const iw = 1 / (det * w);
		const ih = 1 / (det * h);
		space.localX[0] = d * iw;
		space.localX[1] = -c * iw;
		space.localX[2] = (c * f - d * e) * iw - renderable.pos.x / w;
		space.localY[0] = -b * ih;
		space.localY[1] = a * ih;
		space.localY[2] = (b * e - a * f) * ih - renderable.pos.y / h;

		let texW = 1;
		let texH = 1;
		if (sprite) {
			texW = image.width || image.videoWidth || 1;
			texH = image.height || image.videoHeight || 1;
		}
		const toUV = space.toUV;
		if (mode === LOCAL_MODE.sprite) {
			// across the sprite, in its texture: its frame's size, turned
			// by the frame's own rotation in an atlas (see Sprite#draw)
			const angle = frame.angle ?? 0;
			const cos = Math.cos(-angle);
			const sin = Math.sin(-angle);
			toUV[0] = (w * cos) / texW;
			toUV[1] = (w * sin) / texH;
			toUV[2] = (-h * sin) / texW;
			toUV[3] = (h * cos) / texH;
		} else {
			// across the renderable, in the capture: its transform onto the
			// target, scaled to the capture (bottom-up on WebGL)
			const canvas = this.getCanvas();
			const W = canvas.width || 1;
			const H = canvas.height || 1;
			const yDir = this._captureFlipsY ? -1 : 1;
			toUV[0] = (a * w) / W;
			toUV[1] = (yDir * b * w) / H;
			toUV[2] = (c * h) / W;
			toUV[3] = (yDir * d * h) / H;
		}

		const art = space.art;
		if (sprite) {
			// the frame's whole rectangle (before any trim) in its texture
			const trim = frame.trim;
			art[0] = (renderable.offset.x + frame.offset.x - (trim?.x ?? 0)) / texW;
			art[1] = (renderable.offset.y + frame.offset.y - (trim?.y ?? 0)) / texH;
			art[2] = w / texW;
			art[3] = h / texH;
		} else {
			art[0] = 0;
			art[1] = 0;
			art[2] = 1;
			art[3] = 1;
		}
		return space;
	}

	/**
	 * Begin capturing rendering to an offscreen buffer for post-effect processing.
	 * Call endPostEffect() after rendering to blit the result to the screen.
	 * No-op on Canvas renderer.
	 * @param {Renderable} renderable - the renderable with postEffects to apply
	 * @returns {boolean} false (Canvas renderer does not support post-effect processing)
	 * @ignore
	 * @internal
	 */
	beginPostEffect(renderable) {
		if (renderable.postEffects.length === 0) {
			this.customShader = undefined;
			return false;
		}
		// on Canvas, only set customShader for single-effect fast path
		const effects = renderable.postEffects.filter((fx) => {
			return fx.enabled !== false;
		});
		if (this._usesPostEffectFastPath(renderable, effects)) {
			this.customShader = effects[0];
		} else {
			this.customShader = undefined;
		}
		return false;
	}

	/**
	 * End post-effect capture and blit the offscreen buffer to the screen
	 * through the renderable's post-effects.
	 * No-op on Canvas renderer.
	 * @param {Renderable} renderable - the renderable with postEffects to apply
	 * @ignore
	 * @internal
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	endPostEffect(renderable) {}

	/**
	 * Blit a texture to the screen through a shader effect.
	 * Draws a screen-aligned quad using the given texture as source
	 * and the given shader for post-processing (e.g. scanlines, desaturation).
	 * No-op on Canvas renderer.
	 * @param {WebGLTexture} source - the source texture to blit
	 * @param {number} x - destination x position
	 * @param {number} y - destination y position
	 * @param {number} width - destination width
	 * @param {number} height - destination height
	 * @param {ShaderEffect} shader - the shader effect to apply
	 * @param {boolean} [keepBlend=false] - if true, keep current blend mode (for sprite compositing)
	 * @param {number} [alpha=1] - the opacity to composite the blit at (0.0 to 1.0)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	blitEffect(source, x, y, width, height, shader, keepBlend, alpha) {}

	/**
	 * Sets the viewport for the renderer.
	 * Defines the affine transformation from normalized device coordinates to window coordinates.
	 * No-op on Canvas renderer.
	 * @param {number} [x=0] - x coordinate of the viewport origin
	 * @param {number} [y=0] - y coordinate of the viewport origin
	 * @param {number} [w] - width of the viewport (defaults to canvas width)
	 * @param {number} [h] - height of the viewport (defaults to canvas height)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	setViewport(x = 0, y = 0, w, h) {}

	/**
	 * Clear the current render target to transparent black (color + stencil).
	 * Used to prepare FBOs for post-effect capture.
	 * No-op on Canvas renderer.
	 */
	clearRenderTarget() {}

	/**
	 * Enable the scissor test with the given rectangle.
	 * No-op on Canvas renderer.
	 * @param {number} x - x coordinate of the scissor rectangle
	 * @param {number} y - y coordinate of the scissor rectangle
	 * @param {number} width - width of the scissor rectangle
	 * @param {number} height - height of the scissor rectangle
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	enableScissor(x, y, width, height) {}

	/**
	 * Disable the scissor test, allowing rendering to the full viewport.
	 * No-op on Canvas renderer.
	 */
	disableScissor() {}

	/**
	 * Enable or disable alpha blending.
	 * No-op on Canvas renderer (Canvas always blends).
	 * @param {boolean} enable - true to enable blending, false to disable
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	setBlendEnabled(enable) {}

	/**
	 * returns the current blend mode for this renderer
	 * @returns {string} blend mode
	 */
	getBlendMode() {
		return this.currentBlendMode;
	}

	/**
	 * set the current blend mode. Every renderer supports the same set —
	 * see {@link CanvasRenderer#setBlendMode} for the list and what each does.
	 * @param {string} [mode="normal"] - blend mode
	 */
	setBlendMode(mode = "normal") {
		this.currentBlendMode = mode;
	}

	/**
	 * Install the distance fog for the camera about to draw, or clear it with
	 * `null`.
	 *
	 * Called once per camera from `Camera2d.draw`, so fog is per view: a
	 * split-screen or minimap camera fogs independently, and a `Camera2d`
	 * clears whatever the previous camera installed. Only the mesh batchers
	 * read it — 2D content, HUDs and `floating` renderables never reach those
	 * shaders and so are never fogged.
	 *
	 * Backends without a mesh path (Canvas) inherit this and simply never read
	 * the value.
	 * @param {object|null} [fog] - resolved fog state, or null/undefined for none
	 * @ignore
	 * @internal
	 */
	setFog(fog) {
		this._fog3d = fog ?? null;
	}

	/**
	 * Install the sky the lit meshes reflect and the sky backdrop draws, for
	 * the camera about to draw. Called by every camera as it starts, and
	 * cleared by the frame, like the fog.
	 * @param {object|null} sky - the camera's resolved sky, or null for none
	 * @ignore
	 * @internal
	 */
	setSky(sky) {
		this._sky3d = sky ?? null;
	}

	/**
	 * Upload the active scene lights to the lit sprite pipeline.
	 *
	 * Called once per camera per frame by `Camera2d.draw()` (after the
	 * FBO is bound, before the world tree walk fires `Sprite.draw` for
	 * any normal-mapped sprite). The WebGL and WebGPU renderers override
	 * this to pack the lights into the lit shader's uniform buffers. A light
	 * only reaches a sprite with a normal map, on those renderers alone: the
	 * Canvas renderer cannot light per pixel, so it only counts the lights,
	 * and says once when it draws a sprite with a normal map under them.
	 *
	 * Stage stays renderer-agnostic by passing the raw scene data —
	 * lights iterable and ambient color — and letting the renderer
	 * decide how to encode them.
	 * @param {Iterable<object>} [lights] - active `Light2d` instances; falsy/empty no-ops
	 * @param {object} [ambient] - ambient lighting color (0..255 RGB)
	 * @param {number} [translateX=0] - world-to-screen X translate (matches `Camera2d.draw()`)
	 * @param {number} [translateY=0] - world-to-screen Y translate
	 * @param {Matrix3d|null} [turn] - how a turned camera turns its view, applied after the translate
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	setLightUniforms(lights, ambient, translateX, translateY, turn) {
		// count them: an array's length, or by iterating
		let count = 0;
		if (lights) {
			if (typeof lights.length === "number") {
				count = lights.length;
			} else if (typeof lights[Symbol.iterator] === "function") {
				const it = lights[Symbol.iterator]();
				while (!it.next().done) {
					count++;
				}
			}
		}
		this.activeLightCount = count;
	}

	/**
	 * On a renderer that cannot light per pixel (Canvas): say once that a
	 * sprite with a normal map, drawn while lights shine, is drawn without
	 * that lighting. A sprite without one is drawn unlit by every renderer,
	 * so it has nothing to say about it.
	 * @ignore
	 * @internal
	 */
	_warnUnlitNormalMap() {
		if (this.activeLightCount === 0) {
			return;
		}
		warnOnce(
			"melonJS: Light2d normal-map lighting requires a GPU backend " +
				"(WebGL 2 or WebGPU); the Canvas fallback renders sprites without " +
				"per-pixel lighting. Light2d glow and stage lighting still draw.",
		);
	}

	/**
	 * Render a `Light2d` instance.
	 *
	 * Each renderer implements its own strategy: the WebGL renderer
	 * draws lights as quads through a shared procedural radial-falloff
	 * fragment shader (no per-light texture, color and intensity
	 * encoded in the per-vertex tint so consecutive draws batch); the
	 * Canvas renderer caches a small `Gradient` config object per
	 * light in a `WeakMap` (rebuilt only when the light's radii /
	 * color / intensity change), paints it with `Gradient.toCanvas()`
	 * on a canvas of its own, and composites the result via `drawImage`. The base implementation is a no-op so
	 * renderers without a lighting path can be polymorphically
	 * substituted.
	 *
	 * Light2d itself is renderer-agnostic — it just calls
	 * `renderer.drawLight(this)` and relies on the renderer to pick
	 * the right machinery.
	 * @param {object} light - the Light2d instance to render
	 * @see Light2d
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	drawLight(light) {
		// base no-op; concrete renderers override
	}

	/**
	 * Draw the stage's ambient darkness over a view, with a hole for each
	 * light that follows its {@link Light2d#softness}: the soft-cutout path of
	 * {@link Stage#drawLighting}, taken when any light has a softness. Called
	 * with the renderer translated to world space. The base implementation is
	 * a no-op; concrete renderers override.
	 * @param {Color} color - the ambient color, its alpha the darkness
	 * @param {Iterable<Light2d>} lights - the stage's active lights
	 * @param {number} x - left of the view, in world units
	 * @param {number} y - top of the view, in world units
	 * @param {number} width - width of the view, in world units
	 * @param {number} height - height of the view, in world units
	 * @param {number} pixelWidth - width of the view on the screen, in pixels
	 * @param {number} pixelHeight - height of the view on the screen, in pixels
	 * @ignore
	 * @internal
	 */
	/* eslint-disable no-unused-vars, @typescript-eslint/no-unused-vars */
	drawAmbientLight(
		color,
		lights,
		x,
		y,
		width,
		height,
		pixelWidth,
		pixelHeight,
	) {
		// base no-op; concrete renderers override
	}
	/* eslint-enable no-unused-vars, @typescript-eslint/no-unused-vars */

	/**
	 * Let go of what the renderer keeps for a tile layer (its index texture
	 * on the GPU): called when the layer leaves the world. Nothing to do
	 * here; the GPU renderers free their per-layer textures.
	 * @param {object} layer - the tile layer
	 * @ignore
	 * @internal
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	releaseTileLayer(layer) {}

	/**
	 * Draw a tile layer. Default behavior:
	 *   - if `layer.canvasRenderer` is set (preRender bake), blit the cached
	 *     offscreen canvas in a single `drawImage` call;
	 *   - otherwise delegate to the layer's map renderer for
	 *     the per-tile loop.
	 *
	 * `WebGLRenderer` overrides this to add the procedural shader fast
	 * path on top (when `layer.renderMode === "shader"`) and fall through
	 * to this base behavior for all other layers.
	 * @param {object} layer - the TileLayer to draw
	 * @param {Rect} rect - the visible region in world coords
	 */
	drawTileLayer(layer, rect) {
		if (layer.canvasRenderer) {
			// the visible region, in the baked canvas, whose top left corner
			// sits at (_preRenderX, _preRenderY): clamped to the canvas, as
			// the region can start before it or run past it
			const canvas = layer.canvasRenderer.getCanvas();
			const originX = layer._preRenderX ?? 0;
			const originY = layer._preRenderY ?? 0;
			const sx = Math.max(rect.pos.x - originX, 0);
			const sy = Math.max(rect.pos.y - originY, 0);
			const width =
				Math.min(rect.pos.x + rect.width - originX, canvas.width) - sx;
			const height =
				Math.min(rect.pos.y + rect.height - originY, canvas.height) - sy;
			if (width <= 0 || height <= 0) {
				return;
			}
			this.drawImage(
				canvas,
				sx,
				sy,
				width,
				height,
				sx + originX,
				sy + originY,
				width,
				height,
			);
			return;
		}
		// a tile keeps to its own tile while the layer draws (see
		// `beginTileLayer`): no seam between two of them
		this.beginTileLayer();
		try {
			layer.getRenderer().drawTileLayer(this, layer, rect);
		} finally {
			this.endTileLayer();
		}
	}

	/**
	 * Called before a tile layer draws its tiles one by one, and paired with
	 * {@link Renderer#endTileLayer} after. Between the two, the GPU
	 * renderers keep every sample half a texel inside its tile, so that
	 * filtering never blends the next tile of the tileset, or the spacing
	 * around it, into a tile's edge: a seam between two tiles. The base, and
	 * so the Canvas renderer, does nothing.
	 * @ignore
	 * @internal
	 */
	beginTileLayer() {}

	/**
	 * Called after a tile layer has drawn its tiles (see
	 * {@link Renderer#beginTileLayer}). The base does nothing.
	 * @ignore
	 * @internal
	 */
	endTileLayer() {}

	/**
	 * Set the current fill & stroke style color.
	 * By default, or upon reset, the value is set to #000000.
	 * The colour's own alpha applies to fills and strokes, times the global
	 * alpha; it does not change {@link Renderer#getGlobalAlpha}, nor how an
	 * image is drawn.
	 * @param {Color|string|Gradient} color - css color value or a Gradient object
	 */
	setColor(color) {
		if (color instanceof Gradient) {
			this.renderState.currentGradient = color;
		} else {
			this.renderState.currentGradient = null;
			// the colour keeps its own alpha: fills and strokes are drawn at
			// it times the global alpha
			this.currentColor.copy(color);
		}
	}

	/**
	 * get the current fill & stroke style color.
	 * @returns {Color} current global color
	 */
	getColor() {
		return this.currentColor;
	}

	/**
	 * Create a linear gradient that can be used with {@link Renderer#setColor}.
	 *
	 * It paints along the line given by the coordinates represented by the
	 * arguments: all points on a line perpendicular to the line that crosses the
	 * start and end points have the color at the point where those two lines
	 * cross. If the start and end points are the same, it paints nothing.
	 * @param {number} x0 - x-axis coordinate of the start point
	 * @param {number} y0 - y-axis coordinate of the start point
	 * @param {number} x1 - x-axis coordinate of the end point
	 * @param {number} y1 - y-axis coordinate of the end point
	 * @returns {Gradient} a Gradient object
	 * @see {@link Gradient} for when to make one, and how to move it
	 * @see https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-createlineargradient
	 * @example
	 * // a sky, from the top of the view to its bottom
	 * const sky = renderer.createLinearGradient(0, 0, 0, 600);
	 * sky.addColorStop(0, "#1a66c8");
	 * sky.addColorStop(1, "#e6f6fb");
	 * // in draw()
	 * renderer.setColor(sky);
	 * renderer.fillRect(0, 0, 800, 600);
	 */
	createLinearGradient(x0, y0, x1, y1) {
		return new Gradient("linear", [x0, y0, x1, y1]);
	}

	/**
	 * Create a radial gradient that can be used with {@link Renderer#setColor}.
	 *
	 * It paints along the cone given by the circles represented by the arguments.
	 * The part of the cone before the start circle uses the color of the first
	 * offset, the part of the cone after the end circle uses the color of the
	 * last offset, and areas outside the cone are untouched by the gradient. If
	 * the two circles are the same, it paints nothing.
	 * @param {number} x0 - x-axis coordinate of the start circle
	 * @param {number} y0 - y-axis coordinate of the start circle
	 * @param {number} r0 - radius of the start circle
	 * @param {number} x1 - x-axis coordinate of the end circle
	 * @param {number} y1 - y-axis coordinate of the end circle
	 * @param {number} r1 - radius of the end circle
	 * @returns {Gradient} a Gradient object
	 * @see {@link Gradient} for when to make one, and how to move it
	 * @see https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-createradialgradient
	 * @example
	 * // a ball lit from its top left
	 * const ball = renderer.createRadialGradient(-12, -12, 2, 0, 0, 40);
	 * ball.addColorStop(0, "#ffffff");
	 * ball.addColorStop(1, "#8c9bd0");
	 * // in draw()
	 * renderer.translate(x, y);
	 * renderer.setColor(ball);
	 * renderer.fillEllipse(0, 0, 40, 40);
	 */
	createRadialGradient(x0, y0, r0, x1, y1, r1) {
		return new Gradient("radial", [x0, y0, r0, x1, y1, r1]);
	}

	/**
	 * Set the line dash pattern for stroke operations, as the HTML standard
	 * defines it for a 2D context: it applies to every outline, goes on round
	 * the corners, and starts again with each part of a path.
	 * @param {number[]} segments - an array of numbers specifying distances to alternately draw a line and a gap. An empty array clears the dash pattern (solid lines).
	 * @see {@link https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-setlinedash}
	 * @example
	 * // draw a dashed line
	 * renderer.setLineDash([10, 5]);
	 * renderer.strokeLine(0, 0, 100, 0);
	 * // clear the dash pattern
	 * renderer.setLineDash([]);
	 */
	setLineDash(segments) {
		// skip allocation if the pattern hasn't changed
		const current = this.renderState.lineDash;
		if (
			segments.length === current.length &&
			segments.every((v, i) => {
				return v === current[i];
			})
		) {
			return;
		}
		this.renderState.lineDash = segments.filter((v) => {
			return Number.isFinite(v) && v >= 0;
		});
	}

	/**
	 * Get the current line dash pattern.
	 * @returns {number[]} the current dash pattern
	 */
	getLineDash() {
		return this.renderState.lineDash;
	}

	/**
	 * return the current global alpha, the same as {@link Renderer#getGlobalAlpha}.
	 * It is not the alpha of the current colour: as on a 2D context, a
	 * translucent {@link Renderer#setColor} leaves it alone.
	 * @returns {number}
	 */
	globalAlpha() {
		return this.getGlobalAlpha();
	}

	/**
	 * The current colour packed for a vertex stream, at the alpha a fill or a
	 * stroke is drawn at: the colour's own alpha times the global alpha.
	 * @ignore
	 * @internal
	 * @returns {number} the colour as a 32-bit ARGB integer
	 */
	packedFillColor() {
		const color = this.currentColor;
		return color.toUint32(color.alpha * this.getGlobalAlpha());
	}

	/**
	 * check if the given rect or bounds overlaps with the renderer screen coordinates
	 * @param {Rect|Bounds} bounds
	 * @returns {boolean} true if overlaps
	 */
	overlaps(bounds) {
		return (
			bounds.left <= this.width &&
			bounds.right >= 0 &&
			bounds.top <= this.height &&
			bounds.bottom >= 0
		);
	}

	/**
	 * resizes the system canvas
	 * @param {number} width - new width of the canvas
	 * @param {number} height - new height of the canvas
	 */
	resize(width, height) {
		const canvas = this.getCanvas();
		if (width !== canvas.width || height !== canvas.height) {
			canvas.width = width;
			canvas.height = height;
			this.currentScissor[0] = 0;
			this.currentScissor[1] = 0;
			this.currentScissor[2] = width;
			this.currentScissor[3] = height;
			// publish the corresponding event
			emit(CANVAS_ONRESIZE, width, height);
		}
	}

	/**
	 * enable/disable image smoothing (scaling interpolation) for the current render target
	 * @param {boolean} [enable=false]
	 */
	setAntiAlias(enable = false) {
		if (this.settings.antiAlias !== enable) {
			this.settings.antiAlias = enable;
			this.renderTarget.setAntiAlias(enable);
		}
	}

	/**
	 * The enabled post effects for a renderable, plus the tone curve when the
	 * `toneMapping` setting asks for one.
	 *
	 * Shared by every backend's `beginPostEffect` / `endPostEffect`, because
	 * a chain the two ends disagree about is a bug with no symptom until the
	 * pass count differs.
	 *
	 * The curve goes LAST and only on a CAMERA: last so that whatever the
	 * game put in front of it — bloom, a colour matrix — is mapped along with
	 * everything else rather than clipping where they overlap, and camera
	 * only because a sprite's chain is composited back over the scene, where
	 * a second mapping would grade the same pixels twice.
	 *
	 * Nothing is appended for `hdr` alone. That was tried: it restyled every
	 * scene the moment the setting went on, because a curve maps 1 to less
	 * than 1 and a 2D look is usually built on clipped whites. Headroom and
	 * grading are separate decisions and stayed separate.
	 * @param {Renderable} renderable - the renderable whose chain this is
	 * @returns {ShaderEffect[]} the effects to run, in order
	 * @ignore
	 * @internal
	 */
	_effectChainFor(renderable) {
		// nearly every renderable has none: nothing to build for it, and
		// this runs twice for every one drawn (as it starts and as it ends)
		if (renderable.postEffects.length === 0) {
			return NO_EFFECTS;
		}
		const effects = renderable.postEffects.filter((fx) => {
			return fx.enabled !== false;
		});
		if (
			this._toneMapEffect !== undefined &&
			effects.length > 0 &&
			renderable._postEffectManaged === true
		) {
			effects.push(this._toneMapEffect);
		}
		return effects;
	}

	/**
	 * How many effects a renderable's chain has to have render targets for:
	 * every one attached, not just the ones enabled right now.
	 *
	 * Sizing the pool by the enabled count meant the ping-pong target was
	 * only created on the frame a second effect was switched on, which is a
	 * frame in the middle of play by construction (a hit flash, a power-up),
	 * and creating a target there is a stall in that frame. A disabled effect
	 * is one the game intends to turn on, so its target is made up front.
	 * @param {Renderable} renderable - the renderable whose chain this is
	 * @param {ShaderEffect[]} effects - its enabled chain, from `_effectChainFor`
	 * @returns {number} the number of chain slots to provision
	 * @ignore
	 * @internal
	 */
	_postEffectCapacity(renderable, effects) {
		return Math.max(effects.length, renderable.postEffects.length);
	}

	/**
	 * Warm, ahead of its first draw, what a renderable will need: the
	 * pipelines, programs and render targets that would otherwise be built
	 * on the frame it first shows up.
	 *
	 * Called when a renderable gains a post effect
	 * ({@link Renderable#addPostEffect}) and when it enters the world
	 * ({@link Container#addChild}), the two moments its draw becomes
	 * knowable. Deferred to a microtask so it runs once the caller's own code
	 * has finished, which is when the rest of the picture exists: a
	 * renderable usually gets its effect before it is added to the world,
	 * sized, or given its blend mode, and those all decide which pipeline its
	 * draw will ask for. Several requests in one task collapse into one
	 * warm-up per renderable.
	 *
	 * Honours the `prewarm` setting, the same switch as the loading-screen
	 * warm-up.
	 * @param {Renderable} renderable - the renderable to warm for
	 * @ignore
	 * @internal
	 */
	_queueWarm(renderable) {
		// no shader language means nothing to compile (the Canvas backend)
		if (this.settings?.prewarm !== true || this.shaderLanguage == null) {
			return;
		}
		if (this._warmHosts === undefined) {
			/**
			 * renderables waiting for the next post-effect warm-up
			 * @type {Set<Renderable>}
			 * @ignore
			 * @internal
			 */
			this._warmHosts = new Set();
		}
		if (this._warmHosts.size === 0) {
			queueMicrotask(() => {
				this._flushWarm();
			});
		}
		this._warmHosts.add(renderable);
	}

	/**
	 * Run the warm-ups queued by {@link Renderer#_queueWarm}.
	 * @param {boolean} [stage=false] - true when a stage is being entered,
	 *   which warms its cameras' grading as well
	 * @returns {Promise<void>[]} what they started that is still being built
	 * @ignore
	 * @internal
	 */
	_flushWarm(stage = false) {
		const hosts = this._warmHosts === undefined ? [] : [...this._warmHosts];
		// already run, by `_whenWarmed`, ahead of the microtask that queued it
		if (hosts.length === 0 && !stage) {
			return [];
		}
		this._warmHosts?.clear();
		// The cameras' grading when a stage is entered, or when a camera is
		// itself among what changed (an effect added to it moves the grading
		// along its chain). Not for every flush: one runs after each burst of
		// `addChild` during play, and a graded camera is not what changed.
		const cameras =
			stage ||
			hosts.some((host) => {
				return host?._postEffectManaged === true;
			});
		// read once for the whole flush: the cameras do not change under it
		this._warmFog = this._warmFogStates();
		try {
			return this._collectWarms(() => {
				for (const host of hosts) {
					// A warm-up that fails changes nothing: the draw builds what
					// it needs on first use, exactly as it did before there was
					// one.
					try {
						this._warmRenderable(host);
					} catch {
						// deliberately silent, see above
					}
				}
				if (cameras) {
					try {
						this._warmCameraColorMatrices();
					} catch {
						// as above: the draw builds it on first use
					}
				}
			}, stage);
		} finally {
			this._warmFog = undefined;
		}
	}

	/**
	 * Run `warm` and hand back what it started that is still being built,
	 * as one promise each. Every warm-up on this base is done by the time it
	 * returns, so nothing.
	 * @param {Function} warm - issues the warm-ups
	 * @param {boolean} [stage=false] - whether a stage is being entered
	 * @returns {Promise<void>[]} the warm-ups still on their way
	 * @ignore
	 * @internal
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	_collectWarms(warm, stage = false) {
		warm();
		return [];
	}

	/**
	 * Run the queued warm-ups now, and say when they are built.
	 *
	 * What a state change waits on before drawing the stage it has just built
	 * (see `state.change`). A warm-up on its own does not keep the first
	 * frame from compiling: the frame comes some milliseconds after the stage
	 * is built, and a pipeline still compiling then is compiled again, on the
	 * spot, by the draw that needs it. Holding the frame until they land is
	 * what lets them do their job.
	 *
	 * Only what this flush asked for is waited on, not every warm-up in
	 * flight: one a game started for later (an effect attached ahead of
	 * time, a level's own preload) is not this stage's to wait for.
	 * @returns {Promise<void>|undefined} settles once they are built, or
	 *   `undefined` when nothing is being built and the frame can draw now
	 * @ignore
	 * @internal
	 */
	_whenWarmed() {
		let waits;
		try {
			waits = this._flushWarm(true);
		} catch {
			// a warm-up that fails must not keep the state from starting
			return undefined;
		}
		if (waits.length === 0) {
			return undefined;
		}
		return Promise.all(waits).then(() => {});
	}

	/**
	 * Warm each of the current stage's cameras for its built-in colour
	 * matrix.
	 *
	 * A camera applies `colorMatrix` as one more effect at the end of its
	 * chain, but it built that effect inside its own `draw`, on the first
	 * frame the matrix was not identity, and appends it for that frame only.
	 * Nothing ever attached it, so nothing warmed it: its program (WebGL) or
	 * its pipelines (WebGPU) were built in the first frame of a stage that
	 * grades its camera. Made here instead, once the stage has been built,
	 * and warmed where `draw` runs it, last in the camera's chain.
	 * @ignore
	 * @internal
	 */
	_warmCameraColorMatrices() {
		const cameras = state.current()?.cameras;
		if (cameras === undefined) {
			return;
		}
		for (const camera of cameras.values()) {
			const effect = camera._syncColorMatrixEffect?.(this);
			if (effect == null) {
				continue;
			}
			const effects = camera.postEffects;
			effects.push(effect);
			try {
				this._warmPostEffects(camera);
			} finally {
				effects.splice(effects.indexOf(effect), 1);
			}
		}
	}

	/**
	 * Whether the meshes being warmed will draw with fog, without it, or both.
	 *
	 * Fog is a pipeline variant, and which one a mesh draws with is decided by
	 * the camera drawing it: each camera installs its own fog on the renderer
	 * as it starts drawing ({@link Renderer#setFog}), and the frame clears it.
	 * So the renderer's own value is no answer here. A warm-up runs between
	 * frames, while the renderer still holds the fog of whichever camera drew
	 * LAST, which after a state change is the previous screen's: a loading
	 * screen has none, so every mesh of a fogged scene was warmed without it
	 * and then compiled with it, synchronously, on its first frame.
	 *
	 * Asked of the current stage's cameras instead, through the same
	 * `_fog3dState` the draw installs, so the warm-up and the draw cannot
	 * disagree. A stage with a fogged camera and a clear one (a minimap, say)
	 * warms both variants. Fog switched on in a later frame than the scene was
	 * built in is not seen here, and is built on that frame as before.
	 * @returns {boolean[]} the fog states to warm, each `true` for fogged
	 * @ignore
	 * @internal
	 */
	_warmFogStates() {
		let fogged = false;
		let clear = false;
		const cameras = state.current()?.cameras;
		if (cameras !== undefined) {
			for (const camera of cameras.values()) {
				if (camera._fog3dState?.(this) != null) {
					fogged = true;
				} else {
					clear = true;
				}
			}
		}
		if (!fogged && !clear) {
			// no stage to ask: what the renderer holds is the best guess left
			return [this._fog3d != null];
		}
		return clear && fogged ? [false, true] : [fogged];
	}

	/**
	 * Warm one renderable, and everything under it when it is a container:
	 * adding a container to the world brings its whole subtree in with it,
	 * without an `addChild` per descendant.
	 * @param {Renderable} renderable - the renderable to warm for
	 * @ignore
	 * @internal
	 */
	_warmRenderable(renderable) {
		// a renderable destroyed between being queued and this running has
		// no effects left, and nothing here builds anything without a draw
		// to build for
		if (renderable == null) {
			return;
		}
		if (renderable.postEffects?.length > 0) {
			this._warmPostEffects(renderable);
		}
		this._warmDraw(renderable);
		if (isAdvancedBlendMode(renderable.blendMode)) {
			this._advancedBlend?.warm();
		}
		const children = renderable.children;
		if (Array.isArray(children)) {
			for (const child of children) {
				this._warmRenderable(child);
			}
		}
	}

	/**
	 * Warm everything one renderable's post effects will need. Each backend
	 * knows what that is; this base has no shaders, so nothing.
	 * @param {Renderable} renderable - the renderable to warm for
	 * @ignore
	 * @internal
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	_warmPostEffects(renderable) {}

	/**
	 * Warm the renderable's own draw, the one it makes without any effect.
	 * Only meaningful where that is a pipeline keyed by draw state; nothing
	 * to do on this base.
	 * @param {Renderable} renderable - the renderable to warm for
	 * @ignore
	 * @internal
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	_warmDraw(renderable) {}

	/**
	 * Whether a renderable draws through `drawMesh`, where a lone effect is
	 * spliced into the mesh shader instead of being drawn as a quad.
	 * Duck-typed on fields only a `Mesh` carries, so the renderer does not
	 * have to import the renderable classes. An instanced mesh never hosts
	 * an effect: its shading is a separate family that knows nothing of one.
	 * @param {Renderable} renderable - the renderable to test
	 * @returns {boolean} true for a non-instanced mesh
	 * @ignore
	 * @internal
	 */
	_hostsMeshEffect(renderable) {
		return (
			typeof renderable.cullBackFaces === "boolean" &&
			renderable.indices !== undefined &&
			renderable.instanceLayout === undefined
		);
	}

	/**
	 * Warm the tone curve's pipeline once it exists. Nothing to do on a
	 * backend that compiles it in its constructor.
	 * @ignore
	 * @internal
	 */
	_warmToneMap() {}

	/**
	 * Set the tone curve applied at the end of the camera's chain.
	 *
	 * The settings-screen entry point: a game can drive this straight from an
	 * options menu, and the cheap half is genuinely cheap. Changing `mode`
	 * rebuilds one shader, because the curve is baked into it; changing
	 * `exposure` or `white` is a uniform write, so either can be driven per
	 * frame (dipping exposure when the player is hit, say).
	 *
	 * **A curve is a look decision, not a companion to `hdr`.** Every curve
	 * maps 1 to less than 1, so switching one on will change a game whose art
	 * is authored against a clamp. Turn it on for art authored in linear
	 * light, or when you want a deliberate grade.
	 * @param {"none"|"aces"|"reinhard"|"exponential"} [mode="none"] - the curve, or `"none"` to remove it
	 * @param {object} [options] - curve parameters, each left as-is when omitted
	 * @param {number} [options.exposure] - multiplier applied before the curve
	 * @param {number} [options.white] - the post-exposure value to map to display white; `0` leaves the curve its own shoulder
	 * @throws {Error} on an unknown `mode`, or a non-finite `exposure` or `white`
	 * @example
	 * // straight from a settings screen
	 * renderer.setToneMapping(settings.curve, {
	 *     exposure: settings.brightness,
	 *     white: settings.peak,
	 * });
	 *
	 * // and off again
	 * renderer.setToneMapping("none");
	 */
	setToneMapping(mode = "none", options = {}) {
		// Everything is checked before anything is written. A rejected call
		// has to leave the settings as they were: half-applied, the next
		// `_resolveToneMapping` from a resize or a context restore would pick
		// up the bad value on its own and throw somewhere unrelated.
		if (mode !== "none" && !(mode in CURVES)) {
			throw new Error(
				`Renderer.setToneMapping: unknown mode "${mode}", expected "none" or one of ${Object.keys(
					CURVES,
				)
					.map((k) => {
						return `"${k}"`;
					})
					.join(", ")}`,
			);
		}
		for (const key of ["exposure", "white"]) {
			const value = options[key];
			if (value !== undefined && !Number.isFinite(value)) {
				throw new Error(
					`Renderer.setToneMapping: ${key} must be a finite number, got ${value}`,
				);
			}
		}
		this.settings.toneMapping = mode;
		if (typeof options.exposure === "number") {
			this.settings.toneMappingExposure = options.exposure;
		}
		if (typeof options.white === "number") {
			this.settings.toneMappingWhite = options.white;
		}
		this._resolveToneMapping();
	}

	/**
	 * Build, update or drop the renderer-owned tone curve from the settings.
	 *
	 * Called by `setToneMapping` and from each backend once its shader
	 * language is known. Rebuilds only when the MODE changed, since that is
	 * the only parameter baked into the program.
	 * @ignore
	 * @internal
	 */
	_resolveToneMapping() {
		const mode = this.settings.toneMapping ?? "none";
		// no shader language means no shaders at all (the Canvas backend), so
		// there is nothing to build and saying so is better than failing to
		// compile something nobody can use
		const wanted = mode !== "none" && this.shaderLanguage !== null;

		if (!wanted) {
			this._toneMapEffect?.destroy?.();
			/**
			 * @ignore
			 * @internal
			 */
			this._toneMapEffect = undefined;
			return;
		}

		if (this._toneMapEffect?.mode !== mode) {
			this._toneMapEffect?.destroy?.();
			this._toneMapEffect = new ToneMappingEffect(this, { mode });
			// renderer-owned: a camera tearing its own effects down must not
			// free the program every other camera is still using
			this._toneMapEffect.shared = true;
			this._warmToneMap();
		}
		this._toneMapEffect.setExposure(this.settings.toneMappingExposure ?? 1);
		this._toneMapEffect.setWhite(this.settings.toneMappingWhite ?? 0);
	}

	/**
	 * Turn the `hdrOutput` application setting on or off at runtime.
	 *
	 * Records the request. A backend that can honour it overrides this to
	 * reconfigure the surface it presents into; read
	 * {@link Renderer#supportsHDROutput} afterwards for what was granted,
	 * which on every backend but WebGPU is `false`.
	 * @param {boolean} [enable=false] - whether to present in the display's full range
	 */
	setHDROutput(enable = false) {
		this.settings.hdrOutput = enable;
	}

	/**
	 * Turn the `hdr` application setting on or off at runtime.
	 *
	 * Records the request. A backend that can honour it overrides this to
	 * also move its render targets, so read {@link Renderer#supportsHDR}
	 * afterwards for what was actually granted — asking is not getting, and
	 * on this base renderer (and the Canvas one, which has no render targets)
	 * the answer is always `false`.
	 * @param {boolean} [enable=false] - whether the effect chain should carry
	 * values above 1
	 * @example
	 * renderer.setHDR(true);
	 * if (renderer.supportsHDR === false) {
	 *     // this driver refused: grade for a chain that clamps instead
	 * }
	 */
	setHDR(enable = false) {
		this.settings.hdr = enable;
	}

	/**
	 * Resolve the default texture filter **mode** for this renderer, decoupled
	 * from {@link Renderer#setAntiAlias} (which controls polygon-edge MSAA on GPU
	 * backends). Honors the `textureFilter` setting (`"nearest"` / `"linear"`,
	 * `"linear-mipmap"` resolving to `"linear"`), falling back to the
	 * `antiAlias` setting when it's `"auto"` (the default).
	 *
	 * Backend-neutral on purpose: it returns the mode as a string so each GPU
	 * backend maps it to its own enum (WebGL `gl.LINEAR` / `gl.NEAREST`, a future
	 * WebGPU renderer `GPUFilterMode`). The Canvas renderer has no per-texture
	 * filtering, so this is informational there.
	 * @returns {"linear"|"nearest"} the resolved default filter mode
	 */
	getDefaultTextureFilter() {
		const mode = this.settings.textureFilter;
		if (mode === "linear" || mode === "nearest") {
			return mode;
		}
		// linear, plus mipmaps where `wantsMipmaps` allows them
		if (mode === "linear-mipmap") {
			return "linear";
		}
		// "auto" (or unset) → follow the antiAlias setting
		return this.settings.antiAlias ? "linear" : "nearest";
	}

	/**
	 * Whether a texture drawn in 2D samples its mipmaps: the
	 * `"linear-mipmap"` filter, over a source the backend keeps a full chain
	 * for. Not a video, which would have to rebuild it every frame, nor a
	 * texture the engine renders into (a `TextureResource`), whose smaller
	 * levels are never filled. The backend also requires the texture's own
	 * filter to be linear. Checks the filter first, so that with any other
	 * the texture is never looked at.
	 * @param {object} texture - the texture drawn (a `TextureAtlas`)
	 * @returns {boolean} true to sample the mipmaps
	 * @ignore
	 * @internal
	 */
	wantsMipmaps(texture) {
		if (this.settings.textureFilter !== "linear-mipmap") {
			return false;
		}
		const source = texture.getTexture();
		return (
			typeof source.videoWidth === "undefined" &&
			typeof source.upload !== "function"
		);
	}

	/**
	 * Set the default texture magnification/minification filter at runtime,
	 * decoupled from {@link Renderer#setAntiAlias}. The base implementation just
	 * records the setting (the Canvas renderer has no per-texture filtering);
	 * GPU backends override this to re-apply the filter to live textures.
	 * @param {"auto"|"nearest"|"linear"|"linear-mipmap"} [mode="auto"] - `"auto"` follows `antiAlias`
	 * @example
	 * // smooth, and from the mipmaps wherever something is drawn small
	 * app.renderer.setTextureFilter("linear-mipmap");
	 * // back to the antiAlias setting
	 * app.renderer.setTextureFilter("auto");
	 */
	setTextureFilter(mode = "auto") {
		this.settings.textureFilter = mode;
	}

	/**
	 * set/change the current projection matrix (GPU renderers only —
	 * the Canvas renderer applies projection via the 2D context's transform stack).
	 * @param {Matrix3d} matrix
	 */
	setProjection(matrix) {
		this.projectionMatrix.copy(matrix);
	}

	/**
	 * With `subPixel` off, put the draw of a local box on whole pixels: its
	 * edges, after the current transform, are rounded to the nearest pixel,
	 * and the draw is moved and stretched by less than a pixel to fit (see
	 * `video/utils/pixel_snap.js` for the rule every renderer follows). Lasts
	 * until {@link Renderer#_pixelSnapEnd}, which gets the returned value.
	 *
	 * Calls nest: a draw made inside another one's snap (a gradient fill,
	 * drawn as an image) is already on whole pixels, and is left as it is.
	 *
	 * This adjusts `currentTransform`, which the GPU batchers apply as they
	 * take the draw's vertices; the Canvas renderer overrides it.
	 * @ignore
	 * @param {number} x - the local box the draw covers
	 * @param {number} y - the local box the draw covers
	 * @param {number} w - the local box the draw covers
	 * @param {number} h - the local box the draw covers
	 * @param {number} [pad=0] - added around the box, in local units: half the
	 * line width of a stroke
	 * @returns {boolean} whether anything changed
	 */
	_pixelSnapBegin(x, y, w, h, pad = 0) {
		if (!this._snapsToPixels()) {
			return false;
		}
		const v = this.currentTransform.val;
		const k = pixelSnap(v[0], v[1], v[4], v[5], v[12], v[13], x, y, w, h, pad);
		if (k === null) {
			return false;
		}
		let saved = this._pixelSnapStack[this._pixelSnapDepth];
		if (saved === undefined) {
			saved = this._pixelSnapStack[this._pixelSnapDepth] = new Float64Array(6);
		}
		this._pixelSnapDepth++;
		saved[0] = v[0];
		saved[1] = v[4];
		saved[2] = v[12];
		saved[3] = v[1];
		saved[4] = v[5];
		saved[5] = v[13];
		v[0] *= k[0];
		v[4] *= k[0];
		v[12] = k[0] * v[12] + k[1];
		v[1] *= k[2];
		v[5] *= k[2];
		v[13] = k[2] * v[13] + k[3];
		return true;
	}

	/**
	 * Whether what is drawn now is snapped to whole pixels: `subPixel` is off,
	 * and the current transform is a 2D one without rotation or skew, under a
	 * flat projection (a perspective view, a `Camera3d`'s, has no pixel grid
	 * to snap to).
	 * @ignore
	 * @returns {boolean}
	 */
	_snapsToPixels() {
		const v = this.currentTransform.val;
		return (
			this.settings.subPixel === false &&
			this.projectionMatrix.val[11] === 0 &&
			this.projectionMatrix.val[7] === 0 &&
			is2dTransform(v) &&
			v[1] === 0 &&
			v[4] === 0
		);
	}

	/**
	 * Undo {@link Renderer#_pixelSnapBegin}.
	 * @ignore
	 * @param {boolean} snapped - what `_pixelSnapBegin` returned
	 */
	_pixelSnapEnd(snapped) {
		if (snapped !== true) {
			return;
		}
		const saved = this._pixelSnapStack[--this._pixelSnapDepth];
		const v = this.currentTransform.val;
		v[0] = saved[0];
		v[4] = saved[1];
		v[12] = saved[2];
		v[1] = saved[3];
		v[5] = saved[4];
		v[13] = saved[5];
	}

	/**
	 * Draws the outline of the current path, or of a shape, with the current
	 * color, at the current {@link Renderer#lineWidth}.
	 *
	 * With no argument, it strokes the subpaths of the current path, built since
	 * {@link Renderer#beginPath}.
	 *
	 * With a shape, it strokes that shape at once, as {@link Renderer#strokeRect}
	 * does a rectangle, and the path is not drawn.
	 * @param {Rect|RoundRect|Polygon|Line|Ellipse|Bounds|Box3d|Sphere|Capsule3d|TriangleMesh3d} [shape] - the shape to stroke, the current path if omitted
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 * @see [stroke in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-stroke)
	 */
	stroke(shape, fill) {
		switch (shape.type) {
			// RoundRect
			case "RoundRect":
				if (fill) {
					this.fillRoundRect(
						shape.left,
						shape.top,
						shape.width,
						shape.height,
						shape.radius,
					);
				} else {
					this.strokeRoundRect(
						shape.left,
						shape.top,
						shape.width,
						shape.height,
						shape.radius,
					);
				}
				break;

			// Box3d — a 3D box has no 2D outline of its own, so draw the XY
			// FOOTPRINT it already hands every 2D consumer through its own
			// `getBounds()` (the body bounds, the broadphase pre-gate, and
			// this). Without a case here it fell through to the `default`
			// below, so switching on the debug panel's hitbox overlay threw
			// "Invalid geometry for fill/stroke" on any body carrying one.
			case "Box3d": {
				const footprint = shape.getBounds();
				if (fill) {
					this.fillRect(
						footprint.left,
						footprint.top,
						footprint.width,
						footprint.height,
					);
				} else {
					this.strokeRect(
						footprint.left,
						footprint.top,
						footprint.width,
						footprint.height,
					);
				}
				break;
			}

			// Sphere — same reasoning as `Box3d` above, and the outline is
			// exact rather than a footprint approximation: the XY silhouette
			// of a sphere IS a circle of its own radius. Without a case here
			// the debug panel's hitbox overlay threw on any body carrying one
			// the moment the viewport was a 2D camera, which is every
			// `Camera2d` scene and the Entity overlay in all of them.
			case "Sphere": {
				const r = Math.abs(shape.radius);
				if (fill) {
					this.fillEllipse(shape.pos.x, shape.pos.y, r, r);
				} else {
					this.strokeEllipse(shape.pos.x, shape.pos.y, r, r);
				}
				break;
			}

			// Capsule3d — its XY outline, exact as a sphere's is: a rounded
			// rectangle whose corners are the capsule's radius
			case "Capsule3d": {
				const r = Math.abs(shape.radius);
				const h = shape.halfSegment + r;
				if (fill) {
					this.fillRoundRect(shape.pos.x - r, shape.pos.y - h, r * 2, h * 2, r);
				} else {
					this.strokeRoundRect(
						shape.pos.x - r,
						shape.pos.y - h,
						r * 2,
						h * 2,
						r,
					);
				}
				break;
			}

			// TriangleMesh3d — the rectangle around it in X and Y: its
			// triangles are a level's worth, and the overlay is of bounds
			case "TriangleMesh3d": {
				const b = shape.getBounds();
				if (fill) {
					this.fillRect(b.left, b.top, b.width, b.height);
				} else {
					this.strokeRect(b.left, b.top, b.width, b.height);
				}
				break;
			}

			// Rect or Bounds
			case "Rectangle":
			case "Bounds":
				if (fill) {
					this.fillRect(shape.left, shape.top, shape.width, shape.height);
				} else {
					this.strokeRect(shape.left, shape.top, shape.width, shape.height);
				}
				break;

			// Polygon or Line
			case "Polygon":
			case "Line":
				if (fill) {
					this.fillPolygon(shape);
				} else {
					this.strokePolygon(shape);
				}
				break;

			case "Ellipse":
				if (shape.angle !== 0) {
					this.save();
					this.translate(shape.pos.x, shape.pos.y);
					this.rotate(shape.angle);
					if (fill) {
						this.fillEllipse(0, 0, shape.radiusV.x, shape.radiusV.y);
					} else {
						this.strokeEllipse(0, 0, shape.radiusV.x, shape.radiusV.y);
					}
					this.restore();
				} else if (fill) {
					this.fillEllipse(
						shape.pos.x,
						shape.pos.y,
						shape.radiusV.x,
						shape.radiusV.y,
					);
				} else {
					this.strokeEllipse(
						shape.pos.x,
						shape.pos.y,
						shape.radiusV.x,
						shape.radiusV.y,
					);
				}
				break;

			// Point
			case "Point":
				this.strokePoint(shape.x, shape.y);
				break;

			default:
				throw new Error("Invalid geometry for fill/stroke");
		}
	}

	/**
	 * Fills the current path, or a shape, with the current color or gradient.
	 *
	 * With no argument, it fills the subpaths of the current path, built since
	 * {@link Renderer#beginPath}. With WebGL and WebGPU, those after the first are
	 * holes in it.
	 *
	 * With a shape, it fills that shape at once, as {@link Renderer#fillRect} does
	 * a rectangle, and the path is not drawn.
	 * @param {Rect|RoundRect|Polygon|Line|Ellipse|Bounds|Box3d|Sphere|Capsule3d|TriangleMesh3d} [shape] - the shape to fill, the current path if omitted
	 * @see [fill in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-fill)
	 */
	fill(shape) {
		this.stroke(shape, true);
	}

	/**
	 * tint the given image or canvas using the given color
	 * @param {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas} src - the source image to be tinted
	 * @param {Color|string} color - the color that will be used to tint the image
	 * @param {string} [mode="multiply"] - the composition mode used to tint the image
	 * @returns {HTMLCanvasElement|OffscreenCanvas} a new canvas or offscreencanvas (if supported) element representing the tinted image
	 */
	tint(src, color, mode = "multiply") {
		const attributes = {
			context: "2d",
			offscreenCanvas: true,
			transparent: true,
			antiAlias: this.settings.antiAlias,
		};
		const canvasTexture = new CanvasRenderTarget(
			src.width,
			src.height,
			attributes,
		);
		const context = canvasTexture.context;

		context.fillStyle = color instanceof Color ? color.toRGB() : color;
		context.fillRect(0, 0, src.width, src.height);

		context.globalCompositeOperation = mode;
		context.drawImage(src, 0, 0);
		context.globalCompositeOperation = "destination-atop";
		context.drawImage(src, 0, 0);

		return canvasTexture.canvas;
	}

	/**
	 * Clip the region anything drawn afterwards is confined to.
	 * Implemented by subclasses.
	 * @param {number} x - x position of the clipping rectangle
	 * @param {number} y - y position of the clipping rectangle
	 * @param {number} width - width of the clipping rectangle
	 * @param {number} height - height of the clipping rectangle
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	clipRect(x, y, width, height) {}

	/**
	 * Reset the current transform back to the identity matrix.
	 * Implemented by subclasses.
	 */
	resetTransform() {}

	/**
	 * Push the current transform / alpha / clip state onto an internal
	 * stack. Pair with {@link Renderer#restore}. Implemented by subclasses.
	 */
	save() {}

	/**
	 * Pop the topmost saved state from the stack, restoring transform,
	 * alpha and clip. Pair with {@link Renderer#save}. Implemented by
	 * subclasses.
	 */
	restore() {}

	/**
	 * Translate the current transform by `(x, y)`. Implemented by subclasses.
	 * @param {number} x - horizontal translation in pixels
	 * @param {number} y - vertical translation in pixels
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	translate(x, y) {}

	/**
	 * Rotate the current transform by `angle` (radians). Implemented by subclasses.
	 * @param {number} angle - rotation angle in radians
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	rotate(angle) {}

	/**
	 * Scale the current transform by `(x, y)`. Implemented by subclasses.
	 * @param {number} x - horizontal scale factor
	 * @param {number} y - vertical scale factor
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	scale(x, y) {}

	/**
	 * Multiply the current transform by a matrix, or by the six components of
	 * one. Implemented by subclasses.
	 * @param {Matrix2d|Matrix3d|number} a - a matrix, or the a component
	 * @param {number} [b] - the b component
	 * @param {number} [c] - the c component
	 * @param {number} [d] - the d component
	 * @param {number} [e] - the e component
	 * @param {number} [f] - the f component
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	transform(a, b, c, d, e, f) {}

	/**
	 * Set the renderer global alpha (0..1) for subsequent draw calls. It
	 * multiplies everything drawn, and is part of the state that
	 * {@link Renderer#save} and {@link Renderer#restore} keep. It is
	 * separate from the alpha of the colour given to {@link Renderer#setColor}:
	 * a fill or a stroke is drawn at both multiplied together, and an image
	 * at the global alpha (times the tint) alone.
	 * @param {number} alpha - opacity value in the [0..1] range
	 */
	setGlobalAlpha(alpha) {
		this.renderState.globalAlpha = alpha;
	}

	/**
	 * Return the renderer global alpha, as set by {@link Renderer#setGlobalAlpha}.
	 * @returns {number} global alpha value, in the [0..1] range
	 */
	getGlobalAlpha() {
		return this.renderState.globalAlpha;
	}

	/**
	 * The type of corners that are placed where two lines meet, as the HTML
	 * standard defines it for a 2D context. The three valid values are `"bevel"`,
	 * `"round"`, and `"miter"`. Other values are ignored.
	 *
	 * A filled triangle connects the two outer corners of the lines and the point
	 * where they join. The value controls whether anything else is rendered:
	 * - `"bevel"`: this is all that is rendered at joins.
	 * - `"round"`: an arc connecting the two corners is added, with the diameter
	 *   equal to the line width and the origin at the point of the join.
	 * - `"miter"`: a second triangle is added, continuing the outside edges of the
	 *   two lines until they intersect, if {@link Renderer#miterLimit} allows it.
	 *
	 * The start and the end of a path are joined once it is closed, with
	 * `closePath()`. It is part of the state {@link Renderer#save} and
	 * {@link Renderer#restore} keep: set in the `draw()` of a renderable, it does
	 * not change the others.
	 * @see [lineJoin in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-linejoin)
	 * @type {string}
	 * @default "miter"
	 * @example
	 * draw(renderer) {
	 *     renderer.setColor("#ffcc00");
	 *     renderer.lineWidth = 8;
	 *     renderer.lineJoin = "round";
	 *     renderer.strokeRect(20, 20, 100, 60);
	 * }
	 */
	get lineJoin() {
		return this.renderState.lineJoin;
	}

	set lineJoin(value) {
		if (value === "miter" || value === "round" || value === "bevel") {
			this.renderState.lineJoin = value;
		}
	}

	/**
	 * The miter limit ratio, as the HTML standard defines it for a 2D context:
	 * when {@link Renderer#lineJoin} is `"miter"`, the maximum allowed ratio of
	 * the miter length to half the line width. The miter length is the distance
	 * from the point where the join occurs to the intersection of the line edges
	 * on the outside of the join. A join that would exceed it is drawn as a
	 * `"bevel"`. The sharper the corner, the longer the miter.
	 *
	 * Values that are not finite values greater than zero are ignored. It is part
	 * of the state {@link Renderer#save} and {@link Renderer#restore} keep.
	 * @see [miterLimit in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-miterlimit)
	 * @type {number}
	 * @default 10
	 * @example
	 * // no point further than twice half the line width: right angles stay
	 * // pointed, corners sharper than 60 degrees are cut flat
	 * renderer.lineJoin = "miter";
	 * renderer.miterLimit = 2;
	 */
	get miterLimit() {
		return this.renderState.miterLimit;
	}

	set miterLimit(value) {
		if (Number.isFinite(value) && value > 0) {
			this.renderState.miterLimit = value;
		}
	}

	/**
	 * Fills a rectangle with the current color or gradient.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#rect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	fillRect(x, y, width, height) {}

	/**
	 * Draws the outline of a rectangle with the current color, at the current
	 * {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#rect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	strokeRect(x, y, width, height, fill) {}

	/**
	 * Fills a whole ellipse with the current color or gradient.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#ellipse}.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} w - its horizontal radius
	 * @param {number} h - its vertical radius
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	fillEllipse(x, y, w, h) {}

	/**
	 * Draws the outline of a whole ellipse with the current color, at the current
	 * {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#ellipse}.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} w - its horizontal radius
	 * @param {number} h - its vertical radius
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	strokeEllipse(x, y, w, h, fill) {}

	/**
	 * Draws a line between two points with the current color, at the current
	 * {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#lineTo}.
	 * @param {number} startX - the x axis of the start point
	 * @param {number} startY - the y axis of the start point
	 * @param {number} endX - the x axis of the end point
	 * @param {number} endY - the y axis of the end point
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	strokeLine(startX, startY, endX, endY) {}

	/**
	 * Draws a line between two points. It has no inside to fill: this is the same
	 * as {@link Renderer#strokeLine}.
	 * @param {number} startX - the x axis of the start point
	 * @param {number} startY - the y axis of the start point
	 * @param {number} endX - the x axis of the end point
	 * @param {number} endY - the y axis of the end point
	 */
	fillLine(startX, startY, endX, endY) {
		this.strokeLine(startX, startY, endX, endY);
	}

	/**
	 * Draws a point with the current color.
	 * @param {number} x - the x axis of the point
	 * @param {number} y - the y axis of the point
	 */
	strokePoint(x, y) {
		this.strokeLine(x, y, x + 1, y + 1);
	}

	/**
	 * Draws a point with the current color, the same as
	 * {@link Renderer#strokePoint}.
	 * @param {number} x - the x axis of the point
	 * @param {number} y - the y axis of the point
	 */
	fillPoint(x, y) {
		this.strokePoint(x, y);
	}

	/**
	 * Fills a rounded rectangle with the current color or gradient.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#roundRect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @param {number} radius - the radius of its corners
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	fillRoundRect(x, y, width, height, radius) {}

	/**
	 * Draws the outline of a rounded rectangle with the current color, at the
	 * current {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#roundRect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @param {number} radius - the radius of its corners
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	strokeRoundRect(x, y, width, height, radius, fill) {}

	/**
	 * Fills an arc or, over a full turn, a circle with the current color or
	 * gradient.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#arc}.
	 *
	 * An end angle before the start one wraps round, and a span of a full turn or
	 * more is the whole circle. A part of a circle is closed by a straight line
	 * between its ends with Canvas, and is a pie slice, from its center, with
	 * WebGL and WebGPU.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} radius - its radius
	 * @param {number} start - the start angle, in radians, clockwise from the positive x axis
	 * @param {number} end - the end angle, in radians, clockwise from the positive x axis
	 * @param {boolean} [antiClockwise=false] - go anti-clockwise from the start angle to the end angle
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	fillArc(x, y, radius, start, end, antiClockwise) {}

	/**
	 * Draws the outline of an arc or, over a full turn, a circle with the current
	 * color, at the current {@link Renderer#lineWidth}.
	 *
	 * It is drawn at once, without a path: to make it a part of a larger shape,
	 * use {@link Renderer#arc}.
	 *
	 * An end angle before the start one wraps round, and a span of a full turn or
	 * more is the whole circle.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} radius - its radius
	 * @param {number} start - the start angle, in radians, clockwise from the positive x axis
	 * @param {number} end - the end angle, in radians, clockwise from the positive x axis
	 * @param {boolean} [antiClockwise=false] - go anti-clockwise from the start angle to the end angle
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	strokeArc(x, y, radius, start, end, antiClockwise, fill) {}

	/**
	 * Fills a polygon with the current color or gradient.
	 * @param {Polygon} poly - the polygon
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	fillPolygon(poly) {}

	/**
	 * Draws the outline of a polygon with the current color, at the current
	 * {@link Renderer#lineWidth}.
	 * @param {Polygon} poly - the polygon
	 * @param {boolean} [fill=false] - fill the shape instead of outlining it
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	strokePolygon(poly, fill) {}

	/**
	 * Resets the current path. The path methods ({@link Renderer#moveTo},
	 * {@link Renderer#lineTo}, {@link Renderer#rect}, {@link Renderer#arc}…) then
	 * add to it, and {@link Renderer#fill} or {@link Renderer#stroke}, called
	 * without a shape, draws it: they are those of a 2D context.
	 *
	 * The methods with `fill` or `stroke` in their name, such as
	 * {@link Renderer#fillArc}, draw one shape at once instead. They may reset the
	 * current path: do not call one while building it.
	 * @see [beginPath in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-beginpath)
	 * @example
	 * // a pie: from its center, round, and back to it
	 * renderer.beginPath();
	 * renderer.moveTo(100, 100);
	 * renderer.arc(100, 100, 40, 0.5, Math.PI * 2 - 0.5);
	 * renderer.closePath();
	 * renderer.fill();
	 */
	beginPath() {}

	/**
	 * Creates a new subpath with the given point.
	 * @param {number} x - the x axis of the point
	 * @param {number} y - the y axis of the point
	 * @see [moveTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-moveto)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	moveTo(x, y) {}

	/**
	 * Adds the given point to the current subpath, connected to the previous one
	 * by a straight line.
	 *
	 * This draws nothing by itself: {@link Renderer#stroke}, called without a
	 * shape, draws the whole path. To draw a line at once, without a path, use
	 * {@link Renderer#strokeLine}.
	 * @param {number} x - the x axis of the point
	 * @param {number} y - the y axis of the point
	 * @see [lineTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-lineto)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	lineTo(x, y) {}

	/**
	 * Adds the given point to the current subpath, connected to the previous one
	 * by a quadratic Bézier curve with the given control point.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path.
	 * @param {number} cpx - the x axis of the control point
	 * @param {number} cpy - the y axis of the control point
	 * @param {number} x - the x axis of the end point
	 * @param {number} y - the y axis of the end point
	 * @see [quadraticCurveTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-quadraticcurveto)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	quadraticCurveTo(cpx, cpy, x, y) {}

	/**
	 * Adds the given point to the current subpath, connected to the previous one
	 * by a cubic Bézier curve with the given control points.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path.
	 * @param {number} cp1x - the x axis of the first control point
	 * @param {number} cp1y - the y axis of the first control point
	 * @param {number} cp2x - the x axis of the second control point
	 * @param {number} cp2y - the y axis of the second control point
	 * @param {number} x - the x axis of the end point
	 * @param {number} y - the y axis of the end point
	 * @see [bezierCurveTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-beziercurveto)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {}

	/**
	 * Adds an arc with the given control points and radius to the current subpath,
	 * connected to the previous point by a straight line. It rounds the corner at
	 * the first control point.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path.
	 * @param {number} x1 - the x axis of the first control point
	 * @param {number} y1 - the y axis of the first control point
	 * @param {number} x2 - the x axis of the second control point
	 * @param {number} y2 - the y axis of the second control point
	 * @param {number} radius - the radius of the arc
	 * @see [arcTo in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-arcto)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	arcTo(x1, y1, x2, y2, radius) {}

	/**
	 * Adds points to the current subpath such that the arc described by the
	 * circumference of the circle described by the arguments, starting at the
	 * given start angle and ending at the given end angle, going in the given
	 * direction (defaulting to clockwise), is added to the path, connected to the
	 * previous point by a straight line. An end angle before the start one wraps
	 * round, and a span of a full turn or more is the whole circle.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path. To
	 * draw one at once, without a path, use {@link Renderer#fillArc} or
	 * {@link Renderer#strokeArc}.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} radius - its radius
	 * @param {number} start - the start angle, in radians, clockwise from the positive x axis
	 * @param {number} end - the end angle, in radians, clockwise from the positive x axis
	 * @param {boolean} [antiClockwise=false] - go anti-clockwise from the start angle to the end angle
	 * @see [arc in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-arc)
	 * @example
	 * // half a disc, on two legs
	 * renderer.beginPath();
	 * renderer.moveTo(20, 80);
	 * renderer.arc(50, 50, 30, Math.PI, 0);
	 * renderer.lineTo(80, 80);
	 * renderer.stroke();
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	arc(x, y, radius, start, end, antiClockwise) {}

	/**
	 * Adds points to the current subpath such that the arc described by the
	 * circumference of the ellipse described by the arguments, starting at the
	 * given start angle and ending at the given end angle, going in the given
	 * direction (defaulting to clockwise), is added to the path, connected to the
	 * previous point by a straight line.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path. To
	 * draw one at once, without a path, use {@link Renderer#fillEllipse} or
	 * {@link Renderer#strokeEllipse}.
	 * @param {number} x - the x axis of its center
	 * @param {number} y - the y axis of its center
	 * @param {number} w - its horizontal radius
	 * @param {number} h - its vertical radius
	 * @param {number} rotation - how far the ellipse is turned clockwise, in radians
	 * @param {number} start - the start angle, in radians, clockwise from its own horizontal axis
	 * @param {number} end - the end angle, in radians, clockwise from its own horizontal axis
	 * @param {boolean} [antiClockwise=false] - go anti-clockwise from the start angle to the end angle
	 * @see [ellipse in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-ellipse)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	ellipse(x, y, w, h, rotation, start, end, antiClockwise) {}

	/**
	 * Adds a new closed subpath to the path, representing the given rectangle.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path. To
	 * draw one at once, without a path, use {@link Renderer#fillRect} or
	 * {@link Renderer#strokeRect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @see [rect in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-rect)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	rect(x, y, width, height) {}

	/**
	 * Adds a new closed subpath to the path, representing the given rounded
	 * rectangle.
	 *
	 * This draws nothing by itself: {@link Renderer#fill} or
	 * {@link Renderer#stroke}, called without a shape, draws the whole path. To
	 * draw one at once, without a path, use {@link Renderer#fillRoundRect} or
	 * {@link Renderer#strokeRoundRect}.
	 * @param {number} x - the x axis of its top left corner
	 * @param {number} y - the y axis of its top left corner
	 * @param {number} width - its width
	 * @param {number} height - its height
	 * @param {number} radii - the radius of its corners
	 * @see [roundRect in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-roundrect)
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	roundRect(x, y, width, height, radii) {}

	/**
	 * Marks the current subpath as closed, and starts a new subpath with a point
	 * the same as the start and end of the newly closed subpath. Its two ends are
	 * then joined as its other corners are, see {@link Renderer#lineJoin}.
	 * @see [closePath in the HTML standard](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-closepath)
	 */
	closePath() {}

	/**
	 * Draw an image, or a part of one, in the three forms a canvas has.
	 * Implemented by each renderer (`CanvasRenderer`, `WebGLRenderer`,
	 * `WebGPURenderer`).
	 * - `drawImage(image, dx, dy)`: the whole image, at its own size
	 * - `drawImage(image, dx, dy, dw, dh)`: the whole image, stretched into a
	 *   rectangle
	 * - `drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh)`: a part of the
	 *   image, into a rectangle
	 * @param {HTMLImageElement|SVGImageElement|HTMLVideoElement|HTMLCanvasElement|ImageBitmap|OffscreenCanvas|VideoFrame} image - the source image
	 * @param {number} sx - the left edge of the part, in the image. In the two short forms, where the image's left edge goes
	 * @param {number} sy - the top edge of the part, in the image. In the two short forms, where the image's top edge goes
	 * @param {number} [sw] - the width of the part. In the 5-argument form, the width the image is drawn at
	 * @param {number} [sh] - the height of the part. In the 5-argument form, the height the image is drawn at
	 * @param {number} [dx] - the left edge of the rectangle the part is drawn into
	 * @param {number} [dy] - the top edge of that rectangle
	 * @param {number} [dw] - its width
	 * @param {number} [dh] - its height
	 * @example
	 * // the image, at a place
	 * renderer.drawImage(image, dx, dy);
	 * // the image, stretched into a rectangle
	 * renderer.drawImage(image, dx, dy, dWidth, dHeight);
	 * // a part of the image, into a rectangle
	 * renderer.drawImage(image, sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight);
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {}

	/**
	 * A mask limits rendering elements to the shape and position of the given mask object.
	 * So, if the renderable is larger than the mask, only the intersecting part of the renderable will be visible.
	 * Mask are not preserved through renderer context save and restore.
	 * @param {Rect|RoundRect|Polygon|Line|Ellipse} [mask] - the shape defining the mask to be applied
	 * @param {boolean} [invert=false] - either the given shape should define what is visible (default) or the opposite
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	setMask(mask, invert) {}

	/**
	 * disable (remove) the rendering mask set through setMask.
	 * @see Renderer#setMask
	 */
	clearMask() {}

	/**
	 * set a coloring tint for sprite based renderables
	 * @param {Color} tint - the tint color
	 * @param {number} [alpha] - an alpha value to be applied to the tint
	 */
	setTint(tint, alpha = tint.alpha) {
		// global tint color
		this.currentTint.copy(tint);
		this.currentTint.alpha *= alpha;
	}

	/**
	 * clear the rendering tint set through setTint.
	 * @see Renderer#setTint
	 */
	clearTint() {
		// reset to default
		this.currentTint.setFloat(1.0, 1.0, 1.0, 1.0);
	}

	/**
	 * Set the current per-renderable depth value. GPU batchers (WebGL
	 * today, WebGPU once it lands) push it into the vertex stream as the
	 * `z` component of each vertex — a no-op under the default
	 * orthographic projection, used by a Camera3d (perspective, to scale and
	 * parallax sprites by distance, or orthographic, to place them in depth).
	 *
	 * Typically called automatically by `Renderable.preDraw` from the
	 * renderable's `depth` property. User code only needs to call this
	 * directly when emitting draw calls outside of a `Renderable.draw()`
	 * — e.g. from a custom `Container.draw()` override.
	 *
	 * Honored by the save/restore stack like `setTint` / `setColor`.
	 * @param {number} depth - the depth value to set
	 * @see Renderable#depth
	 */
	setDepth(depth) {
		// A sprite's depth rides into clip-space as `aVertex.z`. Under an
		// orthographic (2D) projection that z is a painter's sort key only — the
		// world is CPU-sorted on `pos.z` — and must stay out of clip-space, or a
		// large sort value (e.g. a `baseZ + pos.y` Y-sort, or `autoDepth` on a big
		// world) clips the sprite against near/far and it silently vanishes. A
		// perspective projection (Camera3d) genuinely uses z for parallax + depth,
		// so pass it through. Perspective ⇔ the projection's w-from-z term is
		// non-zero (`val[11] === -1`); orthographic leaves it 0. Gated here (once
		// per renderable) so the per-quad batcher hot path is untouched. Mesh
		// geometry z is unaffected — only this sprite/quad sort key is zeroed.
		// val[11] is the projection's z→w (perspective-divide) term: 0 ⇒ orthographic, non-zero ⇒ perspective.
		// An orthographic Camera3d has no such term but still draws a world in
		// depth (`_orthographic3d`, raised by the camera for its draw): its
		// sprites keep their depth too, except on screen-space (floating) draws,
		// the same test `Container` makes for its own depth
		const inDepth =
			this.projectionMatrix.val[11] !== 0 ||
			(this._orthographic3d === true && !(this._screenSpaceDepth > 0));
		this.currentDepth = inDepth ? depth : 0;
	}

	/**
	 * creates a Blob object representing the last rendered frame
	 * @param {string} [type="image/png"] - A string indicating the image format
	 * @param {number} [quality] - A Number between 0 and 1 indicating the image quality to be used when creating images using file formats that support lossy compression (such as image/jpeg or image/webp). A user agent will use its default quality value if this option is not specified, or if the number is outside the allowed range.
	 * @returns {Promise} A Promise returning a Blob object representing the last rendered frame
	 * @example
	 * renderer.convertToBlob().then((blob) => console.log(blob));
	 */
	toBlob(type = "image/png", quality) {
		return this.renderTarget.toBlob(type, quality);
	}

	/**
	 * creates an ImageBitmap object of the last frame rendered
	 * (not supported by standard Canvas)
	 * @param {string} [type="image/png"] - A string indicating the image format
	 * @param {number} [quality] - A Number between 0 and 1 indicating the image quality to be used when creating images using file formats that support lossy compression (such as image/jpeg or image/webp). A user agent will use its default quality value if this option is not specified, or if the number is outside the allowed range.
	 * @returns {Promise} A Promise returning an ImageBitmap.
	 * @example
	 * renderer.transferToImageBitmap().then((image) => console.log(image));
	 */
	toImageBitmap(type = "image/png", quality) {
		return this.renderTarget.toImageBitmap(type, quality);
	}

	/**
	 * returns a data URL containing a representation of the last frame rendered
	 * @param {string} [type="image/png"] - A string indicating the image format
	 * @param {number} [quality] - A Number between 0 and 1 indicating the image quality to be used when creating images using file formats that support lossy compression (such as image/jpeg or image/webp). A user agent will use its default quality value if this option is not specified, or if the number is outside the allowed range.
	 * @returns {Promise} A Promise returning a string containing the requested data URL.
	 * @example
	 * renderer.toDataURL().then((dataURL) => console.log(dataURL));
	 */
	toDataURL(type = "image/png", quality) {
		return this.renderTarget.toDataURL(type, quality);
	}

	/**
	 * Capture the current frame — everything drawn to the active framebuffer /
	 * canvas so far — into a {@link Texture2d}, on the GPU where possible (no
	 * `readPixels` round-trip). The fourth member of the {@link Renderer#toDataURL}
	 * / {@link Renderer#toBlob} / {@link Renderer#toImageBitmap} family — "the
	 * current frame as X" — and the only one whose result can stay GPU-resident,
	 * ready to feed a shader as a screen texture (water refraction, heat haze,
	 * frosted glass).
	 *
	 * Abstract on the base renderer: the concrete backends implement it —
	 * {@link WebGLRenderer#toFrameTexture} (a `copyTexImage2D` into a live GPU
	 * texture, bound as an extra sampler via {@link ShaderEffect#setTexture}) and
	 * {@link CanvasRenderer#toFrameTexture} (an offscreen-canvas copy, for family
	 * parity — custom shaders don't run under Canvas).
	 * @param {object} [options]
	 * @param {Texture2d|null} [options.target] - controls the destination: omit
	 *   for the shared renderer slot (default); pass a capture previously
	 *   returned by this method to refresh it in place; pass `null` to mint a
	 *   fresh, caller-owned capture
	 * @param {Bounds|{x: number, y: number, width: number, height: number}} [options.region] - capture
	 *   only this sub-region of the frame — a {@link Bounds} (or any
	 *   `{x, y, width, height}`); from a {@link Rect} pass `rect.getBounds()`.
	 *   NOTE the origin differs by backend: WebGL uses framebuffer coords
	 *   (**bottom-left** origin), Canvas uses **top-left** — relevant under
	 *   `video.AUTO`.
	 * @returns {Texture2d|null} a texture holding the captured frame, or `null`
	 *   when the backend has no device to capture with. The WebGPU renderer
	 *   returns null in that case and there is a spec pinning it, so this is the
	 *   honest contract: declaring a bare `Texture2d` here had every caller
	 *   skipping a check the implementation can require
	 * @example
	 * effect.setTexture("uScene", renderer.toFrameTexture());
	 */
	// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
	toFrameTexture(options) {
		throw new Error("toFrameTexture() is not implemented by this renderer");
	}
}

// Backing field for `Renderer.getWhitePixel()` — declared outside the
// class body so it's initialized to null at module load (static class
// fields aren't universally supported in our transpile target).
/**
 * @ignore
 * @internal
 */
Renderer._whitePixel = null;
