import "./helpers/webgpu-globals.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Camera2d,
	Color,
	ColorMatrix,
	Light2d,
	ShaderEffect,
	WebGPURenderer,
} from "../src/index.js";
import { shaderList } from "../src/loader/cache.js";
import state from "../src/state/state.ts";
import ToneMappingEffect from "../src/video/effects/tonemap.ts";
import { instanceRecordLayout } from "../src/video/gpu/instancerecord.ts";
import WarmProgress from "../src/video/gpu/warm_progress.ts";
import WebGPUAdvancedBlend from "../src/video/webgpu/advancedblend.js";
import WebGPUMeshBatcher from "../src/video/webgpu/batchers/mesh_batcher.js";
import WebGPUQuadBatcher from "../src/video/webgpu/batchers/quad_batcher.js";
import WebGPUPipelineCache from "../src/video/webgpu/pipeline/cache.js";
import { createMockWebGPURenderer } from "./helpers/webgpu-mock-renderer.js";

/**
 * The warm-up builds pipelines ahead of the draws, from keys it works out
 * itself. If one of those keys differs from the draw's by a character the
 * warm-up compiles something nothing will ask for, the draw compiles its own
 * on first use, and the stall is back with nothing failing.
 *
 * So every case here warms through the REAL renderer methods and then draws
 * through the REAL draw path — the quad batcher's flush and blit, the
 * renderer's own `drawMesh` and the mesh batcher behind it — against a real
 * pipeline cache on a mock device, and asserts the draw built nothing.
 */

const BODY = `
struct Fx { uStrength : f32, };
@group(3) @binding(0) var<uniform> fx : Fx;
fn apply(color : vec4f, uv : vec2f) -> vec4f {
	return vec4f(color.rgb * fx.uStrength, color.a);
}
`;

const MODEL = (() => {
	const val = new Float32Array(16);
	val[0] = val[5] = val[10] = val[15] = 1;
	return { val };
})();

/** the renderer methods under test, lifted off the real prototype */
const WARM_METHODS = [
	"_queueWarm",
	"_flushWarm",
	"_collectWarms",
	"_whenWarmed",
	"_warmFogStates",
	"_warmCameraColorMatrices",
	"_warmInstancedDraw",
	"_warmRenderable",
	"_warmPostEffects",
	"_warmDraw",
	"_warmLight",
	"drawLight",
	"_warmHostedEffect",
	"_hostedFamily",
	"_warmBuiltIns",
	"_tileLayerRendererFor",
	"prewarm",
	"_warmMeshDraw",
	"_warmMeshDrawFog",
	"_warmPluginBatchers",
	"_warmToneMap",
	"_sceneTargets",
	"_canWarm",
	"_meshBatcherFor",
	"_effectFamily",
	"_postEffectCapacity",
	"_usesPostEffectFastPath",
	"_hostsMeshEffect",
	"drawMesh",
];

/**
 * The mock renderer, given a real pipeline cache and the renderer state the
 * warm-up and `drawMesh` read.
 * @param {object} [options] - `{hdr}` puts the camera's targets in half-float
 * @returns {object} the renderer
 */
function makeRenderer(options = {}) {
	const renderer = createMockWebGPURenderer();
	const device = renderer.device;
	let built = 0;
	Object.assign(device, {
		createShaderModule(descriptor) {
			return { label: descriptor.label };
		},
		createPipelineLayout(descriptor) {
			return descriptor;
		},
		createRenderPipeline(descriptor) {
			built++;
			return { descriptor };
		},
	});
	renderer.pipelinesBuilt = () => {
		return built;
	};
	renderer.pipelineCache = new WebGPUPipelineCache(device, "bgra8unorm");
	for (const name of WARM_METHODS) {
		renderer[name] = WebGPURenderer.prototype[name];
	}
	const quad = new WebGPUQuadBatcher(renderer);
	const mesh = new WebGPUMeshBatcher(renderer);
	Object.assign(renderer, {
		canvasFormat: "bgra8unorm",
		canvasSampleCount: 1,
		preferredFormat: "bgra8unorm",
		_colorFormat: options.hdr === true ? "rgba16float" : "bgra8unorm",
		isContextValid: true,
		supportsRetainedMesh: true,
		supportsInstancing: true,
		settings: { prewarm: true },
		_warmProgress: new WarmProgress(),
		_fog3d: null,
		tileLayerRenderers: new Map(),
		batchers: new Map([
			["quad", quad],
			["mesh", mesh],
		]),
		currentTint: new Color(255, 255, 255, 1),
		_transparentFlushing: false,
		_replayBlend: null,
		meshDepthActive: true,
		queued: [],
		queueTransparent(...args) {
			this.queued.push(args);
		},
		setBatcher(name) {
			return this.batchers.get(name);
		},
		getLightAtlas() {
			return ATLAS;
		},
		getCanvas() {
			return { width: 320, height: 240 };
		},
		_renderTargetPool: { reserve() {} },
	});
	renderer._advancedBlend = new WebGPUAdvancedBlend(renderer);
	return { renderer, quad, mesh };
}

