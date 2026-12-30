import { warnOnce } from "../../lang/console.ts";
import {
	ONCONTEXT_LOST,
	ONCONTEXT_RESTORED,
	off,
	on,
} from "../../system/event.ts";
import Texture2d from "../texture/texture2d.ts";
import GLShader from "../webgl/glshader.js";
import { buildGLSLProgram } from "./glsl_realization.js";
import { LOCAL_MODE, ME_LAYOUT } from "./local_space.js";
import WGSLEffectRealization from "./wgsl_realization.js";

/**
 * additional import for TypeScript
 * @import CanvasRenderer from "../canvas/canvas_renderer.js";
 * @import WebGLRenderer from "../webgl/webgl_renderer.js";
 * @import WebGPURenderer from "../webgpu/webgpu_renderer.js";
 * @import Renderer from "../renderer.js";
 */

/**
 * `ME_frame` when there is no frame to keep to: far past any UV
 * @ignore
 */
const UNBOUNDED_FRAME = [-1e6, -1e6, 1e6, 1e6];

/**
 * whether `values` already sit in the float mirror at `at`, as the mirror
 * holds them (32-bit floats)
 * @ignore
 * @internal
 */
function sameFloats(mirror, at, values) {
	for (let i = 0; i < values.length; i++) {
		if (mirror[at + i] !== Math.fround(values[i])) {
			return false;
		}
	}
	return true;
}

/**
 * monotonic id, so a mesh batcher can key its spliced program on the effect
 * that produced it without holding a reference in the cache key (#1658)
 * @ignore
 * @internal
 */
let _nextEffectId = 0;

/**
 * A simplified shader class for applying custom fragment effects to renderables.
 * Only requires a fragment `apply()` function — the vertex shader, uniforms, and
 * texture sampling boilerplate are handled automatically.
 *
 * ## Dual-language bodies
 *
 * An effect body is written in the active renderer's shading language:
 * GLSL on the WebGL renderer, WGSL on the WebGPU renderer. Pass a plain
 * string for a GLSL-only effect (the historical form), or one body per
 * language for an effect that runs on both backends:
 *
 * ```js
 * new ShaderEffect(renderer, { glsl: glslBody, wgsl: wgslBody });
 * ```
 *
 * The renderer compiles the body matching its
 * {@link Renderer#shaderLanguage}. When no matching body exists — a
 * GLSL-only effect on the WebGPU renderer, any effect on the Canvas
 * renderer — the effect warns once and stays **disabled**
 * (`enabled === false`, every method a safe no-op): the scene renders
 * without the effect, it never breaks.
 *
 * ## The WGSL convention
 *
 * A WGSL body mirrors the GLSL one — declarations plus an apply function,
 * compiled verbatim inside engine boilerplate:
 *
 * - `fn apply(color : vec4f, uv : vec2f) -> vec4f` — required; receives
 *   the sampled, tinted pixel and its UV, returns the modified color.
 * - Uniforms are the members of ONE struct bound as
 *   `@group(3) @binding(0) var<uniform> fx : MyUniforms;` — member names
 *   are the {@link ShaderEffect#setUniform} names, so a dual-language
 *   effect uses the same uniform names in both bodies and one
 *   `setUniform` call serves both. Supported member types: `f32`, `i32`,
 *   `u32`, `vec2f`, `vec3f`, `vec4f`, `mat3x3f`, `mat4x4f`,
 *   `array<vec4f, N>`.
 * - Extra {@link ShaderEffect#setTexture} samplers are texture/sampler
 *   pairs at explicit consecutive group-3 bindings (from 1):
 *   `@group(3) @binding(1) var uNoise : texture_2d<f32>;`
 *   `@group(3) @binding(2) var uNoiseSampler : sampler;`
 * - The source texture is available as `uTexture` with `uSampler`
 *   (`textureSample(uTexture, uSampler, uv)` — the WGSL spelling of
 *   GLSL's `texture2D(uSampler, uv)`), and the interpolated tint as
 *   `vColor`, under the same names as the GLSL side.
 * - The shader builtins keep their names: `screen_uv`, `noise_uv`, and
 *   `screen_texture` — sampled through `screen_sampler` (clamped) or
 *   `screen_sampler_repeat` (wrapping), replacing the GLSL
 *   `: screen_texture(repeat)` annotation.
 * - Porting note: a texture sampled after a non-uniform `return` or
 *   inside a varying branch must use
 *   `textureSampleLevel(uTexture, uSampler, uv, 0.0)` (a WGSL
 *   uniform-control-flow rule; identical output for sprite textures).
 *
 * ## Directional UV arithmetic (`uUVYDir`)
 *
 * The vertical orientation of `apply()`'s UV space depends on the draw
 * path: sampling the sprite directly, `uv.y` grows downward, but the
 * WebGL multi-effect (pooled) path composites through capture FBOs whose
 * rows are bottom-up — there `uv.y` grows upward. A body that offsets its
 * sampling coordinate vertically (a drop shadow, a directional smear)
 * would render mirrored on that path. Declare a `float uUVYDir` uniform
 * (WGSL: `uUVYDir : f32` in the uniform struct) and multiply vertical UV
 * offsets by it: the renderer feeds `+1` where `uv.y` grows downward —
 * including every WebGPU path — and `-1` on the WebGL pooled path, so
 * "down" stays down everywhere. Initialize it to `1.0` with `setUniform`;
 * bodies that don't declare it are unaffected. The built-in
 * {@link DropShadowEffect} is the reference use.
 * @category Rendering
 * @example
 * // one effect, both backends: dual-language body
 * const fx = new ShaderEffect(renderer, {
 *     glsl: `
 *         uniform float uStrength;
 *         vec4 apply(vec4 color, vec2 uv) {
 *             return vec4(color.rgb * uStrength, color.a);
 *         }
 *     `,
 *     wgsl: `
 *         struct Fx { uStrength : f32, };
 *         @group(3) @binding(0) var<uniform> fx : Fx;
 *         fn apply(color : vec4f, uv : vec2f) -> vec4f {
 *             return vec4f(color.rgb * fx.uStrength, color.a);
 *         }
 *     `,
 * });
 * mySprite.addPostEffect(fx);
 * fx.setUniform("uStrength", 0.5); // sets either backend
 * @example
 * // create a grayscale effect
 * mySprite.addPostEffect(new ShaderEffect(renderer, `
 *     vec4 apply(vec4 color, vec2 uv) {
 *         float gray = dot(color.rgb, vec3(0.299, 0.587, 0.114));
 *         return vec4(vec3(gray), color.a);
 *     }
 * `));
 * @example
 * // create an effect with a custom uniform
 * const pulse = new ShaderEffect(renderer, `
 *     uniform float uTime;
 *     vec4 apply(vec4 color, vec2 uv) {
 *         float brightness = 0.8 + 0.2 * sin(uTime * 3.0);
 *         return vec4(color.rgb * brightness, color.a);
 *     }
 * `);
 * mySprite.addPostEffect(pulse);
 * // update the uniform each frame
 * pulse.setUniform("uTime", time);
 * @example
 * // Shader builtins — no JS plumbing, no UV math:
 * // `: screen_texture` keeps the sampler filled with everything drawn so
 * // far (a back-buffer copy; one screen copy per draw of the effect),
 * // `screen_uv` is this fragment's 0..1 screen position, and `noise_uv`
 * // runs 0..1 across the sprite regardless of its atlas frame (and
 * // across the renderable when it has several effects).
 * const water = new ShaderEffect(renderer, `
 *     uniform sampler2D uNoise;
 *     uniform sampler2D screenTex : screen_texture;
 *     uniform float uTime;
 *     vec4 apply(vec4 color, vec2 uv) {
 *         vec2 flow = texture2D(uNoise, noise_uv + uTime * 0.25).rg;
 *         vec4 refracted = texture2D(screenTex, screen_uv + flow * 0.005);
 *         return refracted * texture2D(uSampler, uv + flow * 0.005);
 *     }
 * `);
 * water.setTexture("uNoise", noiseTexture.getTexture(), "repeat");
 */
