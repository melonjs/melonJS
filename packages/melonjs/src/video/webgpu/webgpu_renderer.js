import { warnOnce } from "../../lang/console.ts";
import Light2d from "../../lighting/light2d.ts";
import { shaderList } from "../../loader/cache.js";
import { Color, colorPool } from "../../math/color.ts";
import { Matrix3d } from "../../math/matrix3d.ts";
import { Bounds } from "../../physics/bounds.ts";
import { releaseShadowQuads } from "../../renderable/groundshadow.js";
import {
	CANVAS_ONRESIZE,
	emit,
	GAME_RESET,
	ONCONTEXT_LOST,
	ONCONTEXT_RESTORED,
	off,
	on,
	RENDER_TARGET_CHANGED,
} from "../../system/event.ts";
import {
	isAdvancedBlendMode,
	normalizeBlendMode,
	reportedBlendMode,
} from "../blendmodes.js";
import AmbientLightEffect from "../effects/ambientlight.js";
import BlendEffect from "../effects/blendEffect.js";
import { meshHostingBlocker } from "../effects/mesh_splice.js";
import RadialGradientEffect from "../effects/radialGradient.ts";
import { frameClampMode } from "../gpu/frame.js";
import { instanceRecordLayout } from "../gpu/instancerecord.ts";
import { meshAlwaysBlended, meshUsesLitPipeline } from "../gpu/meshmaterial.js";
import { TILELAYER_ORIENTATIONS } from "../gpu/tilelayer_orientation.js";
import { Gradient } from "../gradient.js";
import Renderer from "../renderer.js";
import RenderTargetPool from "../rendertarget/render_target_pool.js";
import WebGPURenderTarget from "../rendertarget/webgpurendertarget.js";
import { createAtlas, TextureAtlas } from "../texture/atlas.js";
import TextureCache from "../texture/cache.js";
import { dashPath, dashSegments } from "../utils/dash.js";
import { pointsBox } from "../utils/pixel_snap.js";
import {
	arcSweep,
	generateJoinCircles,
	generateTriangleFan,
} from "../utils/tessellation.js";
// pure CPU lighting math shared with the GL backend (published std140
// layout, no GL calls)
import {
	createLightUniformScratch,
	packLights,
} from "../webgl/lighting/pack.ts";
import WebGPULitMeshBatcher from "./batchers/lit_mesh_batcher.js";
import WebGPULitQuadBatcher from "./batchers/lit_quad_batcher.js";
import WebGPUMeshBatcher from "./batchers/mesh_batcher.js";
import WebGPUPrimitiveBatcher from "./batchers/primitive_batcher.js";
import WebGPUQuadBatcher from "./batchers/quad_batcher.js";
import WebGPUBatcher from "./batchers/webgpu_batcher.js";
import WebGPUBufferArena from "./buffer/arena.js";
import WebGPUUniformRing from "./buffer/uniformring.js";
import { buildEffectGPU } from "./effect_binding.js";
import WebGPUPipelineCache, { DEPTH_STENCIL_FORMAT } from "./pipeline/cache.js";
import TileLayerGPURenderer from "./renderers/tilelayer/tilelayer.js";
import { COMPRESSION_FEATURES } from "./texture/compressed.js";
import { WebGPUFrameTexture } from "./texture/frametexture.js";
import WebGPUTextureStore from "./texture/store.js";

/**
 * Every shape an instance record comes in, the one a run of meshes drawn as
 * a group uses first (`GROUP_LAYOUT`).
 * @ignore
 */
const INSTANCE_LAYOUTS = [
	instanceRecordLayout(true, false),
	instanceRecordLayout(false, false),
	instanceRecordLayout(false, true),
	instanceRecordLayout(true, true),
];

/**
 * The renderer's own batchers, whose states the warm-up knows.
 * @ignore
 */
const BUILT_IN_BATCHERS = new Set([
	"quad",
	"litQuad",
	"primitive",
	"mesh",
	"litMesh",
]);

/**
 * additional import for TypeScript
 * @import {ApplicationSettings} from "../../application/settings.ts";
 * @import {Ellipse} from "../../geometries/ellipse.ts";
 * @import {Line} from "../../geometries/line.ts";
 * @import {Matrix2d} from "../../math/matrix2d.ts";
 * @import {Polygon} from "../../geometries/polygon.ts";
 * @import {Rect} from "../../geometries/rectangle.ts";
 * @import {RoundRect} from "../../geometries/roundrect.ts";
 * @import ShaderEffect from "../effects/shadereffect.js";
 * @import Texture2d from "../texture/texture2d.ts";
 * @import {Box3d} from "../../geometries/box3d.ts";
 * @import {Sphere} from "../../geometries/sphere.ts";
 */
// scratch matrix for the affine-components form of transform()
const tempMatrix = new Matrix3d();
// scratch: the projection saved across a blitEffect quad
const blitSavedProjection = new Matrix3d();

/**
 * Resolve the depth half of a pass's load/store ops — split out pure so the
 * single-clear-per-target-per-frame policy is unit-testable without a
 * device. Until the first mesh ever draws, the ops are the original
 * clear/discard pair: the depth half costs pure-2D applications nothing and
 * their passes stay byte-identical. Once the mesh path is active, depth
 * persists across pass restarts (load/store — the GL parity where the depth
 * buffer survives mid-frame stencil clears and captures) and clears only
 * where a clear is armed: frame start, render-target change, or a fresh
 * attachment (whose "load" would read zeros and fail every LEQUAL test).
 * @param {boolean} meshDepthActive - whether drawMesh has ever run
 * @param {boolean} pendingDepthClear - whether a depth clear is armed
 * @returns {{depthLoadOp: string, depthStoreOp: string}} the pass ops
 * @ignore
 * @internal
 */
export function resolveDepthOps(meshDepthActive, pendingDepthClear) {
	if (meshDepthActive !== true) {
		return { depthLoadOp: "clear", depthStoreOp: "discard" };
	}
	return {
		depthLoadOp: pendingDepthClear === true ? "clear" : "load",
		depthStoreOp: "store",
	};
}

/**
 * The **experimental** WebGPU renderer.
 *
 * The asynchronous bootstrap — `getContext("webgpu")` at construction, then
 * adapter/device negotiation and canvas configuration in
 * {@link WebGPURenderer#init} (the reason {@link Application#init} is
 * asynchronous at all) — plus the core 2D frame pipeline: one command
 * encoder and one render pass per frame, opened by {@link
 * WebGPURenderer#clear} and submitted by {@link WebGPURenderer#flush}, with
 * a `depth24plus-stencil8` attachment carried from day one (the stencil
 * half serves masks; the depth half is reserved for the mesh path).
 *
 * It is **opt-in only**: `renderer: video.WEBGPU` (or the `#webgpu` URI
 * fragment). `video.AUTO` never selects it, and will not until it reaches
 * feature parity with the WebGL backend.
 * @augments Renderer
 * @category Rendering
 */
export default class WebGPURenderer extends Renderer {
	/**
	 * @param {ApplicationSettings} options - The renderer parameters
	 */
	constructor(options) {
		// parent constructor — acquires the GPUCanvasContext handle
		// (synchronous; throws when WebGPU is unavailable, which
		// `Application.init()` surfaces as a rejection)
		super(Object.assign(options, { context: "webgpu" }));

		/**
		 * The WebGPU adapter, set once {@link WebGPURenderer#init} resolves.
		 * @type {GPUAdapter|undefined}
		 * @readonly
		 */
		this.adapter = undefined;

		/**
		 * The WebGPU device, set once {@link WebGPURenderer#init} resolves.
		 * @type {GPUDevice|undefined}
		 * @readonly
		 */
		this.device = undefined;

		/**
		 * The WebGPU canvas context
		 * @type {GPUCanvasContext}
		 */
		this.context = this.renderTarget.context;

		/**
		 * The preferred canvas texture format reported by the platform,
		 * set once {@link WebGPURenderer#init} resolves.
		 * @type {string|undefined}
		 * @readonly
		 */
		this.preferredFormat = undefined;

		/**
		 * The format the presentation surface was actually CONFIGURED with,
		 * as opposed to the one the system prefers.
		 *
		 * The two are the same until `hdrOutput` is granted, when this
		 * becomes `"rgba16float"` so values above 1 survive the last step
		 * instead of clamping. Everything that targets the canvas has to
		 * follow it — the pipelines recorded into a canvas pass, the canvas
		 * MSAA texture, and a capture taken from the canvas — while OFFSCREEN
		 * targets keep their own formats and are unaffected.
		 * @type {string|undefined}
		 * @ignore
		 * @internal
		 */
		this.canvasFormat = undefined;

		// there is no renderer to draw with until init() resolves
		this.isContextValid = false;

		// set the renderer type
		this.type = "WebGPU";

		// user-supplied shaders for this backend are WGSL. GLSL consumers
		// (ShaderEffect bodies, {vertex, fragment} shader assets) key off
		// this and correctly refuse to hand this backend GLSL source
		/** @type {"glsl"|"wgsl"|null} */
		this.shaderLanguage = "wgsl";

		// capability flags describe what the backend can DO today

		// orthogonal tile layers draw through the WGSL shader tile path
		this.supportsShaderTileLayers = true;
		// the mesh tier: depth-tested drawing (the depth half of the shared
		// attachment) and retained model-space mesh geometry — Camera3d
		// scenes take the uniforms-only drawMesh(mesh, modelMatrix) path
		this.supportsDepthBuffer = true;
		this.supportsRetainedMesh = true;
		this.supportsInstancing = true;
		// (`maxTextureSize` is the device's, once there is one: see `init`)
		// `rgba16float` is renderable, blendable and filterable in core
		// WebGPU, with no optional feature to request and nothing to probe —
		// unlike WebGL2, where it takes an extension that some drivers do
		// not ship. So this is a constant rather than a capability query,
		// and the honest answer is yes.
		this.supportsFloatTargets = true;
		// through the public door, same as the WebGL backend: one path for
		// the startup setting and for a runtime toggle. `preferredFormat` is
		// not known until `init()` negotiates the surface, so this settles
		// the FLAG now and `init()` calls it again to settle the format.
		this.setHDR(this.settings.hdr === true);
		// and the tone curve, now that the shader language is known
		this._resolveToneMapping();
		// presentation is settled again by init(), once the surface exists
		this.setHDROutput(this.settings.hdrOutput === true);
		// lazy orientation-specific GPU tilemap renderers, by orientation
		// (device-scoped: dropped on device loss, rebuilt on first use)
		/** @ignore
		 * @internal */
		this.tileLayerRenderers = new Map();

		// create a texture cache
		/**
		 * @ignore
		 * @internal
		 */
		this.cache = new TextureCache(this);

		// the model/view matrix lives in the base-owned RenderState — same
		// aliasing as the WebGL backend
		this.currentTransform = this.renderState.currentTransform;

		// active Gradient (setColor(Gradient)) — honored on fillRect via
		// the Canvas-baked gradient texture, and on arbitrary shapes by
		// clipping that baked rect through the stencil (gradientMask)
		/** @ignore
		 * @internal */
		this.currentGradient = null;

		// scratch vertices for fillRect (2 triangles) and fillPolygon
		/** @ignore
		 * @internal */
		this.rectTriangles = Array.from({ length: 6 }, () => {
			return { x: 0, y: 0 };
		});
		/** @ignore
		 * @internal */
		this.polyVerts = [];
		// scratch bounds for the clipRect screen-space AABB derivation
		/** @ignore
		 * @internal */
		this.clipAABB = new Bounds();
		// the stencil reference the masked render phase compares against
		/** @ignore
		 * @internal */
		this.maskVisibleRef = 0;

		/**
		 * the batchers registered with this renderer, by name
		 * @type {Map<string, object>}
		 * @ignore
		 * @internal
		 */
		this.batchers = new Map();

		/**
		 * the currently active batcher
		 * @ignore
		 * @internal
		 */
		this.currentBatcher = null;

		// GPU-facing infrastructure, created by init() once a device exists
		/** @ignore
		 * @internal */
		this.pipelineCache = null;
		/** @ignore
		 * @internal */
		this.vertexArena = null;
		// per-frame index regions for the accumulated mesh path
		/** @ignore
		 * @internal */
		this.indexArena = null;
		/** @ignore
		 * @internal */
		this.uniformRing = null;
		/** @ignore
		 * @internal */
		this.textureStore = null;

		// per-frame recording state
		/** @ignore
		 * @internal */
		this.commandEncoder = null;
		/** @ignore
		 * @internal */
		this.renderPass = null;
		// the active offscreen render target (null = the canvas). Retargeting
		// is a pass break: the next pass opens on the target's color view.
		/** @ignore
		 * @internal */
		this.currentRenderTarget = null;

		/**
		 * Advanced-blend state — the WebGPU twin of the WebGL bracket, and
		 * deliberately the same shape. The six CSS modes fixed-function
		 * cannot express are composited by capturing the destination,
		 * rendering the draw to an offscreen target, then blitting that
		 * through {@link BlendEffect}. All lazily created.
		 *
		 * `_advancedBlendBusy` is a DEPTH, not a flag: the bracket nests
		 * inside itself (the composite blit re-enters `setBatcher`).
		 *
		 * One documented difference from WebGL: masks need no handling here.
		 * `beginPass` attaches the shared depth/stencil texture whatever the
		 * current target is, so an armed mask clips the offscreen draw
		 * directly — where the GL backend has to disable the test (its
		 * offscreen FBO owns a separate, zeroed stencil) and let the
		 * composite carry the clip instead. Same result, different route.
		 * @ignore
		 * @internal
		 */
		this._advancedBlendEffect = undefined;
		/**
		 * @ignore
		 * @internal
		 */
		this._advancedBlendCapture = undefined;
		/**
		 * @ignore
		 * @internal
		 */
		this._advancedBlendTarget = undefined;
		/**
		 * @ignore
		 * @internal
		 */
		this._advancedBlendOpen = false;
		/**
		 * @ignore
		 * @internal
		 */
		this._advancedBlendBusy = 0;
		/**
		 * a mesh is being drawn that neither tests nor writes depth, which an
		 * advanced blend mode can bracket as it does a sprite
		 * @ignore
		 * @internal
		 */
		this._flatMeshDraw = false;
		/**
		 * @ignore
		 * @internal
		 */
		this._advancedBlendParent = null;

		// consumed as the next pass's colorLoadOp "clear" (fresh target)
		/** @ignore
		 * @internal */
		this.pendingColorClear = false;
		/** @ignore
		 * @internal */
		this.pendingClearValue = null;
		/** @ignore
		 * @internal */
		this.pendingStencilClear = false;
		// consumed as the next pass's depthLoadOp "clear" once the mesh path
		// is active — armed at frame start, on render-target changes and on
		// depth-attachment recreation (single clear per target per frame,
		// the GL mesh-mode policy)
		/** @ignore
		 * @internal */
		this.pendingDepthClear = false;
		// sticky: flips true on the first drawMesh ever and stays — before
		// that, every pass keeps the original clear/discard depth ops and
		// pure-2D applications see zero change
		/** @ignore
		 * @internal */
		this.meshDepthActive = false;
		// the split-screen camera viewport (top-left origin, canvas passes
		// only) — null = full target. Persists across frames like gl.viewport
		/** @ignore
		 * @internal */
		this.viewportRect = null;
		// the canvas GPUTexture handle of the current frame — kept beside its
		// view because captureFrame copies from the TEXTURE, not the view
		/** @ignore
		 * @internal */
		this.frameTexture = null;
		// the shared frame-capture slot (screen_texture builtin), lazy
		/** @ignore
		 * @internal */
		this.captureTexture = undefined;
		// 1×1 transparent stand-in bound where a declared texture has no
		// source yet (never-captured screen_texture, unset setTexture slot)
		/** @ignore
		 * @internal */
		this.stubTexture = null;
		// per-depth projection save slots for nested post-effect passes
		/** @ignore
		 * @internal */
		this.effectProjectionStack = [];

		/**
		 * The opacity each (possibly nested) post-effect pass was begun
		 * under, by depth: the pass draws its content opaque, and the last
		 * blit of a renderable's chain composites it at this.
		 * @type {number[]}
		 * @ignore
		 * @internal
		 */
		this.effectAlphaStack = [];
		/** @ignore
		 * @internal */
		this.effectPassDepth = 0;
		// per-bind effect uniform snapshots (created by init)
		/** @ignore
		 * @internal */
		this.effectUniformArena = null;
		// monotonically increasing frame id — the texture store uses it to
		// detect same-frame content changes that need a fresh texture
		/** @ignore
		 * @internal */
		this.frameId = 0;
		// GPUTextures replaced mid-frame: destroying them immediately would
		// invalidate draws already recorded against them (submit rejects the
		// whole command buffer) — they retire at frame end, after submit
		/** @ignore
		 * @internal */
		this.retiredTextures = [];
		// the views made over those textures, so the batchers can drop what
		// they cached over them once the textures are destroyed
		/** @ignore
		 * @internal */
		this.retiredViews = [];
		// the lineWidth value written into the current frame-globals slot —
		// the primitive batcher compares against THIS (not its own cache)
		// because clear() rewrites the slot every frame
		/** @ignore
		 * @internal */
		this.currentFrameLineWidth = 1;
		/** @ignore
		 * @internal */
		this.frameTextureView = null;
		/** @ignore
		 * @internal */
		this.depthTexture = null;
		// MSAA state (antiAlias: true): canvas passes render into a shared
		// multisampled color texture resolving into the canvas view, with a
		// matching multisampled depth-stencil twin. Offscreen render targets
		// stay single-sampled — GL parity, where only the default
		// framebuffer is ever antialiased and pool FBOs are not.
		/** @ignore
		 * @internal */
		this.canvasSampleCount = 1;
		/** @ignore
		 * @internal */
		this.msaaColorTexture = null;
		/** @ignore
		 * @internal */
		this.msaaColorView = null;
		/** @ignore
		 * @internal */
		this.msaaDepthTexture = null;
		/** @ignore
		 * @internal */
		this.currentPipeline = null;
		/** @ignore
		 * @internal */
		this.currentFrameBinding = null;
		/** @ignore
		 * @internal */
		this.scissorActive = false;
		// premultiplied-alpha flag mirrored from setBlendMode (pipeline key)
		/** @ignore
		 * @internal */
		this.premultipliedAlpha = true;
		// stencil mode consulted by the pipeline lookup: "none"|"write"|"test"
		/** @ignore
		 * @internal */
		this.stencilMode = "none";

		// reset the renderer on game reset (stored so destroy() can
		// unsubscribe — a rejected-then-retried `Application.init()`
		// constructs a fresh renderer per attempt, and the event bus must
		// not pin every abandoned one for the page's lifetime)
		this.onGameReset = () => {
			this.reset();
		};
		on(GAME_RESET, this.onGameReset);

		// keep the depth-stencil attachment sized with the canvas
		this.onCanvasResize = () => {
			if (typeof this.device !== "undefined") {
				this.flush();
				this.createDepthTexture();
			}
			// a stored split-screen viewport was un-flipped against the OLD
			// canvas height — drop it, like the GL resize path's
			// setViewport(0, 0, width, height); cameras re-set theirs next
			// frame
			this.viewportRect = null;
		};
		on(CANVAS_ONRESIZE, this.onCanvasResize);
	}

	/**
	 * Negotiate the GPU adapter and device, configure the canvas context,
	 * and build the GPU-facing infrastructure (pipeline cache, buffer
	 * arenas, depth-stencil attachment). Awaited by {@link Application#init}
	 * right after construction — a WebGPU device cannot be acquired
	 * synchronously, which is what this hook exists for.
	 * @override
	 * @returns {Promise<void>} resolves once the device is configured
	 * @throws {Error} (as a rejection) when WebGPU is unavailable or no
	 * suitable adapter is found
	 */
	async init() {
		// idempotent while the device is live: Application.init()'s AUTO
		// case awaits a full init during backend negotiation, then its
		// common path awaits init again on the winner — a second
		// negotiation would leak the first device. (restoreDevice clears
		// `device` before re-running, so the restore path passes through.)
		if (typeof this.device !== "undefined" && this.isContextValid === true) {
			return;
		}
		const gpu = globalThis.navigator?.gpu;
		if (typeof gpu === "undefined") {
			throw new Error(
				"WebGPU is not available in this environment (no `navigator.gpu`)",
			);
		}

		// WebGPU's GPUPowerPreference enum has no "default" member (the
		// WebGL vocabulary melonJS settings use) — omit the hint entirely
		// unless one of the two valid values was explicitly asked for
		const { powerPreference } = this.settings;
		const adapter = await gpu.requestAdapter(
			powerPreference === "high-performance" || powerPreference === "low-power"
				? { powerPreference }
				: undefined,
		);
		if (adapter === null) {
			throw new Error(
				"WebGPU: no suitable GPUAdapter found (adapter request returned null)",
			);
		}
		// the WebGPU analogue of GL's failIfMajorPerformanceCaveat: a
		// fallback adapter is software rendering — reject it when the app
		// asked for hardware-or-nothing (under AUTO this falls through to
		// the WebGL candidate, which honors the same setting)
		if (
			this.settings.failIfMajorPerformanceCaveat === true &&
			adapter.isFallbackAdapter === true
		) {
			throw new Error(
				"WebGPU: only a fallback (software) adapter is available and failIfMajorPerformanceCaveat is set",
			);
		}
		this.adapter = adapter;

		// request the compressed-texture families the adapter offers, so
		// the loader's dds/ktx/pvr/pkm assets can upload natively
		this.device = await adapter.requestDevice({
			requiredFeatures: COMPRESSION_FEATURES.filter((feature) => {
				return adapter.features.has(feature);
			}),
		});
		this.maxTextureSize =
			this.device.limits?.maxTextureDimension2D ?? this.maxTextureSize;

		// identify the driver in the console header, same as the WebGL
		// backend does through its debug-renderer-info strings. The
		// GPUAdapterInfo fields are heavily redacted for anti-fingerprinting:
		// `description` / `device` are usually empty, and vendor/architecture
		// can repeat one token (Safari on Apple Silicon reports "apple" for
		// both) — prefer the richest non-empty field, dedupe the rest
		const info = adapter.info;
		if (typeof info !== "undefined") {
			this.GPURenderer =
				info.description ||
				info.device ||
				[...new Set([info.vendor, info.architecture].filter(Boolean))].join(
					" ",
				) ||
				undefined;
			// the GL backend's GPUVendor twin (debug-renderer-info UNMASKED_VENDOR)
			this.GPUVendor = info.vendor || undefined;
		}

		// a lost device is this backend's context loss. `device.lost`
		// settles exactly once, including on an explicit `destroy()` —
		// only announce losses the application did not ask for, then
		// attempt a transparent recovery on a fresh device
		void this.device.lost.then((lossInfo) => {
			if (lossInfo.reason !== "destroyed") {
				this.isContextValid = false;
				emit(ONCONTEXT_LOST, this);
				void this.restoreDevice().catch((err) => {
					console.warn("WebGPU device restore failed:", err);
				});
			}
		});

		this.preferredFormat = gpu.getPreferredCanvasFormat();
		// the fallback half of `_colorFormat` is only knowable now
		this._resolveColorFormat();
		this._configureCanvas();

		// GPU-facing infrastructure, in dependency order
		this.pipelineCache = new WebGPUPipelineCache(
			this.device,
			this.canvasFormat,
		);
		this.uniformRing = new WebGPUUniformRing(
			this.device,
			this.pipelineCache.frameLayout,
			this.pipelineCache.clearFrameLayout,
		);
		this.vertexArena = new WebGPUBufferArena(this.device, {
			label: "melonJS vertex arena",
		});
		this.effectUniformArena = new WebGPUBufferArena(this.device, {
			label: "melonJS effect uniform arena",
			usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
			pageSize: 64 << 10,
		});
		this.indexArena = new WebGPUBufferArena(this.device, {
			label: "melonJS index arena",
			usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
		});
		this.textureStore = new WebGPUTextureStore(this);
		// antiAlias maps to 4× MSAA on canvas passes (the GL context's
		// antialias flag equivalent); 4× is universally supported for the
		// canvas and depth formats
		this.canvasSampleCount = this.settings.antiAlias === true ? 4 : 1;
		this.pipelineCache.sampleCount = this.canvasSampleCount;
		this.createDepthTexture();

		// register the built-in batchers (device-dependent, so here rather
		// than the constructor — a device-loss restore re-runs this path).
		// A custom batcher override rides the quad/primitive slots exactly
		// like the WebGL renderer's constructor — `addBatcher` rejects a
		// non-WebGPUBatcher class loudly, so a GL-only custom batcher fails
		// with a clear message instead of mid-draw
		if (this.batchers.size === 0) {
			const CustomBatcher = this.settings.batcher || this.settings.compositor;
			this.addBatcher(
				new (CustomBatcher || WebGPUQuadBatcher)(this),
				"quad",
				true,
			);
			this.addBatcher(
				new (CustomBatcher || WebGPUPrimitiveBatcher)(this),
				"primitive",
			);
			if (!CustomBatcher) {
				this.addBatcher(new WebGPULitQuadBatcher(this), "litQuad");
			}
			this.addBatcher(new WebGPUMeshBatcher(this), "mesh");
			this.addBatcher(new WebGPULitMeshBatcher(this), "litMesh");
		}

		// apply the configured blend mode up front (the GL constructor's
		// parity): before the first GAME_RESET, out-of-bracket draws (unit
		// tests, pre-stage drawing) would otherwise run on RenderState's
		// "none" default with blending disabled
		this.setBlendMode(this.settings.blendMode);

		this.isContextValid = true;
	}

