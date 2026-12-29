import { warnOnce } from "../../../lang/console.ts";
import { Matrix3d } from "../../../math/matrix3d.ts";
import { off, on, RENDER_TARGET_CHANGED } from "../../../system/event.ts";
import {
	hasSpliceMarkers,
	meshHostingBlocker,
	spliceEffect,
} from "../../effects/mesh_splice.js";
import {
	instanceAttributes,
	instanceRecordLayout,
	writePackedColor,
} from "../../gpu/instancerecord.ts";
import {
	assignIndex,
	beginChunk,
	ensureRemapCapacity,
	remapIndex,
} from "../../gpu/meshchunk.ts";
import {
	meshMetallic,
	meshNormalMapY,
	meshRoughness,
	meshSamplerRepeat,
	meshUVMappingInto,
	meshUVTransformInto,
	OVERLAY_DEPTH_BIAS,
	OVERLAY_SLOPE_BIAS,
} from "../../gpu/meshmaterial.js";
import {
	canHoldMesh,
	GROUP_LAYOUT,
	GROUP_MODEL,
	MeshRun,
} from "../../gpu/meshrun.js";
import { buildMeshVertexData } from "../../gpu/meshvertex.ts";
import {
	releaseAllRetainedGeometry,
	releaseRetainedGeometry,
	retainedGeometryFor,
} from "../../gpu/retainedgeometry.js";
import WebGLInstanceBuffer from "../buffer/instance_buffer.js";
import RetainedGeometry from "../buffer/retained_geometry.js";
import WebGLVertexState from "../buffer/vertexstate.js";
import GLShader from "../glshader.js";
import meshFragment from "./../shaders/mesh.frag";
import meshVertex from "./../shaders/mesh.vert";
import meshInstancedVertex from "./../shaders/mesh-instanced.vert";
import meshShadowInstancedVertex from "./../shaders/mesh-shadow-instanced.vert";
import { injectDefines } from "../utils/string.js";
import { MaterialBatcher, textureLevels } from "./material_batcher.js";

/**
 * @import {default as WarmProgress} from "../../gpu/warm_progress.ts";
 */

// the instanced shadow's four uniforms, and a row of its values for each:
// copied in per draw (`setUniform` keeps its own copy) rather than viewed
const SHADOW_UNIFORMS = [
	"uShadowSize",
	"uShadowCentre",
	"uShadowWarp",
	"uShadowPlane",
];
const SHADOW_ROWS = [
	new Float32Array(4),
	new Float32Array(4),
	new Float32Array(4),
	new Float32Array(4),
];
/**
 * Scratch for inverting the view when the eye position is needed.
 *
 * One for the whole backend: `setPlacementUniforms` is not re-entrant, and the
 * value is consumed before the next call. Never invert the view in place — the
 * batcher holds a live reference to `renderer.currentTransform`.
 * @ignore
 * @internal
 */
const _INVERSE_VIEW = new Matrix3d();

// Shared identity model matrix for draws whose vertices are already placed
// (the 2D-camera path pre-projects them on the CPU). Never mutated.
const _IDENTITY_MATRIX = new Matrix3d();

// Scratch for unpacking a packed ARGB tint into the shader's vec4. Reused —
// setPlacementUniforms runs synchronously and never re-enters.
const _TINT_RGBA = new Float32Array(4);

// The per-chunk vertex dedup (versioned typed-array remap) lives in the
// backend-neutral `gpu/meshchunk.ts`, shared with the WebGPU mesh batcher —
// see the rationale there. Safe because addMesh runs synchronously and never
// re-enters (flush() only draws); only one addMesh runs at a time.

// The lazy-depth-clear state for the mesh-mode pass lives on the RENDERER
// (`renderer._meshDepthDirty`), not per batcher instance: the unlit
// `MeshBatcher` and the `LitMeshBatcher` — which extends it and overrides
// `updatePassState()` — must coordinate on a SINGLE depth clear per target
// (per-instance
// flags would re-clear the shared depth buffer when switching between the two
// mid-frame and break inter-mesh occlusion), while two coexisting renderers
// must NOT share it (a module-level flag let one Application's `clear()`
// re-arm — or steal — the other's depth clear mid-frame). The first draw of
// either batcher clears + marks clean; `RENDER_TARGET_CHANGED` from the
// owning renderer re-arms it.

// shared zero emissive, passed to the shader when a mesh has no emission so the
// `uEmissive` add is a no-op. Never mutated.
const _ZERO_EMISSIVE = new Float32Array(3);
// the rim light pushed for one mesh, colour x strength (see Mesh#_rimInto)
const _RIM = new Float32Array(3);
// one draw's UV transform, as `meshUVTransformInto` writes it, and the two
// uniforms it is split into: the 2×2 part (less the identity) and the offset
const _UV_TRANSFORM = new Float32Array(6);
const _UV_MATRIX = new Float32Array(4);
const _UV_OFFSET = new Float32Array(2);
// one draw's texture projection (`meshUVMappingInto`): mode, blend sharpness,
// unlit flag, z sign
const _UV_MAPPING = new Float32Array(4);

// scratch for the camera's world position, recomputed per draw that needs it
const _EYE_POSITION = new Float32Array(3);

// scratches for the per-camera distance fog, unpacked per draw that needs it
const _FOG_COLOR = new Float32Array(3);
const _FOG_PARAMS = new Float32Array(4);
const _FOG_HEIGHT = new Float32Array(4);

/**
 * Give the page a frame between two shader links during a warm-up.
 *
 * Linking is synchronous in WebGL and a dozen links in one task is a dropped
 * frame. `setTimeout` is throttled to a tick a second in a background tab,
 * though, and twenty-two of them would push `LOADER_COMPLETE` tens of seconds
 * out for anyone who opened the game and switched away. Nothing is being
 * drawn in a hidden tab, so there is no frame to be kind to: link straight
 * through and only yield when the page is actually visible.
 * @returns {Promise<void>} settles on the next task, or now when hidden
 * @ignore
 * @internal
 */
export function prewarmYield() {
	if (globalThis.document?.hidden === true) {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		setTimeout(resolve, 0);
	});
}

// what is not linked after this many milliseconds is finished on the spot
const LINK_TIMEOUT = 2000;

/**
 * @returns {number} when a warm-up starting its links now stops waiting
 * @ignore
 * @internal
 */
export function prewarmDeadline() {
	return globalThis.performance.now() + LINK_TIMEOUT;
}

/**
 * Wait for a link started ahead (see `GLShader#_finish`). Not on a hidden
 * page, where {@link prewarmYield} does not yield.
 * @param {GLShader|null|undefined} shader - the shader, if a step made one
 * @param {number} deadline - when to stop waiting, from {@link prewarmDeadline}
 * @returns {Promise<void>} settles once it is linked, or the wait given up
 * @ignore
 * @internal
 */
export async function prewarmLinked(shader, deadline) {
	while (
		shader?._isLinking() === true &&
		globalThis.document?.hidden !== true &&
		globalThis.performance.now() < deadline
	) {
		await prewarmYield();
	}
}

// Automatic instancing (#1890): the transform a run is drawn back under
const _SAVED_TRANSFORM = new Matrix3d();

/**
 * A WebGL Batcher for rendering textured triangle meshes.
 * Uses indexed drawing to efficiently render arbitrary triangle geometry.
 *
 * Owns mesh-mode GL state ownership (since 19.7 / #1468):
 *
 * - {@link MeshBatcher#bind} enters mesh mode — enables `DEPTH_TEST` +
 *   `LEQUAL` + `depthMask`, disables `BLEND`.
 * - {@link MeshBatcher#updatePassState} runs the one-shot
 *   `clearDepth(1.0) + clear(DEPTH_BUFFER_BIT)` when the active target's
 *   depth attachment is still dirty, immediately before a draw rather than
 *   on entry — `bind()` fires on a batcher *transition*, not once a frame,
 *   so a scene made only of meshes would otherwise never clear again after
 *   its first frame. Subsequent draws against the same target rely on the
 *   accumulated depth buffer.
 * - {@link MeshBatcher#unbind} exits mesh mode — restores non-mesh
 *   defaults (`BLEND` on, `DEPTH_TEST` off, `depthMask` false) that the
 *   2D rendering paths assume.
 * - Subscribes to {@link event.RENDER_TARGET_CHANGED} (emitted by the
 *   renderer at frame-start `clear()`, non-camera FBO bind, post-effect
 *   FBO unbind) to re-arm the lazy depth clear whenever the active
 *   framebuffer's attachments change identity.
 *
 * The WebGLRenderer doesn't know any of this — `setBatcher("mesh")` calls
 * `bind()` and the batcher sets up its own pass, refreshing whatever is
 * per-draw as it goes. Same lifecycle ports
 * cleanly to a future WebGPU renderer: `bind()` becomes "begin a
 * depth-enabled `RenderPassEncoder`", `unbind()` ends it.
 * @category Rendering
 */
export default class MeshBatcher extends MaterialBatcher {
	/**
	 * Initialize the mesh batcher
	 * @ignore
	 * @internal
	 */
	init(renderer) {
		super.init(renderer, {
			attributes: this._attributeLayout(renderer),
			shader: this._shaderSources(),
			indexed: true,
		});

		// last `uAlphaCutoff` value pushed to the current shader, so consecutive
		// meshes sharing a cutoff don't re-issue the uniform. -1 is an impossible
		// cutoff (valid range 0..1), forcing the first mesh of a pass to set it.
		this.currentAlphaCutoff = -1;

		// last `uEmissive` value pushed (per channel), same redundant-set guard.
		// -1 is an impossible emissive (valid range 0..∞), forcing the first set.
		this.currentEmissiveR = -1;
		this.currentEmissiveG = -1;
		this.currentEmissiveB = -1;

		// last `uShininess` / `uSpecular` pushed — -1 is impossible (valid
		// range 0..inf), forcing the first set of a pass
		this.currentShininess = -1;
		// last `uToonBands` pushed, same sentinel
		this.currentToonBands = -1;
		// last `uRim` pushed (premultiplied colour), same sentinel
		this.currentRimR = -1;
		this.currentRimG = -1;
		this.currentRimB = -1;
		this.currentSpecularR = -1;
		this.currentSpecularG = -1;
		this.currentSpecularB = -1;

		// last `uAlphaMap` unit and `uHasAlphaMap` flag pushed; -1 is not a
		// valid unit or flag, so the first mesh of a pass always sets both
		this.currentAlphaMapUnit = -1;
		this.currentHasAlphaMap = -1;

		// last `uUVTransform` / `uUVOffset` pushed, as the six floats
		// `meshUVTransformInto` writes; NaN never compares equal, so the first
		// mesh of a pass always sets them
		this.currentUVTransform = new Float32Array(6).fill(Number.NaN);
		// last `uUVMapping` pushed, same sentinel; only the lit programs
		// declare it
		this.currentUVMapping = new Float32Array(4).fill(Number.NaN);

		// same pair for the normal map (MTL `map_bump`)
		this.currentNormalMapUnit = -1;
		this.currentHasNormalMap = -1;
		// and the sign its green is read with (`meshNormalMapY`); 0 is never
		// a real value, so the first lit draw always pushes it
		this.currentNormalMapY = 0;
		// the sky (Camera3d#setSky): the unit its panorama is bound on, and
		// the last `uSky` / `uMetalRough` pushed (NaN never equals itself)
		this.currentSkyUnit = -1;
		this.currentSky = new Float32Array(4).fill(Number.NaN);
		this.currentMetalRough = new Float32Array(2).fill(Number.NaN);
		// and the metallic-roughness map's unit and flag, as the normal map's
		this.currentMetalRoughUnit = -1;
		this.currentHasMetalRough = -1;

		// last `uEyePosition` pushed. NaN never equals itself, so the first
		// camera position of a pass always sets it whatever it is
		this.currentEyeX = Number.NaN;
		this.currentEyeY = Number.NaN;
		this.currentEyeZ = Number.NaN;

		// last fog pushed, same NaN-sentinel trick. Fog changes once per
		// camera at most, while this runs once per mesh.
		this.currentFogMode = Number.NaN;
		this.currentFogNear = Number.NaN;
		this.currentFogInvRange = Number.NaN;
		this.currentFogDensity = Number.NaN;
		this.currentFogR = Number.NaN;
		this.currentFogG = Number.NaN;
		this.currentFogB = Number.NaN;
		this.currentFogAxisX = Number.NaN;
		this.currentFogAxisY = Number.NaN;
		this.currentFogAxisZ = Number.NaN;
		this.currentFogBase = Number.NaN;

		// Retained geometry per mesh (model-space buffers uploaded once). A
		// re-init means a new GL context or a fresh batcher life, so anything
		// held is stale — release it rather than leak it.
		if (this.retained !== undefined) {
			this.releaseAllRetained();
		}
		this.retained = new Map();
		// the geometry meshes share by content (see `gpu/retainedgeometry.js`)
		this.sharedGeometry = new Map();

		// Per-mesh instance buffers, and the vertex states pairing a mesh's
		// retained geometry with its instance records. Same lifetime rule as
		// `retained`: a re-init means a new context, so drop what is held.
		if (this.instanced !== undefined) {
			this.releaseAllInstanced();
		}
		this.instanced = new Map();

		// Automatic instancing (#1890): the run of opaque draws held until the
		// next flush, and the vertex state pairing each geometry with the
		// records of its grouped draws. Same lifetime rule.
		this.meshRun = new MeshRun();
		this.groupStates = new Map();

		// Instanced shader variants, keyed on the opt-in slots a mesh
		// declares. Compiled on first use rather than up front: most scenes
		// use one combination, and a scene with no instanced mesh at all
		// compiles none. Dropped on re-init with everything else GL-owned.
		this.shaderVariants?.forEach((shader) => {
			shader.destroy();
		});
		this.shaderVariants = new Map();
		// the effect variants that do not compile: tried once, not at each draw
		this.refusedVariants = new Set();

		// last `uTint` value pushed, same redundant-set guard — but the
		// sentinel is `undefined`, NOT a number: a packed ARGB tint spans the
		// whole 32-bit range, and white at full alpha (0xffffffff) reads back
		// as -1 when signed, so any numeric sentinel can collide with a real
		// tint and silently suppress the very first set.
		this.currentTintValue = undefined;

		// per GL texture: whether it carries a mip chain for mesh draws to
		// sample (see ensureTrilinear). Weak: entries die with their GL
		// texture objects.
		this.trilinearTextures = new WeakMap();

		// arm the (renderer-owned) lazy depth clear for the first mesh pass
		renderer._meshDepthDirty = true;

		// Subscribe to the renderer's target-changed broadcast so we re-arm the
		// lazy depth clear (`renderer._meshDepthDirty`) whenever the active
		// framebuffer's attachments change identity (FBO bind/unbind for
		// post-effects, frame-start `clear()`). Same pattern as
		// `MaterialBatcher`'s `GPU_TEXTURE_CACHE_RESET` subscription — only
		// batchers that care subscribe.
		if (!this._onTargetChanged) {
			this._onTargetChanged = (emitter) => {
				// the event is global — ignore broadcasts from OTHER renderer
				// instances (several Applications can coexist on one page);
				// a missing emitter (legacy/manual emit) is treated as ours
				if (emitter === undefined || emitter === this.renderer) {
					this.renderer._meshDepthDirty = true;
				}
			};
			on(RENDER_TARGET_CHANGED, this._onTargetChanged);
		}
	}