export default class ShaderEffect {
	/**
	 * whether this effect is active (false in Canvas mode, false after
	 * {@link destroy}, and false while the WebGL context is suspended
	 * between an `ONCONTEXT_LOST` and the matching `ONCONTEXT_RESTORED`
	 * event).
	 * @type {boolean}
	 */
	enabled = false;

	/**
	 * `true` once {@link destroy} has been called. Distinct from
	 * `enabled` — which also toggles transiently across a context
	 * lost / restored cycle — to give callers a stable signal for
	 * "this effect has been explicitly released."
	 * @type {boolean}
	 * @readonly
	 */
	destroyed = false;

	/**
	 * When `true`, a renderable will NOT auto-destroy this effect when it is
	 * removed from its `postEffects` (via the `shader` setter,
	 * {@link Renderable#removePostEffect}, {@link Renderable#clearPostEffects})
	 * or when the renderable itself is destroyed. Set this on an effect shared
	 * across several renderables so one of them going away doesn't free the GL
	 * program still used by the others — you then own its lifecycle and call
	 * {@link destroy} yourself.
	 * @type {boolean}
	 * @default false
	 */
	shared = false;

	/**
	 * whether it draws around what it covers, from the pixels next to each
	 * one: a shadow, an outline, a glow... What is made of several quads is
	 * then drawn whole first (see `Renderer#_usesPostEffectFastPath`), or the
	 * effect would be cut off at the edge of each
	 * @type {boolean}
	 * @ignore
	 * @internal
	 */
	_reachesOut = false;

	/**
	 * @param {Renderer} renderer - the current renderer instance
	 * @param {string|{glsl?: string, wgsl?: string}} body - the effect body:
	 *   a GLSL string (containing a `vec4 apply(vec4 color, vec2 uv)` function —
	 *   unchanged from previous versions), or an object carrying one body per
	 *   shading language (`glsl` and/or `wgsl`, the WGSL body defining
	 *   `fn apply(color : vec4f, uv : vec2f) -> vec4f`). The renderer picks the
	 *   body matching its {@link Renderer#shaderLanguage}; when no matching body
	 *   exists the effect warns once and stays disabled (`enabled === false`),
	 *   exactly like the Canvas renderer.
	 *
	 *   Written inline, a body is a JavaScript template literal, so it must
	 *   contain **no backtick anywhere — including in its comments**. One
	 *   ends the literal, and everything after it is parsed as code, which
	 *   fails further down the file with an error that names no shader.
	 *   Quoting an identifier in a comment is the usual way in. A body kept
	 *   in a `.glsl` / `.wgsl` file and preloaded has no such restriction.
	 * @param {string} [precision] - float precision ('lowp', 'mediump' or
	 * 'highp') of the values that declare none, GLSL only. Default: the one the
	 * application asked for, with `highPrecisionShader`
	 */
	constructor(renderer, body, precision) {
		/**
		 * the renderer this effect was created for — kept so destroy and
		 * context-loss can release the texture units reserved on its cache
		 * for extra samplers ({@link setTexture}), and so {@link clone} can
		 * compile an independent copy
		 * @ignore
		 * @internal
		 */
		this._renderer = renderer;

		/**
		 * the construction "recipe" (body + precision), kept VERBATIM so
		 * {@link clone} can compile an independent copy. Stored before the
		 * disabled-stub early return so cloning behaves consistently there too.
		 * @ignore
		 * @internal
		 */
		this._fragmentBody = body;
		/**
		 * @ignore
		 * @internal
		 */
		this._precision = precision;

		/**
		 * The vertex stage of this effect, on the single-effect fast path:
		 * the quad batchers scale the quad it draws by `x` and `y` about its
		 * centre, UVs unchanged, as a shader's vertex function would with
		 * `VERTEX *= factor`. melonJS transforms quad corners on the CPU, so
		 * an effect body has no vertex stage of its own and asks for it here.
		 * An effect that scales must undo the stretch in its fragment, which
		 * leaves it room to draw past the sprite's own edges. 1 for every
		 * effect that stays inside its quad.
		 * @type {{x: number, y: number}}
		 * @ignore
		 * @internal
		 */
		this._vertexScale = { x: 1, y: 1 };

		// resolve the body matching this renderer's shading language: a bare
		// string keeps meaning GLSL (the historical signature), an object
		// carries one body per language
		const bodies = typeof body === "string" ? { glsl: body } : (body ?? {});
		const language = renderer.shaderLanguage;
		const source = language !== null ? bodies[language] : undefined;

		if (typeof source !== "string") {
			// no body this backend can compile — same inert-stub contract as
			// the Canvas renderer: warn, stay disabled, every method no-ops.
			// Once per page: the message names no effect, so a repeat adds
			// nothing
			warnOnce(
				language === null
					? "ShaderEffect requires a GPU backend and is disabled on this renderer (no programmable pipeline)"
					: `ShaderEffect has no ${language} body and is disabled on this renderer (provide a { ${language}: ... } source)`,
			);
			return;
		}

		/**
		 * extra texture samplers bound via {@link setTexture}, keyed by the
		 * uniform name → `{ image, repeat, tex }` (`tex` is the uploaded GL
		 * texture, created lazily on first draw; unused on WebGPU, where the
		 * bind group is built lazily instead)
		 * @ignore
		 * @internal
		 */
		this._extraTextures = new Map();

		/**
		 * every value ever passed to {@link ShaderEffect#setUniform}, so a
		 * mesh-hosted splice of this effect can be replayed up to date
		 * @ignore
		 * @internal
		 */
		this._uniformValues = new Map();

		/**
		 * identifies this effect in a mesh batcher's shader-variant cache
		 * @ignore
		 * @internal
		 */
		this._effectId = _nextEffectId++;

		if (language === "glsl") {
			// assemble the GLSL sources (builtin parsing + boilerplate) — the
			// pure-assembly half lives in glsl_realization.js, pinned
			// byte-identical by the generated-GLSL golden spec
			const program = buildGLSLProgram(source);

			/**
			 * samplers annotated `: screen_texture` — the renderer checks this to
			 * know when to refresh the shared frame capture before the effect draws
			 * @type {Array<{name: string, repeat: string}>}
			 * @ignore
			 * @internal
			 */
			this._screenTextureUniforms = program.screenTextures;
			/**
			 * @ignore
			 * @internal
			 */
			this._hasNoiseUV = program.noiseUV;
			/**
			 * whether the body reads where it is on the renderable it draws:
			 * `noise_uv`, or the local space (local_space.js)
			 * @ignore
			 * @internal
			 */
			this._hasLocalSpace = program.noiseUV || program.builtins.local;
			/**
			 * the annotation-stripped body and its builtin usage, kept so the
			 * mesh batchers can splice this effect into the engine's own mesh
			 * shader (#1658). The quad program above is untouched.
			 * @ignore
			 * @internal
			 */
			this._meshBody = program.body;
			/**
			 * @ignore
			 * @internal
			 */
			this._meshBuiltins = program.builtins;

			/**
			 * @ignore
			 * @internal
			 */
			this._shader = new GLShader(
				renderer.gl,
				program.vertex,
				program.fragment,
				precision || renderer.shaderPrecision,
			);
			this.enabled = true;

			// wire every annotated screen sampler to the renderer's shared frame
			// capture — a live GPU-resident entry, re-bound fresh on each draw and
			// skipped while no capture has been taken yet
			for (const screenTexture of program.screenTextures) {
				this.setTexture(
					screenTexture.name,
					renderer.getSharedFrameTexture(),
					screenTexture.repeat,
				);
			}
		} else {
			// WGSL: parse the body's declarations (WebGPU has no uniform
			// reflection — offsets are computed CPU-side) and assemble the
			// module; GPU objects are built lazily by the renderer's effect
			// path. A parse failure disables the effect like a missing body.
			const realization = new WGSLEffectRealization(source);
			if (!realization.valid) {
				console.warn(
					`ShaderEffect: invalid WGSL body — ${realization.error} (effect disabled)`,
				);
				return;
			}
			/**
			 * @ignore
			 * @internal
			 */
			this.wgslRealization = realization;
			// same renderer-facing capture contract as the GLSL side: a
			// non-empty list means "refresh the frame capture before I draw"
			this._screenTextureUniforms = realization.builtins.screenTexture
				? [
						{
							name: "screen_texture",
							repeat: realization.builtins.screenSamplerRepeat
								? "repeat"
								: "no-repeat",
						},
					]
				: [];
			this._hasNoiseUV = realization.builtins.noiseUV;
			this._hasLocalSpace =
				realization.builtins.noiseUV || realization.builtins.local;
			this.enabled = true;
		}

		// a body keeping its samples inside the frame it draws (see
		// frame.js). On a sprite the frame comes with the quad, and only its
		// half texel is a uniform; a mesh hosting the effect reads `ME_frame`
		// as a uniform too, and has no frame to keep to: it is recorded
		// unbounded, for the mesh to replay (the WGSL struct keeps the member,
		// which the sprite scaffold does not read)
		const hasFrame =
			typeof this._shader !== "undefined"
				? typeof this._shader.uniforms?.ME_frame_half !== "undefined"
				: this.wgslRealization.hasUniform("ME_frame_half");
		if (hasFrame) {
			/**
			 * @ignore
			 * @internal
			 */
			this._frameHalf = new Float32Array(2);
			this._reachesOut = true;
			this._uniformValues.set("ME_frame", new Float32Array(UNBOUNDED_FRAME));
			if (typeof this.wgslRealization !== "undefined") {
				this.wgslRealization.setUniform(
					"ME_frame",
					new Float32Array(UNBOUNDED_FRAME),
				);
			}
			this.setUniform("ME_frame_half", new Float32Array(2));
		}

		// flip enabled across context/device loss so beginPostEffect skips us
		on(ONCONTEXT_LOST, this._onContextLost, this);
		on(ONCONTEXT_RESTORED, this._onContextRestored, this);
	}