	/**
	 * (re)create the shared depth-stencil attachment. Defaults to the canvas
	 * size; `beginPass` passes the active target's size because every
	 * attachment of a pass must have identical dimensions (in the 2D flow
	 * all targets are canvas-sized, so this recreates nothing per frame).
	 * @param {number} [width] - required width (defaults to the canvas)
	 * @param {number} [height] - required height (defaults to the canvas)
	 * @ignore
	 * @internal
	 */
	createDepthTexture(width, height, sampleCount = 1) {
		const canvas = this.getCanvas();
		width = Math.max(1, width ?? canvas.width);
		height = Math.max(1, height ?? canvas.height);
		// single-sampled and multisampled passes each keep their own
		// attachment (a pass's attachments must share one sample count)
		const slot = sampleCount > 1 ? "msaaDepthTexture" : "depthTexture";
		const current = this[slot];
		if (current && current.width === width && current.height === height) {
			return;
		}
		if (current) {
			// recorded passes may reference the old attachment — retire it
			this.retireTexture(current);
		}
		this[slot] = this.device.createTexture({
			label: `melonJS depth-stencil${sampleCount > 1 ? " msaa" : ""}`,
			size: [width, height],
			format: DEPTH_STENCIL_FORMAT,
			sampleCount,
			usage: GPUTextureUsage.RENDER_ATTACHMENT,
		});
		// a fresh attachment read with a "load" op is all zeros — every
		// LEQUAL test would fail — so recreation always arms a depth clear
		this.pendingDepthClear = true;
	}

	/**
	 * (re)create the shared multisampled color texture canvas passes render
	 * into (resolved into the canvas view at every pass end).
	 * @param {number} width - required width in pixels
	 * @param {number} height - required height in pixels
	 * @ignore
	 * @internal
	 */
	createMsaaColorTexture(width, height) {
		const current = this.msaaColorTexture;
		if (current && current.width === width && current.height === height) {
			return;
		}
		if (current) {
			this.retireTexture(current);
		}
		this.msaaColorTexture = this.device.createTexture({
			label: "melonJS msaa color",
			size: [width, height],
			// it resolves INTO the canvas, so it must match what the canvas
			// was configured with, not what the system prefers
			format: this.canvasFormat,
			sampleCount: this.canvasSampleCount,
			usage: GPUTextureUsage.RENDER_ATTACHMENT,
		});
		this.msaaColorView = this.msaaColorTexture.createView();
	}

	/**
	 * Begin the frame: reset the per-frame allocators, acquire the canvas
	 * texture, and open the frame's command encoder and render pass with a
	 * clear load — the WebGPU realization of `gl.clearColor + gl.clear`.
	 * Called by `Application.draw()` at the top of every frame.
	 * @override
	 */
	clear() {
		if (typeof this.device === "undefined") {
			return;
		}
		const canvas = this.getCanvas();
		if (canvas.width === 0 || canvas.height === 0) {
			return;
		}

		// a pass still open here means the previous frame aborted between
		// clear() and flush() (an exception mid-draw) — drop it, un-submitted
		if (this.renderPass !== null) {
			this.abandonFrame();
		}

		this.vertexArena.reset();
		this.indexArena.reset();
		this.uniformRing.reset();
		this.effectUniformArena.reset();
		this.frameId++;
		// from here to the submit, a pipeline built on demand is a compile
		// paid inside the frame — the cache counts those
		this.pipelineCache.inFrame = true;
		// a frame always begins on the canvas, outside any effect bracket
		// (an exception that escaped between begin/endPostEffect last frame
		// must not leave the projection stack wound up)
		this.currentRenderTarget = null;
		this.pendingColorClear = false;
		this.effectPassDepth = 0;
		this._renderTargetPool?.reset?.();
		// clear() also resets the stroke line width, like the GL backend
		this.lineWidth = 1;
		this.stencilMode = "none";
		this.maskLevel = 0;

		const [r, g, b, a] = this._clearValueOf(this.backgroundColor);
		// frame start clears every attachment half, depth included
		this.pendingDepthClear = true;
		this.beginPass({
			colorLoadOp: "clear",
			clearValue: { r, g, b, a },
			stencilLoadOp: "clear",
		});

		// the frame's first frame-globals slot
		this.pushFrameGlobals();

		// a new frame is a new render pass on the active target — same
		// per-frame signal the WebGL backend emits from its clear()
		// the event payload is the RENDERER on every other emitter (both
		// backends), and subscribers filter on `emitter === this.renderer`
		emit(RENDER_TARGET_CHANGED, this);
	}

	/**
	 * open a render pass on the current frame's encoder (creating the
	 * encoder and acquiring the canvas texture on first use this frame)
	 * @param {object} [opts] - load operations for the pass
	 * @ignore
	 * @internal
	 */
	beginPass(opts = {}) {
		if (this.commandEncoder === null) {
			this.commandEncoder = this.device.createCommandEncoder({
				label: "melonJS frame",
			});
		}
		// the pass's color attachment: the active render target's view, or
		// the canvas texture (acquired once per frame)
		let colorView;
		const target = this.currentRenderTarget;
		if (target !== null) {
			colorView = target.colorView;
		} else {
			if (this.frameTextureView === null) {
				this.frameTexture = this.context.getCurrentTexture();
				this.frameTextureView = this.frameTexture.createView();
			}
			colorView = this.frameTextureView;
		}
		// a retarget with a pending clear opens with a clearing load — the
		// WebGPU analogue of clearRenderTarget, no clearing draw needed
		let colorLoadOp = opts.colorLoadOp;
		let clearValue = opts.clearValue;
		let stencilLoadOp = opts.stencilLoadOp;
		if (typeof colorLoadOp === "undefined" && this.pendingColorClear) {
			colorLoadOp = "clear";
			clearValue = this.pendingClearValue ?? { r: 0, g: 0, b: 0, a: 0 };
			if (typeof stencilLoadOp === "undefined" && this.pendingStencilClear) {
				stencilLoadOp = "clear";
			}
		}
		this.pendingColorClear = false;
		this.pendingClearValue = null;
		this.pendingStencilClear = false;
		// every attachment of a pass must have identical dimensions AND one
		// sample count — canvas passes are multisampled when antiAlias is
		// on (resolving into the canvas view), and post-effect CAPTURE
		// targets carry their own sample count (resolving into their
		// sampleable texture) so MSAA survives the offscreen detour;
		// ping-pong intermediates stay single-sampled
		const [width, height] = this.getTargetSize();
		const sampleCount =
			target === null ? this.canvasSampleCount : (target.sampleCount ?? 1);
		this.createDepthTexture(width, height, sampleCount);
		// every pipeline recorded into this pass must declare its count AND
		// its colour format — the cache keys on both, so the variants
		// coexist compiled. Under `hdr` the camera's targets are half-float
		// while the canvas stays at the surface format, so a frame genuinely
		// switches format mid-flight and a pipeline built for the wrong one
		// fails validation on every draw.
		this.pipelineCache.sampleCount = sampleCount;
		this.pipelineCache.format =
			target === null
				? this.canvasFormat
				: (target.format ?? this.preferredFormat);
		let colorAttachment;
		if (sampleCount > 1) {
			let msaaView;
			if (target === null) {
				this.createMsaaColorTexture(width, height);
				msaaView = this.msaaColorView;
			} else {
				// the target owns its multisampled half (a shared one would
				// hand another target's stored samples to a load-back when
				// nested effect brackets interleave passes)
				msaaView = target.msaaView;
			}
			colorAttachment = {
				view: msaaView,
				// resolved into the sampleable view at every pass end;
				// samples are stored so mid-frame restarts can load them back
				resolveTarget: colorView,
				loadOp: colorLoadOp ?? "load",
				clearValue,
				storeOp: "store",
			};
		} else {
			colorAttachment = {
				view: colorView,
				loadOp: colorLoadOp ?? "load",
				clearValue,
				storeOp: "store",
			};
		}
		// resolve AFTER createDepthTexture — a recreation arms the clear
		const { depthLoadOp, depthStoreOp } = resolveDepthOps(
			this.meshDepthActive,
			this.pendingDepthClear,
		);
		this.pendingDepthClear = false;
		this.renderPass = this.commandEncoder.beginRenderPass({
			label: "melonJS pass",
			colorAttachments: [colorAttachment],
			depthStencilAttachment: {
				view: (sampleCount > 1
					? this.msaaDepthTexture
					: this.depthTexture
				).createView(),
				depthLoadOp,
				depthClearValue: 1.0,
				depthStoreOp,
				stencilLoadOp: stencilLoadOp ?? "load",
				stencilClearValue: 0,
				stencilStoreOp: "store",
			},
		});
		this.applyViewport();
		this.applyScissor();
		// a new pass resets the stencil reference to 0 — re-apply the mask
		// reference so content masked ACROSS a pass restart (post-effect
		// retargets, captures) keeps testing against the right level
		this.renderPass.setStencilReference(this.maskVisibleRef);
		// pipeline/bind state does not carry across passes
		this.currentPipeline = null;
	}

	/**
	 * pixel dimensions of the active draw destination — the current render
	 * target, or the canvas
	 * @returns {[number, number]} [width, height]
	 * @ignore
	 * @internal
	 */
	getTargetSize() {
		const target = this.currentRenderTarget;
		if (target !== null) {
			return [target.width, target.height];
		}
		const canvas = this.getCanvas();
		return [canvas.width, canvas.height];
	}

	/**
	 * Switch the active draw destination — a pass break under the recording
	 * model: pending vertices drain, the open pass ends, and the next pass
	 * (opened lazily by `ensurePass`) targets the given render target's
	 * color view, or the canvas when `target` is null.
	 * @param {import("../rendertarget/webgpurendertarget.js").default|null} target - the render target, or null for the canvas
	 * @param {object} [options] - retarget options
	 * @param {boolean} [options.clear=false] - open the next pass with a clearing color load
	 * @ignore
	 * @internal
	 */
	setRenderTarget(target, options = {}) {
		this.currentBatcher?.flush();
		if (this.renderPass !== null) {
			this.renderPass.end();
			this.renderPass = null;
		}
		this.currentRenderTarget = target ?? null;
		this.pendingColorClear =
			options.clear === true || (target?.pendingClear ?? false);
		this.pendingClearValue = options.clearValue ?? null;
		this.pendingStencilClear = options.clearStencil === true;
		// a target change re-arms the depth clear in BOTH directions — the
		// GL RENDER_TARGET_CHANGED re-arm: each destination gets one depth
		// clear per frame (the shared attachment holds the other target's
		// depth, which is stale data from this destination's point of view)
		this.pendingDepthClear = true;
		if (target) {
			target.pendingClear = false;
		}
	}

	/**
	 * Dispose of a GPUTexture safely: while a frame is recording, the
	 * texture may be referenced by already-recorded draws — destroying it
	 * would make the whole `queue.submit()` fail validation — so it parks
	 * on the retired list and is destroyed after submit (or abandon).
	 * @param {GPUTexture} texture - the texture to dispose of
	 * @param {GPUTextureView[]} [views] - views made over it, whose cached
	 * bind groups the batchers drop once it is destroyed
	 * @ignore
	 * @internal
	 */
	retireTexture(texture, views) {
		if (this.commandEncoder !== null) {
			this.retiredTextures.push(texture);
			if (views !== undefined) {
				this.retiredViews.push(...views);
			}
		} else {
			texture.destroy();
			if (views !== undefined) {
				this.forgetTextureViews(views);
			}
		}
	}

	/**
	 * Have every batcher drop the bind groups it cached over these views,
	 * whose texture is destroyed: they can never be drawn again, and kept,
	 * they piled up.
	 * @param {GPUTextureView[]} views - views of destroyed textures
	 * @ignore
	 * @internal
	 */
	forgetTextureViews(views) {
		for (const batcher of this.batchers.values()) {
			batcher.forgetViews?.(views);
		}
	}

	/**
	 * Dispose of a GPUBuffer safely — the buffer twin of
	 * {@link WebGPURenderer#retireTexture}, and the same reasoning: a buffer
	 * referenced by already-recorded draws (retained mesh geometry) must
	 * outlive the frame's submit. GPUBuffer and GPUTexture share the
	 * `destroy()` contract, so retired buffers ride the same list.
	 * @param {GPUBuffer} buffer - the buffer to dispose of
	 * @ignore
	 * @internal
	 */
	retireBuffer(buffer) {
		this.retireTexture(buffer);
	}

	/**
	 * The 1×1 transparent-black stand-in view — bound where a declared
	 * effect texture has no source yet, so bind groups stay valid.
	 * @returns {GPUTextureView} the stub view
	 * @ignore
	 * @internal
	 */
	getStubTextureView() {
		if (this.stubTexture === null) {
			this.stubTexture = this.device.createTexture({
				label: "melonJS stub texture",
				size: [1, 1],
				format: "rgba8unorm",
				usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
			});
			this.device.queue.writeTexture(
				{ texture: this.stubTexture },
				new Uint8Array(4),
				{},
				[1, 1],
			);
			this.stubTextureView = this.stubTexture.createView();
		}
		return this.stubTextureView;
	}

	/**
	 * Restrict rendering to a sub-rectangle of the canvas — the split-screen
	 * camera surface (`Camera2d`/`Camera3d._setupNonDefaultProjection`).
	 * Callers pass GL-convention rects with a BOTTOM-left origin (the flip is
	 * baked into the camera code, which the GL backend depends on); WebGPU
	 * viewports are top-left, so it is un-flipped here. The rect applies to
	 * canvas passes only — offscreen post-effect targets always render full
	 * size, like the GL pool path re-viewporting per target.
	 * @param {number} x - viewport x (pixels)
	 * @param {number} y - viewport y, bottom-left origin (pixels)
	 * @param {number} width - viewport width (pixels)
	 * @param {number} height - viewport height (pixels)
	 * @override
	 */
	setViewport(x, y, width, height) {
		// dynamic pass state applies to draws recorded after the call —
		// vertices queued under the previous viewport must land first
		this.currentBatcher?.flush();
		const canvas = this.getCanvas();
		this.viewportRect = {
			x,
			y: canvas.height - y - height,
			width,
			height,
		};
		this.applyViewport();
	}

	/**
	 * apply the effective viewport to the open pass (re-run on every pass
	 * restart — pass state does not carry across passes)
	 * @ignore
	 * @internal
	 */
	applyViewport() {
		if (this.renderPass === null) {
			return;
		}
		const [targetWidth, targetHeight] = this.getTargetSize();
		let x = 0;
		let y = 0;
		let width = targetWidth;
		let height = targetHeight;
		const rect = this.viewportRect;
		if (rect != null && this.currentRenderTarget === null) {
			// clamp — a viewport extending past the attachment is a WebGPU
			// validation error, not a GL-style silent clip (stale rects
			// survive canvas resizes)
			x = Math.min(Math.max(rect.x, 0), targetWidth);
			y = Math.min(Math.max(rect.y, 0), targetHeight);
			width = Math.min(rect.width, targetWidth - x);
			height = Math.min(rect.height, targetHeight - y);
			if (width <= 0 || height <= 0) {
				x = 0;
				y = 0;
				width = targetWidth;
				height = targetHeight;
			}
		}
		this.renderPass.setViewport(x, y, width, height, 0, 1);
	}

	/**
	 * disable the scissor test — pass-model realization of the GL call
	 * (pending vertices drain, the open pass widens back to the target)
	 * @override
	 */
	disableScissor() {
		if (this.scissorActive === true) {
			this.currentBatcher?.flush();
			this.scissorActive = false;
			this.applyScissor();
		}
	}

	/**
	 * Capture everything drawn so far into the shared frame-capture slot —
	 * the backing of the `screen_texture` effect builtin. A pass break: the
	 * open pass ends, an encoder-ordered `copyTextureToTexture` snapshots
	 * the active destination (render target or canvas), and drawing resumes
	 * lazily with a preserving load. The capture is copy-only (never a
	 * render attachment), so the very next pass can sample it hazard-free.
	 * @returns {import("./texture/frametexture.js").WebGPUFrameTexture|null} the shared capture, or null when no device
	 * @ignore
	 * @internal
	 */
	captureFrame() {
		return this.toFrameTexture();
	}

	/**
	 * Capture the current frame — everything drawn to the active target so
	 * far — into a {@link Texture2d}, entirely on the GPU (an encoder-ordered
	 * `copyTextureToTexture`; no readback round-trip). Same contract as the
	 * WebGL backend's `toFrameTexture`: a shared, renderer-owned slot by
	 * default, `target: null` for a fresh caller-owned capture, or a prior
	 * capture as `target` to refresh it in place; `options.region` captures
	 * a sub-region (framebuffer pixels, bottom-left origin — converted to
	 * this backend's top-left copy origin internally).
	 *
	 * Two documented divergences from the GL capture:
	 * - alpha is preserved (the GL path captures into an opaque RGB texture)
	 * - row 0 of the capture is the TOP of the frame (matching `screen_uv`),
	 *   where the GL capture is bottom-up — GLSL bodies sampling a capture
	 *   flip with `1.0 - uv.y`; their WGSL twins must not.
	 * @param {object} [options]
	 * @param {Texture2d|null} [options.target] - omit for the shared renderer
	 *   slot; a prior capture to refresh it in place; `null` to mint a fresh,
	 *   caller-owned capture (`destroy()` it yourself when done)
	 * @param {Bounds|{x: number, y: number, width: number, height: number}} [options.region] - capture
	 *   only this sub-region; defaults to the whole frame
	 * @returns {Texture2d|null} a GPU-resident texture holding the captured
	 *   frame, or null when no device is available
	 */
	toFrameTexture(options = {}) {
		// see the WebGL twin: capturing is machinery, not a scene draw, and an
		// unguarded bracket hook would open MID-CAPTURE and snapshot the
		// freshly-cleared offscreen instead of the real destination
		// Resolved off the PROTOTYPE and restored by value, not by decrement:
		// several specs pin this contract by borrowing the prototype method
		// onto a plain recording stub that has neither the counter nor the
		// implementation half, and production behaviour should not depend on
		// a test double mirroring an internal split.
		const busy = this._advancedBlendBusy;
		this._advancedBlendBusy = (busy ?? 0) + 1;
		try {
			return WebGPURenderer.prototype._toFrameTexture.call(this, options);
		} finally {
			this._advancedBlendBusy = busy;
		}
	}