	/**
	 * The vertex attribute layout. The base (unlit) mesh batcher is
	 * `aVertex` (3) + `aRegion` (2) + `aColor` (4) = 9 floats. Subclasses
	 * (e.g. {@link LitMeshBatcher}) append their own attributes.
	 * @ignore
	 * @internal
	 */
	_attributeLayout(_renderer) {
		return [
			{
				name: "aVertex",
				format: "float32x3",
				offset: 0 * Float32Array.BYTES_PER_ELEMENT,
			},
			{
				name: "aRegion",
				format: "float32x2",
				offset: 3 * Float32Array.BYTES_PER_ELEMENT,
			},
			{
				// aColor: 4 normalized floats (R, G, B, A in [0, 1]) rather
				// than packed 4×UNSIGNED_BYTE. The byte-packed path is
				// byte-identical in memory but exposes the 4-byte slot to
				// NaN-pattern bit values when the alpha byte is 0xFF and the
				// red byte has its high bit set (R≥0x80) — a NaN-pattern that
				// Apple's Metal-backed WebGL driver canonicalizes on some
				// upload paths, zeroing the bytes the shader reads. The float
				// path uses values in [0, 1] which never form NaN bit patterns.
				name: "aColor",
				format: "float32x4",
				offset: 5 * Float32Array.BYTES_PER_ELEMENT,
			},
		];
	}

	/**
	 * The shader sources for this batcher (unlit by default). Subclasses
	 * override to supply a lit shader.
	 * @ignore
	 * @internal
	 */
	_shaderSources() {
		return { vertex: meshVertex, fragment: meshFragment };
	}

	/**
	 * Invalidate the per-mesh `uAlphaCutoff` / `uEmissive` caches when the bound
	 * shader (GL program) changes — the new program's uniforms are at their own
	 * defaults, so the next mesh must re-issue them rather than trust the cache.
	 * Mirrors the base batcher's `currentSamplerUnit` reset (same condition), and
	 * matters when a custom mesh shader declaring those uniforms is interleaved
	 * with the built-in one on this batcher (e.g. `drawMesh` swapping a custom
	 * shader in and back out).
	 * @ignore
	 * @internal
	 */
	useShader(shader) {
		if (
			this.currentShader !== shader ||
			this.renderer.currentProgram !== shader.program
		) {
			// Draws held back to be grouped go out first, under the program
			// they were queued with. Left to the switch below, they would
			// fill the values forgotten here with what THAT program was sent,
			// and the new one would miss any that are the same: a mesh drawn
			// by an effect lost its own tint, and took its shadow's.
			this.flush();
			this.currentAlphaCutoff = -1;
			this.currentEmissiveR = -1;
			this.currentEmissiveG = -1;
			this.currentEmissiveB = -1;
			// the placement uniforms live on the program too — a swapped
			// shader starts at its own defaults, so re-issue them
			this.currentTintValue = undefined;
			this.currentFogMode = Number.NaN;
			this.currentFogNear = Number.NaN;
			this.currentFogInvRange = Number.NaN;
			this.currentFogDensity = Number.NaN;
			this.currentFogR = Number.NaN;
			this.currentFogG = Number.NaN;
			this.currentFogB = Number.NaN;
			// Everything else `applyMeshMaterial` and the placement path push
			// is program state too, and none of it was being dropped here.
			// The omission hid behind the sentinels: a cache holding the same
			// value a fresh program already defaults to agrees with it by
			// accident. `uShininess` and `uSpecular` default to 0, which is
			// exactly "no highlight", so a lit prop followed by an instanced
			// set at the SAME shininess left the instanced program at 0 and
			// dropped its specular silently. The height block's neutral now
			// carries a 1, so it cannot hide that way at all.
			this.currentFogAxisX = Number.NaN;
			this.currentFogAxisY = Number.NaN;
			this.currentFogAxisZ = Number.NaN;
			this.currentFogBase = Number.NaN;
			this.currentEyeX = Number.NaN;
			this.currentEyeY = Number.NaN;
			this.currentEyeZ = Number.NaN;
			this.currentShininess = -1;
			this.currentToonBands = -1;
			this.currentRimR = -1;
			this.currentRimG = -1;
			this.currentRimB = -1;
			this.currentSpecularR = -1;
			this.currentSpecularG = -1;
			this.currentSpecularB = -1;
			this.currentAlphaMapUnit = -1;
			this.currentHasAlphaMap = -1;
			this.currentNormalMapUnit = -1;
			this.currentHasNormalMap = -1;
			this.currentNormalMapY = 0;
			this.currentSkyUnit = -1;
			this.currentSky.fill(Number.NaN);
			this.currentMetalRough.fill(Number.NaN);
			this.currentMetalRoughUnit = -1;
			this.currentHasMetalRough = -1;
			this.currentUVTransform.fill(Number.NaN);
			this.currentUVMapping.fill(Number.NaN);
		}
		super.useShader(shader);
	}

	/**
	 * Unsubscribe the `RENDER_TARGET_CHANGED` listener so a discarded
	 * batcher doesn't keep getting notified (relevant on context loss /
	 * renderer teardown). Delegates to `MaterialBatcher.destroy()` for
	 * the texture-cache-reset listener.
	 * @ignore
	 * @internal
	 */
	destroy() {
		// variants hold GL programs AND stay subscribed to the context-loss
		// events until destroyed — an orphan would try to recompile against a
		// dead context on the next restore
		this.shaderVariants?.forEach((shader) => {
			shader.destroy();
		});
		this.shaderVariants?.clear();
		if (this._onTargetChanged) {
			off(RENDER_TARGET_CHANGED, this._onTargetChanged);
			this._onTargetChanged = null;
		}
		this.releaseAllRetained();
		super.destroy();
	}

	/**
	 * Drop every retained geometry alongside the batcher's own buffers: a
	 * reset means the GL buffers are being recreated, so anything still
	 * referencing the old ones would draw from freed memory. Meshes rebuild
	 * lazily on their next draw.
	 * @ignore
	 * @internal
	 */
	reset() {
		this.releaseAllRetained();
		super.reset();
	}

	/**
	 * Enter mesh-mode GL state: depth test on (LEQUAL — `LEQUAL` not
	 * `LESS` so coplanar triangles obey the OBJ's draw order; Kenney
	 * low-poly assets layer feature primitives like eye sockets / pupils
	 * coincident with the underlying face, and `LESS` would lose them),
	 * depth write on, blend off.
	 *
	 * The renderer doesn't need to know any of this; it just calls
	 * `bind()` during a `setBatcher` transition and the mesh batcher
	 * sets up its own pass. The same pattern ports cleanly to WebGPU:
	 * `bind()` becomes "begin a depth-enabled render pass" there.
	 *
	 * State that has to be current for each *draw* rather than for each
	 * batcher transition lives in {@link MeshBatcher#updatePassState}, not
	 * here — see the note there.
	 */
	bind() {
		super.bind();
		const gl = this.gl;
		gl.enable(gl.DEPTH_TEST);
		gl.depthFunc(gl.LEQUAL);
		gl.depthMask(true);
		gl.disable(gl.BLEND);
	}

	/**
	 * Whether what this batcher draws is blended unless a draw says
	 * otherwise: `bind()` turned blending off.
	 * @type {boolean}
	 * @ignore
	 * @internal
	 */
	get blending() {
		return false;
	}

	/**
	 * Refresh pass-scoped state, immediately before a draw.
	 *
	 * This exists because `bind()` is *not* a per-frame hook. `setBatcher`
	 * returns early when the requested batcher is already current, so a scene
	 * that draws nothing but meshes — no sprites, no UI, no unlit geometry to
	 * force a switch — binds once and never again. Anything set up in `bind()`
	 * then freezes at its first-frame value.
	 *
	 * The depth clear is one such thing. `renderer._meshDepthDirty` is re-armed
	 * every time the render target changes (frame-start `clear()`, FBO
	 * bind/unbind), but a flag nobody reads is a flag that does nothing: left in
	 * `bind()` it would stay armed forever and the depth attachment would carry
	 * the first frame's values for the life of the scene, occluding geometry as
	 * the camera moved. Consuming it here runs the clear once per target, which
	 * is what the flag always meant. {@link LitMeshBatcher} extends this with
	 * its light data, which had the same problem.
	 *
	 * Cheap by construction: one boolean test per draw in the common case.
	 * `depthMask` is guaranteed true here — `bind()` sets it and only `unbind()`
	 * clears it, so this batcher being current implies a writable depth buffer,
	 * without which `gl.clear(DEPTH_BUFFER_BIT)` would silently do nothing.
	 * @ignore
	 * @internal
	 */
	updatePassState() {
		if (this.renderer._meshDepthDirty) {
			const gl = this.gl;
			gl.clearDepth(1.0);
			gl.clear(gl.DEPTH_BUFFER_BIT);
			this.renderer._meshDepthDirty = false;
		}
	}

	/**
	 * Exit mesh-mode GL state: restore the non-mesh defaults (blend on,
	 * depth test off, depth write off) that 2D rendering paths assume.
	 */
	unbind() {
		super.unbind();
		const gl = this.gl;
		gl.enable(gl.BLEND);
		gl.disable(gl.DEPTH_TEST);
		gl.depthMask(false);
	}

	/**
	 * Write one vertex into the buffer. The base (unlit) layout is
	 * `x, y, z, u, v, color`. Subclasses override to append per-vertex data
	 * matching their {@link MeshBatcher#_attributeLayout} (e.g.
	 * {@link LitMeshBatcher} pushes the world-space normal too).
	 * @param {object} vertexData - the batcher's vertex buffer
	 * @param {number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {number} u
	 * @param {number} v
	 * @param {number} color - packed ARGB Uint32
	 * @param {object} _mesh - the source mesh (unused here; for subclasses)
	 * @param {number} _i3 - the source vertex's `index * 3` (for subclasses)
	 * @ignore
	 * @internal
	 */
	_pushVertex(vertexData, x, y, z, u, v, color, _mesh, _i3) {
		vertexData.pushMesh(x, y, z, u, v, color);
	}