	/**
	 * @param {Renderer} [renderer] - the one whose context it is: another
	 * application's leaves this effect alone
	 * @private
	 * @ignore
	 * @internal
	 */
	_onContextLost(renderer) {
		if (renderer !== undefined && renderer !== this._renderer) {
			return;
		}
		if (this.destroyed) {
			return;
		}
		// remember user-set state so restore doesn't override it
		/**
		 * @ignore
		 * @internal
		 */
		this._enabledBeforeSuspend = this.enabled;
		this.enabled = false;
		// GL texture handles + unit reservations are invalid after a context
		// loss — drop the handles and release the reserved units so, on restore,
		// _prepareTextures re-reserves + re-uploads instead of re-binding a
		// stale (black/invalid) handle
		for (const entry of this._extraTextures.values()) {
			if (entry.unit !== undefined) {
				this._renderer.cache.releaseUnit(entry.unit);
				entry.unit = undefined;
			}
			entry.tex = null;
		}
	}

	/**
	 * @param {Renderer} [renderer] - the one whose context it is
	 * @private
	 * @ignore
	 * @internal
	 */
	_onContextRestored(renderer) {
		if (renderer !== undefined && renderer !== this._renderer) {
			return;
		}
		if (this.destroyed) {
			return;
		}
		// the inner GLShader recompiles itself; restore the gate to
		// whatever the user had it set to before the suspend
		this.enabled = this._enabledBeforeSuspend !== false;
		this._enabledBeforeSuspend = undefined;
	}

	/**
	 * Set the uniform to the given value
	 * @param {string} name - the uniform name
	 * @param {number|boolean|number[]|Float32Array|object} value - the value to assign to that
	 * uniform. Scalars (`float`, `int`, `bool`) take a number or a boolean;
	 * vectors and matrices take an array, a `Float32Array`, or any object
	 * exposing `toArray()` — which is every {@link Vector2d},
	 * {@link Vector3d}, {@link Color} and {@link Matrix3d}.
	 *
	 * Sprites drawn one after the other through the same effect share one
	 * draw call. A new value draws the sprites queued before it first, so
	 * each sprite draws with the values it was given; the value it already
	 * has changes nothing, and keeps the draw shared.
	 * @example
	 * // a scalar the body declares as `uniform float uStrength;`
	 * fx.setUniform("uStrength", 0.5);
	 * // a vec3 — an array, or anything with toArray()
	 * fx.setUniform("uTint", [1.0, 0.82, 0.55]);
	 * fx.setUniform("uOrigin", new me.Vector2d(0.5, 0.5));
	 * @example
	 * // one outline shared by every enemy: drawn in a single call. Marked
	 * // shared, so the first enemy destroyed does not destroy it for the rest
	 * const outline = new me.OutlineEffect(renderer, { color: [1, 1, 1] });
	 * outline.shared = true;
	 * for (const enemy of enemies) {
	 *     enemy.addPostEffect(outline);
	 * }
	 */
	setUniform(name, value) {
		// forward whenever a live shader exists (WebGL mode): GLShader handles
		// the suspended (context-lost) state by deferring to its uniform
		// cache. Gating on `enabled` here silently dropped values set during
		// a loss window — defeating that replay — or while the user had the
		// effect disabled. Canvas stubs (no shader) and destroyed effects
		// (partial-state immunity, see destroy()) keep no-oping.
		if (this.destroyed === true) {
			return;
		}
		// a size the game gives replaces the one taken from the texture drawn
		// (see `_initTextureSize`)
		if (name === "uTextureSize") {
			this._sourceSize = undefined;
		}
		this._applyUniform(name, value);
	}