	/**
	 * @ignore
	 * @internal
	 */
	_toFrameTexture(options = {}) {
		if (typeof this.device === "undefined") {
			return null;
		}

		const [fullWidth, fullHeight] = this.getTargetSize();

		// resolve the capture rect (same clamp rules as the GL backend:
		// origin clamped into the frame first, then sized to what remains)
		let x = 0;
		let y = 0;
		let w = fullWidth;
		let h = fullHeight;
		const region = options.region;
		if (typeof region !== "undefined") {
			x = Math.min(Math.max(0, Math.floor(region.x || 0)), fullWidth - 1);
			y = Math.min(Math.max(0, Math.floor(region.y || 0)), fullHeight - 1);
			const rw = Number.isFinite(region.width)
				? Math.ceil(region.width)
				: fullWidth - x;
			const rh = Number.isFinite(region.height)
				? Math.ceil(region.height)
				: fullHeight - y;
			w = Math.max(1, Math.min(fullWidth - x, rw));
			h = Math.max(1, Math.min(fullHeight - y, rh));
		}

		// a non-null target must be a capture THIS renderer returned — any
		// other Texture2d has no GPU backing here, and a foreign capture
		// would retire textures on the wrong device
		if (typeof options.target !== "undefined" && options.target !== null) {
			if (!(options.target instanceof WebGPUFrameTexture)) {
				throw new Error(
					"WebGPURenderer.toFrameTexture: `target` must be a capture returned by this method",
				);
			}
			if (options.target.renderer !== this) {
				throw new Error(
					"WebGPURenderer.toFrameTexture: `target` belongs to a different renderer",
				);
			}
		}

		// drain pending geometry + end the pass: the copy is encoder-ordered,
		// so it sees exactly the draws recorded before this point
		this.currentBatcher?.flush();
		if (this.renderPass !== null) {
			this.renderPass.end();
			this.renderPass = null;
		}

		// resolve the source texture: the active target, or the canvas
		// (acquired now if nothing drew yet this frame)
		let source;
		if (this.currentRenderTarget !== null) {
			source = this.currentRenderTarget.texture;
		} else {
			if (this.frameTexture === null) {
				this.frameTexture = this.context.getCurrentTexture();
				this.frameTextureView = this.frameTexture.createView();
			}
			source = this.frameTexture;
		}

		// destination: the shared slot, a fresh caller-owned capture, or the
		// given capture refreshed in place
		const shared = typeof options.target === "undefined";
		let frame = shared
			? this.captureTexture
			: options.target === null
				? undefined
				: options.target;

		// `copyTextureToTexture` requires both sides to agree on format, and
		// under `hdr` the source is half-float while the canvas is not — so
		// a capture taken from a camera target and one taken from the canvas
		// are not interchangeable, and a capture whose format no longer
		// matches has to be reallocated rather than refilled.
		const captureFormat =
			this.currentRenderTarget !== null
				? (this.currentRenderTarget.format ?? this.preferredFormat)
				: // `canvasFormat` is only known once `init()` has negotiated
					// the surface; before that the preferred one is what a
					// capture would get
					(this.canvasFormat ?? this.preferredFormat);

		if (typeof frame === "undefined") {
			frame = new WebGPUFrameTexture(this, w, h, captureFormat);
			if (shared) {
				this.captureTexture = frame;
			}
		} else if (
			frame.width !== w ||
			frame.height !== h ||
			frame.gpuTexture === null ||
			frame.format !== captureFormat
		) {
			// size, format or released backing: reallocate keeping the object
			// identity — generation advances so stale bind groups re-key
			frame.realloc(w, h, captureFormat);
		}

		if (this.commandEncoder === null) {
			this.commandEncoder = this.device.createCommandEncoder({
				label: "melonJS frame",
			});
		}
		// convert the public bottom-left region origin to the copy's
		// top-left one
		this.commandEncoder.copyTextureToTexture(
			{ texture: source, origin: [x, fullHeight - y - h] },
			{ texture: frame.gpuTexture },
			[w, h],
		);
		return frame;
	}

	/**
	 * The post-effect render-target pool, created on first use.
	 * @returns {RenderTargetPool} the pool
	 * @ignore
	 * @internal
	 */
	_postEffectPool() {
		// capture targets rasterize the scene — under antiAlias they carry
		// the pass sample count so MSAA composes with post-effects (the GL
		// twin resolves via blitFramebuffer). Ping-pong intermediates draw
		// screen-aligned effect quads only and stay single-sampled.
		/**
		 * @ignore
		 * @internal
		 */
		this._renderTargetPool ??= new RenderTargetPool(
			(w, h, isCapture, index) => {
				// Indices 0/1 are the CAMERA chain; 2 and up are sprite chains.
				// Only the camera pair takes the half-float format, and that is
				// a correctness limit rather than thrift: a sprite chain's final
				// blit composites source-over with `ONE_MINUS_SRC_ALPHA`, and
				// additive blending accumulates ALPHA past 1 in a float target,
				// so that factor goes negative and subtracts the backdrop. The
				// camera chain blits without that factor, and is the documented
				// place for these effects anyway.
				return new WebGPURenderTarget(this, w, h, {
					sampleCount: isCapture === true ? this.canvasSampleCount : 1,
					format: index < 2 ? this._colorFormat : this.preferredFormat,
				});
			},
		);
		return this._renderTargetPool;
	}

	/**
	 * The pipeline-cache family of an effect's WGSL realization, building its
	 * module and layouts first if this device has not seen it yet.
	 * @param {ShaderEffect} effect - an effect with a valid WGSL realization
	 * @returns {string} the family key
	 * @ignore
	 * @internal
	 */
	_effectFamily(effect) {
		const realization = effect.wgslRealization;
		if (
			realization.gpu === null ||
			realization.gpu.epoch !== this.pipelineCache.epoch
		) {
			buildEffectGPU(this, effect, realization);
		}
		return realization.gpu.key;
	}

	/**
	 * Run `warm` and hand back the pipelines it asked for that are still
	 * compiling, which on this backend is every one not already cached.
	 * @param {Function} warm - issues the warm-ups
	 * @returns {Promise<void>[]} one promise per pipeline on its way
	 * @override
	 * @ignore
	 * @internal
	 */
	_collectWarms(warm) {
		if (this.pipelineCache == null) {
			return super._collectWarms(warm);
		}
		return this.pipelineCache.collect(() => {
			warm();
			this._warmPluginBatchers();
		});
	}

	/**
	 * Warm what draws with a batcher that is not the engine's. A plugin may
	 * add its own as late as the first object that needs it (a Spine
	 * skeleton), so they are looked at with every warm-up, in the one state
	 * they can be assumed to draw in.
	 * @ignore
	 * @internal
	 */
	_warmPluginBatchers() {
		if (!this._canWarm()) {
			return;
		}
		for (const [name, batcher] of this.batchers) {
			if (BUILT_IN_BATCHERS.has(name) || batcher.shaderKey === undefined) {
				continue;
			}
			for (const [format, sampleCount] of this._sceneTargets()) {
				void this.pipelineCache.warm(
					batcher.shaderKey,
					"triangle-list",
					"normal",
					true,
					"none",
					undefined,
					format,
					sampleCount,
				);
			}
		}
	}

	/**
	 * Build, off the frame, every pipeline a renderable's post effects can
	 * draw with, and the render targets its chain will composite through.
	 *
	 * Which pipeline an effect draws with depends on where it sits: an
	 * effect alone on a sprite draws the sprite itself (blended with the
	 * sprite's own mode), one alone on a mesh is spliced into the mesh
	 * shader, and one in a chain is a full-screen blit into either the next
	 * offscreen target or the one below. Its colour format depends on that
	 * target too, and under `hdr` the camera's targets are half-float while
	 * the canvas is not. So this warms every position the effect can reach
	 * with the effects ATTACHED, enabled or not, since turning one on moves
	 * the others: enabling a camera's second effect sends its first one
	 * from the canvas into the ping-pong target, a different pipeline.
	 *
	 * Each key is composed by the same function the draw uses, from the
	 * renderable's own state (blend mode, culling, transparency, fog), so
	 * what is built here is what the draw will ask for.
	 * @param {Renderable} renderable - the renderable to warm for
	 * @override
	 * @ignore
	 * @internal
	 */
	_warmPostEffects(renderable) {
		if (!this._canWarm()) {
			return;
		}
		const cache = this.pipelineCache;
		const effects = renderable.postEffects.filter((fx) => {
			return fx?.wgslRealization?.valid === true;
		});
		const count = effects.length;
		if (count === 0) {
			return;
		}
		const isCamera = renderable._postEffectManaged === true;
		const needsCapture = renderable.postEffectNeedsCapture === true;
		const pooled = isCamera || count > 1 || needsCapture;
		const canvas = [this.canvasFormat, this.canvasSampleCount];
		const scene = this._sceneTargets();
		const blit = (family, blendMode, [format, sampleCount]) => {
			void cache.warm(
				family,
				"triangle-list",
				blendMode,
				true,
				"none",
				undefined,
				format,
				sampleCount,
			);
		};

		if (pooled) {
			// the targets a chain composites through, made now rather than
			// on the frame the chain first runs or grows a second effect
			const pool = this._postEffectPool();
			const { width, height } = this.getCanvas();
			pool.reserve(
				isCamera,
				this._postEffectCapacity(renderable, effects),
				width,
				height,
			);
		}

		if (isCamera) {
			for (const fx of effects) {
				const family = this._effectFamily(fx);
				// mid-chain (another effect, or the tone curve, after it) into
				// the camera's ping-pong target, or last onto the canvas —
				// toggling either neighbour moves it between the two
				blit(family, "none", [this._colorFormat, 1]);
				blit(family, "none", canvas);
				// or blended over the camera drawn before it (a minimap)
				blit(family, "normal", canvas);
			}
			this._warmToneMap();
			return;
		}

		const blendMode = renderable.blendMode ?? "normal";
		const meshHost = this._hostsMeshEffect(renderable);
		for (let i = 0; i < count; i++) {
			const fx = effects[i];
			const family = this._effectFamily(fx);
			if (!needsCapture) {
				// alone on the renderable (the only effect, or the only one
				// left enabled): no offscreen pass, the effect IS the draw
				if (meshHost) {
					this._warmHostedEffect(renderable, fx, scene);
				} else {
					for (const target of scene) {
						blit(family, blendMode, target);
					}
				}
			}
			if (pooled) {
				// last in the chain: composited back with the renderable's
				// own blend mode, onto whatever was below it
				for (const target of scene) {
					blit(family, blendMode, target);
				}
				// mid-chain: into the chain's own ping-pong target
				if (i < count - 1) {
					blit(family, "none", [this.preferredFormat, 1]);
				}
			}
		}
		if (pooled && !meshHost) {
			// and the renderable's own content, drawn into the chain's capture
			// target before any effect runs
			blit("quad", blendMode, [this.preferredFormat, this.canvasSampleCount]);
		}
	}

	/**
	 * The `[format, sampleCount]` targets an ordinary renderable can be drawn
	 * into: the canvas, or the camera's capture target when the camera runs
	 * an effect chain of its own. The two differ only in format, and only
	 * under `hdr`, so this is usually one target.
	 * @returns {Array<Array<string|number>>} the targets
	 * @ignore
	 * @internal
	 */
	_sceneTargets() {
		const canvas = [this.canvasFormat, this.canvasSampleCount];
		return this._colorFormat === this.canvasFormat
			? [canvas]
			: [canvas, [this._colorFormat, this.canvasSampleCount]];
	}

	/**
	 * Whether the warm-ups can run: a live device and a pipeline cache.
	 * @returns {boolean} true when ready
	 * @ignore
	 * @internal
	 */
	_canWarm() {
		return (
			this.pipelineCache != null &&
			typeof this.device !== "undefined" &&
			this.isContextValid !== false
		);
	}

	/**
	 * The mesh batcher a mesh draws through.
	 * @param {object} mesh - the mesh
	 * @returns {object|undefined} the batcher
	 * @ignore
	 * @internal
	 */
	_meshBatcherFor(mesh) {
		return this.batchers.get(
			meshUsesLitPipeline(mesh) && this.batchers.has("litMesh")
				? "litMesh"
				: "mesh",
		);
	}

	/**
	 * Warm the pipelines a mesh will draw with when it hosts an effect: the
	 * effect spliced into the mesh shader.
	 * @param {object} mesh - the hosting mesh
	 * @param {ShaderEffect} effect - the effect it hosts
	 * @param {Array<Array<string|number>>} scene - the targets it can land on
	 * @ignore
	 * @internal
	 */
	_warmHostedEffect(mesh, effect, scene) {
		const realization = effect.wgslRealization;
		if (
			meshHostingBlocker(realization.builtins, realization.textures, "wgsl") !==
			null
		) {
			return;
		}
		const batcher = this._meshBatcherFor(mesh);
		const family = this._hostedFamily(batcher, effect);
		if (family !== null) {
			this._warmMeshDraw(mesh, family, scene);
		}
	}

	/**
	 * The pipeline family a mesh batcher draws a hosted effect with,
	 * registered by the batcher's own lookup, so a warm-up and the draw
	 * cannot disagree on which module and layout it is.
	 * @param {object|undefined} batcher - the mesh batcher
	 * @param {ShaderEffect} effect - the effect it hosts
	 * @returns {string|null} the family, or `null` when it cannot be hosted
	 * @ignore
	 * @internal
	 */
	_hostedFamily(batcher, effect) {
		const module = effect.wgslRealization.meshModule?.(
			batcher?.shaderSource?.() ?? "",
		);
		if (batcher === undefined || module === null || module === undefined) {
			return null;
		}
		const previous = batcher.hostedEffect;
		batcher.hostedEffect = effect;
		try {
			return batcher.activeShaderKey();
		} finally {
			batcher.hostedEffect = previous;
		}
	}

	/**
	 * Warm the pipelines one mesh draw resolves to, keyed on the mesh's own
	 * culling, depth test and transparency exactly as `drawMesh` keys them:
	 * the opaque pass, the transparent pass, or both when `transparent` is
	 * left unset (blended whenever the mesh is faded). An overlay is drawn in
	 * the transparent pass alone.
	 * @param {object} mesh - the mesh
	 * @param {string} family - the pipeline family it draws with
	 * @param {Array<Array<string|number>>} scene - the targets it can land on
	 * @ignore
	 * @internal
	 */
	_warmMeshDraw(mesh, family, scene) {
		// the fog states the stage's cameras will draw it under, see
		// `_warmFogStates`; outside a flush, what the renderer holds
		for (const fog of this._warmFog ?? [this._fog3d != null]) {
			this._warmMeshDrawFog(mesh, family, scene, fog);
		}
	}

	/**
	 * {@link WebGPURenderer#_warmMeshDraw} for one fog state.
	 * @param {object} mesh - the mesh
	 * @param {string} family - the pipeline family it draws with
	 * @param {Array<Array<string|number>>} scene - the targets it can land on
	 * @param {boolean} fog - whether it draws fogged
	 * @ignore
	 * @internal
	 */
	_warmMeshDrawFog(mesh, family, scene, fog) {
		const culling = mesh.cullBackFaces === true;
		const state = {
			cullMode: culling ? "back" : "none",
			// the retained path's winding rule, see `drawMesh`
			frontFace:
				culling &&
				this.supportsRetainedMesh === true &&
				mesh.rightHanded !== true
					? "cw"
					: "ccw",
			depthWrite: undefined,
			depthTest: mesh.depthTest === false ? false : undefined,
			// `undefined` rather than `false`, as the draw sets it: the key only
			// grows a fog suffix for `true`
			fog: fog ? true : undefined,
		};
		// an overlay is always drawn in the transparent pass, with its bias
		const overlay = mesh.overlay === true;
		const blendedOnly = meshAlwaysBlended(mesh);
		const blended = blendedOnly || mesh.transparent !== false;
		for (const [format, sampleCount] of scene) {
			if (!blendedOnly) {
				void this.pipelineCache.warm(
					family,
					"triangle-list",
					"none",
					true,
					"none",
					state,
					format,
					sampleCount,
				);
			}
			if (blended) {
				// the transparent pass: blended, premultiplied, no depth write
				void this.pipelineCache.warm(
					family,
					"triangle-list",
					mesh._blendedDraw === true ? "normal" : mesh.blendMode,
					true,
					"none",
					{ ...state, depthWrite: false, overlay: overlay ? true : undefined },
					format,
					sampleCount,
				);
			}
		}
	}

	/**
	 * Build, off the frame, what a light draws with: its glow, through the
	 * radial-gradient effect in its own blend mode, and for a light with a
	 * soft edge the stage's darkness, through the ambient-light effect (see
	 * `drawLight`, `drawAmbientLight`). The renderer makes both effects the
	 * first time a frame draws a light, so their pipelines were built inside
	 * that frame.
	 * @param {Light2d} light - the light to warm for
	 * @param {Array<Array<string|number>>} scene - the targets a scene draws into, as `[format, sampleCount]`
	 * @ignore
	 * @internal
	 */
	_warmLight(light, scene) {
		this.lightShader ??= new RadialGradientEffect(this);
		const warm = (effect, blendMode) => {
			// an effect that cannot run here has nothing to build
			if (effect.wgslRealization?.valid !== true) {
				return;
			}
			const family = this._effectFamily(effect);
			for (const [format, sampleCount] of scene) {
				void this.pipelineCache.warm(
					family,
					"triangle-list",
					blendMode,
					true,
					"none",
					undefined,
					format,
					sampleCount,
				);
			}
		};
		warm(this.lightShader, light.blendMode ?? "normal");
		if (light.softness > 0) {
			this._ambientShader ??= new AmbientLightEffect(this);
			warm(this._ambientShader, "normal");
		}
	}

	/**
	 * Warm the renderable's own draw: a mesh through its mesh family, and
	 * everything else that draws a texture through the quad family, each with
	 * the renderable's blend mode, and a light through the renderer's light
	 * effects. Containers draw nothing of their own, and a camera is a chain,
	 * warmed with its effects.
	 * @param {Renderable} renderable - the renderable to warm for
	 * @override
	 * @ignore
	 * @internal
	 */
	_warmDraw(renderable) {
		if (
			!this._canWarm() ||
			renderable._postEffectManaged === true ||
			Array.isArray(renderable.children)
		) {
			return;
		}
		const scene = this._sceneTargets();
		if (renderable instanceof Light2d) {
			this._warmLight(renderable, scene);
			return;
		}
		if (this._hostsMeshEffect(renderable)) {
			const batcher = this._meshBatcherFor(renderable);
			if (batcher?.shaderKey !== undefined) {
				this._warmMeshDraw(renderable, batcher.shaderKey, scene);
			}
			return;
		}
		if (renderable.instanceLayout !== undefined) {
			this._warmInstancedDraw(renderable, scene);
			return;
		}
		const blendMode = renderable.blendMode ?? "normal";
		// a tile layer the GPU draws whole has a shader of its own
		const family =
			renderable.renderMode === "shader" &&
			TILELAYER_ORIENTATIONS[renderable.orientation] !== undefined
				? this._tileLayerRendererFor(renderable.orientation).key
				: "quad";
		for (const [format, sampleCount] of scene) {
			void this.pipelineCache.warm(
				family,
				"triangle-list",
				blendMode,
				true,
				"none",
				undefined,
				format,
				sampleCount,
			);
		}
	}

	/**
	 * Warm what an `InstancedMesh` draws with: its instanced family, and the
	 * instanced ground-shadow family when it casts one.
	 *
	 * Both families are registered per instance record layout, on first use,
	 * which the warm-up used to leave to the first draw. Nothing about them
	 * needs the draw, though: the layout is the mesh's own, so registering
	 * them here builds the same module and vertex layout the draw would, and
	 * the keys follow the same rules as an ordinary mesh's. A scatter of
	 * props is one of these, and it is exactly the kind of thing a stage
	 * builds when it starts and draws on its next frame.
	 * @param {object} mesh - the instanced mesh
	 * @param {Array<Array<string|number>>} scene - the targets it can land on
	 * @ignore
	 * @internal
	 */
	_warmInstancedDraw(mesh, scene) {
		// without instancing every copy draws as an ordinary mesh
		if (this.supportsInstancing !== true) {
			return;
		}
		const batcher = this._meshBatcherFor(mesh);
		if (typeof batcher?.instancedFamilyFor !== "function") {
			return;
		}
		this._warmMeshDraw(
			mesh,
			batcher.instancedFamilyFor(mesh.instanceLayout),
			scene,
		);
		if (
			mesh._castsGroundShadow?.(this) !== true ||
			typeof batcher.instancedShadowFamily !== "function"
		) {
			return;
		}
		const family = batcher.instancedShadowFamily(mesh.instanceLayout);
		for (const fog of this._warmFog ?? [this._fog3d != null]) {
			// as `drawInstancedShadow` keys it: never culled, blended, no depth
			// write, and depth tested whatever the set's own `depthTest`
			const state = {
				cullMode: "none",
				frontFace: "ccw",
				depthWrite: false,
				fog: fog ? true : undefined,
			};
			for (const [format, sampleCount] of scene) {
				void this.pipelineCache.warm(
					family,
					"triangle-list",
					"normal",
					true,
					"none",
					state,
					format,
					sampleCount,
				);
			}
		}
	}

	/**
	 * Build the advanced blend shader and its offscreen target before the
	 * first draw in one of those modes, and warm the two pipelines a bracket
	 * uses: the draw itself into the 8-bit offscreen, and the composite back
	 * onto the scene.
	 * @override
	 * @ignore
	 * @internal
	 */
	_warmAdvancedBlend() {
		if (!this._canWarm() || !this._warmAdvancedBlendShader()) {
			return;
		}
		const { width, height } = this.getCanvas();
		if (typeof this._advancedBlendTarget === "undefined") {
			// the same target `_openAdvancedBlend` makes, see the note there
			this._advancedBlendTarget = new WebGPURenderTarget(this, width, height, {
				sampleCount: 1,
				format: this.preferredFormat,
			});
		}
		// the renderable drawn into the offscreen: an advanced mode has no
		// blend state of its own, so it lands source-over
		void this.pipelineCache.warm(
			"quad",
			"triangle-list",
			"normal",
			true,
			"none",
			undefined,
			this.preferredFormat,
			1,
		);
	}

	/**
	 * Warm the shader the advanced blend modes composite with, whichever of
	 * them is drawn: the mode is a value it reads.
	 * @returns {boolean} false when these modes cannot be drawn here
	 * @ignore
	 * @internal
	 */
	_warmAdvancedBlendShader() {
		if (typeof this._advancedBlendEffect === "undefined") {
			this._advancedBlendEffect = new BlendEffect(this);
		}
		const effect = this._advancedBlendEffect;
		if (effect.enabled !== true || effect.wgslRealization?.valid !== true) {
			return false;
		}
		const family = this._effectFamily(effect);
		for (const [format, sampleCount] of this._sceneTargets()) {
			void this.pipelineCache.warm(
				family,
				"triangle-list",
				"normal",
				true,
				"none",
				undefined,
				format,
				sampleCount,
			);
		}
	}

	/**
	 * Warm the tone curve's pipeline: always the last step of a camera chain,
	 * so a full-screen blit onto the canvas with blending off.
	 * @override
	 * @ignore
	 * @internal
	 */
	_warmToneMap() {
		const toneMap = this._toneMapEffect;
		if (
			this.settings?.prewarm !== true ||
			toneMap?.wgslRealization?.valid !== true ||
			!this._canWarm()
		) {
			return;
		}
		void this.pipelineCache.warm(
			this._effectFamily(toneMap),
			"triangle-list",
			"none",
			true,
			"none",
			undefined,
			this.canvasFormat,
			this.canvasSampleCount,
		);
	}