/** point the cache at a target, the way `setRenderTarget` does per pass */
function bindTarget(renderer, format, sampleCount) {
	renderer.pipelineCache.format = format;
	renderer.pipelineCache.sampleCount = sampleCount;
}

/** let the warm-up queue run: it compiles a microtask after it is asked */
async function settle() {
	for (let i = 0; i < 10; i++) {
		await Promise.resolve();
	}
}

function makeEffect() {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const effect = new ShaderEffect({ shaderLanguage: "wgsl" }, { wgsl: BODY });
	warn.mockRestore();
	return effect;
}

const ATLAS = {
	getTexture() {
		return { width: 64, height: 32 };
	},
};

function makeMesh(overrides = {}) {
	return {
		originalVertices: new Float32Array([
			-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
		]),
		uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
		indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
		_indicesOriginal: new Uint16Array([0, 1, 2, 0, 2, 3]),
		_geometryVersion: 0,
		vertexCount: 4,
		// a mesh's texture is a TextureAtlas, which hands out its image
		texture: {
			id: "atlas",
			getTexture() {
				return { width: 64, height: 64 };
			},
		},
		alphaCutoff: 0,
		lit: false,
		cullBackFaces: true,
		rightHanded: false,
		depthTest: true,
		transparent: undefined,
		blendMode: "normal",
		postEffects: [],
		...overrides,
	};
}

/**
 * An `InstancedMesh` as the instanced draw path reads it: `makeMesh` plus the
 * per-instance records and their upload plan.
 * @param {object} [overrides] - fields to replace
 * @returns {object} the mesh
 */
function makeInstancedMesh(overrides = {}) {
	const layout = instanceRecordLayout(false, false);
	return makeMesh({
		cullBackFaces: false,
		instanceLayout: layout,
		instanceCount: 2,
		visibleInstanceCount: 2,
		instanceBuffer: new Float32Array((layout.stride / 4) * 2),
		instanceUpload() {
			return { full: true, first: 0, count: 2, revision: 1 };
		},
		clearInstanceDirty() {},
		_castsGroundShadow() {
			return true;
		},
		...overrides,
	});
}