	/**
	 * `setUniform` without its side effects: record the value and apply it
	 * @param {string} name - the uniform's name
	 * @param {*} value - its value
	 * @ignore
	 * @internal
	 */
	_applyUniform(name, value) {
		// Recorded as well as applied. The GLSL branch writes straight into
		// its own compiled program, which is all a quad ever needs — but a
		// mesh hosts this effect as a DIFFERENT, spliced program, and that one
		// has to be brought up to date when it is bound. Without the record
		// there is nothing to replay onto it and `setUniform` / `setTime`
		// would reach the quad program only (#1658).
		// optional: a disabled effect (no body for this backend) returns from
		// the constructor before this map exists, and must keep no-oping
		this._uniformValues?.set(name, value);
		if (typeof this._shader !== "undefined") {
			this._shader.setUniform(name, value);
		} else if (typeof this.wgslRealization !== "undefined") {
			// WGSL: write the CPU mirror; the value is snapshot-uploaded at
			// the effect's next bind (survives device loss for free)
			this.wgslRealization.setUniform(name, value);
		}
	}

	/**
	 * Copy the values this effect holds now, for a draw that happens later.
	 * @param {Map<string, *>} into - what to copy them to, emptied first
	 * @ignore
	 * @internal
	 */
	_captureUniforms(into) {
		into.clear();
		const realization = this.wgslRealization;
		for (const [name, value] of realization?.values ??
			this._uniformValues ??
			[]) {
			// the realization keeps copies of its own, the GLSL side what it
			// was given: an array there is the caller's, free to change
			const held = value?.val ?? value;
			into.set(
				name,
				realization === undefined && typeof held?.slice === "function"
					? held.slice()
					: held,
			);
		}
	}

	/**
	 * Draw a mesh with the values captured for it, and put back the ones the
	 * effect holds.
	 * @param {Map<string, *>} values - from {@link ShaderEffect#_captureUniforms}
	 * @param {Function} draw - what to draw
	 * @ignore
	 * @internal
	 */
	_drawWithUniforms(values, draw) {
		const realization = this.wgslRealization;
		if (realization === undefined) {
			// a mesh's program takes them from here as it is bound
			const held = this._uniformValues;
			this._uniformValues = values;
			try {
				draw();
			} finally {
				this._uniformValues = held;
			}
			return;
		}
		const held = new Map(realization.values);
		const write = (value, name) => {
			realization.setUniform(name, value);
		};
		values.forEach(write);
		try {
			draw();
		} finally {
			held.forEach(write);
		}
	}

	/**
	 * Set the shader's `uTime` uniform (elapsed time, in seconds). A convenience
	 * over `setUniform("uTime", ...)`; call it once per frame from your update
	 * loop to animate a shader that declares `uniform float uTime` (e.g. scrolling
	 * a static noise texture's UVs, pulsing, waving). Drive it with whatever clock
	 * you like — real time, a paused/scaled/scrubbed one.
	 *
	 * No-op if the shader does not declare a `uTime` uniform (nothing to update),
	 * or in Canvas mode. The engine does NOT call this for you — animation is
	 * opt-in, exactly like re-baking a {@link NoiseTexture2d} with `update(dt)`.
	 * @param {number} seconds - elapsed time in seconds
	 * @returns {ShaderEffect} this effect for chaining
	 * @example
	 * // a shader that scrolls a static seamless noise texture over time
	 * const flow = new me.ShaderEffect(renderer, `
	 *     uniform float uTime;
	 *     vec4 apply(vec4 color, vec2 uv) {
	 *         return texture2D(uSampler, uv + vec2(uTime * 0.05, 0.0));
	 *     }`);
	 * mySprite.addPostEffect(flow);
	 * // then in your Stage's update(dt):
	 * flow.setTime(me.timer.getTime() / 1000);
	 */
	setTime(seconds) {
		// Recorded before either branch, and NOT via `setUniform`: this method
		// writes straight into the realization it finds, so the value would
		// otherwise never reach a mesh-hosted splice — a different program,
		// brought up to date from this map when it binds. Missing it left
		// `uTime` frozen at its initial value on the WebGL mesh path while the
		// WGSL path worked, because that one goes through the CPU mirror the
		// snapshot uploads (#1658). Optional: a disabled effect returns from
		// the constructor before the map exists and must keep no-oping.
		if (this.destroyed !== true) {
			this._uniformValues?.set("uTime", seconds);
		}
		// detect `uTime` from the compiled program's ACTIVE uniforms at call
		// time — not a substring scan of the source (which false-positives on
		// `uTimeScale`, comments, or a `uTime` the compiler optimised out and
		// would make setUniform throw), and not cached (so it stays correct
		// across a context-loss recompile). `enabled` is false while suspended
		// or destroyed, so the uniforms map is never null here.
		// skipped while suspended (uniforms === null mid-context-loss; a
		// per-frame call self-heals on the next frame) and on Canvas stubs;
		// a USER-disabled but live effect still takes the value
		if (
			typeof this._shader !== "undefined" &&
			this.destroyed !== true &&
			!this._shader.suspended &&
			// optional: the map is null on a shader with no live context
			// behind it, which `suspended` alone does not cover
			typeof this._shader.uniforms?.uTime !== "undefined"
		) {
			this._shader.setUniform("uTime", seconds);
		} else if (
			typeof this.wgslRealization !== "undefined" &&
			this.destroyed !== true &&
			this.wgslRealization.hasUniform("uTime")
		) {
			// WGSL twin of the active-uniform check: the parsed struct map is
			// authoritative (no compiler elimination under WebGPU)
			this.wgslRealization.setUniform("uTime", seconds);
		}
		return this;
	}

	/**
	 * Feed the UV y-direction of the space `apply()` is about to run in:
	 * `+1` where `uv.y` grows downward (direct sprite sampling, and every
	 * WebGPU path), `-1` on the WebGL pooled-blit path, whose capture FBOs
	 * are bottom-up — there, y-directional UV arithmetic inside a body
	 * runs vertically mirrored unless compensated. Directional bodies
	 * (DropShadow) declare a `uUVYDir` uniform and multiply their y
	 * offsets with it, so "down" means down on every path of every
	 * backend. A silent no-op for bodies that don't declare the uniform.
	 * @param {number} dir - +1 (uv.y grows downward) or -1 (upward)
	 * @ignore
	 * @internal
	 */
	_setUVYDir(dir) {
		if (this.destroyed === true) {
			return;
		}
		// the local space's own copy, which `ME_local` runs top to bottom by
		// (local_space.js)
		if (this._hasLocalSpace === true && this._meYDir !== dir) {
			/**
			 * @ignore
			 * @internal
			 */
			this._meYDir = dir;
			if (typeof this.wgslRealization !== "undefined") {
				const me = this.wgslRealization.meMirror;
				this.wgslRealization.onUniformChange?.();
				me[ME_LAYOUT.ydir] = dir;
			} else if (
				typeof this._shader !== "undefined" &&
				!this._shader.suspended &&
				typeof this._shader.uniforms.ME_ydir !== "undefined"
			) {
				this._shader.setUniform("ME_ydir", dir);
			}
		}
		if (this._uvYDir === dir) {
			return;
		}
		if (
			typeof this._shader !== "undefined" &&
			!this._shader.suspended &&
			typeof this._shader.uniforms.uUVYDir !== "undefined"
		) {
			/**
			 * @ignore
			 * @internal
			 */
			this._uvYDir = dir;
			this._shader.setUniform("uUVYDir", dir);
		} else if (
			typeof this.wgslRealization !== "undefined" &&
			this.wgslRealization.hasUniform("uUVYDir")
		) {
			this._uvYDir = dir;
			this.wgslRealization.setUniform("uUVYDir", dir);
		}
	}