	/**
	 * Begin a post-effect pass for the given renderable — the WebGPU
	 * realization of the WebGL FBO path: the renderable's whole content
	 * renders into a pooled offscreen target, composited by
	 * {@link WebGPURenderer#endPostEffect}. The single-effect fast path
	 * (customShader, no offscreen target) mirrors the WebGL split.
	 * @param {Renderable} renderable - the renderable carrying postEffects
	 * @returns {boolean} true when an offscreen pass began
	 * @override
	 * @ignore
	 * @internal
	 */
	beginPostEffect(renderable) {
		const effects = this._effectChainFor(renderable);
		if (effects.length === 0) {
			this.customShader = undefined;
			return false;
		}
		// single effect on a non-managed renderable: fast path (no target)
		if (this._usesPostEffectFastPath(renderable, effects)) {
			this.customShader = effects[0];
			return false;
		}

		// pooled path: children render with the default pipeline
		this.customShader = undefined;

		const isCamera = renderable._postEffectManaged;
		const canvas = this.getCanvas();

		this.save();
		// save the current projection (not part of the render state stack) —
		// one preallocated slot per nesting depth
		let savedProjection = this.effectProjectionStack[this.effectPassDepth];
		if (typeof savedProjection === "undefined") {
			savedProjection = this.effectProjectionStack[this.effectPassDepth] =
				new Matrix3d();
		}
		savedProjection.copy(this.projectionMatrix);
		// the opacity the renderable is drawn at: its content goes into the
		// target opaque, and the chain's last blit composites it at this
		this.effectAlphaStack[this.effectPassDepth] = this.globalAlpha();
		this.effectPassDepth++;

		const rt = this._postEffectPool().begin(
			isCamera,
			this._postEffectCapacity(renderable, effects),
			canvas.width,
			canvas.height,
		);
		// retarget with the appropriate clear: a camera's offscreen pass
		// starts like a frame (background color + fresh stencil), a
		// sprite's starts transparent so unpainted texels stay see-through
		// (a camera drawn over another camera starts transparent too, so that
		// one shows through: see `Camera2d#draw`)
		if (isCamera && !renderable._postEffectOver) {
			const [r, g, b, a] = this._clearValueOf(this.backgroundColor);
			this.setRenderTarget(rt, {
				clear: true,
				clearValue: { r, g, b, a },
				clearStencil: true,
			});
		} else {
			this.setRenderTarget(rt, { clear: true });
		}
		this.disableScissor();
		this.setGlobalAlpha(1.0);
		this.setBlendMode("normal");
		return true;
	}

	/**
	 * End a post-effect pass: retarget to the parent (or the canvas),
	 * refresh the shared frame capture for `screen_texture` consumers, and
	 * composite the offscreen content through the effect chain — one blit
	 * per effect, ping-ponging between pool targets for chains.
	 * @param {Renderable} renderable - the renderable passed to beginPostEffect
	 * @override
	 * @ignore
	 * @internal
	 */
	endPostEffect(renderable) {
		// the SAME chain `beginPostEffect` built, tone map included
		const effects = this._effectChainFor(renderable);
		if (effects.length === 0) {
			return;
		}
		// the fast path set customShader — nothing offscreen to composite;
		// its effect is put back to the space `uv` always was
		if (this._endEffectSpace(renderable, effects)) {
			return;
		}

		// Replay anything this pass queued while its own target is still bound.
		// The entries were recorded for THIS target under THIS projection, and
		// the key is about to be handed back to the pool — so this is the only
		// moment they can be drawn where they belong.
		this.flushTransparentPass();

		// The target's clear waits for the pass its first draw opens. With
		// nothing drawn there was none, and the effects read what the target
		// held before: the last frame that had something in it
		if (this.pendingColorClear) {
			this.ensurePass();
		}

		const isCamera = renderable._postEffectManaged;
		const pool = this._renderTargetPool;
		const rt1 = pool.getCaptureTarget();
		const rt2 = pool.getPingPongTarget();
		// a camera that starts the frame replaces it; one drawn over another
		// camera is blended over what that one drew
		const over = isCamera && renderable._postEffectOver === true;
		const keepBlend = !isCamera || over;
		const canvas = this.getCanvas();
		const w = canvas.width;
		const h = canvas.height;

		// `screen_texture` builtin: for a CAMERA the "screen" is the scene
		// itself — capture the still-active offscreen target; for a sprite
		// chain it's everything behind it — captured after the retarget
		const needsScreenTexture = effects.some((fx) => {
			return fx._screenTextureUniforms?.length > 0;
		});
		if (needsScreenTexture && isCamera) {
			this.captureFrame();
		}

		const parentRT = pool.end();

		// clip the composite to the camera viewport for non-default cameras
		// (the offscreen content sits at the camera's screen position)
		if (isCamera && renderable.isDefault === false) {
			this.clipRect(
				renderable.screenX,
				renderable.screenY,
				renderable.width,
				renderable.height,
			);
		}

		this.setRenderTarget(parentRT);
		emit(RENDER_TARGET_CHANGED, this);

		if (needsScreenTexture && !isCamera) {
			this.captureFrame();
		}

		// the chain's passes are told where the renderable is
		this._beginChainSpace(renderable);
		if (over) {
			// whatever the camera's last draw left set
			this.setBlendMode("normal");
		}
		// a renderable's chain lands at the opacity it is drawn at, by its
		// last blit only; a camera's composites whole
		const alpha = isCamera
			? 1
			: this.effectAlphaStack[this.effectPassDepth - 1];
		if (effects.length === 1) {
			if (!isCamera) {
				this._resumeSavedClip();
			}
			this.blitEffect(rt1, 0, 0, w, h, effects[0], keepBlend, alpha);
		} else {
			// multi-pass: ping-pong between the two pool targets
			let src = rt1;
			let dst = rt2;
			for (let i = 0; i < effects.length - 1; i++) {
				this.setRenderTarget(dst, { clear: true });
				this.blitEffect(src, 0, 0, w, h, effects[i], false);
				const tmp = src;
				src = dst;
				dst = tmp;
			}
			this.setRenderTarget(parentRT);
			if (!isCamera) {
				this._resumeSavedClip();
			}
			this.blitEffect(
				src,
				0,
				0,
				w,
				h,
				effects[effects.length - 1],
				keepBlend,
				alpha,
			);
		}

		if (isCamera && renderable.isDefault === false) {
			this.disableScissor();
		}
		this._clearChainSpace();

		// restore renderer state and the projection saved in beginPostEffect
		this.restore();
		this.effectPassDepth--;
		this.projectionMatrix.copy(
			this.effectProjectionStack[this.effectPassDepth],
		);
		this.pushFrameGlobals();
	}

	/**
	 * Draw a pooled render target through an effect's pipeline as a
	 * screen-space quad — the compositing primitive of the post-effect
	 * chain. Blending is disabled for camera blits (the target is fully
	 * composited) and kept for per-sprite blits (transparent texels must
	 * not overwrite the scene).
	 * @param {import("../rendertarget/webgpurendertarget.js").default} source - the target to sample
	 * @param {number} x - destination x
	 * @param {number} y - destination y
	 * @param {number} width - destination width
	 * @param {number} height - destination height
	 * @param {ShaderEffect} effect - the effect to composite with
	 * @param {boolean} [keepBlend=false] - keep the current blend mode
	 * @param {number} [alpha=1] - the opacity to composite the blit at (0.0 to 1.0)
	 * @override
	 */
	blitEffect(
		source,
		x,
		y,
		width,
		height,
		effect,
		keepBlend = false,
		alpha = 1,
	) {
		// A blit is compositing machinery, not a scene draw: it must never
		// open an advanced-blend bracket of its own. Covers both the
		// post-effect chain's ping-pong blits (which run under the
		// renderable's live blend mode) and this bracket's own composite.
		this._advancedBlendBusy++;
		const batcher = this.setBatcher("quad");
		// screen-space ortho for the blit quad (not the camera's world
		// projection); restored — with a fresh frame-globals slot each way —
		// right after
		blitSavedProjection.copy(this.projectionMatrix);
		this.projectionMatrix.ortho(0, width, height, 0, -1, 1);
		this.pushFrameGlobals();
		batcher.blitTexture(source, x, y, width, height, effect, keepBlend, alpha);
		this.projectionMatrix.copy(blitSavedProjection);
		this.pushFrameGlobals();
		this._advancedBlendBusy--;
	}

	/**
	 * Say once, per excluded path and mode, that an advanced blend mode is
	 * falling back to `"normal"`. A silent data-dependent fallback is exactly
	 * what the advanced-blend work exists to remove, so the exclusions are
	 * loud.
	 * @param {string} what - the excluded path, named for the message
	 * @ignore
	 * @internal
	 */
	_warnAdvancedBlendFallback(what) {
		warnOnce(
			`WebGPURenderer: blend mode "${this.currentBlendMode}" is not supported for ${what} and falls back to "normal"`,
		);
	}

	/**
	 * Close a pending advanced-blend bracket, if one is open and we are not
	 * already inside the bracket machinery.
	 * @ignore
	 * @internal
	 */
	_drainAdvancedBlend() {
		if (this._advancedBlendOpen === true && this._advancedBlendBusy === 0) {
			this._closeAdvancedBlend();
		}
	}

	/**
	 * Open an advanced-blend bracket: capture the destination, then redirect
	 * this draw into an offscreen target.
	 * @returns {boolean} false when the effect could not be realized, in which
	 * case the draw proceeds unbracketed (plain source-over)
	 * @ignore
	 * @internal
	 */
	_openAdvancedBlend() {
		const canvas = this.getCanvas();
		const w = canvas.width;
		const h = canvas.height;

		this._advancedBlendBusy++;

		if (typeof this._advancedBlendEffect === "undefined") {
			this._advancedBlendEffect = new BlendEffect(this);
		}
		if (this._advancedBlendEffect.enabled !== true) {
			this._advancedBlendBusy--;
			this._warnAdvancedBlendFallback("this device");
			return false;
		}
		this._advancedBlendEffect.setBlendMode(this.currentBlendMode);

		// drain everything queued before this draw, so the capture below
		// holds the true destination this draw blends against
		this.currentBatcher?.flush();

		// a RENDERER-OWNED capture, not the shared `screen_texture` slot —
		// see the WebGL twin for why
		this._advancedBlendCapture = this.toFrameTexture({
			target: this._advancedBlendCapture ?? null,
		});
		this._advancedBlendEffect.setTexture(
			"backdrop",
			this._advancedBlendCapture,
		);

		this._advancedBlendParent = this.currentRenderTarget;

		if (typeof this._advancedBlendTarget === "undefined") {
			// Deliberately 8 bits per channel even under `hdr`, and NOT
			// `_colorFormat`. The W3C blend formulas this target feeds are
			// defined on straight colour recovered from a PREMULTIPLIED
			// source, which relies on `rgb <= a`; a texel with `rgb > a` is
			// undefined and diverges across browsers. Half-float storage is
			// exactly what makes `rgb > a` reachable.
			this._advancedBlendTarget = new WebGPURenderTarget(this, w, h, {
				sampleCount: 1,
				format: this.preferredFormat,
			});
		} else {
			this._advancedBlendTarget.resize(w, h);
		}
		this.setRenderTarget(this._advancedBlendTarget, { clear: true });

		this._advancedBlendOpen = true;
		this._advancedBlendBusy--;
		return true;
	}

	/**
	 * Close an advanced-blend bracket: drain the offscreen, retarget to the
	 * parent, and composite through {@link BlendEffect}.
	 * @ignore
	 * @internal
	 */
	_closeAdvancedBlend() {
		const canvas = this.getCanvas();
		const w = canvas.width;
		const h = canvas.height;

		this._advancedBlendBusy++;
		this._advancedBlendOpen = false;

		this.currentBatcher?.flush();
		this.setRenderTarget(this._advancedBlendParent);
		this._advancedBlendParent = null;

		// The effect emits PREMULTIPLIED colour, so ordinary source-over
		// finishes the composite and yields a correct output alpha for free.
		// The token is restored afterwards without re-running setBlendMode:
		// the next bracket's offscreen draw wants exactly this source-over,
		// and a genuinely different next mode misses the cache and re-applies.
		const mode = this.currentBlendMode;
		this.setBlendMode("normal", true);
		this.blitEffect(
			this._advancedBlendTarget,
			0,
			0,
			w,
			h,
			this._advancedBlendEffect,
			true,
		);
		this.currentBatcher?.flush();
		this.currentBlendMode = mode;

		this._advancedBlendBusy--;
	}

	/**
	 * a draw is about to be recorded outside the clear()/flush() bracket
	 * (unit tests, user code) — open a pass that preserves the canvas.
	 * Also the pass-restart primitive: masks break the pass to clear the
	 * stencil, post effects will break it to retarget.
	 * @ignore
	 * @internal
	 */
	ensurePass() {
		if (this.renderPass === null) {
			this.beginPass();
			// out-of-bracket draws can predate the first clear() of the
			// renderer's life — make sure a frame-globals slot exists
			if (this.currentFrameBinding === null && this.uniformRing !== null) {
				this.pushFrameGlobals();
			}
		}
		return this.renderPass;
	}

	/**
	 * Build what the engine and the preloaded shaders can draw with, behind
	 * the loading screen.
	 *
	 * WebGPU splits what WebGL fuses into one program. The **modules** for
	 * the engine's own families (quad, blit, primitive, clear, and the mesh
	 * tiers) are created along with the pipeline cache and the batchers. A
	 * **pipeline** is where the real compile happens: tens of milliseconds
	 * each, paid in the frame that first draws with it. So the pipelines are
	 * built here too, see {@link WebGPURenderer#_warmBuiltIns}: the ones a
	 * scene asks for are then ready whatever it holds, and however late it is
	 * loaded, added to or fogged.
	 *
	 * The same goes for every effect the loader compiled from a
	 * `{type: "shader"}` asset, which is what makes declaring a level's
	 * effects alongside that level's assets worth doing. What is left for the
	 * moment a renderable is known is the rarer state it alone decides: an
	 * unusual blend mode, an effect made in code. And the mip-chain blitter
	 * every mipmapped texture goes through on upload, when textures are
	 * filtered (`textureFilter` resolving to `"linear"`; nearest filtering
	 * never builds a chain).
	 * @returns {Promise<void>} settles once those are built
	 * @see {@link Renderer#prewarm}
	 */
	prewarm() {
		// Deliberately NOT memoized, unlike the WebGL side.
		//
		// That backend's warm set is fixed — the batchers' variants exist
		// whether or not anything loaded. This one's is `shaderList`, which
		// GROWS with every preload, and per-stage preloading is exactly the
		// pattern this feature is for. Caching the first run's promise would
		// mean a second preload declaring a level's own effects warmed none of
		// them, silently, with the lazy path quietly covering it.
		//
		// Re-running is close to free: the loop's own `gpu === null || epoch`
		// guard skips every effect already built, which is the same guard the
		// draw path uses.
		return Promise.resolve().then(() => {
			for (const effect of Object.values(shaderList)) {
				const realization = effect?.wgslRealization;
				// a GLShader asset, or a body with no WGSL half, has no
				// realization here — it is not an error, just not ours
				if (realization === undefined || realization.valid !== true) {
					continue;
				}
				if (
					realization.gpu === null ||
					realization.gpu.epoch !== this.pipelineCache.epoch
				) {
					buildEffectGPU(this, effect, realization);
				}
			}
			this.textureStore.warmMipmaps();
			// the full-target clear every frame opens with, in each target
			// format a frame draws into. Awaited, unlike the warm-ups made while
			// a game runs: the loader waits on this promise, so the compile
			// finishes behind the loading screen instead of after it
			const warms = [];
			if (this._canWarm()) {
				for (const [format, sampleCount] of this._sceneTargets()) {
					warms.push(
						this.pipelineCache.warm(
							"clear",
							"triangle-list",
							"none",
							true,
							"none",
							undefined,
							format,
							sampleCount,
						),
					);
				}
				warms.push(
					...this._collectWarms(() => {
						this._warmBuiltIns();
					}),
				);
			}
			// a warm-up never rejects: a failed compile settles empty
			return Promise.all(warms).then(() => {});
		});
	}

	/**
	 * Ask for the pipelines of the engine's own shaders, and of the preloaded
	 * effects, in the states a scene draws them in.
	 *
	 * The WebGL backend builds one program per shader and sets the rest as it
	 * draws. Here blending, culling and depth writes are part of the
	 * pipeline, so each shader is asked for in its common state first and in
	 * the others after: the compiler has the shader's code by then, and only
	 * has the state to add.
	 * @ignore
	 * @internal
	 */
	_warmBuiltIns() {
		const cache = this.pipelineCache;
		const scene = this._sceneTargets();
		const ask = (family, topology, blendMode, state, stencil = "none") => {
			for (const [format, sampleCount] of scene) {
				void cache.warm(
					family,
					topology,
					blendMode,
					true,
					stencil,
					state,
					format,
					sampleCount,
				);
			}
		};
		// the 2D tier: sprites and text, lit sprites, shapes and lines
		ask("quad", "triangle-list", "normal");
		const litQuad = this.batchers.get("litQuad")?.shaderKey;
		if (litQuad !== undefined) {
			ask(litQuad, "triangle-list", "normal");
		}
		ask("primitive", "triangle-list", "normal");
		ask("primitive", "line-list", "normal");
		ask("quad", "triangle-list", "additive");
		ask("primitive", "triangle-list", "additive");
		// masks, and a gradient drawn through a shape: the shape goes into the
		// stencil, then what it cuts out is drawn against it
		for (const stencil of ["write", "tag", "mark", "test"]) {
			ask("primitive", "triangle-list", "normal", undefined, stencil);
		}
		ask("quad", "triangle-list", "normal", undefined, "test");
		this._warmAdvancedBlendShader();
		// the layers of a Tiled map, whichever way it is laid out
		for (const orientation of Object.keys(TILELAYER_ORIENTATIONS)) {
			ask(
				this._tileLayerRendererFor(orientation).key,
				"triangle-list",
				"normal",
			);
		}

		// each `[family, fog, whether it is a ground shadow]` of the mesh tiers
		const meshes = [];
		const effects = Object.values(shaderList).filter((effect) => {
			return effect?.wgslRealization?.valid === true;
		});
		for (const name of ["mesh", "litMesh"]) {
			const batcher = this.batchers.get(name);
			if (batcher?.shaderKey === undefined) {
				continue;
			}
			const families = [[batcher.shaderKey, false]];
			if (this.supportsInstancing === true) {
				for (const layout of INSTANCE_LAYOUTS) {
					families.push([batcher.instancedFamilyFor(layout), false]);
					families.push([batcher.instancedShadowFamily(layout), true]);
				}
			}
			for (const effect of effects) {
				const { builtins, textures } = effect.wgslRealization;
				if (meshHostingBlocker(builtins, textures, "wgsl") === null) {
					const family = this._hostedFamily(batcher, effect);
					if (family !== null) {
						families.push([family, false]);
					}
				}
			}
			for (const [family, shadow] of families) {
				meshes.push([family, undefined, shadow], [family, true, shadow]);
			}
		}
		for (const effect of effects) {
			ask(this._effectFamily(effect), "triangle-list", "normal");
		}

		const mesh = ([family, fog], cullMode, frontFace, blendMode, more) => {
			ask(family, "triangle-list", blendMode, {
				cullMode,
				frontFace,
				fog,
				...more,
			});
		};
		const blended = { depthWrite: false };
		const overlay = { depthWrite: false, overlay: true };
		// every shader once, in its common state...
		for (const entry of meshes) {
			if (entry[2]) {
				mesh(entry, "none", "ccw", "normal", blended);
			} else {
				mesh(entry, "back", "ccw", "none");
			}
		}
		// ...then the other states a mesh is drawn in
		for (const entry of meshes) {
			if (!entry[2]) {
				mesh(entry, "none", "ccw", "none");
				mesh(entry, "back", "cw", "none");
				mesh(entry, "none", "ccw", "normal", blended);
				mesh(entry, "back", "ccw", "normal", blended);
			}
		}
		// a decal, a halo, the shadow of a single mesh
		for (const name of ["mesh", "litMesh"]) {
			const family = this.batchers.get(name)?.shaderKey;
			if (family === undefined) {
				continue;
			}
			for (const fog of [undefined, true]) {
				for (const cullMode of ["none", "back"]) {
					const entry = [family, fog];
					mesh(entry, cullMode, "ccw", "normal", overlay);
					mesh(entry, cullMode, "ccw", "additive", blended);
					mesh(entry, cullMode, "ccw", "additive", overlay);
					mesh(entry, cullMode, "cw", "normal", blended);
				}
				// drawn over everything: a glow, a marker
				const onTop = { depthWrite: false, depthTest: false };
				mesh([family, fog], "none", "ccw", "normal", onTop);
				mesh([family, fog], "none", "ccw", "additive", onTop);
			}
		}
	}

	/**
	 * end the open pass and submit the frame's command buffer
	 * @override
	 */
	flush() {
		// A bracketed draw is sitting in an offscreen target that has not been
		// composited yet, so it has to land BEFORE the encoder is submitted
		// below — otherwise the frame ships without it. This is what makes the
		// last draw of a frame appear: nothing calls setBatcher after it.
		if (this._advancedBlendOpen === true && this._advancedBlendBusy === 0) {
			this._closeAdvancedBlend();
		}
		this.currentBatcher?.flush();
		if (this.renderPass !== null) {
			this.renderPass.end();
			this.renderPass = null;
		}
		if (this.commandEncoder !== null) {
			this.device.queue.submit([this.commandEncoder.finish()]);
			this.commandEncoder = null;
			this.frameTextureView = null;
			this.frameTexture = null;
		}
		if (this.pipelineCache != null) {
			this.pipelineCache.inFrame = false;
		}
		this.destroyRetiredTextures();
	}