	/**
	 * Add a textured mesh to the batch. When the mesh has a
	 * `vertexColors` array (multi-material OBJ + bound MTL), each
	 * vertex's `aColor` attribute comes from that buffer instead of
	 * the shared `tint` argument — so multi-material rendering needs
	 * no extra draw calls per material vs single-material (large
	 * meshes still get chunked across multiple flushes to fit the
	 * vertex/index buffer limits — same behavior as single-material).
	 * The runtime `tint` is applied by the shader through the `uTint`
	 * uniform rather than being multiplied into each vertex color, so
	 * flash / fade / team-color effects never touch vertex data.
	 * @param {object} mesh - a Mesh object with vertices, uvs, indices, and texture properties
	 * @param {number} tint - tint color in UINT32 (argb) format
	 */
	/**
	 * Issue the per-draw placement uniforms: where the geometry sits
	 * (`uModelMatrix`), where the camera is (`uViewMatrix`), and the colour
	 * it is tinted with (`uTint`).
	 *
	 * Keeping these as uniforms rather than baking them into vertex data is
	 * what lets geometry be uploaded once and reused: moving, rotating,
	 * scaling or re-tinting a mesh changes only these values.
	 *
	 * Each set is guarded on the uniform actually being declared, because
	 * `GLShader.setUniform` throws on an unknown name and a custom mesh
	 * shader need not declare all of them.
	 * @param {Matrix3d} modelMatrix - the mesh's own placement, or identity when its vertices are already positioned
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @ignore
	 * @internal
	 */
	/**
	 * Write one mesh's model-space geometry into `out` in this batcher's
	 * vertex layout, returning how many floats were written.
	 *
	 * The data deliberately carries no placement, camera or tint information
	 * — those are uniforms — so it stays valid for the lifetime of the
	 * geometry. Subclasses override to append their own per-vertex data.
	 * @param {object} mesh - the mesh to read geometry from
	 * @param {Float32Array} out - destination scratch, at least `vertexCount × vertexSize` long
	 * @returns {number} number of floats written
	 * @ignore
	 * @internal
	 */
	buildRetainedVertexData(mesh, out) {
		// the shared neutral builder — one copy for both backends
		return buildMeshVertexData(mesh, out, this.vertexSize);
	}

	/**
	 * Get this mesh's retained geometry, building or refreshing it when the
	 * mesh's geometry version has moved on. A mesh never edited shares one
	 * copy with every mesh of the same geometry (see
	 * `gpu/retainedgeometry.js`).
	 * @param {object} mesh - the mesh whose geometry is wanted
	 * @returns {RetainedGeometry} up-to-date geometry for the mesh
	 * @ignore
	 * @internal
	 */
	retainedGeometryFor(mesh) {
		return retainedGeometryFor(this, mesh);
	}

	/**
	 * A new, empty retained geometry in this batcher's vertex layout.
	 * @returns {RetainedGeometry} the geometry, not yet uploaded
	 * @ignore
	 * @internal
	 */
	createRetainedGeometry() {
		return new RetainedGeometry(
			this.gl,
			this.attributes,
			this.stride,
			(name) => {
				return this.defaultShader.getAttribLocation(name);
			},
		);
	}

	/**
	 * Draw a mesh from its retained geometry: bind the persistent buffers and
	 * issue one indexed draw, with placement supplied entirely by uniforms.
	 *
	 * Unlike {@link addMesh} this accumulates nothing and never chunks — the
	 * whole mesh is one draw call regardless of size, except for a
	 * multi-material model whose materials carry different diffuse textures:
	 * that draws one indexed range per entry in {@link Mesh#textureGroups}
	 * (#1573), over the same buffers, with only the sampler moving between
	 * them.
	 * @param {object} mesh - the mesh to draw
	 * @param {Matrix3d} modelMatrix - where the mesh sits in the world
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @ignore
	 * @internal
	 */
	drawRetainedMesh(mesh, modelMatrix, tint) {
		if (this.canHold(mesh)) {
			// what is queued lands first; the draw itself waits for the run
			super.flush();
			this.meshRun.hold(
				mesh,
				modelMatrix,
				this.viewMatrix,
				tint,
				this.retainedGeometryFor(mesh),
			);
			return;
		}
		// anything the caller had queued must land first, held draws
		// included, or this draw would reorder ahead of it
		this.flush();
		this._drawRetainedNow(mesh, modelMatrix, tint);
	}

	/**
	 * Whether a retained draw can wait in the run for others to share an
	 * instanced draw with (#1890): see {@link canHoldMesh}, and drawn with
	 * this batcher's own programs (no custom shader, no hosted effect).
	 * @param {object} mesh - the mesh
	 * @returns {boolean} whether to hold it
	 * @ignore
	 * @internal
	 */
	canHold(mesh) {
		return canHoldMesh(this.renderer, mesh) && this._ownsCurrentShader();
	}

	/**
	 * Draw the held run before anything else pending: a flush is the point
	 * past which nothing may draw out of order.
	 * @param {number|string} [mode] - the topology to flush with
	 * @ignore
	 */
	flush(mode) {
		if (
			this.meshRun !== undefined &&
			this.meshRun.length > 0 &&
			this._drawingRun !== true
		) {
			this.drawRun();
		}
		return super.flush(mode);
	}

	/**
	 * Draw the held run: each group of draws sharing a geometry, a view and
	 * a material as one instanced draw, and a draw alone as it always was.
	 * The culling the renderer set up for whatever is flushing the run is
	 * put back afterwards, and the batcher ends on its own mesh program, as
	 * a direct draw leaves it. (No foreign program can be current here: one
	 * only becomes current through `useShader`, which flushes the run first.)
	 * @ignore
	 * @internal
	 */
	drawRun() {
		const gl = this.gl;
		const renderer = this.renderer;
		const run = this.meshRun;
		this._drawingRun = true;
		// each group draws under the transform it was held with, as the
		// transparent pass replays its entries: the view uniform and the
		// space the lights are carried into both read it
		const transform = renderer.currentTransform;
		_SAVED_TRANSFORM.copy(transform);
		// the culling to put back, as the renderer keeps it: asking the
		// context (`isEnabled`, `getParameter`) stalls on every run
		const cullEnabled = renderer._culling.enabled;
		const frontFace = renderer._culling.front;
		try {
			const groups = run.groups();
			for (let i = 0; i < groups.length; i++) {
				this.drawGroup(groups[i].entries, groups[i].count);
			}
		} finally {
			run.clear();
			transform.copy(_SAVED_TRANSFORM);
			this._drawingRun = false;
			renderer._setCulling(cullEnabled, frontFace);
			const next = this.meshShader();
			if (this.currentShader !== next) {
				this.useShader(next);
			}
			this.vertexState.bind();
			gl.bindBuffer(gl.ARRAY_BUFFER, this.uploadBuffer);
		}
	}

	/**
	 * Draw one group of held draws.
	 * @param {object[]} entries - the held draws, `count` of them used
	 * @param {number} count - how many
	 * @ignore
	 * @internal
	 */
	drawGroup(entries, count) {
		const gl = this.gl;
		const leader = entries[0];
		const mesh = leader.mesh;
		// culled as `WebGLRenderer.drawMesh` culls a mesh draw
		if (mesh.cullBackFaces) {
			this.renderer._setCulling(
				true,
				mesh.rightHanded !== true ? gl.CW : gl.CCW,
			);
		} else {
			this.renderer._setCulling(false);
		}
		// under the transform it was held with, and its texture projection flag
		this.renderer.currentTransform.copy(leader.view);
		const mapping = mesh._mappingActive;
		mesh._mappingActive = leader.mapping;
		try {
			if (count === 1) {
				// alone: exactly the draw it would have been
				this.useShader(this.meshShader());
				this._drawRetainedNow(mesh, leader.model, leader.tint);
				return;
			}
			this.useShader(this.instancedShaderFor(GROUP_LAYOUT));
			this.updatePassState();
			this.applyMeshMaterial(mesh);
			// placed and tinted per instance: the group itself is neither
			this.setPlacementUniforms(GROUP_MODEL, 0xffffffff, mesh);
			const geometry = leader.geometry;
			this.groupStateFor(geometry, entries, count).vertexState.bind();
			gl.drawElementsInstanced(
				this.mode,
				geometry.indexCount,
				geometry.indexType,
				0,
				count,
			);
		} finally {
			mesh._mappingActive = mapping;
		}
	}