	/**
	 * Tell a body reading where it is on the renderable it draws (`noise_uv`,
	 * or the local space: see local_space.js) which renderable that is, for
	 * the draws about to happen. `null` puts it back to what `uv` always
	 * was. Called by the renderer around a renderable drawn with its one
	 * effect, and by the batchers around each pass of a renderable's chain;
	 * a no-op for any other body. Only a change is written, so draws with
	 * the same space keep sharing a draw.
	 * @param {{mode: number, localX: number[], localY: number[], toUV: number[], art: number[]}|null} space - the mode (see LOCAL_MODE), the target-pixel to 0..1 rows, the local to `uv` displacement (two columns) and the renderable's frame in its texture (origin, size); `null` for none
	 * @ignore
	 * @internal
	 */
	_setLocalSpace(space) {
		if (this._hasLocalSpace !== true || this.destroyed === true) {
			return;
		}
		const mode = space === null ? LOCAL_MODE.uv : space.mode;
		if (typeof this.wgslRealization !== "undefined") {
			const realization = this.wgslRealization;
			const me = realization.meMirror;
			if (space === null) {
				if (me[ME_LAYOUT.mode] !== mode) {
					realization.onUniformChange?.();
					me[ME_LAYOUT.mode] = mode;
				}
				return;
			}
			const L = ME_LAYOUT;
			const same =
				me[L.mode] === mode &&
				sameFloats(me, L.localX, space.localX) &&
				sameFloats(me, L.localY, space.localY) &&
				sameFloats(me, L.toUV, space.toUV) &&
				sameFloats(me, L.art, space.art);
			if (same) {
				return;
			}
			// the quads queued under the old space draw first (the mirror is
			// uploaded when they draw)
			realization.onUniformChange?.();
			me[L.mode] = mode;
			me.set(space.localX, L.localX);
			me.set(space.localY, L.localY);
			me.set(space.toUV, L.toUV);
			me.set(space.art, L.art);
			return;
		}
		const shader = this._shader;
		if (typeof shader === "undefined" || shader.suspended) {
			return;
		}
		// guarded on the ACTIVE uniforms: the compiler drops what the body
		// ends up not reading, and setUniform throws on those. GLShader only
		// draws the queued quads first when a value changes
		const uniforms = shader.uniforms;
		if (typeof uniforms.ME_mode !== "undefined") {
			shader.setUniform("ME_mode", mode);
		}
		if (space === null) {
			return;
		}
		if (typeof uniforms.ME_local_x !== "undefined") {
			shader.setUniform("ME_local_x", space.localX);
		}
		if (typeof uniforms.ME_local_y !== "undefined") {
			shader.setUniform("ME_local_y", space.localY);
		}
		if (typeof uniforms.ME_to_uv !== "undefined") {
			shader.setUniform("ME_to_uv", space.toUV);
		}
		if (typeof uniforms.ME_art_rect !== "undefined") {
			shader.setUniform("ME_art_rect", space.art);
		}
	}

	/**
	 * Hand a body declaring `ME_frame` (see frame.js) the half texel of the
	 * texture the quad about to draw comes from, which `frameTexel()` keeps
	 * its samples inside the frame by. The frame itself comes with the quad:
	 * the effect's vertex stage computes it from the quad's corners, leaving
	 * a side on the texture's own edge unbounded, so sprites drawn from
	 * different frames through the same effect share one draw. Called by the
	 * quad batchers per quad; writes only when the texture's size changes,
	 * and is a no-op for any other body.
	 * @param {number} sourceWidth - the texture's width, in pixels
	 * @param {number} sourceHeight - the texture's height, in pixels
	 * @ignore
	 * @internal
	 */
	_setFrameTexel(sourceWidth, sourceHeight) {
		this._writeFrameHalf(
			0.5 / Math.max(sourceWidth, 1),
			0.5 / Math.max(sourceHeight, 1),
		);
		this._setSourceSize(sourceWidth, sourceHeight);
	}

	/**
	 * For a pass over a whole texture (a render target blit), which draws
	 * its quad with no frame: `frameTexel()` then samples as it always did,
	 * clamped by the texture's own wrap mode. An effect measuring in texels
	 * (see `_initTextureSize`) measures in the texture's pixels, or, on a
	 * pass of a renderable's chain, in the renderable's own (a sprite's
	 * texels), as it does on the renderable drawn with it alone.
	 * @param {number} [width] - the texture's width, in pixels
	 * @param {number} [height] - the texture's height, in pixels
	 * @param {number[]|null} [scale=null] - on a pass of a renderable's chain, how many of the texture's pixels each pixel of the renderable covers, across and down (see `Renderer#_effectScaleOf`)
	 * @ignore
	 * @internal
	 */
	_clearFrameRect(width, height, scale = null) {
		this._writeFrameHalf(0, 0);
		if (width !== undefined && height !== undefined) {
			if (scale !== null) {
				width /= scale[0];
				height /= scale[1];
			}
			this._setSourceSize(width, height);
		}
	}

	/**
	 * Make the body's `uTextureSize` the size of the texture it draws: a
	 * built-in effect whose offsets are in texels (a glow, an outline, a
	 * blur...) calls it from its constructor. With `size` (the effect's
	 * `textureSize` option), that size is used instead, as it is once the
	 * game sets one later (`setTextureSize()`, or
	 * `setUniform("uTextureSize")`). A body of the game's own is never
	 * given one.
	 * @param {number[]} [size] - the size the game gave, `[width, height]`
	 * @param {number[]} fallback - the size until the effect first draws
	 * @ignore
	 * @internal
	 */
	_initTextureSize(size, fallback) {
		if (size !== undefined) {
			this.setUniform("uTextureSize", new Float32Array(size));
			return;
		}
		/**
		 * the size of the texture drawn, given to the body as
		 * `uTextureSize`; undefined once the game sets the size itself
		 * @ignore
		 * @internal
		 */
		this._sourceSize = new Float32Array(fallback);
		this._applyUniform("uTextureSize", this._sourceSize);
	}

	/**
	 * Hand the size of the texture about to draw to an effect that takes it
	 * (see `_initTextureSize`): the sprite's texture, the render target a
	 * pass reads, the mesh's texture. Writes only when it changes, so the
	 * sprites of one texture keep sharing a draw.
	 * @param {number} width - the texture's width, in pixels
	 * @param {number} height - the texture's height, in pixels
	 * @ignore
	 * @internal
	 */
	_setSourceSize(width, height) {
		const size = this._sourceSize;
		if (size === undefined || this.destroyed === true) {
			return;
		}
		width = Math.max(width, 1);
		height = Math.max(height, 1);
		if (size[0] === width && size[1] === height) {
			return;
		}
		size[0] = width;
		size[1] = height;
		this._applyUniform("uTextureSize", size);
	}