	/**
	 * drop the open pass and encoder without submitting (mid-frame
	 * exception recovery, reset, destroy)
	 * @ignore
	 * @internal
	 */
	abandonFrame() {
		if (this.renderPass !== null) {
			this.renderPass.end();
			this.renderPass = null;
		}
		// an encoder cannot be discarded explicitly — finish it and drop
		// the command buffer unsubmitted
		if (this.commandEncoder !== null) {
			this.commandEncoder.finish();
			this.commandEncoder = null;
		}
		this.frameTextureView = null;
		this.frameTexture = null;
		if (this.pipelineCache != null) {
			this.pipelineCache.inFrame = false;
		}
		// an abandoned frame may have died inside a post-effect bracket —
		// never leave an offscreen target active for the next frame
		this.currentRenderTarget = null;
		this.pendingColorClear = false;
		this.pendingDepthClear = false;
		this.currentPipeline = null;

		// Every batcher's pending state belongs to the frame being thrown
		// away — queued vertices, the current effect and material, segment
		// entries, composed bind groups. Carrying it into the next frame is
		// not merely stale, it is unsafe: a segment entry holds a
		// `GPUTextureView` into a texture that `destroyRetiredTextures()`
		// below is about to free, so the next `composeSegmentGroup` would
		// build a bind group over destroyed resources. The recorded draws
		// that referenced them died with the command buffer, so there is
		// nothing to preserve.
		for (const batcher of this.batchers.values()) {
			batcher.reset();
		}

		// the recorded draws are dropped with the command buffer, so any
		// texture retired during the frame can go now
		this.destroyRetiredTextures();
	}

	/**
	 * destroy GPUTextures replaced mid-frame, now that the command buffer
	 * referencing them has been submitted (or abandoned)
	 * @ignore
	 * @internal
	 */
	destroyRetiredTextures() {
		if (this.retiredTextures.length > 0) {
			for (const texture of this.retiredTextures) {
				texture.destroy();
			}
			this.retiredTextures.length = 0;
		}
		// after the frame: every bind group it composed is cached by now,
		// so this reaches the ones made over a view retired mid-frame too
		if (this.retiredViews.length > 0) {
			this.forgetTextureViews(this.retiredViews);
			this.retiredViews.length = 0;
		}
	}

	/**
	 * re-apply the current scissor state to the open pass
	 * @ignore
	 * @internal
	 */
	applyScissor() {
		if (this.renderPass === null) {
			return;
		}
		const [width, height] = this.getTargetSize();
		if (this.scissorActive === true) {
			// clamp defensively: an out-of-attachment scissor is a WebGPU
			// validation error that invalidates the whole pass (GL clamps)
			const s = this.currentScissor;
			const x = Math.min(Math.max(s[0], 0), width);
			const y = Math.min(Math.max(s[1], 0), height);
			const w = Math.min(Math.max(s[2], 0), width - x);
			const h = Math.min(Math.max(s[3], 0), height - y);
			this.renderPass.setScissorRect(x, y, w, h);
		} else {
			this.renderPass.setScissorRect(0, 0, width, height);
		}
	}

	/**
	 * Clear the current clip region with the given color — a full-viewport
	 * triangle clipped by the active scissor, drawn with blending replaced
	 * (WebGPU has no scissored clear operation). Used mid-frame by
	 * ColorLayer and Container backgrounds.
	 *
	 * Deliberate divergence from the GL backend: because this is a draw,
	 * it honors an active stencil mask (GL's `gl.clear` ignores stencil and
	 * clears the whole scissor region) — under a mask, the clear fills the
	 * mask window only, which is the behavior masks actually promise.
	 * @param {Color|string} [color="#000000"] - css color
	 * @param {boolean} [opaque=false] - allow transparency or not
	 */
	clearColor(color = "#000000", opaque = false) {
		if (typeof this.device === "undefined") {
			return;
		}
		// a clear wipes the destination, so a bracketed draw still waiting to
		// be composited has to land first — otherwise it would appear ON TOP
		// of the clear instead of under it. Also covers clearRect, which
		// routes through here.
		this._drainAdvancedBlend();
		// pending vertices belong before the clear
		this.currentBatcher?.flush();
		const pass = this.ensurePass();

		let rgba;
		if (color instanceof Color) {
			rgba = this._clearValueOf(color, opaque);
		} else {
			const _color = colorPool.get();
			rgba = this._clearValueOf(_color.parseCSS(color), opaque);
			colorPool.release(_color);
		}
		const slot = this.uniformRing.pushClearColor(
			rgba[0],
			rgba[1],
			rgba[2],
			rgba[3],
		);
		const pipeline = this.pipelineCache.get(
			"clear",
			"triangle-list",
			"none",
			true,
			// the clear respects the mask like any other draw
			this.stencilMode === "test" ? "test" : "none",
		);
		pass.setPipeline(pipeline);
		pass.setBindGroup(0, slot.bindGroup, [slot.dynamicOffset]);
		pass.draw(3);
		// the clear draw invalidated the tracked pipeline/bindings
		this.currentPipeline = null;
	}

	/**
	 * Erase the pixels in the given rectangular area by setting them to
	 * transparent black (rgba(0,0,0,0)).
	 * @param {number} x - x axis of the coordinate for the rectangle starting point.
	 * @param {number} y - y axis of the coordinate for the rectangle starting point.
	 * @param {number} width - The rectangle's width.
	 * @param {number} height - The rectangle's height.
	 */
	clearRect(x, y, width, height) {
		this.save();
		this.clipRect(x, y, width, height);
		// actual transparent black — the bare clearColor() default
		// ("#000000") parses with alpha 1 and would paint OPAQUE black
		this.clearColor("rgba(0,0,0,0)");
		this.restore();
	}

	/**
	 * Draw a tile layer: WGSL-eligible layers (`renderMode ===
	 * "shader"`) draw through the GPU tile path — one quad per tileset,
	 * GID lookup in a per-layer index texture; everything else falls
	 * through to the base per-tile loop.
	 * @param {object} layer - the TileLayer to draw
	 * @param {object} rect - the visible region in world coords
	 * @override
	 */
	drawTileLayer(layer, rect) {
		// a layer asked for this path after it was found unfit for it is
		// still drawn, tile by tile
		if (
			layer.renderMode === "shader" &&
			TILELAYER_ORIENTATIONS[layer.orientation]?.draws(layer) === true
		) {
			this._tileLayerRendererFor(layer.orientation).draw(layer, rect);
			return;
		}
		super.drawTileLayer(layer, rect);
	}

	/**
	 * What draws the tile layers of maps of one orientation. Device-scoped,
	 * and (re)built when first asked for: a device loss rebuilds the pipeline
	 * cache, detected via the epoch stamp.
	 * @param {string} orientation - one of `TILELAYER_ORIENTATIONS`
	 * @returns {TileLayerGPURenderer} the renderer of those layers
	 * @ignore
	 * @internal
	 */
	_tileLayerRendererFor(orientation) {
		let gpu = this.tileLayerRenderers.get(orientation);
		if (gpu === undefined || gpu.epoch !== this.pipelineCache.epoch) {
			gpu = new TileLayerGPURenderer(this, orientation);
			this.tileLayerRenderers.set(orientation, gpu);
		}
		return gpu;
	}

	/**
	 * @ignore
	 * @internal
	 */
	releaseTileLayer(layer) {
		for (const gpu of this.tileLayerRenderers.values()) {
			gpu.release(layer);
		}
	}

	/**
	 * A tile layer drawn tile by tile: the sprite shaders keep each tile's
	 * samples half a texel inside it (see `gpu/frame.js`), so two tiles
	 * never blend the next tile of their tileset in along their edge.
	 * @ignore
	 * @internal
	 */
	beginTileLayer() {
		this.setDrawingTiles(true);
	}

	/**
	 * @ignore
	 * @internal
	 */
	endTileLayer() {
		this.setDrawingTiles(false);
	}

	/**
	 * Flip `drawingTiles`, and when that changes the sprite shaders' frame
	 * clamp, draw the quads queued under the old one and push a frame-globals
	 * slot carrying the new one (the shaders read it from there).
	 * @param {boolean} on - whether a tile layer is drawing
	 * @ignore
	 * @internal
	 */
	setDrawingTiles(on) {
		const before = frameClampMode(this);
		this.drawingTiles = on;
		// pushed even when no pass is open, which happens mid-frame too (a
		// post effect, a mask, a flush): the next draws read it
		if (frameClampMode(this) !== before && this.uniformRing !== null) {
			this.currentBatcher?.flush();
			this.pushFrameGlobals();
		}
	}

	/**
	 * Add a batcher to this renderer.
	 * @param {WebGPUBatcher} batcher - a batcher instance
	 * @param {string} [name="default"] - the batcher name
	 * @param {boolean} [activate=false] - true to set this batcher as the active one
	 */
	addBatcher(batcher, name = "default", activate = false) {
		// gate on the BACKEND base, not the neutral one: a neutral or
		// WebGL batcher has none of the pass/pipeline machinery and
		// would fail mid-activation instead
		if (!(batcher instanceof WebGPUBatcher)) {
			throw new Error(
				"addBatcher: batcher must be a WebGPUBatcher subclass (custom WebGPU batchers extend WebGPUBatcher)",
			);
		}
		if (typeof this.batchers.get(name) !== "undefined") {
			throw new Error("Invalid Batcher name");
		}
		this.batchers.set(name, batcher);
		if (activate === true) {
			this.setBatcher(name);
		}
	}

	/**
	 * Set the active batcher for this renderer — flush + unbind the
	 * outgoing one, bind the incoming. Unlike the GL backend there is no
	 * projection re-sync: the projection lives in the shared frame-globals
	 * bind group, not in per-program uniforms.
	 * @param {string} [name="default"] - a batcher name
	 * @returns {WebGPUBatcher} the now-active batcher
	 */
	setBatcher(name = "default") {
		const batcher = this.batchers.get(name);
		if (typeof batcher === "undefined") {
			throw new Error("Invalid Batcher");
		}

		// Advanced blend modes bracket EACH draw. Every draw entry point on
		// this renderer calls setBatcher, which makes this the one place that
		// sees them all — and it sits ABOVE the same-batcher fast path below,
		// or the bracket would follow batcher SWITCHES rather than draws and
		// the per-draw semantics would collapse.
		if (this._advancedBlendBusy === 0) {
			if (this._advancedBlendOpen === true) {
				this._closeAdvancedBlend();
			}
			if (isAdvancedBlendMode(this.currentBlendMode) === true) {
				if (
					(name === "mesh" || name === "litMesh") &&
					this._flatMeshDraw !== true
				) {
					// the offscreen gets its own depth state and the composite
					// is a screen-space quad writing no depth, so later meshes
					// would not test against it
					this._warnAdvancedBlendFallback("3D meshes");
				} else {
					this._openAdvancedBlend();
				}
			}
		}

		if (this.currentBatcher !== batcher) {
			if (this.currentBatcher !== null) {
				this.currentBatcher.flush();
				this.currentBatcher.unbind();
			}
			this.currentBatcher = batcher;
			this.currentBatcher.bind();
		}
		return this.currentBatcher;
	}

	/**
	 * Draw a textured triangle mesh — the mesh-path contract of the base
	 * renderer, on this backend's pipeline-state model. Unlike GL there is
	 * no device state to toggle: depth testing (write + LEQUAL) and the
	 * per-mesh face culling are axes of the pipeline the mesh batcher
	 * looks up per flush, and the once-per-target depth clear is the
	 * pass's `depthLoadOp` (armed by `clear()`/`setRenderTarget`).
	 * @param {object} mesh - a Mesh object with vertices, uvs, indices, and texture properties
	 * @param {Matrix3d} [modelMatrix] - the mesh's model matrix. When given,
	 *   the mesh is drawn from persistent model-space geometry and placed
	 *   entirely by uniforms; when omitted, its vertices are taken as
	 *   already positioned and accumulated through the batcher (the
	 *   2D-camera path).
	 * @override
	 */
	/**
	 * Draw one ground shadow per instance of an `InstancedMesh` (#1515), in a
	 * single recorded call over the mesh's own instance buffer.
	 * @param {InstancedMesh} mesh - the mesh casting the shadows
	 * @param {Matrix3d} shadowMatrix - the group matrix flattened onto the ground
	 * @param {object} quad - the shared shadow quad
	 * @param {Float32Array} [params] - the values the blobs are built from,
	 * the set's own unless a queued copy is replayed
	 * @ignore
	 * @internal
	 */
	drawInstancedShadow(mesh, shadowMatrix, quad, params = mesh._shadowParams) {
		const tint = this.currentTint.toUint32(this.getGlobalAlpha());
		// held back for the transparent pass for the same reason a per-object
		// decal is — see `Renderer#queueTransparent`
		if (this._transparentFlushing !== true) {
			this.queueTransparent(quad, shadowMatrix, tint, "normal", mesh);
			return;
		}
		this.setBatcher(quad.lit === true ? "litMesh" : "mesh");
		this.currentBatcher.drawInstancedShadow(
			mesh,
			shadowMatrix,
			tint,
			quad,
			params,
		);
	}

	drawMesh(mesh, modelMatrix) {
		// A fully transparent mesh must not draw. The mesh pipeline renders
		// opaque, so the alpha never reaches a blend stage: the colour is
		// multiplied by zero and written as opaque black, and `alpha = 0`
		// paints a black silhouette instead of hiding the mesh.
		// `CanvasRenderer.drawMesh` has always skipped at this threshold.
		if (this.getGlobalAlpha() < 1 / 255) {
			return;
		}

		const retained = modelMatrix !== undefined;

		// Route a transparent draw into the transparent pass rather than
		// drawing it here. It writes no depth, so every opaque mesh still to
		// come would paint over it, and blending needs back-to-front order.
		//
		// `mesh.transparent` is tri-state: `true` always (a soft-alpha TEXTURE
		// is invisible to the check below), `false` never, and unset means
		// "whenever this draw resolves to fractional alpha" — the opaque
		// pipeline writes premultiplied colour with blend `"none"`, so a faded
		// mesh darkens toward black instead of fading. `_blendedDraw` marks the
		// internal decal quads. Kept in step with the WebGL twin.
		// An overlay (`Mesh#overlay`) is always drawn there, whatever
		// `transparent` says: after every opaque mesh, and biased toward the
		// camera by the batcher.
		const packedTint = this.currentTint.toUint32(this.getGlobalAlpha());
		if (
			retained &&
			this._transparentFlushing !== true &&
			(meshAlwaysBlended(mesh) ||
				(mesh.transparent !== false && packedTint >>> 24 !== 0xff))
		) {
			this.queueTransparent(
				mesh,
				modelMatrix,
				packedTint,
				mesh._blendedDraw === true ? "normal" : mesh.blendMode,
				undefined,
			);
			return;
		}

		if (this.meshDepthActive !== true) {
			// the depth half of the attachment is live from here on — pass
			// restarts preserve it and clears follow the armed policy (see
			// resolveDepthOps). The pass open RIGHT NOW was begun with the
			// pre-mesh discard ops, so arm a clear as well: a mid-frame
			// restart on this activation frame (mask, capture) must CLEAR
			// rather than "load" the discarded — undefined — contents.
			// Costs one extra depth clear on this frame only.
			this.meshDepthActive = true;
			this.pendingDepthClear = true;
		}

		// a hosted custom shader (mesh.shader): a GLShader carrying a WGSL
		// module (isWebGPU) is a complete mesh-contract program — route it
		// to the batcher, which realizes it as its own shader family.
		// Anything else in the slot cannot host a mesh here — a ShaderEffect
		// (WGSL effect realizations are bound to the frozen quad vertex
		// layout) or a GLSL-only shader — so draw the mesh with the built-in
		// shading rather than dropping it, and say so once.
		const customShader =
			this.customShader != null && this.customShader.isWebGPU === true
				? this.customShader
				: null;
		// A ShaderEffect is realized against the mesh contract instead of
		// being refused: its body is spliced into the engine's own mesh
		// module and its uniform block moves to group 3 binding 1, since
		// `uMesh` holds binding 0 (#1658).
		const hostedEffect =
			customShader === null &&
			this.customShader != null &&
			typeof this.customShader.wgslRealization !== "undefined" &&
			meshHostingBlocker(
				this.customShader.wgslRealization.builtins,
				this.customShader.wgslRealization.textures,
				"wgsl",
			) === null &&
			this.customShader.wgslRealization.meshModule(
				this.batchers
					.get(
						meshUsesLitPipeline(mesh) && this.batchers.has("litMesh")
							? "litMesh"
							: "mesh",
					)
					?.shaderSource?.() ?? "",
			) !== null
				? this.customShader
				: null;
		if (
			this.customShader != null &&
			customShader === null &&
			hostedEffect === null
		) {
			// Two genuinely different reasons, and saying the wrong one costs
			// hours: a ShaderEffect IS dual-language, so telling its author it
			// "carries no wgsl module" sends them looking for a body that is
			// already there. What actually disqualifies it is the vertex
			// contract — an effect realization is assembled against the frozen
			// QUAD layout, which a mesh does not use.
			const realization = this.customShader.wgslRealization;
			const blocker =
				typeof realization !== "undefined"
					? meshHostingBlocker(
							realization.builtins,
							realization.textures,
							"wgsl",
						)
					: null;
			warnOnce(
				blocker !== null
					? `melonJS: this ShaderEffect cannot be hosted on a Mesh — ${blocker}. The mesh draws with the built-in shading.`
					: "melonJS: this custom shader cannot be hosted on a Mesh by the WebGPU renderer (it carries no `wgsl` module) — the mesh draws with the built-in shading",
			);
		}

		this._flatMeshDraw =
			!retained && mesh.transparent === true && mesh.depthTest === false;
		const batcher = this.setBatcher(
			meshUsesLitPipeline(mesh) && this.batchers.has("litMesh")
				? "litMesh"
				: "mesh",
		);
		this._flatMeshDraw = false;
		batcher.customShader = customShader;
		// An INSTANCED draw does not host an effect. Its module and pipeline
		// layout come from the instanced family, which knows nothing about the
		// effect's group-3 block, so binding the combined group against it
		// fails draw-time validation and the whole command buffer is dropped —
		// a flickering scene rather than an unshaded mesh. WebGL warns once and
		// falls back here; do the same rather than break frames.
		const instanced =
			mesh.instanceLayout !== undefined &&
			retained &&
			this.supportsInstancing === true;
		if (instanced && hostedEffect !== null) {
			warnOnce(
				"melonJS: a ShaderEffect cannot be hosted on an InstancedMesh — the instanced shading is a separate shader family. The mesh draws with the built-in shading.",
			);
		}
		batcher.hostedEffect = instanced ? null : hostedEffect;
		// an effect measuring in texels counts the mesh's
		if (batcher.hostedEffect !== null) {
			const image = mesh.texture?.getTexture();
			if (image !== undefined) {
				hostedEffect._setSourceSize?.(
					image.width || image.videoWidth || 1,
					image.height || image.videoHeight || 1,
				);
			}
		}

		// per-mesh culling is a pipeline axis here. Retained geometry keeps
		// its authored winding, so the axis bridge's reflection (which
		// mirrors handedness) is undone by flipping which orientation counts
		// as front-facing; right-handed meshes are bridged by a rotation,
		// which preserves winding. Winding is irrelevant with culling off —
		// "ccw" there keeps the pipeline permutation count down.
		const culling = mesh.cullBackFaces === true;
		const state = batcher.meshState;
		state.cullMode = culling ? "back" : "none";
		state.frontFace =
			culling && retained && mesh.rightHanded !== true ? "cw" : "ccw";

		// finally: the hosted module is per-mesh state — a throw mid-draw
		// (e.g. an unsupported-format texture upload) must not leak it into
		// a later mesh (or the frame-end drain) that didn't ask for it
		try {
			const tint = this.currentTint.toUint32(this.getGlobalAlpha());
			if (instanced) {
				// one geometry, N copies, one recorded draw — the per-instance
				// records carry what each copy differs by, while `modelMatrix`
				// places the group as a whole
				batcher.drawInstancedMesh(mesh, modelMatrix, tint);
			} else if (retained) {
				batcher.drawRetainedMesh(mesh, modelMatrix, tint);
			} else {
				// a 2D camera has no transparent pass: a mesh asking to be
				// blended is, in its place in the drawing order
				batcher.flatBlend =
					mesh.transparent === true ? this.currentBlendMode : null;
				batcher.flatDepthTest = mesh.depthTest;
				batcher.addMesh(mesh, tint);
				// drain the batcher only — renderer.flush() submits the frame
				batcher.flush();
			}
		} finally {
			batcher.flatBlend = null;
			batcher.customShader = null;
			// ...and the hosted effect with it. Left set, it reaches the one
			// batcher entry point that does NOT come through here — the
			// instanced ground-shadow pass — which would then build the
			// combined group-3 binding against a shadow pipeline whose layout
			// was frozen without it, and drop the frame.
			batcher.hostedEffect = null;
		}
	}

	/**
	 * Release any retained geometry held for the given mesh (called from
	 * `Mesh.onDeactivateEvent` / `Mesh.destroy`).
	 * @param {object} mesh - the mesh whose GPU geometry should be freed
	 */
	deleteMeshGeometry(mesh) {
		// a mesh torn down between being queued and the transparent pass
		// running must not be replayed — the replay would re-upload geometry
		// for something the caller has finished with
		this.removeQueuedTransparent(mesh);
		this.batchers.forEach((batcher) => {
			batcher.releaseRetained?.(mesh);
		});
	}

	/**
	 * Reset the transform to identity
	 */
	resetTransform() {
		this.currentTransform.identity();
	}

	/**
	 * adds a translation transformation to the current matrix
	 * @param {number} x - distance to move in the horizontal direction
	 * @param {number} y - distance to move in the vertical direction
	 */
	translate(x, y) {
		// not snapped here: a draw is snapped once, where it lands (see
		// _pixelSnapBegin)
		this.currentTransform.translate(x, y);
	}

	/**
	 * adds a rotation to the transformation matrix
	 * @param {number} angle - the rotation angle, clockwise in radians
	 */
	rotate(angle) {
		this.currentTransform.rotate(angle);
	}

	/**
	 * adds a scaling transformation to the renderer units
	 * @param {number} x - horizontal scaling factor
	 * @param {number} y - vertical scaling factor
	 */
	scale(x, y) {
		this.currentTransform.scale(x, y, 1);
	}

	/**
	 * Multiply the given matrix (or 2D affine components) into the current
	 * transformation matrix
	 * @param {Matrix2d|Matrix3d|number} a - a matrix, or the a component
	 * @param {number} [b] - the b component
	 * @param {number} [c] - the c component
	 * @param {number} [d] - the d component
	 * @param {number} [e] - the e component
	 * @param {number} [f] - the f component
	 */
	transform(a, b, c, d, e, f) {
		if (typeof a === "object") {
			// accepts both Matrix2d and Matrix3d (no temporary copy needed)
			this.currentTransform.multiply(a);
		} else {
			// individual 2D affine components
			this.currentTransform.multiply(
				tempMatrix.setTransform(a, b, 0, 0, c, d, 0, 0, 0, 0, 1, 0, e, f, 0, 1),
			);
		}
	}