describe("warm-up keys match the draw path (WebGPU)", () => {
	let renderer;
	let quad;

	beforeEach(() => {
		({ renderer, quad } = makeRenderer({ hdr: true }));
	});

	it("an effect alone on a sprite: the sprite's own draw", async () => {
		const effect = makeEffect();
		const sprite = { postEffects: [effect], blendMode: "additive" };
		renderer._warmPostEffects(sprite);
		await settle();
		const warmed = renderer.pipelinesBuilt();

		// drawn onto the canvas, and into the camera's half-float capture
		// when the camera runs a chain of its own
		for (const [format, samples] of [
			["bgra8unorm", 1],
			["rgba16float", 1],
		]) {
			bindTarget(renderer, format, samples);
			renderer.currentBlendMode = "additive";
			renderer.customShader = effect;
			quad.addQuad(ATLAS, 0, 0, 8, 8, 0, 0, 1, 1, 0xffffffff);
			quad.flush();
		}
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("a sprite chain: mid-chain into its ping-pong, last back onto the scene", async () => {
		const first = makeEffect();
		const second = makeEffect();
		const sprite = { postEffects: [first, second], blendMode: "normal" };
		renderer._warmPostEffects(sprite);
		await settle();
		const warmed = renderer.pipelinesBuilt();
		const source = {
			getMaterialBindGroup() {
				return {};
			},
		};
		// the order `endPostEffect` binds them in (pinned by the flow spec):
		// effect 1 into the 8-bit ping-pong, blending off ...
		bindTarget(renderer, "bgra8unorm", 1);
		quad.blitTexture(source, 0, 0, 320, 240, first, false);
		// ... and the last one back with the sprite's blend, onto the canvas
		// or into the camera's capture
		renderer.currentBlendMode = "normal";
		for (const format of ["bgra8unorm", "rgba16float"]) {
			bindTarget(renderer, format, 1);
			quad.blitTexture(source, 0, 0, 320, 240, second, true);
		}
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("a camera chain: either effect mid-chain or last", async () => {
		const bloom = makeEffect();
		const flash = makeEffect();
		const camera = {
			postEffects: [bloom, flash],
			_postEffectManaged: true,
			blendMode: "normal",
		};
		renderer._warmPostEffects(camera);
		await settle();
		const warmed = renderer.pipelinesBuilt();
		const source = {
			getMaterialBindGroup() {
				return {};
			},
		};
		for (const effect of [bloom, flash]) {
			// mid-chain: into the camera's half-float ping-pong
			bindTarget(renderer, "rgba16float", 1);
			quad.blitTexture(source, 0, 0, 320, 240, effect, false);
			// last: onto the canvas
			bindTarget(renderer, "bgra8unorm", 1);
			quad.blitTexture(source, 0, 0, 320, 240, effect, false);
		}
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("a camera over another one: its chain blended onto the canvas", async () => {
		const vignette = makeEffect();
		const minimap = {
			postEffects: [vignette],
			_postEffectManaged: true,
			blendMode: "normal",
		};
		renderer._warmPostEffects(minimap);
		await settle();
		const warmed = renderer.pipelinesBuilt();
		const source = {
			getMaterialBindGroup() {
				return {};
			},
		};
		bindTarget(renderer, "bgra8unorm", 1);
		renderer.currentBlendMode = "normal";
		quad.blitTexture(source, 0, 0, 320, 240, vignette, true);
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("a tile layer's own draw, with its blend mode", async () => {
		renderer._warmDraw({
			renderMode: "shader",
			orientation: "orthogonal",
			blendMode: "multiply",
		});
		await settle();
		const warmed = renderer.pipelinesBuilt();
		expect(warmed).toBeGreaterThan(0);
		const { key } = renderer._tileLayerRendererFor("orthogonal");
		for (const format of ["bgra8unorm", "rgba16float"]) {
			bindTarget(renderer, format, 1);
			renderer.pipelineCache.get(
				key,
				"triangle-list",
				"multiply",
				true,
				"none",
			);
		}
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("an effect hosted by a transparent mesh: the transparent pass", async () => {
		const effect = makeEffect();
		const host = makeMesh({
			postEffects: [effect],
			transparent: true,
			blendMode: "additive",
			cullBackFaces: false,
		});
		renderer._warmPostEffects(host);
		await settle();
		const warmed = renderer.pipelinesBuilt();
		expect(warmed).toBeGreaterThan(0);

		for (const format of ["bgra8unorm", "rgba16float"]) {
			bindTarget(renderer, format, 1);
			// the replay `flushTransparentPass` runs: blend and shader restored
			// from the queued entry
			renderer._transparentFlushing = true;
			renderer._replayBlend = "additive";
			renderer.customShader = effect;
			renderer.drawMesh(host, MODEL);
		}
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("an effect hosted by an opaque mesh: opaque now, blended once faded", async () => {
		const effect = makeEffect();
		// `transparent` left unset: opaque at full alpha, blended when faded
		const host = makeMesh({ postEffects: [effect], cullBackFaces: true });
		renderer._warmPostEffects(host);
		await settle();
		const warmed = renderer.pipelinesBuilt();

		bindTarget(renderer, "rgba16float", 1);
		renderer.customShader = effect;
		renderer.drawMesh(host, MODEL);
		expect(renderer.queued).toHaveLength(0);
		renderer._transparentFlushing = true;
		renderer._replayBlend = "normal";
		renderer.drawMesh(host, MODEL);
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("a mesh's own draw, without an effect", async () => {
		const host = makeMesh({ cullBackFaces: true, depthTest: false });
		renderer._warmDraw(host);
		await settle();
		const warmed = renderer.pipelinesBuilt();
		expect(warmed).toBeGreaterThan(0);
		bindTarget(renderer, "bgra8unorm", 1);
		renderer.customShader = undefined;
		renderer.drawMesh(host, MODEL);
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("an overlay's own draw: the transparent pass alone, biased", async () => {
		const host = makeMesh({ overlay: true, transparent: false });
		renderer._warmDraw(host);
		await settle();
		const warmed = renderer.pipelinesBuilt();
		expect(warmed).toBeGreaterThan(0);
		bindTarget(renderer, "bgra8unorm", 1);
		renderer.customShader = undefined;
		// queued for the transparent pass, whatever `transparent` says
		renderer.drawMesh(host, MODEL);
		expect(renderer.queued).toHaveLength(1);
		// and replayed there
		renderer._transparentFlushing = true;
		renderer._replayBlend = "normal";
		renderer.drawMesh(host, MODEL);
		expect(renderer.pipelinesBuilt()).toBe(warmed);
		// nothing was warmed for the opaque pass, where it is never drawn
		renderer._transparentFlushing = false;
		renderer._replayBlend = null;
		renderer.drawMesh(makeMesh({ transparent: false }), MODEL);
		expect(renderer.pipelinesBuilt()).toBe(warmed + 1);
	});

	it("a sprite's own draw, with its blend mode", async () => {
		const sprite = { blendMode: "multiply" };
		renderer._warmDraw(sprite);
		await settle();
		const warmed = renderer.pipelinesBuilt();
		for (const format of ["bgra8unorm", "rgba16float"]) {
			bindTarget(renderer, format, 1);
			renderer.customShader = undefined;
			renderer.currentBlendMode = "multiply";
			quad.addQuad(ATLAS, 0, 0, 8, 8, 0, 0, 1, 1, 0xffffffff);
			quad.flush();
		}
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	// the renderer draws a light through effects of its own, made the first
	// time a frame draws one: nothing attached them, so nothing warmed them,
	// and their pipelines were built inside that frame
	it("a light's own draw: its glow, and the darkness around a soft one", async () => {
		renderer.shaderLanguage = "wgsl";
		const light = new Light2d(0, 0, 16, 16, "#ffffff", 1);
		light.softness = 1;
		renderer._warmDraw(light);
		await settle();
		const warmed = renderer.pipelinesBuilt();
		expect(warmed).toBeGreaterThan(0);
		for (const format of ["bgra8unorm", "rgba16float"]) {
			bindTarget(renderer, format, 1);
			// the glow, in the light's own blend mode ("lighter", see
			// Light2d#draw), through the renderer's own draw
			renderer.currentBlendMode = "additive";
			renderer.customShader = undefined;
			renderer.drawLight(light);
			quad.flush();
			// the darkness, as `drawAmbientLight` draws it
			renderer.currentBlendMode = "normal";
			renderer.customShader = renderer._ambientShader;
			quad.addQuad(ATLAS, 0, 0, 8, 8, 0, 0, 1, 1, 0xffffffff);
			quad.flush();
		}
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("no darkness for a light with a hard edge, which the stage cuts out instead", async () => {
		renderer.shaderLanguage = "wgsl";
		const light = new Light2d(0, 0, 16, 16, "#ffffff", 1);
		renderer._warmDraw(light);
		await settle();
		expect(renderer.lightShader).toBeDefined();
		expect(renderer._ambientShader).toBeUndefined();
	});

	it("warms nothing for a container's own draw, or a camera's", async () => {
		renderer._warmDraw({ children: [], blendMode: "normal" });
		renderer._warmDraw({ _postEffectManaged: true, blendMode: "normal" });
		await settle();
		expect(renderer.pipelinesBuilt()).toBe(0);
	});

	it("follows a mesh's fog state into the key", async () => {
		renderer._fog3d = {
			color: [0, 0, 0],
			mode: 1,
			near: 0,
			invRange: 1,
			density: 0,
			heightAxis: [0, 0, 0],
			heightBase: 1,
		};
		const host = makeMesh();
		renderer._warmDraw(host);
		await settle();
		const warmed = renderer.pipelinesBuilt();
		bindTarget(renderer, "bgra8unorm", 1);
		renderer.drawMesh(host, MODEL);
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	describe("fog, as the stage's cameras will draw it", () => {
		const FOG = {
			color: [0, 0, 0],
			mode: 1,
			near: 0,
			invRange: 1,
			density: 0,
			heightAxis: [0, 0, 0],
			heightBase: 1,
		};
		/** a camera that installs `FOG` when it draws, or none */
		const camera = (fogged) => {
			return {
				_fog3dState() {
					return fogged ? FOG : null;
				},
			};
		};
		/** make the current stage's cameras these */
		const stageWith = (...cameras) => {
			return vi.spyOn(state, "current").mockReturnValue({
				cameras: new Map(
					cameras.map((c, i) => {
						return [`camera${i}`, c];
					}),
				),
			});
		};

		beforeEach(() => {
			renderer.shaderLanguage = "wgsl";
			// Between frames the renderer still holds the fog of the camera
			// that drew LAST. After a state change that is the previous
			// screen's: a loading screen, with none.
			renderer._fog3d = null;
		});

		afterEach(() => {
			vi.restoreAllMocks();
		});

		it("warms a fogged camera's variant while the renderer still holds none", async () => {
			stageWith(camera(true));
			const host = makeMesh();
			renderer._queueWarm(host);
			await settle();
			const warmed = renderer.pipelinesBuilt();
			expect(warmed).toBeGreaterThan(0);
			// the camera installs its fog as it starts drawing
			renderer._fog3d = FOG;
			bindTarget(renderer, "bgra8unorm", 1);
			renderer.drawMesh(host, MODEL);
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it("warms both variants for a fogged camera and a clear one", async () => {
			// a fogged 3D view with a clear minimap, say
			stageWith(camera(true), camera(false));
			const host = makeMesh();
			renderer._queueWarm(host);
			await settle();
			const warmed = renderer.pipelinesBuilt();
			bindTarget(renderer, "bgra8unorm", 1);
			for (const fog of [FOG, null]) {
				renderer._fog3d = fog;
				renderer.drawMesh(host, MODEL);
			}
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it("warms only the clear variant when no camera has fog", async () => {
			stageWith(camera(false));
			const host = makeMesh();
			renderer._queueWarm(host);
			await settle();
			const clear = renderer.pipelinesBuilt();
			renderer._fog3d = null;
			bindTarget(renderer, "bgra8unorm", 1);
			renderer.drawMesh(host, MODEL);
			expect(renderer.pipelinesBuilt()).toBe(clear);
			// and nothing was spent on a fogged one nobody will draw
			const { renderer: both } = makeRenderer({ hdr: true });
			both.shaderLanguage = "wgsl";
			both._fog3d = null;
			vi.restoreAllMocks();
			stageWith(camera(true), camera(false));
			both._queueWarm(makeMesh());
			await settle();
			expect(both.pipelinesBuilt()).toBeGreaterThan(clear);
		});
	});

	describe("an InstancedMesh", () => {
		it("its own draw, which used to be left to the first frame", async () => {
			const host = makeInstancedMesh({
				_castsGroundShadow() {
					return false;
				},
			});
			renderer._warmDraw(host);
			await settle();
			const warmed = renderer.pipelinesBuilt();
			expect(warmed).toBeGreaterThan(0);
			bindTarget(renderer, "bgra8unorm", 1);
			renderer.customShader = undefined;
			renderer.drawMesh(host, MODEL);
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it("its ground shadow, when it casts one", async () => {
			const host = makeInstancedMesh();
			renderer._warmDraw(host);
			await settle();
			const warmed = renderer.pipelinesBuilt();
			bindTarget(renderer, "bgra8unorm", 1);
			renderer.customShader = undefined;
			renderer.drawMesh(host, MODEL);
			renderer.batchers
				.get("mesh")
				.drawInstancedShadow(host, MODEL, 0xffffffff, makeMesh());
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it("its ground shadow, for one drawn without the depth test", async () => {
			// the shadow is drawn depth tested whatever the set's own
			// `depthTest`: the warm-up used to key it on the set's, and built a
			// pipeline nothing used while the first shadow built its own
			const host = makeInstancedMesh({ depthTest: false });
			renderer._warmDraw(host);
			await settle();
			bindTarget(renderer, "bgra8unorm", 1);
			renderer.customShader = undefined;
			renderer.drawMesh(host, MODEL);
			const beforeShadow = renderer.pipelinesBuilt();
			renderer.batchers
				.get("mesh")
				.drawInstancedShadow(host, MODEL, 0xffffffff, makeMesh());
			expect(renderer.pipelinesBuilt()).toBe(beforeShadow);
		});

		it("no shadow family for one that casts none", async () => {
			renderer._warmDraw(
				makeInstancedMesh({
					_castsGroundShadow() {
						return false;
					},
				}),
			);
			await settle();
			const without = renderer.pipelinesBuilt();
			const { renderer: other } = makeRenderer({ hdr: true });
			other._warmDraw(makeInstancedMesh());
			await settle();
			expect(other.pipelinesBuilt()).toBeGreaterThan(without);
		});
	});

	describe("a camera's built-in colour matrix", () => {
		afterEach(() => {
			vi.restoreAllMocks();
		});

		it("is made and warmed last in the camera's chain once the stage is built", async () => {
			renderer.shaderLanguage = "wgsl";
			// what `camera.colorMatrix.contrast(...)` leaves on a camera
			const camera = {
				postEffects: [],
				_postEffectManaged: true,
				blendMode: "normal",
				colorMatrix: new ColorMatrix().contrast(1.2),
				_colorMatrixEffect: null,
				_syncColorMatrixEffect: Camera2d.prototype._syncColorMatrixEffect,
			};
			vi.spyOn(state, "current").mockReturnValue({
				cameras: new Map([["default", camera]]),
			});
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			// the stage being entered: what a state switch runs
			renderer._queueWarm({ blendMode: "normal" });
			await renderer._whenWarmed();
			warn.mockRestore();
			// built before the frame rather than inside the camera's draw
			expect(camera._colorMatrixEffect).not.toBe(null);
			// and the camera's own list left as it was
			expect(camera.postEffects).toEqual([]);
			const warmed = renderer.pipelinesBuilt();
			const source = {
				getMaterialBindGroup() {
					return {};
				},
			};
			// last in the chain: onto the canvas
			bindTarget(renderer, "bgra8unorm", 1);
			quad.blitTexture(
				source,
				0,
				0,
				320,
				240,
				camera._colorMatrixEffect,
				false,
			);
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});
	});

	describe("a camera's colour matrix, after the stage is built", () => {
		afterEach(() => {
			vi.restoreAllMocks();
		});

		const gradedCamera = () => {
			const camera = {
				postEffects: [],
				_postEffectManaged: true,
				blendMode: "normal",
				colorMatrix: new ColorMatrix().contrast(1.2),
				_colorMatrixEffect: null,
				_syncColorMatrixEffect: Camera2d.prototype._syncColorMatrixEffect,
			};
			vi.spyOn(state, "current").mockReturnValue({
				cameras: new Map([["default", camera]]),
			});
			return camera;
		};

		it("is left alone by a sprite spawned during play", async () => {
			// a flush runs after every burst of addChild in play, and the
			// camera is not what changed
			renderer.shaderLanguage = "wgsl";
			const camera = gradedCamera();
			renderer._queueWarm({ blendMode: "normal" });
			await settle();
			expect(camera._colorMatrixEffect).toBe(null);
		});

		it("is warmed again when the camera itself changes", async () => {
			// an effect added to the camera moves the grading along its chain
			renderer.shaderLanguage = "wgsl";
			const camera = gradedCamera();
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			renderer._queueWarm(camera);
			await settle();
			warn.mockRestore();
			expect(camera._colorMatrixEffect).not.toBe(null);
		});
	});

	describe("what a state change waits on before it draws", () => {
		const drawMultiply = () => {
			for (const format of ["bgra8unorm", "rgba16float"]) {
				bindTarget(renderer, format, 1);
				renderer.customShader = undefined;
				renderer.currentBlendMode = "multiply";
				quad.addQuad(ATLAS, 0, 0, 8, 8, 0, 0, 1, 1, 0xffffffff);
				quad.flush();
			}
		};

		it("the pipelines its stage queued, until they are built", async () => {
			renderer.shaderLanguage = "wgsl";
			renderer._queueWarm({ blendMode: "multiply" });
			const ready = renderer._whenWarmed();
			expect(ready).toBeInstanceOf(Promise);
			// run now rather than left to the microtask: the stage is built
			expect(renderer.pipelineCache.pending.size).toBeGreaterThan(0);
			await ready;
			expect(renderer.pipelineCache.pending.size).toBe(0);
			// so the first frame finds what it draws with
			const warmed = renderer.pipelinesBuilt();
			drawMultiply();
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it("nothing, for a stage that queued nothing or has it all", async () => {
			renderer.shaderLanguage = "wgsl";
			expect(renderer._whenWarmed()).toBeUndefined();
			renderer._queueWarm({ blendMode: "multiply" });
			await renderer._whenWarmed();
			// the same stage, entered a second time
			renderer._queueWarm({ blendMode: "multiply" });
			expect(renderer._whenWarmed()).toBeUndefined();
		});
	});

	// the loading screen's own warm-up: whatever a scene holds, and however
	// late it is loaded, spawned or fogged, its first frame builds nothing
	describe("behind the loading screen", () => {
		const TARGETS = ["bgra8unorm", "rgba16float"];
		// as a `Camera3d` hands it to the renderer
		const FOG = {
			mode: 1,
			near: 10,
			invRange: 0.01,
			density: 0,
			color: [0.5, 0.5, 0.5],
			heightAxis: [0, 0, 0],
			heightBase: 1,
		};

		const prewarm = async () => {
			renderer.textureStore.warmMipmaps = () => {};
			await renderer.prewarm();
			await settle();
			renderer.customShader = undefined;
			return renderer.pipelinesBuilt();
		};

		// draw a mesh in the opaque pass, then as the transparent pass
		// replays it, onto each target and with and without fog
		const drawEverywhere = (host, blends = ["normal"]) => {
			for (const format of TARGETS) {
				bindTarget(renderer, format, 1);
				for (const fog of [null, FOG]) {
					renderer._fog3d = fog;
					renderer._transparentFlushing = false;
					renderer._replayBlend = null;
					renderer.drawMesh(host, MODEL);
					renderer._transparentFlushing = true;
					for (const blend of blends) {
						renderer._replayBlend = blend;
						renderer.drawMesh(host, MODEL);
					}
				}
			}
			renderer._fog3d = null;
			renderer._transparentFlushing = false;
			renderer._replayBlend = null;
		};

		it.each([
			["culled, as a glTF scene is", { rightHanded: true }],
			["culled, as a loaded OBJ model is", { rightHanded: false }],
			["two-sided", { cullBackFaces: false }],
		])("a mesh %s, opaque or faded, fogged or not", async (_, over) => {
			const warmed = await prewarm();
			drawEverywhere(makeMesh(over));
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it.each([
			["an overlay", { overlay: true, rightHanded: true }],
			["a glow over everything", { depthTest: false, cullBackFaces: false }],
		])("%s, in both of the blend modes it comes in", async (_, over) => {
			const warmed = await prewarm();
			drawEverywhere(makeMesh({ transparent: true, ...over }), [
				"normal",
				"additive",
			]);
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it.each([
			[false, false],
			[true, false],
			[false, true],
			[true, true],
		])(
			"an instanced set, colours %s and data %s",
			async (hasColor, hasData) => {
				const warmed = await prewarm();
				const layout = instanceRecordLayout(hasColor, hasData);
				drawEverywhere(
					makeInstancedMesh({
						instanceLayout: layout,
						instanceBuffer: new Float32Array((layout.stride / 4) * 2),
					}),
				);
				expect(renderer.pipelinesBuilt()).toBe(warmed);
			},
		);

		it("a mask, and a gradient drawn through a shape", async () => {
			const warmed = await prewarm();
			for (const format of TARGETS) {
				bindTarget(renderer, format, 1);
				for (const [family, stencil] of [
					["primitive", "grow"],
					["primitive", "shrink"],
					["primitive", "trim"],
					["primitive", "mark"],
					["primitive", "test"],
					["quad", "test"],
				]) {
					renderer.pipelineCache.get(
						family,
						"triangle-list",
						"normal",
						true,
						stencil,
					);
				}
			}
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it("a glowing trail", async () => {
			const warmed = await prewarm();
			for (const format of TARGETS) {
				bindTarget(renderer, format, 1);
				renderer.pipelineCache.get(
					"primitive",
					"triangle-list",
					"additive",
					true,
					"none",
				);
			}
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it("what a plugin's batcher draws, though added with the stage", async () => {
			await prewarm();
			const key = renderer.pipelineCache.registerShader("// plugin", {
				bindGroupLayouts: [],
				vertexLayoutKey: "quad",
				label: "plugin",
			});
			renderer.batchers.set("plugin", { shaderKey: key });
			// what a state change waits on before the stage's first frame
			await renderer._whenWarmed();
			const warmed = renderer.pipelinesBuilt();
			for (const format of TARGETS) {
				bindTarget(renderer, format, 1);
				renderer.pipelineCache.get(
					key,
					"triangle-list",
					"normal",
					true,
					"none",
				);
			}
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it("a sprite", async () => {
			const warmed = await prewarm();
			for (const format of TARGETS) {
				bindTarget(renderer, format, 1);
				for (const blend of ["normal", "additive"]) {
					renderer.currentBlendMode = blend;
					quad.addQuad(ATLAS, 0, 0, 8, 8, 0, 0, 1, 1, 0xffffffff);
					quad.flush();
				}
			}
			expect(renderer.pipelinesBuilt()).toBe(warmed);
		});

		it.each(["orthogonal", "isometric", "staggered", "hexagonal"])(
			"the layers of an %s map",
			async (orientation) => {
				const warmed = await prewarm();
				const { key } = renderer._tileLayerRendererFor(orientation);
				for (const format of TARGETS) {
					bindTarget(renderer, format, 1);
					renderer.pipelineCache.get(
						key,
						"triangle-list",
						"normal",
						true,
						"none",
					);
				}
				expect(renderer.pipelinesBuilt()).toBe(warmed);
			},
		);

		it("a preloaded effect, on a sprite or hosted by a mesh", async () => {
			const effect = makeEffect();
			shaderList.__glow = effect;
			try {
				const warmed = await prewarm();
				for (const format of TARGETS) {
					bindTarget(renderer, format, 1);
					renderer.currentBlendMode = "normal";
					renderer.customShader = effect;
					quad.addQuad(ATLAS, 0, 0, 8, 8, 0, 0, 1, 1, 0xffffffff);
					quad.flush();
					for (const fog of [null, FOG]) {
						renderer._fog3d = fog;
						renderer.customShader = effect;
						renderer.drawMesh(makeMesh(), MODEL);
					}
				}
				expect(renderer.pipelinesBuilt()).toBe(warmed);
			} finally {
				renderer._fog3d = null;
				delete shaderList.__glow;
			}
		});

		it("builds nothing again on a later preload", async () => {
			const warmed = await prewarm();
			expect(warmed).toBeGreaterThan(0);
			expect(await prewarm()).toBe(warmed);
		});

		it("counts each pipeline as it compiles, and none on a later preload", async () => {
			const shares = [];
			const stop = renderer._warmProgress.watch((share) => {
				shares.push(share);
			});
			const warmed = await prewarm();
			// all of them asked for, then one step for each
			expect(shares[0]).toBe(0);
			expect(shares.at(-1)).toBe(1);
			expect(new Set(shares).size).toBe(warmed + 1);
			await prewarm();
			stop();
			expect(shares).toHaveLength(warmed + 1);
		});
	});

	it("a blend mode that needs a shader: the draw apart, then the mix", async () => {
		renderer.shaderLanguage = "wgsl";
		renderer._advancedBlend.createTarget = () => {
			return {
				getMaterialBindGroup() {
					return {};
				},
			};
		};
		renderer._queueWarm(makeMesh({ blendMode: "overlay" }));
		await settle();
		const { target, effect } = renderer._advancedBlend;
		expect(target).toBeDefined();
		const warmed = renderer.pipelinesBuilt();
		expect(warmed).toBeGreaterThan(1);
		bindTarget(renderer, "bgra8unorm", 1);
		renderer.pipelineCache.get("quad", "triangle-list", "overlay", true);
		quad.blitTexture(target, 0, 0, 320, 240, effect, true);
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("the tone curve: last in the camera chain, onto the canvas", async () => {
		renderer.shaderLanguage = "wgsl";
		renderer._toneMapEffect = new ToneMappingEffect(renderer, { mode: "aces" });
		renderer._warmToneMap();
		await settle();
		const warmed = renderer.pipelinesBuilt();
		expect(warmed).toBe(1);
		bindTarget(renderer, "bgra8unorm", 1);
		quad.blitTexture(
			{
				getMaterialBindGroup() {
					return {};
				},
			},
			0,
			0,
			320,
			240,
			renderer._toneMapEffect,
			false,
		);
		expect(renderer.pipelinesBuilt()).toBe(warmed);
	});

	it("only warms the canvas when the camera's targets share its format", async () => {
		({ renderer } = makeRenderer({ hdr: false }));
		const effect = makeEffect();
		renderer._warmPostEffects({ postEffects: [effect], blendMode: "normal" });
		await settle();
		// one target shape, so one pipeline
		expect(renderer.pipelinesBuilt()).toBe(1);
	});
});