	/**
	 * @ignore
	 * @internal
	 */
	_writeFrameHalf(halfX, halfY) {
		const half = this._frameHalf;
		if (half === undefined || this.destroyed === true) {
			return;
		}
		if (half[0] === halfX && half[1] === halfY) {
			return;
		}
		half[0] = halfX;
		half[1] = halfY;
		// straight to the program, past the record a mesh replays (as the
		// `noise_uv` rect does)
		if (typeof this.wgslRealization !== "undefined") {
			this.wgslRealization.setUniform("ME_frame_half", half);
		} else if (typeof this._shader !== "undefined") {
			this._shader.setUniform("ME_frame_half", half);
		}
	}

	/**
	 * Feed the `noise_uv` builtin's frame rect for the object about to draw:
	 * the source texture dimensions, the destination (object) dimensions, and
	 * the frame's top-left UV origin. Called by the quad batchers per draw;
	 * a no-op unless this effect's fragment actually uses `noise_uv` (the
	 * `ME_*` uniforms only exist — and are only active — then).
	 * @param {number} sourceWidth - source texture width in pixels
	 * @param {number} sourceHeight - source texture height in pixels
	 * @param {number} objectWidth - destination (object) width in pixels
	 * @param {number} objectHeight - destination (object) height in pixels
	 * @param {number} u0 - the frame's left UV coordinate (flip-normalized)
	 * @param {number} v0 - the frame's top UV coordinate (flip-normalized)
	 * @ignore
	 * @internal
	 */
	_setNoiseUVRect(
		sourceWidth,
		sourceHeight,
		objectWidth,
		objectHeight,
		u0,
		v0,
	) {
		if (this._hasNoiseUV !== true || this.destroyed === true) {
			return;
		}
		if (typeof this.wgslRealization !== "undefined") {
			// WGSL: write the engine ME struct's CPU mirror (size_obj @0,
			// size_img @2, offset @4 — the scaffold's MEBuiltins layout);
			// snapshot-uploaded alongside the uniform block at bind time
			const realization = this.wgslRealization;
			const me = realization.meMirror;
			const objW = Math.max(Math.abs(objectWidth), 1);
			const objH = Math.max(Math.abs(objectHeight), 1);
			const imgW = Math.max(sourceWidth, 1);
			const imgH = Math.max(sourceHeight, 1);
			const offX = u0 * imgW;
			const offY = v0 * imgH;
			if (
				me[0] === objW &&
				me[1] === objH &&
				me[2] === imgW &&
				me[3] === imgH &&
				me[4] === offX &&
				me[5] === offY
			) {
				return;
			}
			// the quads queued under the old rect draw first (the mirror is
			// uploaded when they draw)
			realization.onUniformChange?.();
			me[0] = objW;
			me[1] = objH;
			me[2] = imgW;
			me[3] = imgH;
			me[4] = offX;
			me[5] = offY;
			return;
		}
		if (typeof this._shader === "undefined" || this._shader.suspended) {
			return;
		}
		// guard each set on the ACTIVE uniforms map — the compiler eliminates
		// the ME_* uniforms when `noise_uv` ends up unused, and setUniform
		// throws on inactive uniforms
		const uniforms = this._shader.uniforms;
		if (typeof uniforms.ME_size_obj !== "undefined") {
			this._shader.setUniform("ME_size_obj", [
				Math.max(Math.abs(objectWidth), 1),
				Math.max(Math.abs(objectHeight), 1),
			]);
		}
		if (typeof uniforms.ME_size_img !== "undefined") {
			this._shader.setUniform("ME_size_img", [
				Math.max(sourceWidth, 1),
				Math.max(sourceHeight, 1),
			]);
		}
		if (typeof uniforms.ME_offset !== "undefined") {
			this._shader.setUniform("ME_offset", [
				u0 * Math.max(sourceWidth, 1),
				v0 * Math.max(sourceHeight, 1),
			]);
		}
	}

	/**
	 * Apply the wrap mode a `: screen_texture(<repeat>)` annotation asked for
	 * onto the live capture handle. The unit is force-activated first: the
	 * batcher's bind may have been skipped as redundant while the GL active
	 * unit points elsewhere.
	 * @ignore
	 * @internal
	 */
	_applyCaptureWrap(batcher, glTex, entry) {
		const gl = batcher.gl;
		gl.activeTexture(gl.TEXTURE0 + entry.unit);
		gl.bindTexture(gl.TEXTURE_2D, glTex);
		batcher.currentTextureUnit = entry.unit;
		const wrapS = /^repeat(-x)?$/.test(entry.repeat)
			? gl.REPEAT
			: gl.CLAMP_TO_EDGE;
		const wrapT = /^repeat(-y)?$/.test(entry.repeat)
			? gl.REPEAT
			: gl.CLAMP_TO_EDGE;
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
	}

	/**
	 * Delete a GL texture this effect owns, and forget it wherever a batcher
	 * still holds it as bound: a filter change re-binds every texture a
	 * batcher holds, and binding a deleted one is a GL error
	 * @param {WebGLTexture} texture - the texture to delete
	 * @ignore
	 * @internal
	 */
	_deleteTexture(texture) {
		this._renderer.batchers?.forEach((batcher) => {
			const bound = batcher.boundTextures;
			if (bound !== undefined) {
				for (let i = 0; i < bound.length; i++) {
					if (bound[i] === texture) {
						bound[i] = undefined;
					}
				}
			}
		});
		this._shader.gl.deleteTexture(texture);
	}