	/**
	 * Reset then multiply the transformation matrix
	 * @param {Matrix2d|Matrix3d|number} a - a matrix, or the a component
	 * @param {number} [b] - the b component
	 * @param {number} [c] - the c component
	 * @param {number} [d] - the d component
	 * @param {number} [e] - the e component
	 * @param {number} [f] - the f component
	 */
	setTransform(a, b, c, d, e, f) {
		this.resetTransform();
		this.transform(a, b, c, d, e, f);
	}

	/**
	 * saves the entire state of the renderer onto the state stack
	 */
	save() {
		this.renderState.currentShader = this.customShader;
		// the line width is a plain field here, not context state: hand it
		// to the stack so restore() puts it back, as on Canvas
		this.renderState.lineWidth = this.lineWidth;
		this.renderState.save(this.scissorActive === true);
	}

	/**
	 * restores the most recently saved renderer state
	 */
	restore() {
		const canvas = this.getCanvas();
		// Peek at the to-be-restored scissor so vertices queued inside a
		// tighter clip drain under the CURRENT scissor before it widens —
		// otherwise they would flush later and visually escape their clip.
		const peek = this.renderState.peekScissor();
		const cur = this.currentScissor;
		const curActive = this.scissorActive === true;
		const willBeActive = peek !== null;
		const scissorChanging =
			curActive !== willBeActive ||
			(willBeActive &&
				(cur[0] !== peek[0] ||
					cur[1] !== peek[1] ||
					cur[2] !== peek[2] ||
					cur[3] !== peek[3]));
		if (scissorChanging) {
			this.currentBatcher?.flush();
		}
		const result = this.renderState.restore(canvas.width, canvas.height);
		if (result !== null) {
			this.lineWidth = this.renderState.lineWidth;
			this.setBlendMode(result.blendMode);
			if (scissorChanging) {
				this.scissorActive = result.scissorActive === true;
				this.applyScissor();
			}
		}
		// sync gradient and shader from renderState
		this.currentGradient = this.renderState.currentGradient;
		this.customShader = this.renderState.currentShader;
	}

	/**
	 * Multiply the global alpha
	 * @param {number} alpha - global alpha value (0..1)
	 */
	setGlobalAlpha(alpha) {
		// apart from the colour's own alpha, as a 2D context keeps its
		// globalAlpha apart from its fillStyle
		this.renderState.globalAlpha = alpha;
	}

	/**
	 * Return the global alpha
	 * @returns {number} global alpha value
	 */
	getGlobalAlpha() {
		return this.renderState.globalAlpha;
	}

	/**
	 * Set the current fill & stroke style color
	 * @param {Color|string|Gradient} color - css color string or a Gradient object
	 */
	setColor(color) {
		if (color instanceof Gradient) {
			this.renderState.currentGradient = color;
			this.currentGradient = color;
		} else {
			this.renderState.currentGradient = null;
			this.currentGradient = null;
			// the colour keeps its own alpha: fills and strokes are drawn at
			// it times the global alpha (see `packedFillColor`)
			this.currentColor.copy(color);
		}
	}

	/**
	 * set the current blend mode for this renderer. <br>
	 * Both GPU renderers support the full set — the Canvas fallback supports
	 * every mode below except `"none"`: <br>
	 * - "normal" : draws new content on top of the existing content <br>
	 * <img src="../images/normal-blendmode.png" width="180"/> <br>
	 * - "add", "additive", or "lighter" : color values are added together <br>
	 * <img src="../images/add-blendmode.png" width="180"/> <br>
	 * - "multiply" : pixels are multiplied, resulting in a darker picture <br>
	 * <img src="../images/multiply-blendmode.png" width="180"/> <br>
	 * - "screen" : pixels are inverted, multiplied, and inverted again (opposite of multiply) <br>
	 * <img src="../images/screen-blendmode.png" width="180"/> <br>
	 * - "darken" : retains the darkest pixels of both layers <br>
	 * <img src="../images/darken-blendmode.png" width="180"/> <br>
	 * - "lighten" : retains the lightest pixels of both layers <br>
	 * <img src="../images/lighten-blendmode.png" width="180"/> <br>
	 * - "overlay" : multiplies or screens, depending on the backdrop <br>
	 * <img src="../images/overlay-blendmode.png" width="180"/> <br>
	 * - "hard-light" : overlay with the layers swapped — a harsh spotlight <br>
	 * <img src="../images/hard-light-blendmode.png" width="180"/> <br>
	 * - "soft-light" : a diffused spotlight, gentler than hard-light <br>
	 * <img src="../images/soft-light-blendmode.png" width="180"/> <br>
	 * - "color-dodge" : brightens the backdrop to reflect the source <br>
	 * <img src="../images/color-dodge-blendmode.png" width="180"/> <br>
	 * - "color-burn" : darkens the backdrop to reflect the source <br>
	 * <img src="../images/color-burn-blendmode.png" width="180"/> <br>
	 * - "difference" : the absolute difference of the two layers <br>
	 * <img src="../images/difference-blendmode.png" width="180"/> <br>
	 * - "exclusion" : like difference, but lower in contrast <br>
	 * <img src="../images/exclusion-blendmode.png" width="180"/> <br>
	 * - "none" : blending disabled — the source replaces the destination
	 * outright, alpha included <br>
	 * A few draw types cannot honour every mode — 3D meshes, and fills using
	 * a {@link Gradient} — and fall back to "normal" with a one-time console
	 * warning. `setBlendMode` returns what it actually applied, so comparing
	 * the result against your request detects that case.
	 * @see https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation
	 * @param {string} [mode="normal"] - blend mode
	 * @param {boolean} [premultipliedAlpha=true] - whether textures use premultiplied alpha (affects the source blend factor)
	 * @returns {string} the blend mode actually applied (may differ if the requested mode is unsupported)
	 */
	setBlendMode(mode = "normal", premultipliedAlpha = true) {
		const normalized = normalizeBlendMode(mode);
		// An advanced mode must survive VERBATIM in `currentBlendMode`: it is
		// what drives the per-draw bracket and what `getBlendMode()` reports,
		// and `normalizeBlendMode` collapses all six to "normal". Storing the
		// collapsed value would strand an open bracket — the setBlendMode
		// clearing it would compare "normal" against "normal", hit the early
		// return below, and leave every later draw in the advanced mode.
		// Everything else keeps collapsing, so the alias set still shares one
		// pipeline key. The key itself is safe either way: `cache.get` runs
		// `normalizeBlendMode` on whatever it is handed.
		const advanced = isAdvancedBlendMode(mode);
		const tracked = advanced === true ? mode : normalized;
		if (
			this.currentBlendMode !== tracked ||
			this.premultipliedAlpha !== premultipliedAlpha
		) {
			// geometry already bracketed belongs to the OUTGOING mode —
			// composite it before the mode changes underneath it
			this._drainAdvancedBlend();
			this.currentBatcher?.flush();
			this.currentBlendMode = tracked;
			this.premultipliedAlpha = premultipliedAlpha;
		}
		// One rule, shared with the WebGL backend: a mode the engine honours
		// reports ITSELF (including an alias like `add`, which shares a pipeline
		// with `additive` but must not come back under that name), and only a
		// genuinely unimplemented mode reports "normal". Callers compare the
		// return value against their request to probe support, so reporting the
		// canonical name for an alias once made `add` and `lighter` look
		// rejected on this backend while WebGL showed them accepted.
		return reportedBlendMode(mode);
	}

	/**
	 * Set the projection matrix — pushes a fresh frame-globals slot so
	 * draws already recorded keep the projection they were queued under
	 * (floating containers swap the projection mid-frame).
	 * @param {Matrix3d} matrix - the new projection matrix
	 */
	setProjection(matrix) {
		this.currentBatcher?.flush();
		super.setProjection(matrix);
		// a slot is pushed even when no pass is open (slots are plain
		// buffer writes; the binding is consumed by the next flush) so the
		// projection is never stale after an explicit mid-frame flush()
		if (this.uniformRing !== null) {
			this.pushFrameGlobals();
		}
	}

	/**
	 * push a fresh frame-globals slot (projection + lineWidth); records the
	 * lineWidth written so batchers can detect when the slot goes stale
	 * @ignore
	 * @internal
	 */
	pushFrameGlobals() {
		this.currentFrameBinding = this.uniformRing.pushFrameGlobals(
			this.projectionMatrix,
			this.lineWidth,
			frameClampMode(this),
		);
		this.currentFrameLineWidth = this.lineWidth;
	}

	/**
	 * Draw an image onto the frame (Canvas-compatible 3/5/9-argument forms).
	 * @param {HTMLImageElement|HTMLCanvasElement|HTMLVideoElement|ImageBitmap|OffscreenCanvas|VideoFrame} image - the source image
	 * @param {number} sx - source x (or destination x in the 3/5-arg forms)
	 * @param {number} sy - source y (or destination y in the 3/5-arg forms)
	 * @param {number} [sw] - source width
	 * @param {number} [sh] - source height
	 * @param {number} [dx] - destination x
	 * @param {number} [dy] - destination y
	 * @param {number} [dw] - destination width
	 * @param {number} [dh] - destination height
	 */
	drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
		if (typeof sw === "undefined") {
			sw = dw = image.width;
			sh = dh = image.height;
			dx = sx;
			dy = sy;
			sx = 0;
			sy = 0;
		} else if (typeof dx === "undefined") {
			dx = sx;
			dy = sy;
			dw = sw;
			dh = sh;
			sw = image.width;
			sh = image.height;
			sx = 0;
			sy = 0;
		}

		// same lit gate as the GL backend: only normal-mapped sprites in a
		// lit scene pay the lit path; everything else stays on "quad".
		// Two extra conditions this backend needs:
		// - an active customShader (the single-effect fast path) wins over
		//   the lit gate — the lit pipeline has no effect stage, so routing
		//   the quad there would silently drop the effect. A deliberate
		//   divergence from GL (which runs the effect's shader over its lit
		//   vertex stream): here the sprite draws effected-but-unlit rather
		//   than lit-but-uneffected, and never silently loses the effect.
		// - the light block must have been snapshotted THIS frame: the lit
		//   batcher's binding points into the per-frame effect-uniform arena,
		//   so a stale (previous-frame) binding would sample reused bytes.
		const lit = this.batchers.get("litQuad");
		const useLit =
			typeof lit !== "undefined" &&
			this.customShader == null &&
			this.activeLightCount > 0 &&
			this.currentNormalMap !== null &&
			lit.hasCurrentLightBinding(this.frameId);
		this.setBatcher(useLit ? "litQuad" : "quad");