	/**
	 * Upload a group's records (each draw's placement and tint) and return
	 * the vertex state pairing its geometry with them.
	 * @param {object} geometry - the group's retained geometry
	 * @param {object[]} entries - the held draws
	 * @param {number} count - how many
	 * @returns {object} the group state, `vertexState` bound by the caller
	 * @ignore
	 * @internal
	 */
	groupStateFor(geometry, entries, count) {
		const gl = this.gl;
		const floats = count * GROUP_LAYOUT.floats;
		const data = this.meshRun.records(entries, 0, count);
		if (this.groupBuffer === undefined || this.groupBuffer === null) {
			this.groupBuffer = new WebGLInstanceBuffer(gl);
		}
		this.groupBuffer.upload(
			data,
			0,
			floats,
			floats * Float32Array.BYTES_PER_ELEMENT,
		);

		let state = this.groupStates.get(geometry);
		if (state === undefined) {
			state = {
				vertexState: null,
				builtGeometry: null,
				builtShader: null,
				builtBuffer: null,
			};
			this.groupStates.set(geometry, state);
		}
		if (
			state.vertexState === null ||
			state.builtGeometry !== geometry.vertexBuffer ||
			state.builtShader !== this.currentShader ||
			state.builtBuffer !== this.groupBuffer.buffer
		) {
			const descriptor = {
				buffers: [
					{
						buffer: geometry.vertexBuffer,
						stride: this.stride,
						attributes: this.attributes,
					},
					{
						buffer: this.groupBuffer.buffer,
						stride: GROUP_LAYOUT.stride,
						stepMode: "instance",
						attributes: this._instanceAttributeRecords(GROUP_LAYOUT),
					},
				],
				indexBuffer: {
					bind: () => {
						gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, geometry.glIndexBuffer);
					},
				},
				resolveLocation: (name) => {
					return this.currentShader.getAttribLocation(name);
				},
			};
			if (state.vertexState === null) {
				state.vertexState = new WebGLVertexState(gl, descriptor);
			} else {
				state.vertexState.build(descriptor);
			}
			state.builtGeometry = geometry.vertexBuffer;
			state.builtShader = this.currentShader;
			state.builtBuffer = this.groupBuffer.buffer;
		}
		return state;
	}

	/**
	 * Drop the group vertex state built over a geometry being destroyed.
	 * @param {object} geometry - the retained geometry
	 * @ignore
	 * @internal
	 */
	forgetGeometry(geometry) {
		const state = this.groupStates?.get(geometry);
		if (state !== undefined) {
			state.vertexState?.destroy();
			this.groupStates.delete(geometry);
		}
	}

	/**
	 * The retained draw itself, with nothing pending ahead of it.
	 * @param {object} mesh - the mesh to draw
	 * @param {Matrix3d} modelMatrix - where the mesh sits in the world
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @ignore
	 * @internal
	 */
	_drawRetainedNow(mesh, modelMatrix, tint) {
		const gl = this.gl;

		// Fog is a compiled variant, so the program depends on the camera's fog
		// state and not only on the batcher.
		//
		// Only ever swap the batcher's OWN program. `WebGLRenderer.drawMesh`
		// binds a renderable's custom shader immediately before calling in
		// here, and re-binding unconditionally threw that away silently: the
		// mesh drew with built-in shading, no error, in every scene — fog
		// enabled or not. A custom mesh shader is the author's, and it has no
		// fog variant to switch to.
		if (this._ownsCurrentShader()) {
			this.useShader(this.meshShader());
		}

		// Strictly BEFORE the blended-draw toggle below: `updatePassState`
		// runs the one-shot depth clear, and `gl.clear(DEPTH_BUFFER_BIT)`
		// silently does nothing with `depthMask` off. A blended mesh drawn
		// first in a frame would otherwise swallow the clear and leave the
		// whole frame rendering against stale depth.
		this.updatePassState();

		const blend = this.renderer._replayBlend ?? null;
		if (blend !== null) {
			this.beginBlendedDraw(blend, mesh.depthTest, mesh.overlay === true);
		}

		// ended on a throw too: the overlay's depth offset is not reset by
		// `bind()`, so a draw that throws would leave every later mesh biased
		try {
			const slices = mesh.textureGroups;
			if (slices === undefined) {
				this.applyMeshMaterial(mesh);
			}
			this.setPlacementUniforms(modelMatrix, tint, mesh);

			const geometry = this.retainedGeometryFor(mesh);
			geometry.bind();
			if (slices === undefined) {
				gl.drawElements(this.mode, geometry.indexCount, geometry.indexType, 0);
			} else {
				const indexBytes = geometry.indexType === gl.UNSIGNED_INT ? 4 : 2;
				for (let i = 0; i < slices.length; i++) {
					// Bound one range at a time, immediately before its own draw.
					// Resolving every range's texture up front would be faster
					// but is wrong: exhausting the unit budget makes the texture
					// cache recycle units from unit 0, which silently invalidates
					// the units already handed out. Binding per range means a
					// later range recycling an earlier one's unit is harmless —
					// that range has already drawn.
					//
					// Safe between `geometry.bind()` and these draws because
					// nothing is accumulated on this path: the flush a texture
					// upload may trigger returns immediately at zero vertices,
					// touching neither the vertex array nor ARRAY_BUFFER.
					this.applyMeshMaterial(mesh, slices[i].texture, slices[i].normalMap);
					gl.drawElements(
						this.mode,
						slices[i].count,
						geometry.indexType,
						slices[i].start * indexBytes,
					);
				}
			}
		} finally {
			if (blend !== null) {
				this.endBlendedDraw();
			}
		}

		// hand the batcher's own vertex state back, so a subsequent
		// accumulated draw uploads and draws through its buffers, not these
		this.vertexState.bind();
		gl.bindBuffer(gl.ARRAY_BUFFER, this.uploadBuffer);
	}

	/**
	 * Enter the blended mesh draw state: alpha blending on, depth test still
	 * on, depth WRITES off (#1515).
	 *
	 * The blend function is set explicitly rather than through
	 * `renderer.setBlendMode`. That method short-circuits when the mode is
	 * unchanged, and `MeshBatcher.bind()` has already disabled `GL_BLEND`
	 * behind that cache's back — so asking for the mode the cache already
	 * claims would leave blending off and the draw opaque. Merely calling
	 * `setBlendEnabled(true)` is no better: it inherits whatever function the
	 * last 2D draw left, and under `"additive"` a dark shadow would *brighten*
	 * the ground.
	 * @param {string} [mode="normal"] - the entry's blend mode
	 * @param {boolean} [depthTest=true] - whether the entry is depth tested
	 * @param {boolean} [overlay=false] - whether the entry is an overlay,
	 * depth tested as if slightly nearer the camera (`Mesh#overlay`)
	 * @ignore
	 * @internal
	 */
	beginBlendedDraw(mode = "normal", depthTest = true, overlay = false) {
		// straight through the renderer's tables rather than the cached
		// `setBlendMode`: this state belongs to one entry of the transparent
		// pass and is torn down after it, so the 2D cache must not learn it
		this.renderer.applyBlendFunction(mode);
		// writes are off, so overlapping transparent draws blend instead of
		// fighting under LEQUAL
		this.gl.depthMask(false);
		// and the TEST, which is the caller's to decide. On by default,
		// because a transparent object is usually still something in the
		// scene that geometry in front of it should hide. Off for a mesh
		// standing in for a screen-space effect — see `Mesh#depthTest`.
		if (depthTest === false) {
			this.gl.disable(this.gl.DEPTH_TEST);
			/** @ignore @internal */
			this._blendedDepthTestOff = true;
		}
		// an overlay wins against the surface it lies on: its depth is
		// offset toward the camera, its geometry untouched
		if (overlay === true) {
			this.gl.enable(this.gl.POLYGON_OFFSET_FILL);
			this.gl.polygonOffset(OVERLAY_SLOPE_BIAS, OVERLAY_DEPTH_BIAS);
			/** @ignore @internal */
			this._blendedOffset = true;
		}
	}

	/**
	 * Leave the blended draw state, restoring mesh mode exactly as
	 * {@link MeshBatcher#bind} left it.
	 *
	 * The blend FUNCTION is put back too, not just the enable bit. This draw
	 * overwrote it without touching `renderer.currentBlendMode`, so a later 2D
	 * draw asking for the mode the cache already claims would short-circuit
	 * and silently inherit this one's function. Re-issuing through
	 * `setBlendMode` with the cache invalidated restores both, and leaves the
	 * cache reading exactly what it read before.
	 * @ignore
	 * @internal
	 */
	endBlendedDraw() {
		const gl = this.gl;
		// tracked rather than re-derived: the entry that turned it off is long
		// out of scope here, and `bind()` guarantees the test was on
		if (this._blendedDepthTestOff === true) {
			gl.enable(gl.DEPTH_TEST);
			/** @ignore @internal */
			this._blendedDepthTestOff = false;
		}
		if (this._blendedOffset === true) {
			gl.disable(gl.POLYGON_OFFSET_FILL);
			/** @ignore @internal */
			this._blendedOffset = false;
		}
		gl.depthMask(true);
		const renderer = this.renderer;
		const mode = renderer.currentBlendMode;
		if (typeof mode === "string") {
			renderer.currentBlendMode = null;
			renderer.setBlendMode(mode, renderer.currentPremultipliedAlpha);
		}
		// back to mesh mode, which is opaque
		gl.disable(gl.BLEND);
	}

	/**
	 * Get (building or refreshing as needed) the GPU state one instanced mesh
	 * draws from: its retained prototype geometry, its instance buffer, and
	 * the vertex state binding the two together.
	 *
	 * The vertex state is rebuilt only when a buffer object it references is
	 * replaced — a growing instance set reallocates, a merely-edited one does
	 * not — because a vertex array holding a deleted buffer keeps it alive per
	 * the GL spec and silently draws stale data.
	 * @param {InstancedMesh} mesh - the mesh to draw
	 * @returns {object} `{geometry, instances, vertexState}`
	 * @ignore
	 * @internal
	 */
	instancedStateFor(mesh) {
		const gl = this.gl;
		const geometry = this.retainedGeometryFor(mesh);
		let state = this.instanced.get(mesh);
		if (state === undefined) {
			state = {
				instances: new WebGLInstanceBuffer(gl),
				vertexState: null,
				builtVersion: -1,
				builtGeometry: null,
				builtShader: null,
				uploadedRevision: -1,
			};
			this.instanced.set(mesh, state);
		}

		// push whatever the CPU side changed before the layout is described,
		// so a first upload has allocated the buffer by the time the vertex
		// state points attribute records at it
		// what THIS buffer must upload to catch up — a shared "clear the dirty
		// flag" step would let the unlit batcher drain the span before the lit
		// one had seen it
		const plan = mesh.instanceUpload(state.uploadedRevision);
		const usedBytes = mesh.instanceCount * mesh.instanceLayout.stride;
		if (plan.full) {
			state.instances.upload(mesh.instanceBuffer, 0, 0, Infinity);
		} else {
			state.instances.upload(
				mesh.instanceBuffer,
				plan.first,
				plan.count,
				usedBytes,
			);
		}
		state.uploadedRevision = plan.revision;
		mesh.clearInstanceDirty();

		const stale =
			state.vertexState === null ||
			state.builtVersion !== mesh._instanceVersion ||
			state.builtGeometry !== geometry.vertexBuffer ||
			// the layout is frozen against the CURRENT program's attribute
			// locations, so a different program needs a different vertex state
			// — otherwise the rows stay wired to the old locations and the
			// mesh silently reads zeros (a singular matrix collapses it)
			state.builtShader !== this.currentShader;
		if (stale) {
			// geometry group (per vertex) + instance group (per instance) —
			// one vertex array describing both buffers
			const descriptor = {
				buffers: [
					{
						buffer: geometry.vertexBuffer,
						stride: this.stride,
						attributes: this.attributes,
					},
					{
						buffer: state.instances.buffer,
						stride: mesh.instanceLayout.stride,
						stepMode: "instance",
						attributes: this._instanceAttributeRecords(mesh.instanceLayout),
					},
				],
				indexBuffer: {
					bind: () => {
						gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, geometry.glIndexBuffer);
					},
				},
				resolveLocation: (name) => {
					return this.currentShader.getAttribLocation(name);
				},
			};
			if (state.vertexState === null) {
				state.vertexState = new WebGLVertexState(gl, descriptor);
			} else {
				state.vertexState.build(descriptor);
			}
			state.builtVersion = mesh._instanceVersion;
			state.builtGeometry = geometry.vertexBuffer;
			state.builtShader = this.currentShader;
		}
		return { geometry, state };
	}

	/**
	 * The instanced shader for a given record layout, compiled on first use.
	 *
	 * Variants are source permutations rather than runtime branches: the
	 * optional slots are `#ifdef`-guarded, so a mesh that declares neither
	 * costs no unused attributes and no dead code. `minify` deliberately
	 * preserves newlines so the directives survive it.
	 * @param {object} layout - the instance record layout
	 * @returns {GLShader} the shader for that combination
	 * @ignore
	 * @internal
	 */
	instancedShaderFor(layout) {
		const fogDefine = this._fogDefine();
		// fog joins the key: the fogged and unfogged forms are different
		// programs, and one must not be served for the other
		const key =
			(layout.hasColor ? 1 : 0) |
			(layout.hasData ? 2 : 0) |
			(fogDefine !== "" ? 4 : 0);
		const defines =
			(layout.hasColor ? "#define INSTANCE_COLORS\n" : "") +
			(layout.hasData ? "#define INSTANCE_DATA\n" : "") +
			fogDefine;
		// only INSTANCE_DATA reaches the fragment stage (as the per-instance
		// emissive term); injecting the colour flag there too would compile
		// four distinct fragment texts where two suffice
		const fragmentDefines =
			(layout.hasData ? "#define INSTANCE_DATA\n" : "") + fogDefine;
		return this.shaderVariant(
			`instanced|${key}`,
			this._instancedShaderSources(),
			defines,
			fragmentDefines,
		);
	}

	/**
	 * The program that hosts a `ShaderEffect` on a mesh (#1658).
	 *
	 * A ShaderEffect is realized against the QUAD contract — its vertex stage
	 * projects straight from `uProjectionMatrix` and declares neither
	 * `uModelMatrix` nor `uViewMatrix` — so it cannot be bound to a mesh as-is:
	 * the geometry arrives in model space and would draw unplaced and without
	 * the camera (the very case `validateShaderLocations` warns about). Instead
	 * the body is spliced into THIS batcher's own mesh shader, so the mesh keeps
	 * its placement, alpha cutout, lighting and fog and the effect becomes a
	 * colour hook over the result.
	 *
	 * Keyed through the same variant map as every other permutation, so it is
	 * released on context loss and destroy along with the rest — and keyed on
	 * fog too, since the spliced source inherits the fog `#define`.
	 * @param {object} effect - the hosted ShaderEffect
	 * @returns {GLShader} the spliced program
	 * @ignore
	 * @internal
	 */
	effectShaderFor(effect) {
		return this._effectShader(effect, this._fogDefine());
	}

	/**
	 * The spliced program for one effect under one fog state.
	 *
	 * Split out of {@link MeshBatcher#effectShaderFor} so `prewarm` can build
	 * BOTH fog variants at load, rather than only the one the current scene
	 * happens to be using.
	 * @param {object} effect - the hosted ShaderEffect
	 * @param {string} fog - the fog define, or ""
	 * @returns {GLShader|null} the spliced program, or null if it will not build
	 * @ignore
	 * @internal
	 */
	_effectShader(effect, fog) {
		const sources = this._shaderSources();
		const fragment = spliceEffect(sources.fragment, effect._meshBody);
		if (fragment === null) {
			return null;
		}
		// The two mesh hosts are different GLSL dialects: the unlit shader is
		// ES 1.00, the lit one `#version 300 es`. Every documented effect body
		// — including the `@example` blocks on `ShaderEffect` itself — samples
		// with `texture2D`, which ES 3.00 removed. Without this a body that
		// works on a sprite and on an unlit mesh fails to compile the moment
		// it lands on a LIT one. The alias is inert on the 1.00 host, so it is
		// only injected where it is needed.
		const compat = /^\s*#version\s+300\s+es/m.test(sources.fragment)
			? "#define texture2D texture\n"
			: "";
		const key = `effect|${effect._effectId}|${fog !== "" ? 1 : 0}`;
		if (this.refusedVariants.has(key)) {
			return null;
		}
		try {
			return this.shaderVariant(
				key,
				{ vertex: sources.vertex, fragment },
				fog,
				fog + compat,
			);
		} catch (error) {
			// Compiling a user body must not take the frame down with it. The
			// effect contract is warn-and-degrade, and this runs inside
			// `drawMesh` — an exception here escapes mid-frame, every frame.
			// One that fails with the context lost says nothing of the body.
			if (this.gl?.isContextLost?.() === true) {
				return null;
			}
			this.refusedVariants.add(key);
			warnOnce(
				`melonJS: this ShaderEffect failed to compile against the mesh shader — ${error instanceof Error ? error.message : String(error)}. The mesh draws with the built-in shading.`,
			);
			return null;
		}
	}

	/**
	 * Bring a spliced program up to date with the effect's uniforms.
	 *
	 * `ShaderEffect.setUniform` writes into the effect's OWN quad program;
	 * this one is a different program, so every value the effect has ever been
	 * given is replayed onto it. Unknown names are skipped rather than passed
	 * on: `GLShader.setUniform` throws on one, and a body is free to declare
	 * uniforms the spliced mesh source optimised away.
	 * @param {object} effect - the hosted ShaderEffect
	 * @param {GLShader} shader - the spliced program
	 * @ignore
	 * @internal
	 */
	replayEffectUniforms(effect, shader) {
		for (const [name, value] of effect._uniformValues) {
			if (shader.uniforms[name] !== undefined) {
				shader.setUniform(name, value);
			}
		}
	}

	/**
	 * Whether this batcher can host `effect`, warning once when it cannot.
	 * @param {object} effect - the candidate ShaderEffect
	 * @returns {boolean} true when the effect can be spliced in
	 * @ignore
	 * @internal
	 */
	canHostEffect(effect) {
		if (typeof effect._meshBody !== "string") {
			return false;
		}
		// the family this batcher would compile has to carry the markers — a
		// substituted source (a test stub, a family that predates them) simply
		// does not host effects
		if (!hasSpliceMarkers(this._shaderSources().fragment)) {
			return false;
		}
		// `_extraTextures` rather than anything in the body: on GLSL an extra
		// sampler is an ordinary uniform the parser never sees, and only
		// `setTexture` reveals it
		const blocker = meshHostingBlocker(effect._meshBuiltins, [
			...(effect._extraTextures?.keys() ?? []),
		]);
		if (blocker === null) {
			return true;
		}
		warnOnce(
			`melonJS: this ShaderEffect cannot be hosted on a Mesh — ${blocker}. The mesh draws with the built-in shading.`,
		);
		return false;
	}

	/**
	 * `"#define FOG\n"` while the camera drawing has fog, `""` otherwise.
	 *
	 * Fog is a compiled variant rather than a runtime `if`, and the reason is
	 * measured rather than theoretical: a software rasterizer predicates both
	 * sides of a branch, so an `exp()` behind a runtime test still costs every
	 * fragment of every scene — the mesh benchmark blew its budget outright.
	 * Compiling it out means a scene that never enables fog runs the shader it
	 * ran before fog existed, instruction for instruction.
	 * @ignore
	 * @internal
	 */
	_fogDefine() {
		return this.renderer._fog3d !== null && this.renderer._fog3d !== undefined
			? "#define FOG\n"
			: "";
	}

	/**
	 * One compiled shader per set of defines, built on first use.
	 *
	 * Every optional feature this batcher compiles in or out — instance
	 * colours, instance data, fog — is a key in here rather than a field of
	 * its own. That matters for LIFETIME more than for tidiness: each program
	 * has to be released both on re-init (context loss) and on destroy, and a
	 * missed one leaks a program that later tries to recompile against a dead
	 * context. One map is one release site, however many axes are added.
	 * @param {string} key - identifies the combination
	 * @param {object} sources - `{vertex, fragment}` shader text
	 * @param {string} vertexDefines - injected into the vertex stage
	 * @param {string} fragmentDefines - injected into the fragment stage; not
	 * always the same set, since some flags never reach the fragment stage
	 * @returns {GLShader} the program for that combination
	 * @ignore
	 * @internal
	 */
	shaderVariant(key, sources, vertexDefines, fragmentDefines) {
		let shader = this.shaderVariants.get(key);
		if (shader === undefined) {
			shader = new GLShader(this.gl, {
				vertex: injectDefines(sources.vertex, vertexDefines),
				fragment: injectDefines(sources.fragment, fragmentDefines),
				label: `melonJS mesh ${key}`,
				parallel: this._parallel,
			});
			this.shaderVariants.set(key, shader);
		} else if (shader._linking !== undefined) {
			try {
				shader._finish();
			} catch (error) {
				this.shaderVariants.delete(key);
				shader.destroy();
				throw error;
			}
		}
		return shader;
	}

	/**
	 * Build every shader variant this batcher can reach, so none of them is
	 * compiled on the frame a scene first draws.
	 *
	 * The set is enumerable because each variant is a source permutation, not
	 * a runtime branch: fog on or off, and the three instance-record slots.
	 * That is 1 fogged mesh + 8 instanced + 2 ground-shadow programs; the
	 * plain mesh program is built in the constructor and is already here.
	 *
	 * Yields between programs. Linking is synchronous in WebGL and a dozen
	 * links in one task is a dropped frame — which on a loading screen is a
	 * stuttering progress bar, trading one visible hitch for another.
	 * @param {object[]} [effects] - hosted ShaderEffects to warm the spliced
	 * mesh variants for, normally every preloaded `{type: "shader"}` asset
	 * @param {WarmProgress} [progress] - told as each variant is linked
	 * @returns {Promise<void>} settles once every variant is linked
	 * @ignore
	 * @internal
	 */
	prewarm(effects = [], progress) {
		const sources = this._shaderSources();
		const instanced = this._instancedShaderSources();
		const steps = [];
		for (const fogDefine of ["", "#define FOG\n"]) {
			// the unfogged plain mesh program is `defaultShader`, built in the
			// constructor — only its fogged twin is missing
			if (fogDefine !== "") {
				steps.push(() => {
					return this.shaderVariant("mesh|fog", sources, fogDefine, fogDefine);
				});
			}
			for (const hasColor of [false, true]) {
				for (const hasData of [false, true]) {
					const key =
						(hasColor ? 1 : 0) | (hasData ? 2 : 0) | (fogDefine !== "" ? 4 : 0);
					steps.push(() => {
						return this.shaderVariant(
							`instanced|${key}`,
							instanced,
							(hasColor ? "#define INSTANCE_COLORS\n" : "") +
								(hasData ? "#define INSTANCE_DATA\n" : "") +
								fogDefine,
							(hasData ? "#define INSTANCE_DATA\n" : "") + fogDefine,
						);
					});
				}
			}
			steps.push(() => {
				return this.shaderVariant(
					fogDefine === "" ? "shadow" : "shadow|fog",
					{ vertex: meshShadowInstancedVertex, fragment: meshFragment },
					fogDefine,
					fogDefine,
				);
			});
		}
		steps.push(...this._effectSteps(effects));
		return this._runSteps(steps, progress);
	}

	/**
	 * Build the spliced mesh variant of each effect, in both fog states.
	 *
	 * A ShaderEffect hosted on a mesh does NOT draw with the program its
	 * asset compiled to: the body is spliced into the mesh shader, which is a
	 * different program again, and it was built on the frame the effect first
	 * drew. Preloading the shader looked like it covered this and did not, so
	 * a game that declared every effect in its manifest still stuttered the
	 * first time each one appeared. Warming them here is what makes the
	 * preload mean what it looks like it means.
	 *
	 * Separate from {@link MeshBatcher#prewarm} because the two halves have
	 * different lifetimes: the batcher's own variants are built once, while
	 * the effects grow with every preload.
	 * @param {object[]} [effects] - hosted ShaderEffects, normally the
	 * preloaded `{type: "shader"}` assets
	 * @param {WarmProgress} [progress] - told of them now, then as each
	 * variant is linked
	 * @param {Promise<void>} [after] - the warm-up to wait for before starting
	 * @returns {Promise<void>} settles once every variant is linked
	 * @ignore
	 * @internal
	 */
	prewarmEffects(effects = [], progress, after) {
		return this._runSteps(this._effectSteps(effects), progress, after);
	}

	/**
	 * One step for each mesh variant of the effects.
	 * @param {object[]} effects - hosted ShaderEffects
	 * @returns {Function[]} the steps
	 * @ignore
	 * @internal
	 */
	_effectSteps(effects) {
		const hosted = effects.filter((effect) => {
			return effect?._meshBody !== undefined;
		});
		return ["", "#define FOG\n"].flatMap((fogDefine) => {
			return hosted.map((effect) => {
				return () => {
					return this._effectShader(effect, fogDefine);
				};
			});
		});
	}

	/**
	 * Start the link of every variant before any is waited for, with
	 * `KHR_parallel_shader_compile`.
	 * @param {Function[]} steps - what links each variant, and returns it
	 * @returns {Array<GLShader|null>} the shader of each step, or none without
	 * the extension
	 * @ignore
	 * @internal
	 */
	_startLinks(steps) {
		const parallel = this.renderer.extension("KHR_parallel_shader_compile");
		if (parallel === null) {
			return [];
		}
		this._parallel = parallel;
		try {
			return steps.map((step) => {
				return step();
			});
		} finally {
			this._parallel = undefined;
		}
	}

	/**
	 * Link one variant after the other, letting a frame through in between.
	 * @param {Function[]} steps - what links each variant
	 * @param {WarmProgress} [progress] - told of all the steps now, then as
	 * each is done
	 * @param {Promise<void>} [after] - what to wait for before the first one
	 * @returns {Promise<void>} settles once they are done, or the context gone
	 * @ignore
	 * @internal
	 */
	async _runSteps(steps, progress, after) {
		const advance = progress?.add(steps.length);
		try {
			if (after !== undefined) {
				await after;
				if (!this._prewarmAlive()) {
					return;
				}
			}
			const started = this._startLinks(steps);
			const deadline = prewarmDeadline();
			if (started.length > 0) {
				// the other batchers start theirs before any is read
				await prewarmYield();
				if (!this._prewarmAlive()) {
					return;
				}
			}
			for (const [i, step] of steps.entries()) {
				if (started[i]?._isLinking() === true) {
					await prewarmLinked(started[i], deadline);
					if (!this._prewarmAlive()) {
						return;
					}
				}
				step();
				advance?.((i + 1) / steps.length);
				await prewarmYield();
				if (!this._prewarmAlive()) {
					return;
				}
			}
		} finally {
			// given up on or not, there is nothing more to wait for
			advance?.(1);
		}
	}

	/**
	 * Meshes are drawn opaque, and blended when they are see-through; a halo
	 * adds its light; a ground shadow is only ever blended.
	 * @param {FirstDraws} draws - what makes the draws
	 * @override
	 * @ignore
	 * @internal
	 */
	queueFirstDraws(draws) {
		const plain = ["none", "normal", "additive"];
		draws.add(this, this.defaultShader, plain);
		const geometry = { stride: this.stride, attributes: this.attributes };
		const instanced = (hasColor, hasData, rows) => {
			const layout = instanceRecordLayout(hasColor, hasData);
			return {
				stride: layout.stride,
				stepMode: "instance",
				attributes: this._instanceAttributeRecords(layout).slice(0, rows),
			};
		};
		for (const [key, shader] of this.shaderVariants) {
			const [kind, variant] = key.split("|");
			// a scene in fog and an effect on a mesh are the less common ones
			const fogged = /#define FOG/.test(shader._sourceFragment);
			const rank = (fogged ? 1 : 0) + (kind === "effect" ? 1 : 0);
			if (kind === "instanced") {
				draws.add(this, shader, ["none", "normal"], {
					rank,
					layout: key,
					groups: [
						geometry,
						instanced((variant & 1) !== 0, (variant & 2) !== 0),
					],
				});
			} else if (kind === "shadow") {
				// reads the placement of each instance and nothing else of it
				draws.add(this, shader, ["normal"], {
					rank,
					layout: key,
					groups: [
						{ ...geometry, attributes: this.attributes.slice(0, 3) },
						instanced(false, false, 3),
					],
				});
			} else {
				draws.add(this, shader, kind === "mesh" ? plain : ["none", "normal"], {
					rank,
				});
			}
		}
	}

	/**
	 * Whether a warm-up may keep building into this batcher. A yield is a
	 * window in which the application can be destroyed or the context lost,
	 * and building into a batcher that has been torn down leaks a `GLShader`
	 * per remaining variant, each subscribed to the global context-loss
	 * events with nothing left to destroy it.
	 * @returns {boolean} true while the context is live
	 * @ignore
	 * @internal
	 */
	_prewarmAlive() {
		return this.gl !== null && this.gl?.isContextLost?.() !== true;
	}

	/**
	 * Whether the bound program is one this batcher would pick for a plain
	 * mesh — its own, or the fog variant of its own.
	 *
	 * `drawRetainedMesh` swaps programs per draw because fog is compiled in,
	 * and it must only ever replace one of these. `WebGLRenderer.drawMesh`
	 * binds a renderable's custom shader immediately before calling in, and
	 * swapping unconditionally threw that away silently.
	 * @returns {boolean} true when the swap is safe
	 * @ignore
	 * @internal
	 */
	_ownsCurrentShader() {
		return (
			this.currentShader === this.defaultShader ||
			this.currentShader === this.shaderVariants.get("mesh|fog")
		);
	}

	/**
	 * The non-instanced mesh shader for the current fog state: the batcher's
	 * own program while fog is off, a fog variant while it is on.
	 * @ignore
	 * @internal
	 */
	meshShader() {
		const fogDefine = this._fogDefine();
		if (fogDefine === "") {
			return this.defaultShader;
		}
		return this.shaderVariant(
			"mesh|fog",
			this._shaderSources(),
			fogDefine,
			fogDefine,
		);
	}

	/**
	 * The instanced shader sources for this batcher (unlit by default).
	 * Subclasses override to supply the lit pair.
	 * @ignore
	 * @internal
	 */
	_instancedShaderSources() {
		return { vertex: meshInstancedVertex, fragment: meshFragment };
	}

	/**
	 * Resolve an instance record layout into GL attribute records, in the
	 * `{name, size, type, normalized, offset}` shape the vertex state wants.
	 * Every slot is a `float32x4`.
	 * @param {object} layout - the instance record layout
	 * @returns {object[]} attribute records
	 * @ignore
	 * @internal
	 */
	_instanceAttributeRecords(layout) {
		const gl = this.gl;
		return instanceAttributes(layout).map((attr) => {
			return {
				name: attr.name,
				size: 4,
				type: gl.FLOAT,
				normalized: false,
				offset: attr.offset,
			};
		});
	}

	/**
	 * Draw every visible instance of a mesh in one call.
	 *
	 * The geometry is bound once and the GPU walks the instance buffer,
	 * advancing the per-instance attributes one record per copy. Placement of
	 * the *group* still rides the ordinary uniforms, so moving the whole set
	 * costs one matrix and re-uploads nothing.
	 * @param {InstancedMesh} mesh - the mesh to draw
	 * @param {Matrix3d} modelMatrix - where the group sits in the world
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @ignore
	 * @internal
	 */
	drawInstancedMesh(mesh, modelMatrix, tint) {
		const gl = this.gl;
		const count = mesh.visibleInstanceCount;
		if (count === 0) {
			return;
		}

		// anything queued must land first, or this draw reorders ahead of it
		this.flush();

		// the instanced variant must be current BEFORE the vertex state is
		// built: its attribute locations are what the layout is frozen against
		// A custom mesh shader is NOT hosted on the instanced path: its
		// attribute declarations decide the vertex-state layout, so a shader
		// that omits (or reorders) the instance slots wires them to the wrong
		// locations — or leaves them disabled, which makes the instance matrix
		// singular and collapses the mesh to a point. The WebGPU backend has
		// the same limitation, so both warn and fall back identically.
		if (this.renderer.customShader != null) {
			warnOnce(
				"melonJS: a custom shader cannot be hosted on an InstancedMesh — the mesh draws with the built-in instanced shading",
			);
		}
		this.useShader(this.instancedShaderFor(mesh.instanceLayout));

		this.updatePassState();

		// An instanced mesh routes into the transparent pass on exactly the
		// same terms as a retained one — the predicate in `drawMesh` reads
		// nothing about instancing — so it must replay on the same terms too.
		// Without this the whole set is deferred to end-of-frame and then
		// drawn opaque anyway, which is strictly worse than not deferring it.
		const blend = this.renderer._replayBlend ?? null;
		if (blend !== null) {
			this.beginBlendedDraw(blend, mesh.depthTest, mesh.overlay === true);
		}

		// ended on a throw too: the overlay's depth offset is not reset by
		// `bind()`, so a draw that throws would leave every later mesh biased
		try {
			const slices = mesh.textureGroups;
			if (slices === undefined) {
				this.applyMeshMaterial(mesh);
			}
			this.setPlacementUniforms(modelMatrix, tint, mesh);

			const { geometry, state } = this.instancedStateFor(mesh);
			state.vertexState.bind();
			if (slices === undefined) {
				gl.drawElementsInstanced(
					this.mode,
					geometry.indexCount,
					geometry.indexType,
					0,
					count,
				);
			} else {
				// a multi-material prototype: every instance draws the same split
				// (#1573), so each range is one instanced draw over the whole set
				// — bound per range for the reason spelled out in drawRetainedMesh
				const indexBytes = geometry.indexType === gl.UNSIGNED_INT ? 4 : 2;
				for (let i = 0; i < slices.length; i++) {
					this.applyMeshMaterial(mesh, slices[i].texture, slices[i].normalMap);
					gl.drawElementsInstanced(
						this.mode,
						slices[i].count,
						geometry.indexType,
						slices[i].start * indexBytes,
						count,
					);
				}
			}
		} finally {
			if (blend !== null) {
				this.endBlendedDraw();
			}
		}

		// Hand the default shader and this batcher's own vertex state back.
		// Both matter: `bind()` only restores the default program when the
		// batcher is re-entered, and `setBatcher` returns early when it is
		// already current — so a following non-instanced mesh would otherwise
		// draw through the instanced program, reading per-instance attributes
		// that no longer have a buffer behind them.
		this.useShader(this.meshShader());
		this.vertexState.bind();
		gl.bindBuffer(gl.ARRAY_BUFFER, this.uploadBuffer);
	}

	/**
	 * The instanced ground-shadow program (#1515), compiled on first use.
	 *
	 * ONE shader, not a variant per record layout: it reads only the three
	 * transform rows, so `hasColor` / `hasData` make no difference to it —
	 * which is also what stops a forest with per-instance colour and emissive
	 * from getting coloured, glowing shadows.
	 * @returns {GLShader} the shadow program
	 * @ignore
	 * @internal
	 */
	instancedShadowShader() {
		const fogDefine = this._fogDefine();
		// The UNLIT fragment stage, on both tiers, not
		// `_instancedShaderSources().fragment`. A blob needs nothing from
		// lighting — it samples the falloff and multiplies by the tint — and
		// borrowing the lit tier's pairs a GLSL ES 3.00 fragment shader with
		// this ES 1.00 vertex shader, which does not link ("Fragment shader
		// version does not match other shader versions") and takes the whole
		// lit instanced tier down with it. It would also read `vNormal` /
		// `vWorldPos`, which a flat blob never writes.
		return this.shaderVariant(
			fogDefine === "" ? "shadow" : "shadow|fog",
			{ vertex: meshShadowInstancedVertex, fragment: meshFragment },
			fogDefine,
			fogDefine,
		);
	}

	/**
	 * The vertex state pairing the SHARED shadow quad's geometry with this
	 * mesh's own instance records.
	 *
	 * Kept in its own slot with its own staleness fields rather than reusing
	 * the main pass's: that one keys on `builtGeometry` and `builtShader`, and
	 * the shadow pass differs in both, so sharing a slot would make the two
	 * passes rebuild each other's vertex array on every single draw.
	 *
	 * The instance buffer itself IS shared — the main pass already uploaded
	 * it this frame, so this adds no upload.
	 * @param {InstancedMesh} mesh - the mesh casting the shadows
	 * @param {object} quadGeometry - the shared shadow quad's retained geometry
	 * @returns {object} the per-mesh instanced state, with `shadowVertexState` built
	 * @ignore
	 * @internal
	 */
	instancedShadowStateFor(mesh, quadGeometry) {
		// Deliberately NOT `instancedStateFor`. That one keys its staleness on
		// the CURRENTLY BOUND shader, and by here we are bound to the standalone
		// shadow program — so it would judge the MAIN vertex state stale, tear
		// it down and rebuild it against a program that has none of the mesh's
		// attributes (warning about each), and the next frame's main draw would
		// rebuild it straight back: two VAO teardowns per instanced mesh per
		// frame, forever.
		//
		// The main pass has already run — the shadow queue drains after every
		// opaque mesh — so the state and its uploaded instance buffer exist.
		// The fallback covers a caller that somehow arrives first.
		const state =
			this.instanced.get(mesh) ?? this.instancedStateFor(mesh).state;
		const stale =
			state.shadowVertexState === undefined ||
			state.shadowBuiltVersion !== mesh._instanceVersion ||
			state.shadowBuiltGeometry !== quadGeometry.vertexBuffer ||
			state.shadowBuiltShader !== this.currentShader;
		if (stale === true) {
			const gl = this.gl;
			const descriptor = {
				buffers: [
					{
						buffer: quadGeometry.vertexBuffer,
						stride: this.stride,
						// TRIMMED to position / region / colour at the original
						// stride, so the offsets still land. The lit tier carries
						// `aNormal`, which the standalone shadow program does not
						// declare — leaving it in warns on every build. A flat
						// blob has no use for a normal.
						attributes: this.attributes.slice(0, 3),
					},
					{
						// only the three rows: the shadow reads no colour and no
						// custom data, so declaring them would make the vertex
						// state warn about attributes its program does not have
						buffer: state.instances.buffer,
						stride: mesh.instanceLayout.stride,
						stepMode: "instance",
						attributes: this._instanceAttributeRecords(
							mesh.instanceLayout,
						).slice(0, 3),
					},
				],
				indexBuffer: {
					bind: () => {
						gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadGeometry.glIndexBuffer);
					},
				},
				resolveLocation: (name) => {
					return this.currentShader.getAttribLocation(name);
				},
			};
			if (state.shadowVertexState === undefined) {
				state.shadowVertexState = new WebGLVertexState(gl, descriptor);
			} else {
				state.shadowVertexState.build(descriptor);
			}
			state.shadowBuiltVersion = mesh._instanceVersion;
			state.shadowBuiltGeometry = quadGeometry.vertexBuffer;
			state.shadowBuiltShader = this.currentShader;
		}
		return state;
	}

	/**
	 * Draw one flat blob per instance, in a single call, from the same
	 * instance buffer the mesh itself drew from (#1515).
	 * @param {InstancedMesh} mesh - the mesh casting the shadows
	 * @param {Matrix3d} shadowMatrix - the group matrix, flattened onto the ground
	 * @param {number} tint - tint colour in UINT32 (argb) format
	 * @param {object} quad - the shared shadow quad mesh
	 * @param {Float32Array} [params] - the values the blobs are built from
	 * (see `InstancedMesh#_drawInstancedGroundShadow`)
	 * @ignore
	 * @internal
	 */
	drawInstancedShadow(
		mesh,
		shadowMatrix,
		tint,
		quad,
		params = mesh._shadowParams,
	) {
		const gl = this.gl;
		const count = mesh.visibleInstanceCount;
		if (count === 0) {
			return;
		}
		this.flush();
		this.useShader(this.instancedShadowShader());
		this.updatePassState();
		this.applyMeshMaterial(quad);
		this.setPlacementUniforms(shadowMatrix, tint, quad);
		// what the set shares, from which each blob is built, one vec4 each
		if (params !== undefined) {
			const shader = this.currentShader;
			for (let i = 0; i < 4; i++) {
				const row = SHADOW_ROWS[i];
				for (let k = 0; k < 4; k++) {
					row[k] = params[i * 4 + k];
				}
				shader.setUniform(SHADOW_UNIFORMS[i], row);
			}
		}

		const quadGeometry = this.retainedGeometryFor(quad);
		const state = this.instancedShadowStateFor(mesh, quadGeometry);
		this.beginBlendedDraw();
		state.shadowVertexState.bind();
		gl.drawElementsInstanced(
			this.mode,
			quadGeometry.indexCount,
			quadGeometry.indexType,
			0,
			count,
		);
		this.endBlendedDraw();

		this.useShader(this.meshShader());
		this.vertexState.bind();
		gl.bindBuffer(gl.ARRAY_BUFFER, this.uploadBuffer);
	}

	/**
	 * Release the instance buffer and vertex state held for one mesh, if any.
	 * @param {object} mesh - the mesh whose instance state should be freed
	 * @ignore
	 * @internal
	 */
	releaseInstanced(mesh) {
		const state = this.instanced?.get(mesh);
		if (state !== undefined) {
			state.shadowVertexState?.destroy();
			state.vertexState?.destroy();
			state.instances.destroy();
			this.instanced.delete(mesh);
		}
	}

	/**
	 * Release every instance buffer this batcher holds.
	 * @ignore
	 * @internal
	 */
	releaseAllInstanced() {
		this.instanced?.forEach((state) => {
			state.shadowVertexState?.destroy();
			state.vertexState?.destroy();
			state.instances.destroy();
		});
		this.instanced?.clear();
		// the automatic instancing state goes with it: held draws, the group
		// vertex states and their record buffer
		this.meshRun?.clear();
		this.groupStates?.forEach((state) => {
			state.vertexState?.destroy();
		});
		this.groupStates?.clear();
		this.groupBuffer?.destroy();
		this.groupBuffer = null;
	}

	/**
	 * Release the retained geometry held for one mesh, if any.
	 * @param {object} mesh - the mesh whose geometry should be freed
	 * @ignore
	 * @internal
	 */
	releaseRetained(mesh) {
		// a draw still held may be this mesh's: the run is drawn while its
		// geometry is alive, as the draw would have been without the run
		if (this.meshRun?.length > 0) {
			this.flush();
		}
		this.releaseInstanced(mesh);
		releaseRetainedGeometry(this, mesh);
	}

	/**
	 * Release every retained geometry this batcher holds.
	 * @ignore
	 * @internal
	 */
	releaseAllRetained() {
		this.releaseAllInstanced();
		releaseAllRetainedGeometry(this);
	}

	/**
	 * In addition to the attribute-layout check, warn once when a shader
	 * hosted on this batcher declares none of the placement uniforms.
	 *
	 * Mesh geometry is now uploaded in model space, so a shader that only
	 * declares `uProjectionMatrix` — which is what every mesh shader needed
	 * before, and what {@link ShaderEffect} still generates — will draw the
	 * mesh at its untransformed origin with no camera applied. That renders
	 * as "the model vanished" rather than as an error, so say so explicitly.
	 * @param {GLShader} shader - the shader about to be hosted
	 * @ignore
	 * @internal
	 */
	validateShaderLocations(shader) {
		const firstTime =
			this.validatedShaders === undefined || !this.validatedShaders.has(shader);
		super.validateShaderLocations(shader);
		if (firstTime === true && shader !== this.defaultShader) {
			const uniforms = shader.uniforms;
			if (
				uniforms.uModelMatrix === undefined &&
				uniforms.uViewMatrix === undefined
			) {
				console.warn(
					"melonJS: this mesh shader declares neither `uModelMatrix` nor `uViewMatrix` — " +
						"mesh geometry is supplied in model space, so the mesh will be drawn " +
						"unplaced and without the camera. Multiply the vertex position by " +
						"`uProjectionMatrix * uViewMatrix * uModelMatrix`, and tint with `uTint`.",
				);
			}
		}
	}

	setPlacementUniforms(modelMatrix, tint, mesh) {
		const shader = this.currentShader;
		const uniforms = shader.uniforms;

		if (uniforms.uViewMatrix !== undefined) {
			shader.setUniform("uViewMatrix", this.viewMatrix);
		}
		if (uniforms.uEyePosition !== undefined) {
			// The camera's world position, which the specular half-vector needs
			// and nothing else in this shader does.
			//
			// `vWorldPos` is pre-view (`uModelMatrix * position`), so the eye
			// this shader wants is by definition the point the view maps to the
			// view-space origin — the translation column of its INVERSE. It was
			// derived as -Rᵀ·t instead, which is that column only when the
			// upper 3×3 is orthonormal. This matrix is not the camera's view
			// alone: `Container.draw` folds every ancestor into it, so one
			// scaled container put the eye somewhere else entirely and the
			// specular highlight with it. A uniform scale is the worst case,
			// not the benign one — the extraction yields s·e where the truth is
			// e/s, an error of s².
			//
			// Inverted into a SCRATCH matrix: `viewMatrix` is a live reference
			// to `renderer.currentTransform`, and `invert()` mutates its
			// receiver.
			const v = _INVERSE_VIEW.copy(this.viewMatrix).invert().val;
			const ex = v[12];
			const ey = v[13];
			const ez = v[14];
			// the camera moves once a frame at most, while this runs once per
			// lit mesh — compare before paying for the GL call
			if (
				ex !== this.currentEyeX ||
				ey !== this.currentEyeY ||
				ez !== this.currentEyeZ
			) {
				_EYE_POSITION[0] = ex;
				_EYE_POSITION[1] = ey;
				_EYE_POSITION[2] = ez;
				shader.setUniform("uEyePosition", _EYE_POSITION);
				this.currentEyeX = ex;
				this.currentEyeY = ey;
				this.currentEyeZ = ez;
			}
		}
		if (uniforms.uModelMatrix !== undefined) {
			shader.setUniform("uModelMatrix", modelMatrix);
		}
		if (tint !== this.currentTintValue && uniforms.uTint !== undefined) {
			writePackedColor(_TINT_RGBA, 0, tint);
			shader.setUniform("uTint", _TINT_RGBA);
			this.currentTintValue = tint;
		}
		// `!= null`, not `!== undefined`: `extractUniforms` scans the raw shader
		// text without running the preprocessor, so the names inside the
		// `#ifdef FOG` block are registered even in the program compiled
		// WITHOUT fog — with a null GL location. Testing for undefined let the
		// whole block run, and issue two writes to a null location, on every
		// unfogged mesh draw.
		if (uniforms.uFogParams != null) {
			// `mesh.fog === false` exempts this object; anything else follows
			// the camera.
			const fog = mesh?.fog === false ? null : this.renderer._fog3d;
			const mode = fog !== null && fog !== undefined ? fog.mode : 0;
			const near = mode !== 0 ? fog.near : 0;
			const invRange = mode !== 0 ? fog.invRange : 0;
			const density = mode !== 0 ? fog.density : 0;
			const r = mode !== 0 ? fog.color[0] : 0;
			const g = mode !== 0 ? fog.color[1] : 0;
			const b = mode !== 0 ? fog.color[2] : 0;
			if (
				mode !== this.currentFogMode ||
				near !== this.currentFogNear ||
				invRange !== this.currentFogInvRange ||
				density !== this.currentFogDensity
			) {
				_FOG_PARAMS[0] = mode;
				_FOG_PARAMS[1] = near;
				_FOG_PARAMS[2] = invRange;
				_FOG_PARAMS[3] = density;
				shader.setUniform("uFogParams", _FOG_PARAMS);
				this.currentFogMode = mode;
				this.currentFogNear = near;
				this.currentFogInvRange = invRange;
				this.currentFogDensity = density;
			}
			if (uniforms.uFogHeight != null) {
				// xyz = the falloff folded into the world-up axis in VIEW
				// space, w = the pre-baked altitude term. Both come from the
				// camera already resolved, so the height integral needs no
				// world position — which the vertex stage does not have once
				// an ancestor container is folded into the view matrix.
				const ax = mode !== 0 ? fog.heightAxis[0] : 0;
				const ay = mode !== 0 ? fog.heightAxis[1] : 0;
				const az = mode !== 0 ? fog.heightAxis[2] : 0;
				const base = mode !== 0 ? fog.heightBase : 1;
				if (
					ax !== this.currentFogAxisX ||
					ay !== this.currentFogAxisY ||
					az !== this.currentFogAxisZ ||
					base !== this.currentFogBase
				) {
					_FOG_HEIGHT[0] = ax;
					_FOG_HEIGHT[1] = ay;
					_FOG_HEIGHT[2] = az;
					_FOG_HEIGHT[3] = base;
					shader.setUniform("uFogHeight", _FOG_HEIGHT);
					this.currentFogAxisX = ax;
					this.currentFogAxisY = ay;
					this.currentFogAxisZ = az;
					this.currentFogBase = base;
				}
			}
			if (
				uniforms.uFogColor != null &&
				(r !== this.currentFogR ||
					g !== this.currentFogG ||
					b !== this.currentFogB)
			) {
				_FOG_COLOR[0] = r;
				_FOG_COLOR[1] = g;
				_FOG_COLOR[2] = b;
				shader.setUniform("uFogColor", _FOG_COLOR);
				this.currentFogR = r;
				this.currentFogG = g;
				this.currentFogB = b;
			}
		}
	}

	/**
	 * Bind one of a mesh's other maps (its opacity, normal or
	 * metallic-roughness map, or the camera's sky) on a unit of its own, then
	 * put the diffuse texture's binding back for the draw. With no map, the
	 * diffuse unit stands in, and nothing is bound or moved.
	 * @param {TextureAtlas|undefined} map - the map, if any
	 * @param {number} diffuseUnit - the unit the mesh's own texture is on
	 * @param {string} repeat - the wrap it is sampled with
	 * @param {boolean} [mipmaps=true] - sample it through its mips
	 * @returns {number} the unit for the map's sampler uniform
	 * @ignore
	 * @internal
	 */
	bindMapUnit(map, diffuseUnit, repeat, mipmaps = true) {
		if (map === undefined) {
			return diffuseUnit;
		}
		const mapUnit = this.uploadTexture(
			map,
			undefined,
			undefined,
			false,
			true,
			repeat,
		);
		if (mipmaps) {
			this.ensureTrilinear(map, mapUnit, repeat);
		}
		// uploading moved the active sampler: restore the diffuse binding
		// before the draw reads it (skipped with no map, so an ordinary mesh
		// pays no extra sampler traffic)
		this.bindSamplerUnit(diffuseUnit);
		return mapUnit;
	}

	/**
	 * Mesh textures sample their mip chain, with trilinear minification and
	 * anisotropic filtering, so a distant textured surface does not shimmer:
	 * `createTexture2D` generates the chain for every plain image upload.
	 *
	 * The sampling is set on the UNIT, by binding a mip sampler object over
	 * the one {@link MaterialBatcher#uploadTexture} binds: a bound sampler
	 * overrides the texture's own parameters, and the upload's samples a mip
	 * chain only under the global `"linear-mipmap"` filter, which is about 2D
	 * sprites. Setting the texture's own parameters, as this once did, was
	 * overridden by that sampler and never reached a draw.
	 *
	 * Only over a chain that exists: a `TextureResource` (rendered into) or a
	 * compressed texture that carries a single level would sample black
	 * through a mip sampler, so the level count is read once per GL texture.
	 * A texture set to `"nearest"` opts out (crisp pixel-art models keep hard
	 * minification).
	 * @param {TextureAtlas} texture - the texture bound on `unit`
	 * @param {number} unit - the texture unit it landed on
	 * @param {string} [wrap] - the wrap it was uploaded with (as
	 * `uploadTexture` took it), which the mip sampler keeps
	 * @ignore
	 * @internal
	 */
	ensureTrilinear(texture, unit, wrap) {
		const gl = this.gl;
		const glFilter =
			typeof texture.filter !== "undefined"
				? texture.filter
				: this.renderer._glTextureFilter();
		// the filter can be a GL enum (this backend's Mesh) or the string
		// form (an atlas first configured under a non-GL renderer)
		if (glFilter !== gl.LINEAR && glFilter !== "linear") {
			return;
		}
		const glTexture = this.boundTextures[unit];
		if (typeof glTexture === "undefined") {
			return;
		}
		let hasChain = this.trilinearTextures.get(glTexture);
		if (hasChain === undefined) {
			const source =
				typeof texture.getTexture === "function" ? texture.getTexture() : null;
			if (source !== null && typeof source.upload === "function") {
				// TextureResource-backed: it owns its upload and carries no chain
				hasChain = false;
			} else {
				let levels = textureLevels(glTexture);
				if (levels === undefined) {
					// not one the upload made: GL has to be asked, which waits
					// for all it has queued. Uploads/bind tracking can skip
					// real GL calls — force the binding so the query reads the
					// right texture
					gl.activeTexture(gl.TEXTURE0 + unit);
					gl.bindTexture(gl.TEXTURE_2D, glTexture);
					// 0 for a mutable texture (a compressed one uploaded level
					// by level), left on the upload's own sampler
					levels = gl.getTexParameter(
						gl.TEXTURE_2D,
						gl.TEXTURE_IMMUTABLE_LEVELS,
					);
				}
				hasChain = levels > 1;
			}
			this.trilinearTextures.set(glTexture, hasChain);
		}
		if (!hasChain) {
			return;
		}
		// the cache's mip sampler, anisotropic already (and shared with the
		// sprites drawn under "linear-mipmap")
		const samplers = this.renderer.samplerCache;
		samplers.bind(
			unit,
			samplers.get(
				gl.LINEAR,
				typeof wrap === "string" ? wrap : (texture.repeat ?? "no-repeat"),
				true,
			),
		);
	}

	/**
	 * Bind a mesh's material state: its texture (honouring the mesh's own
	 * `textureRepeat` wrap override) and the guarded `uAlphaCutoff` /
	 * `uEmissive` uniforms.
	 *
	 * Shared by the accumulated and retained draw paths so material changes
	 * take effect immediately either way, without touching geometry.
	 * @param {object} mesh - the mesh whose material should be applied
	 * @param {TextureAtlas} [texture] - bind this texture instead of the mesh's
	 * own — how a multi-material model's per-material `map_Kd` reaches the
	 * sampler, one draw range at a time (#1573)
	 * @param {TextureAtlas} [normalMap] - bind this normal map instead of the
	 * mesh's own, the same way and for the same reason: `map_bump` is declared
	 * per material, so a multi-material model has no single mesh-level map to
	 * fall back on (#1574). Everything else here is a property of the mesh,
	 * not of the material group.
	 * @returns {number} the texture unit the material landed on
	 * @ignore
	 * @internal
	 */
	applyMeshMaterial(mesh, texture = mesh.texture, normalMap = mesh.normalMap) {
		// upload and activate the texture. The mesh's own `textureRepeat`
		// (when set) is threaded through as a per-use wrap override — sampler
		// state per mesh, never a mutation of the shared per-image atlas
		// (#1503). The unit cache keys by `(source, repeat)`, so meshes with
		// different wraps over one image coexist on distinct GL textures.
		// Without one, a mesh with a UV transform repeats (see
		// `meshSamplerRepeat`), and every map of the mesh samples alike.
		const repeat = meshSamplerRepeat(mesh);
		const unit = this.uploadTexture(
			texture,
			undefined,
			undefined,
			false,
			true,
			repeat,
		);
		this.bindSamplerUnit(unit);

		this.ensureTrilinear(texture, unit, repeat);

		// Per-texel opacity map (MTL `map_d`), on its own texture unit. Bound
		// before the cutout uniform below because it feeds it: the map scales
		// alpha, the cutout thresholds the result.
		if (this.currentShader.uniforms.uHasAlphaMap !== undefined) {
			const alphaMap = mesh.alphaMap;
			// with no map the sampler points at the diffuse unit as filler and
			// the weight is 0, so nothing samples an unbound texture unit
			const alphaUnit = this.bindMapUnit(alphaMap, unit, repeat, false);
			// change-guarded like every other per-mesh uniform here: an
			// unguarded pair costs two GL uniform calls on EVERY mesh draw,
			// and the overwhelmingly common case is "no alpha map, again"
			const hasAlphaMap = alphaMap !== undefined ? 1 : 0;
			if (
				alphaUnit !== this.currentAlphaMapUnit ||
				hasAlphaMap !== this.currentHasAlphaMap
			) {
				this.currentShader.setUniform("uAlphaMap", alphaUnit);
				this.currentShader.setUniform("uHasAlphaMap", hasAlphaMap);
				this.currentAlphaMapUnit = alphaUnit;
				this.currentHasAlphaMap = hasAlphaMap;
			}
		}

		// Tangent-space normal map (MTL `map_bump`), on its own unit. Same
		// filler-and-weight shape as the alpha map above, for the same reason:
		// a sampler that points nowhere is undefined behaviour, so with no map
		// it points at the diffuse unit and the flag switches it off.
		if (this.currentShader.uniforms.uHasNormalMap !== undefined) {
			// through its mips, as the diffuse texture: sampled at level 0
			// from afar, a bumpy surface sparkles
			const normalUnit = this.bindMapUnit(normalMap, unit, repeat);
			const hasNormalMap = normalMap !== undefined ? 1 : 0;
			if (
				normalUnit !== this.currentNormalMapUnit ||
				hasNormalMap !== this.currentHasNormalMap
			) {
				this.currentShader.setUniform("uNormalMap", normalUnit);
				this.currentShader.setUniform("uHasNormalMap", hasNormalMap);
				this.currentNormalMapUnit = normalUnit;
				this.currentHasNormalMap = hasNormalMap;
			}
			// OpenGL-style (-1) unless the mesh reads its map DirectX-style.
			// Pushed with or without a map: GLSL leaves an unset uniform at 0,
			// which would flatten the green of the next map bound
			const normalMapY = meshNormalMapY(mesh);
			if (normalMapY !== this.currentNormalMapY) {
				this.currentShader.setUniform("uNormalMapY", normalMapY);
				this.currentNormalMapY = normalMapY;
			}
		}

		// The metallic-roughness map (glTF `metallicRoughnessTexture`), on its
		// own unit, as the normal map: with none the sampler points at the
		// diffuse unit as filler and the flag weighs it out.
		if (this.currentShader.uniforms.uHasMetalRoughMap !== undefined) {
			const metalRoughMap = mesh.metallicRoughnessMap;
			const metalRoughUnit = this.bindMapUnit(metalRoughMap, unit, repeat);
			const hasMetalRough = metalRoughMap !== undefined ? 1 : 0;
			if (
				metalRoughUnit !== this.currentMetalRoughUnit ||
				hasMetalRough !== this.currentHasMetalRough
			) {
				this.currentShader.setUniform("uMetalRoughMap", metalRoughUnit);
				this.currentShader.setUniform("uHasMetalRoughMap", hasMetalRough);
				this.currentMetalRoughUnit = metalRoughUnit;
				this.currentHasMetalRough = hasMetalRough;
			}
		}

		// The camera's sky (Camera3d#setSky) and what the surface makes of it
		// (Mesh#metallic / #roughness). With no sky the sampler points at the
		// diffuse unit as filler and the intensity is 0, so nothing reads it.
		if (this.currentShader.uniforms.uSky !== undefined) {
			const sky = this.renderer._sky3d;
			// mipmapped (roughness reads a smaller level), wrapping round
			// across, where the longitude meets itself, but not over the top:
			// the zenith would blur into the ground at the bottom
			const skyUnit = this.bindMapUnit(sky?.texture, unit, "repeat-x");
			if (skyUnit !== this.currentSkyUnit) {
				this.currentShader.setUniform("uSkyMap", skyUnit);
				this.currentSkyUnit = skyUnit;
			}
			// compared as the 32-bit floats the guards keep: 0.8 or π held
			// as a double never equals its float, and was sent every draw
			const state = this.currentSky;
			const intensity = Math.fround(sky ? sky.intensity : 0);
			const rotation = Math.fround(sky ? sky.rotation : 0);
			const maxLod = sky ? sky.maxLod : 0;
			const backdrop = sky && mesh._skyBackdrop === true ? 1 : 0;
			if (
				state[0] !== intensity ||
				state[1] !== rotation ||
				state[2] !== maxLod ||
				state[3] !== backdrop
			) {
				state[0] = intensity;
				state[1] = rotation;
				state[2] = maxLod;
				state[3] = backdrop;
				this.currentShader.setUniform("uSky", state);
			}
			const surface = this.currentMetalRough;
			const metallic = Math.fround(meshMetallic(mesh));
			const roughness = Math.fround(meshRoughness(mesh));
			if (surface[0] !== metallic || surface[1] !== roughness) {
				surface[0] = metallic;
				surface[1] = roughness;
				this.currentShader.setUniform("uMetalRough", surface);
			}
		}

		// Specular (MTL Ks + Ns). Guarded by the exponent, not the colour:
		// `Ns` of 0 is the format's "no highlight" however bright `Ks` is.
		if (this.currentShader.uniforms.uShininess !== undefined) {
			const shininess = mesh.shininess || 0;
			if (shininess !== this.currentShininess) {
				this.currentShader.setUniform("uShininess", shininess);
				this.currentShininess = shininess;
			}
			if (shininess > 0) {
				const ks = mesh.specular ?? _ZERO_EMISSIVE;
				if (
					ks[0] !== this.currentSpecularR ||
					ks[1] !== this.currentSpecularG ||
					ks[2] !== this.currentSpecularB
				) {
					this.currentShader.setUniform("uSpecular", ks);
					this.currentSpecularR = ks[0];
					this.currentSpecularG = ks[1];
					this.currentSpecularB = ks[2];
				}
			}
		}

		// cel shading: the lit shader cuts its diffuse ramp into this many
		// bands (< 2 = smooth), so a shader without the uniform is unaffected
		if (this.currentShader.uniforms.uToonBands !== undefined) {
			const bands = mesh.toonBands || 0;
			if (bands !== this.currentToonBands) {
				this.currentShader.setUniform("uToonBands", bands);
				this.currentToonBands = bands;
			}
		}

		// rim light, the colour premultiplied by its strength (0 = none);
		// a shader without the uniform is unaffected
		if (this.currentShader.uniforms.uRim !== undefined) {
			const rim =
				typeof mesh._rimInto === "function"
					? mesh._rimInto(_RIM)
					: _RIM.fill(0);
			if (
				rim[0] !== this.currentRimR ||
				rim[1] !== this.currentRimG ||
				rim[2] !== this.currentRimB
			) {
				this.currentShader.setUniform("uRim", rim);
				this.currentRimR = rim[0];
				this.currentRimG = rim[1];
				this.currentRimB = rim[2];
			}
		}

		// alpha cutout (glTF alphaMode MASK): discard fragments whose final alpha
		// is below the mesh's threshold (0 = disabled). The built-in mesh shaders
		// declare `uAlphaCutoff`; a custom shader without it is left untouched.
		// Each mesh is flushed on its own (see WebGLRenderer.drawMesh), so setting
		// the uniform before the vertices are pushed is enough — no extra flush.
		const cutoff = mesh.alphaCutoff || 0;
		if (
			cutoff !== this.currentAlphaCutoff &&
			this.currentShader.uniforms.uAlphaCutoff !== undefined
		) {
			this.currentShader.setUniform("uAlphaCutoff", cutoff);
			this.currentAlphaCutoff = cutoff;
		}

		// emissive (glTF emissiveFactor / MTL Ke): a self-illumination color
		// added to the final fragment, unaffected by lighting. Same per-mesh,
		// flush-free, guarded-by-uniform-presence pattern as the cutoff above.
		// `undefined` (no emission) → the shared zero vector, a no-op add.
		const em = mesh.emissive;
		const er = em ? em[0] : 0;
		const eg = em ? em[1] : 0;
		const eb = em ? em[2] : 0;
		if (
			(er !== this.currentEmissiveR ||
				eg !== this.currentEmissiveG ||
				eb !== this.currentEmissiveB) &&
			this.currentShader.uniforms.uEmissive !== undefined
		) {
			this.currentShader.setUniform("uEmissive", em ?? _ZERO_EMISSIVE);
			this.currentEmissiveR = er;
			this.currentEmissiveG = eg;
			this.currentEmissiveB = eb;
		}

		// the UV transform (uvScale / uvOffset / uvRotation / uvPivot), as the
		// difference from the identity: all zeros for a mesh that sets none,
		// which is also what a program that was never given it reads. Same
		// change guard as above — the common case is "identity, again".
		if (this.currentShader.uniforms.uUVTransform !== undefined) {
			const uv = meshUVTransformInto(mesh, _UV_TRANSFORM);
			const last = this.currentUVTransform;
			if (
				uv[0] !== last[0] ||
				uv[1] !== last[1] ||
				uv[2] !== last[2] ||
				uv[3] !== last[3] ||
				uv[4] !== last[4] ||
				uv[5] !== last[5]
			) {
				_UV_MATRIX[0] = uv[0];
				_UV_MATRIX[1] = uv[1];
				_UV_MATRIX[2] = uv[2];
				_UV_MATRIX[3] = uv[3];
				_UV_OFFSET[0] = uv[4];
				_UV_OFFSET[1] = uv[5];
				this.currentShader.setUniform("uUVTransform", _UV_MATRIX);
				this.currentShader.setUniform("uUVOffset", _UV_OFFSET);
				last.set(uv);
			}
		}
		// the texture projection (`uvMapping`), read by the lit programs only:
		// a projected mesh draws through them, lit or not
		if (this.currentShader.uniforms.uUVMapping !== undefined) {
			const map = meshUVMappingInto(mesh, _UV_MAPPING);
			const last = this.currentUVMapping;
			if (
				map[0] !== last[0] ||
				map[1] !== last[1] ||
				map[2] !== last[2] ||
				map[3] !== last[3]
			) {
				this.currentShader.setUniform("uUVMapping", map);
				last.set(map);
			}
		}
		return unit;
	}

	/**
	 * Point `uSampler` at a texture unit, if it moved and if the current
	 * shader has a sampler at all — a custom mesh shader that never samples
	 * (vertex colours only) declares none, and `setUniform` throws on an
	 * unknown name.
	 * @param {number} unit - the texture unit to sample from
	 * @ignore
	 * @internal
	 */
	bindSamplerUnit(unit) {
		if (
			unit !== this.currentSamplerUnit &&
			this.currentShader.uniforms?.uSampler !== undefined
		) {
			this.currentShader.setUniform("uSampler", unit);
			this.currentSamplerUnit = unit;
		}
	}

	addMesh(mesh, tint) {
		// held draws came first, and draw with uniforms of their own: they
		// land before this mesh sets its own (#1890)
		if (this.meshRun.length > 0) {
			this.flush();
		}
		this.updatePassState();

		const slices = mesh.textureGroups;
		if (slices === undefined) {
			this.applyMeshMaterial(mesh);
			// Placement uniforms. The view transform and the tint used to be
			// baked into every vertex on the CPU; they are uniforms now, so the
			// vertex data depends only on the geometry itself. This path (2D
			// camera / pre-projected vertices) supplies an identity model
			// matrix — the vertices already sit where they belong. A 2D camera
			// clears fog, so this resolves to the plain program.
			this.setPlacementUniforms(_IDENTITY_MATRIX, tint, mesh);
			this.accumulateRange(mesh, 0, mesh.indices.length);
			return;
		}
		// Multi-material with per-material textures (#1573): one accumulation
		// pass per range. `applyMeshMaterial` flushes on a texture change, so
		// the previous range's vertices land under the texture they were
		// accumulated for — and the uniforms are re-armed after that flush,
		// never before it.
		for (let i = 0; i < slices.length; i++) {
			this.applyMeshMaterial(mesh, slices[i].texture, slices[i].normalMap);
			this.setPlacementUniforms(_IDENTITY_MATRIX, tint, mesh);
			this.accumulateRange(mesh, slices[i].start, slices[i].count);
		}
	}

	/**
	 * Accumulate one index range of a mesh into the batch, chunking triangles
	 * across flushes as the vertex / index buffers fill.
	 * @param {object} mesh - a Mesh with vertices, uvs, indices, texture
	 * @param {number} from - first index to accumulate
	 * @param {number} length - how many indices to accumulate
	 * @ignore
	 * @internal
	 */
	accumulateRange(mesh, from, length) {
		const vertices = mesh.vertices;
		const uvs = mesh.uvs;
		const indices = mesh.indices;
		const vertexColors = mesh.vertexColors;
		const until = from + length;

		const maxVerts = this.vertexData.maxVertex;
		const maxIndices = this.indexBuffer.data.length;

		// size the versioned-remap scratch for this mesh's vertex range (one-time
		// growth; reused across frames thereafter)
		ensureRemapCapacity(mesh.vertexCount);

		// process triangles in chunks that fit the buffer
		let triIdx = from;
		while (triIdx < until) {
			// figure out how many triangles fit in the current batch
			const vertexData = this.vertexData;
			const availVerts = maxVerts - vertexData.vertexCount;
			const availIndices = maxIndices - this.indexBuffer.length;
			// each triangle needs at most 3 new vertices and 3 indices
			const maxTris = Math.min(
				Math.floor(availVerts / 3),
				Math.floor(availIndices / 3),
			);

			if (maxTris === 0) {
				this.flush();
				continue;
			}

			const endIdx = Math.min(triIdx + maxTris * 3, until);

			// build a local vertex remap for this chunk (shared reused
			// scratch — see gpu/meshchunk.ts). Capture the base offset
			// before pushing any vertices.
			const baseOffset = vertexData.vertexCount;
			const chunkIndices = beginChunk();
			let localCount = 0;

			for (let j = triIdx; j < endIdx; j++) {
				const origIdx = indices[j];
				let localIdx = remapIndex(origIdx);
				if (localIdx === -1) {
					localIdx = localCount++;
					assignIndex(origIdx, localIdx);

					const i3 = origIdx * 3;
					const i2 = origIdx * 2;
					const x = vertices[i3];
					const y = vertices[i3 + 1];
					const z = vertices[i3 + 2];

					// per-vertex color when the mesh provides one
					// (multi-material baked colors). The runtime tint is a
					// uniform now, so it is NOT folded in here — the shader
					// multiplies it, which keeps vertex data tint-independent.
					const vertColor = vertexColors ? vertexColors[origIdx] : 0xffffffff;
					// delegate the actual write so subclasses can add per-vertex
					// data (e.g. LitMeshBatcher appends the world-space normal).
					this._pushVertex(
						vertexData,
						x,
						y,
						z,
						uvs[i2],
						uvs[i2 + 1],
						vertColor,
						mesh,
						i3,
					);
				}
				// absolute index = baseOffset + localIdx
				chunkIndices.push(baseOffset + localIdx);
			}

			// add raw indices (already absolute, bypass rebasing) — addRaw
			// copies the values, so reusing the shared chunk list is safe
			this.indexBuffer.addRaw(chunkIndices);
			triIdx = endIdx;
		}
	}
}