	/**
	 * Bind an **extra** texture to a named `sampler2D` uniform in this shader, so
	 * a custom effect can read a *second* texture — a noise map, mask, gradient,
	 * flow/lookup table — besides the sprite/target it post-processes (`uSampler`).
	 * The engine uploads, caches, and re-binds it to a reserved texture unit each
	 * time the effect draws, and points the sampler uniform at it — no raw WebGL
	 * texture-unit juggling.
	 *
	 * Declare the sampler in your fragment (`uniform sampler2D <name>;`) and pass
	 * that name here. Any engine texture works — a {@link Texture2d} asset
	 * (`NoiseTexture2d`, `TextureAtlas`, …) can be passed directly, or a raw
	 * drawable source. No-op in Canvas mode.
	 * @param {string} name - the `sampler2D` uniform name declared in the fragment
	 * @param {Texture2d|HTMLImageElement|HTMLCanvasElement|OffscreenCanvas|ImageBitmap} image - the texture: an engine texture asset, or a raw drawable source
	 * @param {"repeat"|"repeat-x"|"repeat-y"|"no-repeat"} [repeat="no-repeat"] - wrap mode; use `"repeat"` for a tiled/scrolled texture
	 * @returns {ShaderEffect} this effect for chaining
	 * @example
	 * // "water": distort the sprite by a static noise texture scrolled over time
	 * const noise = new me.NoiseTexture2d({ width: 256, height: 256, seamless: true });
	 * const water = new me.ShaderEffect(renderer, `
	 *     uniform sampler2D uNoise;
	 *     uniform float uTime;
	 *     vec4 apply(vec4 color, vec2 uv) {
	 *         vec2 flow = texture2D(uNoise, uv + uTime * 0.03).rg - 0.5;
	 *         return texture2D(uSampler, uv + flow * 0.02);
	 *     }`);
	 * water.setTexture("uNoise", noise, "repeat");
	 * waterSprite.addPostEffect(water);
	 * // each frame, in your Stage's update(dt):
	 * water.setTime(me.timer.getTime() / 1000);
	 */
	setTexture(name, image, repeat = "no-repeat") {
		// Explicitly reject HTMLVideoElement — it duck-types past the static
		// upload path, which uploads ONCE (`entry.tex === null` guard in
		// _prepareTextures) and would silently freeze the sampler on the
		// video's first frame. Same contract as Sprite.normalMap. Checked
		// before the Canvas/destroyed no-op guard so the error is raised
		// consistently under every renderer.
		if (typeof image?.videoWidth === "number") {
			throw new TypeError(
				"ShaderEffect.setTexture does not support HTMLVideoElement (extra textures upload once and would freeze on the first frame)",
			);
		}
		// Canvas stub (no realization at all) and destroyed effects: keep the
		// inert no-op
		if (this.destroyed === true) {
			return this;
		}
		if (typeof this.wgslRealization !== "undefined") {
			// WGSL: the sampler must be a texture var the body DECLARED (the
			// bind group is built from the parsed binding table — an
			// undeclared name has no binding to fill)
			const declared = this.wgslRealization.textures.some((t) => {
				return t.name === name;
			});
			if (!declared) {
				console.warn(
					`ShaderEffect.setTexture: "${name}" is not a texture declared in the WGSL body (expected a \`@group(3) @binding(n) var ${name} : texture_2d<f32>;\` + sampler pair)`,
				);
				return this;
			}
			const wgslLive =
				image instanceof Texture2d && image.isGPUResident === true;
			if (!wgslLive && image instanceof Texture2d) {
				image = image.getTexture();
			}
			// the sprites queued with the previous texture draw first
			this.wgslRealization.onUniformChange?.();
			this._extraTextures.set(name, {
				image,
				repeat,
				tex: null,
				live: wgslLive,
				unit: undefined,
			});
			// the cached bind group (if any) referenced the previous texture
			this.wgslRealization.gpu?.invalidateBindGroup?.();
			return this;
		}
		if (typeof this._shader === "undefined") {
			return this;
		}
		// A GPU-resident LIVE source (a frame capture from
		// renderer.toFrameTexture): keep the wrapper and bind its live GL
		// handle every draw — never upload a static copy — so re-capturing
		// into the same slot each frame is picked up with no re-bind. The live
		// path reads `.glTexture`, so require that handle to be present;
		// otherwise fall through and unwrap like any static Texture2d asset,
		// rather than take the live branch and silently never bind.
		const live =
			image instanceof Texture2d &&
			image.isGPUResident === true &&
			"glTexture" in image;
		if (!live && image instanceof Texture2d) {
			image = image.getTexture();
		}
		// store the entry regardless of `enabled`: the GL work happens lazily
		// in _prepareTextures on the next enabled draw, so a binding set while
		// the effect is disabled — or mid-context-loss, where entries set
		// during the window used to vanish permanently — survives intact.
		const existing = this._extraTextures.get(name);
		// the sprites queued with the previous texture draw first
		this._shader._drawQueued();
		if (existing && existing.tex !== null) {
			// drop the old STATIC GL texture we own so the new image re-uploads
			// into the SAME reserved unit (kept below) on the next enabled draw.
			// A live entry never owns a GL texture (tex stays null — the
			// renderer/caller owns the handle), so this correctly skips it.
			this._deleteTexture(existing.tex);
		}
		this._extraTextures.set(name, {
			image,
			repeat,
			tex: null,
			live,
			// keep any unit already reserved for this sampler across the
			// replace: releasing it here (then re-reserving lazily) would open
			// a window — unbounded while the effect is disabled — in which the
			// cache allocator could hand that high unit to a regular texture,
			// reintroducing the collision reserveUnit() exists to prevent. The
			// reservation is released only where the unit is truly invalid:
			// context loss (_onContextLost) and destroy().
			unit: existing ? existing.unit : undefined,
		});
		return this;
	}

	/**
	 * (Re)bind this effect's extra textures ({@link setTexture}) to reserved GL
	 * texture units and point their sampler uniforms at them. Called by the
	 * renderer right after this effect's shader is bound — for both the
	 * post-effect blit and the single-effect `customShader` sprite path — so the
	 * bindings survive the batcher's rotating color-texture pool.
	 * @param {object} batcher - the active batcher (owns the GL texture units)
	 * @ignore
	 * @internal
	 */
	_prepareTextures(batcher) {
		if (!this.enabled || this._extraTextures.size === 0) {
			return;
		}
		const cache = batcher.renderer.cache;
		const filter = batcher.renderer._glTextureFilter();
		// hand out units from the TOP of the batcher's range, counting down, so
		// they never collide with `uSampler` (unit 0 on a blit) or the low,
		// rotating color-texture units. Each unit is reserved in the cache the
		// first time it's claimed, so `allocateTextureUnit` can't hand the same
		// unit to a sprite's own texture in the single-effect customShader path.
		// count down from the RENDERER's top unit rather than the batcher's:
		// which batcher happens to be active must not decide where an effect's
		// extra samplers live (#1585)
		let nextUnit =
			(batcher.renderer?.maxTextures ?? batcher.maxBatchTextures) - 1;
		for (const [name, entry] of this._extraTextures) {
			if (entry.unit === undefined) {
				// skip units other holders already reserved — another effect's
				// extra samplers, say. The lit batcher no longer reserves a
				// fixed normal-map range (#1585), so this is the only claimant
				// class left to step over.
				while (nextUnit >= 1 && cache.reservedUnits.has(nextUnit)) {
					nextUnit--;
				}
				if (nextUnit < 1) {
					// more extra textures than the batcher can hold beside
					// uSampler — bind what fits, warn once, skip the rest
					warnOnce(
						`ShaderEffect.setTexture: too many extra textures for ${batcher.maxBatchTextures} texture units — "${name}" and any later ones were not bound`,
					);
					break;
				}
				entry.unit = nextUnit;
				cache.reserveUnit(nextUnit);
			}
			nextUnit = entry.unit - 1;
			let bound = false;
			if (entry.live === true) {
				// live GPU-resident source (frame capture): bind the current
				// handle fresh each draw — the renderer refreshes it in place,
				// so this samples the latest frame. Never uploaded, never freed
				// by this effect. Skip binding if not captured yet (null).
				const glTex = entry.image.glTexture;
				if (glTex !== null && typeof glTex !== "undefined") {
					batcher.bindTexture2D(glTex, entry.unit, false);
					if (entry.repeat !== "no-repeat") {
						// `: screen_texture(repeat)` — captures are created
						// clamped; apply the requested wrap on the live handle
						this._applyCaptureWrap(batcher, glTex, entry);
					}
					this._shader.setUniform(name, entry.unit);
					bound = true;
				}
			} else {
				// uploaded on first use, and again, in place, once the source
				// has new pixels
				const version = entry.image.version ?? 0;
				if (entry.tex === null || entry.version !== version) {
					batcher.createTexture2D(
						entry.unit,
						entry.image,
						filter,
						entry.repeat,
						entry.image.width,
						entry.image.height,
						false, // premultipliedAlpha — keep raw texel values
						false, // mipmap — not needed for effect inputs
						entry.tex ?? undefined,
						false, // flush — the following draw flushes with everything bound
					);
					entry.tex = batcher.boundTextures[entry.unit];
					entry.version = version;
				} else {
					batcher.bindTexture2D(entry.tex, entry.unit, false);
				}
				this._shader.setUniform(name, entry.unit);
				bound = true;
			}
			// only when we actually bound: this sampler took a reserved high unit
			// DIRECTLY (bypassing the shared texture cache), which overlaps the
			// lit quad batcher's normal-map units — invalidate it on the OTHER
			// batchers so a later lit draw re-binds its normal there instead of
			// sampling this texture. A skipped live bind (no capture yet) clobbers
			// nothing, so there's nothing to invalidate.
			if (bound) {
				batcher.renderer.invalidateTextureUnit(entry.unit, batcher);
			}
		}
	}