		const texture = this.cache.get(image);
		// Video sources need their GPU texture refreshed as the video
		// plays — same duck-typed version-stamp convention as the WebGL
		// backend: re-upload only when a new frame was actually presented,
		// or every draw when no stamp is available.
		let reupload = false;
		if (typeof image.videoWidth !== "undefined") {
			if (image.version === undefined) {
				reupload = true;
			} else if (texture._videoFrameVersion !== image.version) {
				texture._videoFrameVersion = image.version;
				reupload = true;
			}
		}
		const uvs = texture._quadUVs(image, sx, sy, sw, sh);
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(dx, dy, dw, dh);
		this.currentBatcher.addQuad(
			texture,
			dx,
			dy,
			dw,
			dh,
			uvs[0],
			uvs[1],
			uvs[2],
			uvs[3],
			this.currentTint.toUint32(this.getGlobalAlpha()),
			reupload,
			useLit ? this.currentNormalMap : undefined,
		);
		this._pixelSnapEnd(snapped);
	}

	/**
	 * The compressed-texture families this device supports, in the same
	 * shape as the GL backend (one key per family; supported families hold
	 * an object of WebGL format constants — the values the loader parsers
	 * emit — unsupported ones are null, so the shared
	 * hasSupportedCompressedFormats works unchanged). PVRTC has no WebGPU
	 * equivalent and stays null.
	 * @returns {object} one key per extension family
	 * @override
	 */
	getSupportedCompressedTextureFormats() {
		if (typeof this.supportedCompressedFormats === "undefined") {
			const features = this.device?.features;
			const bc = features?.has("texture-compression-bc") === true;
			const etc2 = features?.has("texture-compression-etc2") === true;
			const astc = features?.has("texture-compression-astc") === true;
			const table = {
				astc: astc
					? {
							COMPRESSED_RGBA_ASTC_4x4_KHR: 0x93b0,
							COMPRESSED_RGBA_ASTC_5x4_KHR: 0x93b1,
							COMPRESSED_RGBA_ASTC_5x5_KHR: 0x93b2,
							COMPRESSED_RGBA_ASTC_6x5_KHR: 0x93b3,
							COMPRESSED_RGBA_ASTC_6x6_KHR: 0x93b4,
							COMPRESSED_RGBA_ASTC_8x5_KHR: 0x93b5,
							COMPRESSED_RGBA_ASTC_8x6_KHR: 0x93b6,
							COMPRESSED_RGBA_ASTC_8x8_KHR: 0x93b7,
							COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR: 0x93d0,
							COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR: 0x93d1,
							COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR: 0x93d2,
							COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR: 0x93d3,
							COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR: 0x93d4,
							COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR: 0x93d5,
							COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR: 0x93d6,
							COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR: 0x93d7,
						}
					: null,
				bptc: bc ? { COMPRESSED_RGBA_BPTC_UNORM_EXT: 0x8e8c } : null,
				s3tc: bc
					? {
							COMPRESSED_RGB_S3TC_DXT1_EXT: 0x83f0,
							COMPRESSED_RGBA_S3TC_DXT3_EXT: 0x83f2,
							COMPRESSED_RGBA_S3TC_DXT5_EXT: 0x83f3,
						}
					: null,
				s3tc_srgb: bc
					? {
							COMPRESSED_SRGB_S3TC_DXT1_EXT: 0x8c4c,
							COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT: 0x8c4d,
							COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT: 0x8c4e,
							COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT: 0x8c4f,
						}
					: null,
				pvrtc: null,
				// ETC1 payloads upload as ETC2 rgb8 (superset)
				etc1: etc2 ? { COMPRESSED_RGB_ETC1_WEBGL: 0x8d64 } : null,
				etc2: etc2
					? {
							COMPRESSED_RGB8_ETC2: 0x9274,
							COMPRESSED_SRGB8_ETC2: 0x9275,
							COMPRESSED_RGB8_PUNCHTHROUGH_ALPHA1_ETC2: 0x9276,
							COMPRESSED_SRGB8_PUNCHTHROUGH_ALPHA1_ETC2: 0x9277,
							COMPRESSED_RGBA8_ETC2_EAC: 0x9278,
							COMPRESSED_SRGB8_ALPHA8_ETC2_EAC: 0x9279,
							COMPRESSED_R11_EAC: 0x9270,
							COMPRESSED_SIGNED_R11_EAC: 0x9271,
							COMPRESSED_RG11_EAC: 0x9272,
							COMPRESSED_SIGNED_RG11_EAC: 0x9273,
						}
					: null,
			};
			// no device = the renegotiation window after a device loss: the
			// all-null table is only valid for this instant and must not be
			// memoized, or the replacement device's families would stay
			// locked to null
			if (typeof this.device === "undefined") {
				return table;
			}
			this.supportedCompressedFormats = table;
		}
		return this.supportedCompressedFormats;
	}

	/**
	 * Pack the active 2D lights and hand the std140 block to the lit
	 * batcher — the WebGPU realization of the backend-neutral lighting
	 * contract (Camera2d calls this once per camera per frame).
	 * @param {Set<Light2d>|Array<Light2d>} lights - active lights
	 * @param {Color} ambient - the ambient lighting floor
	 * @param {number} [translateX=0] - camera translate x
	 * @param {number} [translateY=0] - camera translate y
	 * @param {Matrix3d|null} [turn] - how a turned camera turns its view
	 * @override
	 */
	setLightUniforms(
		lights,
		ambient,
		translateX = 0,
		translateY = 0,
		turn = null,
	) {
		if (this.lightUniformsScratch === undefined) {
			this.lightUniformsScratch = createLightUniformScratch();
		}
		const packed = packLights(
			lights,
			ambient,
			translateX,
			translateY,
			this.lightUniformsScratch,
			turn,
		);
		this.activeLightCount = packed.count;
		const lit = this.batchers.get("litQuad");
		if (lit && typeof lit.setLightUniforms === "function") {
			lit.setLightUniforms(packed);
		}
	}

	/**
	 * Draw a Light2d glow quad through the radial-gradient effect's
	 * single-effect fast path — the light's color and intensity ride the
	 * per-vertex tint, so back-to-back lights share the same pipeline.
	 * @param {Light2d} light - the light to draw
	 * @override
	 */
	drawLight(light) {
		if (this.lightShader === undefined) {
			this.lightShader = new RadialGradientEffect(this);
		}
		const previousShader = this.customShader;
		this.customShader = this.lightShader;
		const batcher = this.setBatcher("quad");
		batcher.addQuad(
			this.getLightAtlas(),
			light.pos.x,
			light.pos.y,
			light.width,
			light.height,
			0,
			0,
			1,
			1,
			// pack the light's color (RGB) and intensity (A) into the
			// vertex tint — the effect reads color.rgb / color.a
			light.color.toUint32(light.intensity),
		);
		this.customShader = previousShader;
	}

	/**
	 * Draw the ambient darkness with a hole per light, as one quad over the
	 * view through the ambient-light effect (see `AmbientLightEffect`).
	 * @ignore
	 * @internal
	 */
	drawAmbientLight(color, lights, x, y, width, height) {
		if (this._ambientShader === undefined) {
			this._ambientShader = new AmbientLightEffect(this);
		}
		this._ambientShader.setLights(lights, x, y, width, height);
		this.save();
		this.setGlobalAlpha(1.0);
		this.setBlendMode("normal");
		const previousShader = this.customShader;
		this.customShader = this._ambientShader;
		const batcher = this.setBatcher("quad");
		batcher.addQuad(
			this.getLightAtlas(),
			x,
			y,
			width,
			height,
			0,
			0,
			1,
			1,
			// the ambient color and its alpha, through the vertex tint
			color.toUint32(color.alpha),
		);
		// drawn now, under these lights: the next camera loads its own
		this.flush();
		this.customShader = previousShader;
		this.restore();
	}

	/**
	 * Lazy-init a shared 1x1 flat-normal TextureAtlas — RGB (128, 128, 255),
	 * which decodes to the tangent-space normal (0, 0, 1).
	 *
	 * Bound wherever the normal-map slot must be filled but the material has
	 * no map of its own: a multi-material mesh where only some groups carry
	 * one. Perturbing by a flat normal is the identity, so those groups shade
	 * exactly as they did before — which the diffuse texture standing in as
	 * filler would NOT do, since its colours would be read as normals.
	 * @returns {TextureAtlas}
	 * @ignore
	 * @internal
	 */
	getFlatNormalAtlas() {
		if (this.flatNormalAtlas === undefined) {
			const canvas = globalThis.document
				? globalThis.document.createElement("canvas")
				: new OffscreenCanvas(1, 1);
			canvas.width = 1;
			canvas.height = 1;
			const ctx = canvas.getContext("2d");
			ctx.fillStyle = "rgb(128, 128, 255)";
			ctx.fillRect(0, 0, 1, 1);
			this.flatNormalAtlas = new TextureAtlas(
				createAtlas(1, 1, "flatNormal", "no-repeat"),
				canvas,
				false,
			);
		}
		return this.flatNormalAtlas;
	}

	/**
	 * Lazy-init a shared 1×1 white TextureAtlas used as the source texture
	 * for drawLight's procedural effect (same rationale as the GL backend)
	 * @returns {TextureAtlas}
	 * @ignore
	 * @internal
	 */
	getLightAtlas() {
		if (this.lightAtlas === undefined) {
			const canvas = globalThis.document
				? globalThis.document.createElement("canvas")
				: new OffscreenCanvas(1, 1);
			canvas.width = 1;
			canvas.height = 1;
			const ctx = canvas.getContext("2d");
			ctx.fillStyle = "#fff";
			ctx.fillRect(0, 0, 1, 1);
			// cache=false: the atlas is only ever drawn directly through
			// addQuad, so it needs no global TextureCache registration (and
			// this renderer method must not reach for the global game)
			this.lightAtlas = new TextureAtlas(
				createAtlas(1, 1, "lightWhite", "no-repeat"),
				canvas,
				false,
			);
		}
		return this.lightAtlas;
	}

	/**
	 * Draw a pattern within the given rectangle.
	 * @param {TextureAtlas} pattern - pattern object returned by {@link WebGPURenderer#createPattern}
	 * @param {number} x - x position where to draw the pattern
	 * @param {number} y - y position where to draw the pattern
	 * @param {number} width - width of the pattern
	 * @param {number} height - height of the pattern
	 */
	drawPattern(pattern, x, y, width, height) {
		this.setBatcher("quad");
		// computed last: it is a scratch array, valid until the next call
		const uvs = pattern._quadUVs(pattern.getTexture(), 0, 0, width, height);
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(x, y, width, height);
		this.currentBatcher.addQuad(
			pattern,
			x,
			y,
			width,
			height,
			uvs[0],
			uvs[1],
			uvs[2],
			uvs[3],
			this.currentTint.toUint32(this.getGlobalAlpha()),
		);
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Create a pattern with the specified repetition
	 * @param {HTMLImageElement|SVGImageElement|HTMLVideoElement|HTMLCanvasElement|ImageBitmap|OffscreenCanvas|VideoFrame} image - source image
	 * @param {string} [repeat="no-repeat"] - one of `"repeat"` / `"repeat-x"` / `"repeat-y"` / `"no-repeat"`
	 * @returns {TextureAtlas} the patterned texture created
	 */
	createPattern(image, repeat = "no-repeat") {
		const texture = new TextureAtlas(
			createAtlas(image.width, image.height, "pattern", repeat),
			image,
		);
		// warm the resident texture + sampler pairing
		this.textureStore.getBinding(texture);
		return texture;
	}

	/**
	 * clip the given region from the canvas — all future drawing is
	 * limited to it. The clip is a transform-derived screen-space AABB
	 * applied through the pass scissor (WebGPU's `setScissorRect` is
	 * top-left-origin, so the stored coords apply without the GL y-flip;
	 * it validates containment, so the box is clamped to the canvas).
	 * @param {number} x - x axis of the upper-left corner of the region
	 * @param {number} y - y axis of the upper-left corner of the region
	 * @param {number} width - the width of the region
	 * @param {number} height - the height of the region
	 */
	clipRect(x, y, width, height) {
		const canvas = this.getCanvas();
		// treat a non-finite transform as "no further clip": the clip
		// already active, if any, stays, as a clip can only narrow
		const m = this.currentTransform;
		if (!Number.isFinite(m.tx) || !Number.isFinite(m.ty)) {
			return;
		}

		// derive the screen-space AABB by feeding the rect's 4 corners
		// through `currentTransform` — any rotation collapses to the
		// rotated-rect AABB on screen, same as the GL scissor (#1349)
		const aabb = this.clipAABB;
		aabb.clear();
		aabb.addFrame(x, y, x + width, y + height, m);
		// on whole pixels unless `subPixel` is set: each edge rounded to its
		// nearest, as any draw is (see _pixelSnapBegin). Otherwise, or turned,
		// the box covering every pixel the clip touches
		const snap = this._snapsToPixels();
		let sx = snap ? Math.round(aabb.min.x) : Math.floor(aabb.min.x);
		let sy = snap ? Math.round(aabb.min.y) : Math.floor(aabb.min.y);
		let sw = snap ? Math.round(aabb.max.x) - sx : Math.ceil(aabb.max.x - sx);
		let sh = snap ? Math.round(aabb.max.y) - sy : Math.ceil(aabb.max.y - sy);

		// a clip inside a clip is the overlap of the two, as Canvas's
		// `context.clip()` is; `save()` / `restore()` bring the outer back
		if (this.scissorActive) {
			const cs = this.currentScissor;
			const left = Math.max(sx, cs[0]);
			const top = Math.max(sy, cs[1]);
			const right = Math.min(sx + sw, cs[0] + cs[2]);
			const bottom = Math.min(sy + sh, cs[1] + cs[3]);
			sx = left;
			sy = top;
			// no overlap: an empty scissor, so nothing draws
			sw = Math.max(0, right - left);
			sh = Math.max(0, bottom - top);
		}

		// full-canvas coverage → caller intent is "no clip" (with a clip
		// already active, only when that clip covered the canvas too)
		if (
			sx <= 0 &&
			sy <= 0 &&
			sx + sw >= canvas.width &&
			sy + sh >= canvas.height
		) {
			if (this.scissorActive) {
				this.currentBatcher?.flush();
				this.scissorActive = false;
				this.applyScissor();
			}
			return;
		}

		this.setScissorRect(sx, sy, sw, sh);
	}

	/**
	 * Put back the clip a renderable's effect pass was begun under, for its
	 * composite to land inside it: a camera's view on the screen, a
	 * clipping container. The pass drops it (see `beginPostEffect`) to
	 * capture the whole canvas, and the `restore()` that ends the pass
	 * would only put it back once the composite has drawn.
	 * @ignore
	 * @internal
	 */
	_resumeSavedClip() {
		const saved = this.renderState.peekScissor();
		if (saved !== null) {
			this.setScissorRect(saved[0], saved[1], saved[2], saved[3]);
		}
	}

	/**
	 * Clamp a screen-space scissor box to the canvas and make it the
	 * active scissor (shared tail of {@link WebGPURenderer#clipRect} and
	 * {@link WebGPURenderer#enableScissor}).
	 * @param {number} sx - screen-space x
	 * @param {number} sy - screen-space y
	 * @param {number} sw - width
	 * @param {number} sh - height
	 * @ignore
	 * @internal
	 */
	setScissorRect(sx, sy, sw, sh) {
		const canvas = this.getCanvas();
		// clamp to the canvas — WebGPU raises a validation error on any
		// out-of-attachment scissor where GL silently clamps; degenerate
		// boxes become a 0-sized scissor (nothing draws), not an error
		if (sx < 0) {
			sw += sx;
			sx = 0;
		}
		if (sy < 0) {
			sh += sy;
			sy = 0;
		}
		sw = Math.max(0, Math.min(sw, canvas.width - sx));
		sh = Math.max(0, Math.min(sh, canvas.height - sy));

		const cs = this.currentScissor;
		if (
			this.scissorActive &&
			cs[0] === sx &&
			cs[1] === sy &&
			cs[2] === sw &&
			cs[3] === sh
		) {
			return; // already at the right scissor
		}
		// drain vertices queued under the previous clip state
		this.currentBatcher?.flush();
		this.scissorActive = true;
		cs[0] = sx;
		cs[1] = sy;
		cs[2] = sw;
		cs[3] = sh;
		this.applyScissor();
	}

	/**
	 * Enable the scissor test with the given rectangle (transformed by the
	 * current transform, like the WebGL renderer). Unlike
	 * {@link WebGPURenderer#clipRect} a full-canvas rectangle still
	 * enables the scissor rather than reading as "no clip".
	 * @param {number} x - x coordinate of the scissor rectangle
	 * @param {number} y - y coordinate of the scissor rectangle
	 * @param {number} width - width of the scissor rectangle
	 * @param {number} height - height of the scissor rectangle
	 * @override
	 */
	enableScissor(x, y, width, height) {
		const aabb = this.clipAABB;
		aabb.clear();
		aabb.addFrame(x, y, x + width, y + height, this.currentTransform);
		const sx = Math.floor(aabb.min.x);
		const sy = Math.floor(aabb.min.y);
		this.setScissorRect(
			sx,
			sy,
			Math.ceil(aabb.max.x - sx),
			Math.ceil(aabb.max.y - sy),
		);
	}

	/**
	 * Enable or disable blending — blend state is pipeline state on this
	 * backend, so this maps onto the blend-mode axis: disabling stashes
	 * the current mode and switches to "none" (source replaces
	 * destination), enabling restores the stashed mode.
	 * @param {boolean} enable - whether blending should be enabled
	 * @override
	 */
	setBlendEnabled(enable) {
		if (enable === false) {
			if (this.currentBlendMode !== "none") {
				this.savedBlendMode = this.currentBlendMode;
				this.setBlendMode("none", this.premultipliedAlpha);
			}
		} else if (typeof this.savedBlendMode === "string") {
			this.setBlendMode(this.savedBlendMode, this.premultipliedAlpha);
			this.savedBlendMode = undefined;
		}
	}

	/**
	 * Clear the current render target with transparent black — the
	 * offscreen-target analogue of a frame clear, realized as this
	 * backend's pass-level clear (the next pass on the target loads
	 * cleared content instead of recording a clearing draw).
	 * @override
	 */
	clearRenderTarget() {
		// anything already recorded against the target must land first —
		// the pass restart below is what applies the clear ordering
		this.currentBatcher?.flush();
		if (this.renderPass !== null) {
			this.renderPass.end();
			this.renderPass = null;
		}
		this.pendingColorClear = true;
		this.pendingClearValue = { r: 0, g: 0, b: 0, a: 0 };
		emit(RENDER_TARGET_CHANGED, this);
	}

	/**
	 * A mask limits rendering elements to the shape and position of the
	 * given mask object — realized on the stencil half of the pass's
	 * depth-stencil attachment, exactly like the GL backend: a write
	 * phase increments the stencil under the mask shape (color writes
	 * off), then the render phase only passes fragments where the stencil
	 * equals the current mask level (or 0 when inverted).
	 *
	 * Entering the first mask level clears the stencil, which WebGPU can
	 * only do at a pass boundary — the frame's pass is broken and
	 * restarted with `stencilLoadOp: "clear"` (color preserved).
	 * (Note: masks are not preserved through save/restore and need to be
	 * manually cleared, same as the other backends.)
	 * @param {Rect|RoundRect|Polygon|Line|Ellipse} [mask] - the shape defining the mask to be applied
	 * @param {boolean} [invert=false] - either the given shape should define what is visible (default) or the opposite
	 */
	setMask(mask, invert = false) {
		// drain everything drawn before the mask changes
		this.currentBatcher?.flush();

		if (this.maskLevel === 0) {
			// stencil clear = pass break (color survives via loadOp "load")
			if (this.renderPass !== null) {
				this.renderPass.end();
				this.renderPass = null;
			}
			this.beginPass({ stencilLoadOp: "clear" });
		}

		this.maskLevel++;
		if (this.maskLevel > 0xff) {
			this.maskLevel = 0xff;
			warnOnce("melonJS: setMask nesting deeper than 255 — mask level clamped");
		}

		// write phase: every fragment of the mask shape increments the
		// stencil (color writes disabled by the pipeline variant)
		this.stencilMode = "write";
		this.fill(mask);
		this.currentBatcher?.flush();

		// render phase: draw only where the stencil matches
		this.stencilMode = "test";
		this.maskVisibleRef = invert === true ? 0 : this.maskLevel;
		this.ensurePass().setStencilReference(this.maskVisibleRef);
	}

	/**
	 * disable the current mask
	 * @see WebGPURenderer#setMask
	 */
	clearMask() {
		if (this.maskLevel === 0) {
			return;
		}
		// drain masked vertices while the stencil test still applies
		this.currentBatcher?.flush();
		this.maskLevel = 0;
		this.stencilMode = "none";
		this.maskVisibleRef = 0;
	}

	/**
	 * Fill an arbitrary shape with the current gradient by clipping the
	 * baked-gradient rect to the shape through the stencil — the GL
	 * backend's #gradientMask re-expressed as pipeline stencil variants.
	 *
	 * Outside a mask: the stencil is cleared (a pass break), the shape's
	 * pixels are stamped with reference 1 ("tag": always/replace, color
	 * writes off), and the gradient rect draws under the "test" mode.
	 * Inside a mask: the shape's VISIBLE pixels (stencil low 7 bits equal
	 * to the mask's visible value — mask levels never use the high bit)
	 * get a high-bit marker via "mark", the gradient clips to the marker,
	 * then the marker is stripped and the mask's exact render test is
	 * re-installed.
	 * @ignore
	 * @internal
	 */
	gradientMask(drawShape, x, y, w, h) {
		const grad = this.currentGradient;
		const hasMask = this.maskLevel > 0;
		// the tag/untag phases re-enter the shape's public fill method —
		// null the gradient so they take the plain solid path
		this.currentGradient = null;

		// A gradient fill drives the stencil itself and re-enters the fill
		// methods to do it. Bracketing any of that for an advanced blend mode
		// would corrupt the mask level, so the whole span is locked out and
		// the fill falls back to source-over — loudly, because a silent
		// data-dependent fallback is what this feature exists to remove.
		if (isAdvancedBlendMode(this.currentBlendMode) === true) {
			this._warnAdvancedBlendFallback("gradient fills");
			this._drainAdvancedBlend();
		}
		this._advancedBlendBusy++;

		this.currentBatcher?.flush();

		const visibleRef = this.maskVisibleRef;
		let markRef = 1;

		if (hasMask) {
			markRef = 0x80 | visibleRef;
			this.stencilMode = "mark";
			this.ensurePass().setStencilReference(markRef);
		} else {
			// stencil clear = pass break (color survives via loadOp "load")
			if (this.renderPass !== null) {
				this.renderPass.end();
				this.renderPass = null;
			}
			this.beginPass({ stencilLoadOp: "clear" });
			this.stencilMode = "tag";
			this.ensurePass().setStencilReference(markRef);
		}
		drawShape();
		this.currentBatcher?.flush();

		// clip the gradient fill (a baked-texture quad) to the marked pixels
		this.stencilMode = "test";
		this.ensurePass().setStencilReference(markRef);
		this.currentGradient = grad;
		this.fillRect(x, y, w, h);
		this.currentBatcher?.flush();

		if (hasMask) {
			// clear the marker: replace writes the reference — a no-op on
			// unmarked visible pixels, and it strips the high bit from the
			// marked ones
			this.currentGradient = null;
			this.stencilMode = "mark";
			this.ensurePass().setStencilReference(visibleRef);
			drawShape();
			this.currentBatcher?.flush();
			this.currentGradient = grad;
			// re-install the exact render test setMask had established
			this.stencilMode = "test";
		} else {
			this.stencilMode = "none";
		}
		this.ensurePass().setStencilReference(this.maskVisibleRef);
		this._advancedBlendBusy--;
	}

	/**
	 * Stroke an arc at the specified coordinates with given radius, start and end points
	 * @param {number} x - arc center point x-axis
	 * @param {number} y - arc center point y-axis
	 * @param {number} radius - arc radius
	 * @param {number} start - start angle in radians
	 * @param {number} end - end angle in radians
	 * @param {boolean} [antiClockwise=false] - draw arc anti-clockwise
	 * @param {boolean} [fill=false] - also fill the shape with the current color if true
	 */
	strokeArc(x, y, radius, start, end, antiClockwise = false, fill = false) {
		if (fill === true) {
			this.fillArc(x, y, radius, start, end, antiClockwise);
			return;
		}
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(
			x - radius,
			y - radius,
			radius * 2,
			radius * 2,
			this.lineWidth / 2,
		);
		this.setBatcher("primitive");
		this.path2D.beginPath();
		this.path2D.arc(x, y, radius, start, end, antiClockwise);
		this.currentBatcher.drawVertices("line-list", this.path2D.points);
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Fill an arc at the specified coordinates with given radius, start and end points.
	 * The angles are read like `CanvasRenderingContext2D.arc`: an end before
	 * the start wraps round, and a span of 2π or more is the whole circle.
	 * @param {number} x - arc center point x-axis
	 * @param {number} y - arc center point y-axis
	 * @param {number} radius - arc radius
	 * @param {number} start - start angle in radians
	 * @param {number} end - end angle in radians
	 * @param {boolean} [antiClockwise=false] - draw arc anti-clockwise
	 */
	fillArc(x, y, radius, start, end, antiClockwise = false) {
		if (this.currentGradient) {
			this.gradientMask(
				() => {
					this.fillArc(x, y, radius, start, end, antiClockwise);
				},
				x - radius,
				y - radius,
				radius * 2,
				radius * 2,
			);
			return;
		}
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(
			x - radius,
			y - radius,
			radius * 2,
			radius * 2,
		);
		this.setBatcher("primitive");
		const diff = arcSweep(start, end, antiClockwise);
		if (diff > 0) {
			const segments = Math.max(
				4,
				Math.round((diff * radius) / this.path2D.arcResolution),
			);
			// the fan always runs clockwise: an anticlockwise arc from `start`
			// covers the same angles as a clockwise one ending at `start`
			const startAngle = antiClockwise ? start - diff : start;
			this.currentBatcher.drawVertices(
				"triangle-list",
				generateTriangleFan(
					x,
					y,
					radius,
					radius,
					startAngle,
					startAngle + diff,
					segments,
				),
			);
		}
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Stroke an ellipse at the specified coordinates with given radius
	 * @param {number} x - ellipse center point x-axis
	 * @param {number} y - ellipse center point y-axis
	 * @param {number} w - horizontal radius of the ellipse
	 * @param {number} h - vertical radius of the ellipse
	 * @param {boolean} [fill=false] - also fill the shape with the current color if true
	 */
	strokeEllipse(x, y, w, h, fill = false) {
		if (fill === true) {
			this.fillEllipse(x, y, w, h);
			return;
		}
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(
			x - w,
			y - h,
			w * 2,
			h * 2,
			this.lineWidth / 2,
		);
		this.setBatcher("primitive");
		this.path2D.beginPath();
		this.path2D.ellipse(x, y, w, h, 0, 0, 360);
		this.currentBatcher.drawVertices("line-list", this.path2D.points);
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Fill an ellipse at the specified coordinates with given radius
	 * @param {number} x - ellipse center point x-axis
	 * @param {number} y - ellipse center point y-axis
	 * @param {number} w - horizontal radius of the ellipse
	 * @param {number} h - vertical radius of the ellipse
	 */
	fillEllipse(x, y, w, h) {
		if (this.currentGradient) {
			this.gradientMask(
				() => {
					this.fillEllipse(x, y, w, h);
				},
				x - w,
				y - h,
				w * 2,
				h * 2,
			);
			return;
		}
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(x - w, y - h, w * 2, h * 2);
		this.setBatcher("primitive");
		const segments = Math.max(
			8,
			Math.round((Math.PI * (w + h)) / this.path2D.arcResolution),
		);
		this.currentBatcher.drawVertices(
			"triangle-list",
			generateTriangleFan(x, y, w, h, 0, Math.PI * 2, segments),
		);
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Stroke a line between the given two points
	 * @param {number} startX - the start x coordinate
	 * @param {number} startY - the start y coordinate
	 * @param {number} endX - the end x coordinate
	 * @param {number} endY - the end y coordinate
	 */
	strokeLine(startX, startY, endX, endY) {
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(
			Math.min(startX, endX),
			Math.min(startY, endY),
			Math.abs(endX - startX),
			Math.abs(endY - startY),
			this.lineWidth / 2,
		);
		this.setBatcher("primitive");
		const dash = this.renderState.lineDash;
		if (dash.length > 0) {
			const segments = dashSegments(startX, startY, endX, endY, dash);
			if (segments.length > 0) {
				this.currentBatcher.drawVertices("line-list", segments);
			}
		} else {
			this.path2D.beginPath();
			this.path2D.moveTo(startX, startY);
			this.path2D.lineTo(endX, endY);
			this.currentBatcher.drawVertices("line-list", this.path2D.points);
		}
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Fill a line between the given two points
	 * @param {number} startX - the start x coordinate
	 * @param {number} startY - the start y coordinate
	 * @param {number} endX - the end x coordinate
	 * @param {number} endY - the end y coordinate
	 */
	fillLine(startX, startY, endX, endY) {
		this.strokeLine(startX, startY, endX, endY);
	}

	/**
	 * Stroke a Polygon on the screen with the current color
	 * @param {Polygon} poly - the shape to draw
	 * @param {boolean} [fill=false] - also fill the shape with the current color if true
	 */
	strokePolygon(poly, fill = false) {
		if (fill === true) {
			this.fillPolygon(poly);
			return;
		}
		const points = poly.points;
		const len = points.length;

		this.translate(poly.pos.x, poly.pos.y);
		// the box the points drawn cover, local to the polygon
		const box = pointsBox(poly.points);
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(
			box[0],
			box[1],
			box[2],
			box[3],
			this.lineWidth / 2,
		);

		this.setBatcher("primitive");
		this.path2D.beginPath();
		for (let i = 0; i < len - 1; i++) {
			const curPoint = points[i];
			const nextPoint = points[i + 1];
			this.path2D.moveTo(curPoint.x, curPoint.y);
			this.path2D.lineTo(nextPoint.x, nextPoint.y);
		}
		this.path2D.closePath();
		const dash = this.renderState.lineDash;
		if (dash.length > 0) {
			const pts = this.path2D.points;
			const dashed = dashPath(pts, dash);
			if (dashed.length > 0) {
				this.currentBatcher.drawVertices("line-list", dashed);
			}
		} else {
			this.currentBatcher.drawVertices("line-list", this.path2D.points);
		}
		// add round joins at vertices for thick lines
		if (this.lineWidth > 1) {
			const radius = this.lineWidth / 2;
			const joinPoints = [];
			for (let i = 1; i < len; i++) {
				joinPoints.push(points[i]);
			}
			const lastPoint = points[len - 1];
			const firstPoint = points[0];
			if (!lastPoint.equals(firstPoint)) {
				joinPoints.push(firstPoint);
			}
			this.currentBatcher.drawVertices(
				"triangle-list",
				generateJoinCircles(joinPoints, radius),
			);
		}

		this._pixelSnapEnd(snapped);
		this.translate(-poly.pos.x, -poly.pos.y);
	}

	/**
	 * Fill a Polygon on the screen
	 * @param {Polygon} poly - the shape to draw
	 */
	fillPolygon(poly) {
		if (this.currentGradient) {
			const bounds = poly.getBounds();
			// translate to polygon's local space so gradient coords match
			this.translate(poly.pos.x, poly.pos.y);
			// on whole pixels unless `subPixel` is set: the mask and the
			// gradient over it alike
			const box = pointsBox(poly.points);
			const snapped = this._pixelSnapBegin(box[0], box[1], box[2], box[3]);
			this.gradientMask(
				() => {
					// draw polygon vertices directly (already translated)
					this.setBatcher("primitive");
					const indices = poly.getIndices();
					const points = poly.points;
					const verts = this.polyVerts;
					const len = indices.length;
					while (verts.length < len) {
						verts.push({ x: 0, y: 0 });
					}
					for (let i = 0; i < len; i++) {
						const src = points[indices[i]];
						verts[i].x = src.x;
						verts[i].y = src.y;
					}
					this.currentBatcher.drawVertices("triangle-list", verts, len);
				},
				// use local bounds (subtract pos since getBounds includes it)
				bounds.x - poly.pos.x,
				bounds.y - poly.pos.y,
				bounds.width,
				bounds.height,
			);
			this._pixelSnapEnd(snapped);
			this.translate(-poly.pos.x, -poly.pos.y);
			return;
		}
		this.setBatcher("primitive");
		this.translate(poly.pos.x, poly.pos.y);
		// the box the points drawn cover, local to the polygon
		const box = pointsBox(poly.points);
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(box[0], box[1], box[2], box[3]);
		const indices = poly.getIndices();
		const points = poly.points;
		const verts = this.polyVerts;
		const len = indices.length;

		// grow the scratch array if needed
		while (verts.length < len) {
			verts.push({ x: 0, y: 0 });
		}

		// copy point coordinates so drawVertices won't mutate the polygon
		for (let i = 0; i < len; i++) {
			const src = points[indices[i]];
			verts[i].x = src.x;
			verts[i].y = src.y;
		}

		this.currentBatcher.drawVertices("triangle-list", verts, len);
		this._pixelSnapEnd(snapped);
		this.translate(-poly.pos.x, -poly.pos.y);
	}

	/**
	 * Draw a stroke rectangle at the specified coordinates
	 * @param {number} x - x axis of the coordinate for the rectangle starting point
	 * @param {number} y - y axis of the coordinate for the rectangle starting point
	 * @param {number} width - the rectangle's width
	 * @param {number} height - the rectangle's height
	 * @param {boolean} [fill=false] - also fill the shape with the current color if true
	 */
	strokeRect(x, y, width, height, fill = false) {
		if (fill === true) {
			this.fillRect(x, y, width, height);
			return;
		}
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(
			x,
			y,
			width,
			height,
			this.lineWidth / 2,
		);
		this.setBatcher("primitive");
		this.path2D.beginPath();
		this.path2D.rect(x, y, width, height);
		this.currentBatcher.drawVertices("line-list", this.path2D.points);
		// add round joins at corners for thick lines
		if (this.lineWidth > 1) {
			const radius = this.lineWidth / 2;
			this.currentBatcher.drawVertices(
				"triangle-list",
				generateJoinCircles(
					[
						{ x, y },
						{ x: x + width, y },
						{ x: x + width, y: y + height },
						{ x, y: y + height },
					],
					radius,
				),
			);
		}
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Draw a filled rectangle at the specified coordinates
	 * @param {number} x - x axis of the coordinate for the rectangle starting point
	 * @param {number} y - y axis of the coordinate for the rectangle starting point
	 * @param {number} width - the rectangle's width
	 * @param {number} height - the rectangle's height
	 */
	fillRect(x, y, width, height) {
		if (this.currentGradient) {
			// toCanvas() bakes the gradient through the Canvas 2D API and
			// draws it as a textured quad — same path as the GL backend.
			// The bake is fixed-resolution: the returned width/height are
			// the SOURCE rect inside the shared canvas.
			const baked = this.currentGradient.toCanvas(this, x, y, width, height);
			this.drawImage(
				baked.canvas,
				0,
				0,
				baked.width,
				baked.height,
				x,
				y,
				width,
				height,
			);
			return;
		}
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(x, y, width, height);
		this.setBatcher("primitive");
		// 2 triangles directly — avoids path2D + earcut overhead
		const right = x + width;
		const bottom = y + height;
		const pts = this.rectTriangles;
		pts[0].x = x;
		pts[0].y = y;
		pts[1].x = right;
		pts[1].y = y;
		pts[2].x = x;
		pts[2].y = bottom;
		pts[3].x = right;
		pts[3].y = y;
		pts[4].x = right;
		pts[4].y = bottom;
		pts[5].x = x;
		pts[5].y = bottom;
		this.currentBatcher.drawVertices("triangle-list", pts);
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Stroke a rounded rectangle at the specified coordinates
	 * @param {number} x - x axis of the coordinate for the rounded rectangle starting point
	 * @param {number} y - y axis of the coordinate for the rounded rectangle starting point
	 * @param {number} width - the rounded rectangle's width
	 * @param {number} height - the rounded rectangle's height
	 * @param {number} radius - the rounded corner's radius
	 * @param {boolean} [fill=false] - also fill the shape with the current color if true
	 */
	strokeRoundRect(x, y, width, height, radius, fill = false) {
		if (fill === true) {
			this.fillRoundRect(x, y, width, height, radius);
			return;
		}
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(
			x,
			y,
			width,
			height,
			this.lineWidth / 2,
		);
		this.setBatcher("primitive");
		this.path2D.beginPath();
		this.path2D.roundRect(x, y, width, height, radius);
		this.currentBatcher.drawVertices("line-list", this.path2D.points);
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Draw a rounded filled rectangle at the specified coordinates
	 * @param {number} x - x axis of the coordinate for the rounded rectangle starting point
	 * @param {number} y - y axis of the coordinate for the rounded rectangle starting point
	 * @param {number} width - the rounded rectangle's width
	 * @param {number} height - the rounded rectangle's height
	 * @param {number} radius - the rounded corner's radius
	 */
	fillRoundRect(x, y, width, height, radius) {
		if (this.currentGradient) {
			this.gradientMask(
				() => {
					this.fillRoundRect(x, y, width, height, radius);
				},
				x,
				y,
				width,
				height,
			);
			return;
		}
		// on whole pixels unless `subPixel` is set (see _pixelSnapBegin)
		const snapped = this._pixelSnapBegin(x, y, width, height);
		this.setBatcher("primitive");
		const r = Math.min(radius, width / 2, height / 2);
		const verts = [];

		// inner cross: 3 rects (6 triangles = 18 vertices)
		verts.push(
			{ x, y: y + r },
			{ x: x + width, y: y + r },
			{ x, y: y + height - r },
			{ x: x + width, y: y + r },
			{ x: x + width, y: y + height - r },
			{ x, y: y + height - r },
		);
		verts.push(
			{ x: x + r, y },
			{ x: x + width - r, y },
			{ x: x + r, y: y + r },
			{ x: x + width - r, y },
			{ x: x + width - r, y: y + r },
			{ x: x + r, y: y + r },
		);
		verts.push(
			{ x: x + r, y: y + height - r },
			{ x: x + width - r, y: y + height - r },
			{ x: x + r, y: y + height },
			{ x: x + width - r, y: y + height - r },
			{ x: x + width - r, y: y + height },
			{ x: x + r, y: y + height },
		);

		// 4 corner arcs as triangle fans
		const cornerSegments = Math.max(
			4,
			Math.round((Math.PI * r) / 2 / this.path2D.arcResolution),
		);
		const PI = Math.PI;
		verts.push(
			...generateTriangleFan(x + r, y + r, r, r, PI, PI * 1.5, cornerSegments),
		);
		verts.push(
			...generateTriangleFan(
				x + width - r,
				y + r,
				r,
				r,
				PI * 1.5,
				PI * 2,
				cornerSegments,
			),
		);
		verts.push(
			...generateTriangleFan(
				x + width - r,
				y + height - r,
				r,
				r,
				0,
				PI * 0.5,
				cornerSegments,
			),
		);
		verts.push(
			...generateTriangleFan(
				x + r,
				y + height - r,
				r,
				r,
				PI * 0.5,
				PI,
				cornerSegments,
			),
		);

		this.currentBatcher.drawVertices("triangle-list", verts);
		this._pixelSnapEnd(snapped);
	}

	/**
	 * Stroke a Point at the specified coordinates
	 * @param {number} x - x axis of the coordinate for the point
	 * @param {number} y - y axis of the coordinate for the point
	 */
	strokePoint(x, y) {
		this.strokeLine(x, y, x + 1, y + 1);
	}

	/**
	 * Draw a point at the specified coordinates
	 * @param {number} x - x axis of the coordinate for the point
	 * @param {number} y - y axis of the coordinate for the point
	 */
	fillPoint(x, y) {
		this.strokePoint(x, y);
	}

	/**
	 * starts a new path by emptying the list of sub-paths
	 */
	beginPath() {
		this.path2D.beginPath();
	}

	/**
	 * begins a new sub-path at the point specified by the given (x, y) coordinates
	 * @param {number} x - the x axis of the point
	 * @param {number} y - the y axis of the point
	 */
	moveTo(x, y) {
		this.path2D.moveTo(x, y);
	}

	/**
	 * adds a straight line to the current sub-path
	 * @param {number} x - the x axis of the point
	 * @param {number} y - the y axis of the point
	 */
	lineTo(x, y) {
		this.path2D.lineTo(x, y);
	}

	/**
	 * Adds a quadratic Bezier curve to the current sub-path.
	 * @param {number} cpx - the x-axis coordinate of the control point
	 * @param {number} cpy - the y-axis coordinate of the control point
	 * @param {number} x - the x-axis coordinate of the end point
	 * @param {number} y - the y-axis coordinate of the end point
	 */
	quadraticCurveTo(cpx, cpy, x, y) {
		this.path2D.quadraticCurveTo(cpx, cpy, x, y);
	}

	/**
	 * Adds a cubic Bezier curve to the current sub-path.
	 * @param {number} cp1x - the x-axis coordinate of the first control point
	 * @param {number} cp1y - the y-axis coordinate of the first control point
	 * @param {number} cp2x - the x-axis coordinate of the second control point
	 * @param {number} cp2y - the y-axis coordinate of the second control point
	 * @param {number} x - the x-axis coordinate of the end point
	 * @param {number} y - the y-axis coordinate of the end point
	 */
	bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
		this.path2D.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
	}

	/**
	 * Adds a circular arc to the current sub-path, using the given control points and radius.
	 * @param {number} x1 - the x-axis coordinate of the first control point
	 * @param {number} y1 - the y-axis coordinate of the first control point
	 * @param {number} x2 - the x-axis coordinate of the second control point
	 * @param {number} y2 - the y-axis coordinate of the second control point
	 * @param {number} radius - the arc's radius; must be non-negative
	 */
	arcTo(x1, y1, x2, y2, radius) {
		this.path2D.arcTo(x1, y1, x2, y2, radius);
	}

	/**
	 * creates a rectangular path whose starting point is at (x, y)
	 * @param {number} x - the x axis of the coordinate for the rectangle starting point
	 * @param {number} y - the y axis of the coordinate for the rectangle starting point
	 * @param {number} width - the rectangle's width
	 * @param {number} height - the rectangle's height
	 */
	rect(x, y, width, height) {
		this.path2D.rect(x, y, width, height);
	}

	/**
	 * adds a rounded rectangle to the current path
	 * @param {number} x - the x axis of the coordinate for the rectangle starting point
	 * @param {number} y - the y axis of the coordinate for the rectangle starting point
	 * @param {number} width - the rectangle's width
	 * @param {number} height - the rectangle's height
	 * @param {number} radii - the corner radius
	 */
	roundRect(x, y, width, height, radii) {
		this.path2D.roundRect(x, y, width, height, radii);
	}

	/**
	 * add a straight line from the current point to the start of the current sub-path
	 */
	closePath() {
		this.path2D.closePath();
	}

	/**
	 * stroke the given shape or the current defined path
	 * @param {Rect|RoundRect|Polygon|Line|Ellipse|Bounds|Box3d|Sphere} [shape] - a shape object to stroke
	 * @param {boolean} [fill=false] - fill the shape with the current color if true
	 */
	stroke(shape, fill) {
		if (typeof shape === "undefined") {
			this.setBatcher("primitive");
			if (fill === true) {
				// draw all triangles
				this.currentBatcher.drawVertices(
					"triangle-list",
					this.path2D.triangulatePath(),
				);
			} else {
				const dash = this.renderState.lineDash;
				if (dash.length > 0) {
					const pts = this.path2D.points;
					const dashed = dashPath(pts, dash);
					if (dashed.length > 0) {
						this.currentBatcher.drawVertices("line-list", dashed);
					}
				} else {
					this.currentBatcher.drawVertices("line-list", this.path2D.points);
				}
			}
		} else {
			// dispatches to strokeRect/strokePolygon/etc. via the base class
			super.stroke(shape, fill);
		}
	}

	/**
	 * fill the given shape or the current defined path
	 * @param {Rect|RoundRect|Polygon|Line|Ellipse|Bounds|Box3d|Sphere} [shape] - a shape object to fill
	 */
	fill(shape) {
		this.stroke(shape, true);
	}

	/**
	 * Enable/disable anti-aliasing — under WebGPU this only drives the
	 * default sampler filter: textures stay resident and every
	 * (texture, sampler) bind-group pairing is rebuilt on next draw.
	 * @param {boolean} [enable=false] - whether to enable anti-aliasing
	 */
	setAntiAlias(enable = false) {
		super.setAntiAlias(enable);
		this.currentBatcher?.flush();
		this.textureStore?.invalidateBindGroups();
		// the lit tier caches combined color+normal bind groups and the
		// quad tier caches composed segment groups outside the store —
		// each embeds samplers resolved from the default filter
		this.batchers.get("litQuad")?.clearMaterialCache();
		this.batchers.get("quad")?.clearMaterialCache();
	}

	/**
	 * Turn the `hdr` application setting on or off at runtime, moving the
	 * render targets with it.
	 *
	 * The pool is emptied when the format actually changes, so the next
	 * frame mints its targets in the new one. Cheap enough to drive from a
	 * settings toggle; not something to do per frame, since it throws away
	 * every pooled target.
	 * @param {boolean} [enable=false] - whether the effect chain should carry
	 * values above 1
	 */
	setHDR(enable = false) {
		super.setHDR(enable);
		this._resolveColorFormat();
		// presentation depends on it: `hdrOutput` cannot be granted without
		// headroom to present
		this._configureCanvas();
	}

	/**
	 * Turn the `hdrOutput` application setting on or off at runtime,
	 * reconfiguring the surface the frame is presented into.
	 *
	 * Cheap: it reconfigures the swap chain, which the next frame acquires
	 * from anyway. Read {@link WebGPURenderer#supportsHDROutput} afterwards,
	 * because this needs `hdr` as well and a device that reports the
	 * capability.
	 * @param {boolean} [enable=false] - whether to present in the display's full range
	 */
	setHDROutput(enable = false) {
		super.setHDROutput(enable);
		this._configureCanvas();
	}

	/**
	 * Configure the presentation surface, and settle
	 * {@link WebGPURenderer#supportsHDROutput} while doing it.
	 *
	 * Two things are decided here. The FORMAT: `rgba16float` when the frame
	 * is to be presented in extended range, because an 8-bit unorm surface
	 * cannot hold a value above 1 whatever the tone mapping mode says. And
	 * the MODE: `"extended"` tells the compositor those values are meant,
	 * rather than clamping them into `[0, 1]` as `"standard"` does.
	 *
	 * Requires `hdr` as well, and not merely for tidiness: the last pass
	 * blits from the camera's target into this surface, so if that target is
	 * 8-bit there is nothing above 1 left to present and the extra cost would
	 * buy an identical picture.
	 * @ignore
	 * @internal
	 */
	_configureCanvas() {
		if (this.context === undefined || this.device === undefined) {
			// pre-init: `init()` calls this once the surface is negotiated
			return;
		}
		const wanted = this.settings.hdrOutput === true;
		const granted = wanted && this.supportsHDR === true;

		this.supportsHDROutput = granted;
		this.canvasFormat = granted ? "rgba16float" : this.preferredFormat;

		this.context.configure({
			device: this.device,
			format: this.canvasFormat,
			alphaMode: this.settings.transparent ? "premultiplied" : "opaque",
			// `"standard"` clamps everything into [0, 1] in the screen's
			// colour space, which is what every frame before this setting
			// existed got. `"extended"` matches it inside [0, 1] and lets
			// values past it through to the display's own range.
			toneMapping: { mode: granted ? "extended" : "standard" },
			// COPY_SRC on top of the default: captureFrame() copies the
			// canvas texture into the shared capture (screen_texture builtin)
			usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
		});

		if (wanted && !granted) {
			warnOnce(
				"hdrOutput: true was requested but hdr is off, so the effect chain has nothing above 1 to present — presenting in SDR",
			);
		}
	}

	/**
	 * Settle {@link WebGPURenderer#supportsHDR} and the format every camera
	 * render target takes.
	 *
	 * Called from the constructor, from `setHDR`, and again from `init()`
	 * once the surface has been negotiated: `preferredFormat` is the
	 * fallback and is not known before then, so the constructor settles the
	 * flag and `init()` settles the format.
	 * @ignore
	 * @internal
	 */
	_resolveColorFormat() {
		const previous = this._colorFormat;
		const granted =
			this.settings.hdr === true && this.supportsFloatTargets === true;

		/**
		 * Whether the effect chain is carrying color values above 1 instead
		 * of clamping at every write. GRANTED, not supported: the `hdr`
		 * setting AND a backend that can honour it.
		 *
		 * **Headroom through the chain, not HDR output on its own.** The frame
		 * is presented in SDR unless `hdrOutput` is granted as well, so
		 * anything still above 1 clamps on the final blit; what this buys is
		 * that nothing clamped before then. See
		 * {@link WebGPURenderer#setHDROutput} for the other half.
		 * @type {boolean}
		 */
		this.supportsHDR = granted;

		/**
		 * Format every camera render target's color attachment takes.
		 * @type {string}
		 * @ignore
		 * @internal
		 */
		this._colorFormat = granted ? "rgba16float" : this.preferredFormat;

		// Empty the pool when the format changed under it. A pooled target
		// is reused by INDEX and `resize()` early-returns on unchanged
		// dimensions, so nothing else would replace one minted in the old
		// format, and a pass cannot mix attachments that disagree.
		if (
			previous !== undefined &&
			previous !== this._colorFormat &&
			this._renderTargetPool
		) {
			this._renderTargetPool.destroy();
			this._renderTargetPool = undefined;
		}
	}

	/**
	 * Set the default texture filter at runtime, decoupled from
	 * {@link WebGPURenderer#setAntiAlias} — same re-pairing mechanism.
	 * @param {"auto"|"nearest"|"linear"|"linear-mipmap"} [mode="auto"] - `"auto"` follows `antiAlias`
	 * @example
	 * // smooth, and from the mipmaps wherever something is drawn small
	 * app.renderer.setTextureFilter("linear-mipmap");
	 * // back to the antiAlias setting
	 * app.renderer.setTextureFilter("auto");
	 */
	setTextureFilter(mode = "auto") {
		super.setTextureFilter(mode);
		this.currentBatcher?.flush();
		this.textureStore?.invalidateBindGroups();
		// the lit tier caches combined color+normal bind groups and the
		// quad tier caches composed segment groups outside the store —
		// each embeds samplers resolved from the default filter
		this.batchers.get("litQuad")?.clearMaterialCache();
		this.batchers.get("quad")?.clearMaterialCache();
		// the sprite shaders read the frame clamp mode from the frame
		// globals (under "linear-mipmap" a sprite keeps its samples inside
		// its frame): a fresh slot carries it, pushed even when no pass is
		// open, which happens mid-frame too (a post effect, a mask, a flush)
		if (this.uniformRing !== null) {
			this.pushFrameGlobals();
		}
	}

	/**
	 * rebuild every GPU-facing resource after a device loss — the WebGPU
	 * analogue of the WebGL context-restore path
	 * @ignore
	 * @internal
	 */
	async restoreDevice() {
		// tear down everything tied to the dead device
		this.abandonFrame();
		this.textureStore?.destroy();
		this.vertexArena?.destroy();
		this.indexArena?.destroy();
		this.uniformRing?.destroy();
		this.pipelineCache?.clear();
		// device-scoped post-effect state: the shared capture, pool targets
		// and stub die with the device; effect GPU realizations self-heal
		// via the pipeline-cache epoch
		this.captureTexture = undefined;
		this._renderTargetPool?.destroy();
		this._renderTargetPool = null;
		this.effectUniformArena?.destroy();
		this.effectUniformArena = null;
		this.stubTexture = null;
		this.stubTextureView = null;
		this.currentRenderTarget = null;
		// tile-path lookup textures died with the device; the epoch check
		// in drawTileLayer rebuilds the renderers lazily
		this.tileLayerRenderers.clear();
		this.depthTexture = null;
		this.msaaDepthTexture = null;
		this.msaaColorTexture = null;
		this.msaaColorView = null;
		this.device = undefined;
		this.adapter = undefined;
		// the replacement device may offer different compression families
		this.supportedCompressedFormats = undefined;
		// renegotiate + rebuild (init also re-registers batcher layouts);
		// resident textures lazily re-upload because the cache still maps
		// sources to atlases while the unit assignments start fresh
		this.cache.resetUnitAssignments();
		await this.init();
		// re-init the batchers against the new device
		for (const batcher of this.batchers.values()) {
			batcher.init(this);
		}
		emit(ONCONTEXT_RESTORED, this);
		// everything warmed died with the old device, and the loader only
		// warms on a preload, which the game has long finished
		if (this.settings.prewarm === true) {
			this.prewarm().catch(() => {});
		}
	}

	/**
	 * Release the GPU texture uploaded from an image that is going away. The
	 * store retires it rather than destroying it outright, so a draw already
	 * recorded in the current frame still submits.
	 * @param {HTMLImageElement|HTMLCanvasElement|OffscreenCanvas|ImageBitmap|object} image - the image source
	 * @ignore
	 * @internal
	 */
	releaseImage(image) {
		this.textureStore?.destroyTexture(image);
		super.releaseImage(image);
	}

	/**
	 * Returns the WebGPU canvas context
	 * @returns {GPUCanvasContext} the WebGPU canvas context
	 */
	getContext() {
		return this.context;
	}

	/**
	 * Reset the renderer state
	 * @override
	 */
	reset() {
		this.abandonFrame();
		// a reset can land mid-post-effect-pass — unwind the bracket state
		this.effectPassDepth = 0;
		this.customShader = undefined;
		// level transition: free the per-layer/per-tileset lookup textures
		this.tileLayerRenderers.forEach((gpu) => {
			gpu.reset();
		});
		super.reset();
		// re-init batchers when recovering from a device loss, plain reset
		// otherwise — the same split as the WebGL restore path. A reset
		// landing INSIDE the device renegotiation window (device gone,
		// replacement not granted yet) can only reset: init needs a device,
		// and restoreDevice re-inits every batcher once one exists
		for (const batcher of this.batchers.values()) {
			if (this.isContextValid === false && typeof this.device !== "undefined") {
				batcher.init(this);
			} else {
				batcher.reset();
			}
		}
	}

	/**
	 * Release the GPU device, unconfigure the canvas context, and tear
	 * down every GPU-facing cache. Called by {@link Application#destroy}.
	 * @override
	 */
	destroy() {
		// renderer-owned, so no camera's teardown will have freed it
		this._toneMapEffect?.destroy?.();
		/**
		 * @ignore
		 * @internal
		 */
		this._toneMapEffect = undefined;
		// the ambient-light effect, created by the first soft-cutout pass
		this._ambientShader?.destroy?.();
		/**
		 * @ignore
		 * @internal
		 */
		this._ambientShader = undefined;

		// advanced-blend resources, all lazily created: a game that never used
		// one of the six modes has nothing here to release
		this._advancedBlendEffect?.destroy();
		this._advancedBlendEffect = undefined;
		this._advancedBlendCapture?.destroy();
		this._advancedBlendCapture = undefined;
		this._advancedBlendTarget?.destroy?.();
		this._advancedBlendTarget = undefined;
		this._advancedBlendOpen = false;
		this._advancedBlendBusy = 0;

		// the shared ground-shadow quads (#1515) hold retained GPU geometry
		// keyed off this renderer's batchers — released before those go
		releaseShadowQuads(this);
		off(GAME_RESET, this.onGameReset);
		off(CANVAS_ONRESIZE, this.onCanvasResize);
		this.abandonFrame();
		if (typeof this.device !== "undefined") {
			for (const batcher of this.batchers.values()) {
				batcher.destroy();
			}
			this.textureStore?.destroy();
			this.vertexArena?.destroy();
			this.indexArena?.destroy();
			this.uniformRing?.destroy();
			this.pipelineCache?.clear();
			this.captureTexture?.destroy();
			this.captureTexture = undefined;
			this.tileLayerRenderers.clear();
			this._renderTargetPool?.destroy();
			this._renderTargetPool = null;
			this.effectUniformArena?.destroy();
			this.effectUniformArena = null;
			this.stubTexture?.destroy();
			this.stubTexture = null;
			this.stubTextureView = null;
			this.currentRenderTarget = null;
			this.depthTexture?.destroy();
			this.depthTexture = null;
			this.msaaDepthTexture?.destroy();
			this.msaaDepthTexture = null;
			this.msaaColorTexture?.destroy();
			this.msaaColorTexture = null;
			this.msaaColorView = null;
			this.context.unconfigure();
			this.device.destroy();
			this.device = undefined;
			this.adapter = undefined;
		}
		this.isContextValid = false;
	}
}