	/**
	 * Create an independent copy of this effect, compiled as its own GL
	 * program. Use it when several renderables need the same effect with
	 * *different* uniform values — a single instance has a single set of
	 * uniforms, shared by everything it is assigned to.
	 *
	 * The clone copies the **recipe**: the fragment source, float precision,
	 * every uniform value set so far, and any extra textures bound via
	 * {@link setTexture} (the clone uploads and owns its own GL copies).
	 * It does NOT copy **ownership or lifecycle** state — in particular the
	 * clone's {@link shared} flag is **always reset to `false`**, even when
	 * cloning a shared shader (such as one returned by `loader.getShader()`):
	 * the clone is caller-owned and will be auto-destroyed by the renderable
	 * it is assigned to, exactly like a hand-constructed effect. Set
	 * `shared = true` on the clone yourself if you intend to reuse it across
	 * several renderables.
	 * @returns {ShaderEffect} a new, caller-owned effect (`shared === false`)
	 * @example
	 * // the loader's shader is ONE shared program — one uniform state for all
	 * sprite.addPostEffect(loader.getShader("flash"));
	 * // the boss needs its own intensity — clone a private, caller-owned copy
	 * const bossFlash = loader.getShader("flash").clone();
	 * boss.addPostEffect(bossFlash);
	 * bossFlash.setUniform("uIntensity", 0.9);
	 */
	clone() {
		if (this.destroyed) {
			throw new Error("ShaderEffect.clone: effect has been destroyed");
		}
		const copy = new ShaderEffect(
			this._renderer,
			this._fragmentBody,
			this._precision,
		);
		// WGSL: replay the exact user-set values recorded by the realization
		// (not a mirror read-back), then re-declare the extra textures
		if (this.wgslRealization && copy.wgslRealization) {
			for (const [name, value] of this.wgslRealization.values) {
				copy.setUniform(name, value);
			}
			for (const [name, entry] of this._extraTextures) {
				copy.setTexture(name, entry.image, entry.repeat);
			}
			copy._copyTextureSize(this);
			return copy;
		}
		// Canvas-mode effects are inert stubs — nothing further to copy
		if (this._shader && copy._shader) {
			// replay this effect's cached uniform values onto the clone (same
			// snapshot store the context-loss recovery replays from). When the
			// clone was constructed during a LOST context its program compiles
			// deferred and `uniforms` is null — skip the active-uniform check
			// and let the suspended setUniform cache the value for the restore
			// replay (which re-validates). Note the cache also holds sampler
			// unit indices written by _prepareTextures — harmless to replay,
			// the clone's own first draw re-reserves and overwrites them.
			for (const name of Object.keys(this._shader._uniformCache)) {
				if (
					copy._shader.suspended ||
					typeof copy._shader.uniforms[name] !== "undefined"
				) {
					copy._shader.setUniform(name, this._shader._uniformCache[name]);
				}
			}
			// re-declare extra textures — the clone uploads + owns its own
			// GL texture and unit reservation on first draw
			for (const [name, entry] of this._extraTextures) {
				copy.setTexture(name, entry.image, entry.repeat);
			}
			copy._copyTextureSize(this);
		}
		return copy;
	}

	/**
	 * a clone takes the size of the texture it draws as its original does
	 * (see `_initTextureSize`)
	 * @param {ShaderEffect} source - the effect cloned
	 * @ignore
	 * @internal
	 */
	_copyTextureSize(source) {
		if (source._sourceSize !== undefined) {
			this._sourceSize = new Float32Array(source._sourceSize);
			this._applyUniform("uTextureSize", this._sourceSize);
		}
	}

	// the GL-program pass-throughs below additionally guard on `_shader`:
	// a WGSL-realized effect is `enabled` without ever owning a GL program

	/**
	 * @ignore
	 * @internal
	 */
	bind() {
		if (this.enabled && this._shader) {
			this._shader.bind();
		}
	}

	/**
	 * @ignore
	 * @internal
	 */
	getAttribLocation(name) {
		return this.enabled && this._shader
			? this._shader.getAttribLocation(name)
			: -1;
	}

	/**
	 * @ignore
	 * @internal
	 */
	setVertexAttributes(gl, attributes, stride) {
		if (this.enabled && this._shader) {
			this._shader.setVertexAttributes(gl, attributes, stride);
		}
	}

	/**
	 * @ignore
	 * @internal
	 */
	get program() {
		return this.enabled && this._shader ? this._shader.program : null;
	}

	/**
	 * @ignore
	 * @internal
	 */
	get vertex() {
		return this.enabled && this._shader ? this._shader.vertex : null;
	}

	/**
	 * @ignore
	 * @internal
	 */
	get fragment() {
		return this.enabled && this._shader ? this._shader.fragment : null;
	}

	/**
	 * @ignore
	 * @internal
	 */
	get attributes() {
		return this.enabled && this._shader ? this._shader.attributes : {};
	}

	/**
	 * @ignore
	 * @internal
	 */
	get uniforms() {
		return this.enabled && this._shader ? this._shader.uniforms : {};
	}

	/**
	 * destroy this shader effect. Idempotent — calling destroy twice
	 * is safe. Unsubscribes from the renderer's context-lost / restored
	 * events so a destroyed effect is not auto-reactivated.
	 */
	destroy() {
		if (this.destroyed) {
			return;
		}
		this.destroyed = true;

		// flip enabled BEFORE inner destroy so a thrown deleteProgram
		// can't leave us with enabled=true + uniforms=null (19.5.0 bug)
		this.enabled = false;

		off(ONCONTEXT_LOST, this._onContextLost, this);
		off(ONCONTEXT_RESTORED, this._onContextRestored, this);

		// WGSL: retire the effect-owned resident textures (static setTexture
		// uploads), then drop the lazily-built GPU state; the pipeline cache
		// keeps the shared module (bounded retention, rebuilt per epoch)
		if (this.wgslRealization) {
			const gpu = this.wgslRealization.gpu;
			if (gpu?.residentTextures) {
				for (const resident of gpu.residentTextures.values()) {
					this._renderer.retireTexture?.(resident.texture);
				}
			}
			this.wgslRealization.releaseGPU();
			this._extraTextures.clear();
		}
		// _shader is undefined on Canvas-mode effects (early-returned)
		if (this._shader) {
			// release any extra textures bound via setTexture — both the GL
			// handle and the cache unit reservation
			for (const entry of this._extraTextures.values()) {
				if (entry.unit !== undefined) {
					this._renderer.cache.releaseUnit(entry.unit);
				}
				if (entry.tex !== null) {
					this._deleteTexture(entry.tex);
				}
			}
			this._extraTextures.clear();
			this._shader.destroy();
		}
	}
}
