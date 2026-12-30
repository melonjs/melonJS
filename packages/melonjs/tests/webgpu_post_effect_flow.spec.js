import "./helpers/webgpu-globals.js";
import { beforeEach, describe, expect, it } from "vitest";
import { Color, Matrix3d } from "../src/index.js";
import PostEffects from "../src/video/gpu/posteffects.ts";
import RenderTargetPool from "../src/video/rendertarget/render_target_pool.js";
import WebGPURenderer from "../src/video/webgpu/webgpu_renderer.js";
import { withScreen } from "./helpers/webgpu-screen.js";

/**
 * The pooled post-effect CONTROL FLOW, exercised through the REAL
 * beginPostEffect/endPostEffect prototype methods on a bare renderer whose
 * primitives (setRenderTarget/toFrameTexture/blitEffect/clipRect/…) record
 * into a log. This pins the ordering laws the WebGL parity depends on:
 * pool targets fetched BEFORE pool.end(), camera-vs-sprite capture points,
 * ping-pong clears, the camera viewport scissor bracket, and the per-depth
 * projection stack.
 */
describe("WebGPU post-effect control flow (recorded primitives)", () => {
	let renderer;
	let log;
	// the alpha each blit composites at, by effect
	let alphas;

	function fakeTarget(name) {
		return {
			name,
			width: 320,
			height: 200,
			pendingClear: null,
			resize(w, h) {
				this.width = w;
				this.height = h;
			},
			clear() {
				log.push(`clear:${name}`);
			},
			bind() {},
			unbind() {},
			destroy() {},
			getMaterialBindGroup() {
				return { rt: this.name };
			},
		};
	}

	function makeEffect(overrides = {}) {
		return {
			enabled: true,
			_screenTextureUniforms: [],
			...overrides,
		};
	}

	function makeRenderable(effects, options = {}) {
		return {
			postEffects: effects,
			_postEffectManaged: options.camera === true,
			isDefault: options.isDefault === true,
			screenX: options.screenX ?? 10,
			screenY: options.screenY ?? 20,
			width: options.width ?? 180,
			height: options.height ?? 100,
		};
	}

	beforeEach(() => {
		log = [];
		alphas = [];
		let targetCount = 0;
		renderer = Object.create(WebGPURenderer.prototype);
		Object.assign(renderer, {
			customShader: undefined,
			_postEffects: new PostEffects(renderer),
			// no draw is waiting to be blended
			_advancedBlend: {
				drain() {
					return false;
				},
			},
			// the opacity drawn at now
			alpha: 1,
			globalAlpha() {
				return this.alpha;
			},
			// where each renderable with a chain is, for its passes
			// (Renderer#_setEffectSpace)
			_effectSpaces: new WeakMap(),
			_effectScales: new WeakMap(),
			_chainSpace: null,
			_chainScale: null,
			projectionMatrix: new Matrix3d(),
			backgroundColor: new Color(16, 32, 48),
			currentBatcher: null,
			device: {},
			_renderTargetPool: new RenderTargetPool(() => {
				return fakeTarget(`rt${targetCount++}`);
			}),
			getCanvas() {
				return { width: 320, height: 200 };
			},
			save() {
				log.push("save");
			},
			restore() {
				log.push("restore");
			},
			setRenderTarget(target) {
				this.currentRenderTarget = target ?? this.screenTarget;
				log.push(`target:${target?.name ?? "canvas"}`);
			},
			settleRenderTarget() {},
			// what waits for the end of a target: drawn while it is still there,
			// and only when there is one
			flushTransparentPass() {
				log.push(`drain:${this.currentRenderTarget.name}`);
			},
			toFrameTexture() {
				log.push(`capture:${this.currentRenderTarget?.name ?? "canvas"}`);
			},
			blitEffect(source, x, y, w, h, effect, keepBlend, alpha = 1) {
				log.push(
					`blit:${source.name}→${effect.name}:keep=${keepBlend === true}`,
				);
				alphas.push(`${effect.name}@${alpha}`);
			},
			clipRect(x, y, w, h) {
				log.push(`clip:${x},${y},${w},${h}`);
			},
			// the clip saved by the pass's own save(): none by default
			renderState: {
				saved: null,
				peekScissor() {
					return this.saved;
				},
			},
			setScissorRect(x, y, w, h) {
				log.push(`scissor:${x},${y},${w},${h}`);
			},
			disableScissor() {
				log.push("descissor");
			},
			setGlobalAlpha() {},
			setBlendMode() {},
			pushFrameGlobals() {
				log.push("pushGlobals");
			},
		});
		withScreen(renderer);
	});

	it("camera chain: capture-before-retarget, viewport clip, ping-pong clears, replace blit", () => {
		const fx1 = makeEffect({
			name: "fx1",
			_screenTextureUniforms: [{ name: "screen_texture" }],
		});
		const fx2 = makeEffect({ name: "fx2" });
		const camera = makeRenderable([fx1, fx2], { camera: true });

		expect(renderer.beginPostEffect(camera)).toBe(true);
		expect(renderer._postEffects.depth).toBe(1);
		log.push("---scene---");
		renderer.endPostEffect(camera);

		expect(log).toEqual([
			"save",
			// camera offscreen pass opens cleared
			"target:rt0",
			"descissor",
			"clear:rt0",
			"---scene---",
			"drain:rt0",
			// the camera "screen" is the still-active offscreen target
			"capture:rt0",
			// non-default camera: composite clipped to its viewport
			"clip:10,20,180,100",
			"target:canvas",
			// ping-pong: intermediate blit into a CLEARED pool target,
			// blending replaced; final blit onto the parent, still replaced
			// for cameras (fully composited content)
			"target:rt1",
			"clear:rt1",
			"blit:rt0→fx1:keep=false",
			"target:canvas",
			"blit:rt1→fx2:keep=false",
			"descissor",
			"restore",
			"pushGlobals",
		]);
		expect(renderer._postEffects.depth).toBe(0);
	});

	it("sprite chain: transparent clear, capture AFTER the parent retarget, final blit keeps blending", () => {
		const fx = makeEffect({
			name: "fx",
			_screenTextureUniforms: [{ name: "screen_texture" }],
		});
		const fx2 = makeEffect({ name: "fx2" });
		const sprite = makeRenderable([fx, fx2]);

		renderer.beginPostEffect(sprite);
		log.push("---sprite---");
		renderer.endPostEffect(sprite);

		// the sprite's "screen" is everything BEHIND it: captured from the
		// parent (canvas), after the retarget
		const captureIndex = log.indexOf("capture:canvas");
		const retargetIndex = log.indexOf("target:canvas");
		expect(captureIndex).toBeGreaterThan(retargetIndex);
		// sprite offscreen pass clears (transparent — no bg value recorded)
		expect(log.slice(1, 4)).toEqual(["target:rt0", "descissor", "clear:rt0"]);
		// the final blit composites WITH blending (transparent texels must
		// not overwrite the scene)
		expect(log.at(-3)).toBe("blit:rt1→fx2:keep=true");
	});

	it("a sprite chain lands at the opacity it began under, by its last blit only", () => {
		const sprite = makeRenderable([
			makeEffect({ name: "a" }),
			makeEffect({ name: "b" }),
			makeEffect({ name: "c" }),
		]);
		// drawn at 0.3: its content goes into the pass opaque
		renderer.alpha = 0.3;
		renderer.beginPostEffect(sprite);
		renderer.endPostEffect(sprite);
		// the ping-pong passes stay whole; the composite onto the parent fades
		expect(alphas).toEqual(["a@1", "b@1", "c@0.3"]);
	});

	it("a sprite chain composites inside the clip it began under, its passes whole", () => {
		const sprite = makeRenderable([
			makeEffect({ name: "a" }),
			makeEffect({ name: "b" }),
		]);
		// drawn inside a clip: a minimap camera's view, a clipping container
		renderer.renderState.saved = [5, 6, 70, 80];
		renderer.beginPostEffect(sprite);
		renderer.endPostEffect(sprite);
		const clip = log.indexOf("scissor:5,6,70,80");
		// after the pass between the two effects, right before the composite
		expect(clip).toBeGreaterThan(log.indexOf("blit:rt0→a:keep=false"));
		expect(log[clip + 1]).toBe("blit:rt1→b:keep=true");
	});

	it("so does one effect drawn into a target of its own", () => {
		const panel = makeRenderable([makeEffect({ name: "solo" })]);
		panel.postEffectNeedsCapture = true;
		renderer.renderState.saved = [5, 6, 70, 80];
		renderer.beginPostEffect(panel);
		renderer.endPostEffect(panel);
		const clip = log.indexOf("scissor:5,6,70,80");
		expect(clip).toBeGreaterThan(-1);
		expect(log[clip + 1]).toBe("blit:rt0→solo:keep=true");
	});

	it("a camera's chain clips to its own view, not to what it began under", () => {
		const camera = makeRenderable(
			[makeEffect({ name: "c1" }), makeEffect({ name: "c2" })],
			{ camera: true },
		);
		renderer.renderState.saved = [5, 6, 70, 80];
		renderer.beginPostEffect(camera);
		renderer.endPostEffect(camera);
		expect(
			log.some((entry) => {
				return entry.startsWith("scissor:");
			}),
		).toBe(false);
	});

	it("a camera's chain composites whole, whatever the alpha it began under", () => {
		const camera = makeRenderable(
			[makeEffect({ name: "c1" }), makeEffect({ name: "c2" })],
			{ camera: true },
		);
		renderer.alpha = 0.3;
		renderer.beginPostEffect(camera);
		renderer.endPostEffect(camera);
		expect(alphas).toEqual(["c1@1", "c2@1"]);
	});

	it("a sprite chain inside another lands at its own opacity", () => {
		const outer = makeRenderable([
			makeEffect({ name: "o1" }),
			makeEffect({ name: "o2" }),
		]);
		const inner = makeRenderable([
			makeEffect({ name: "i1" }),
			makeEffect({ name: "i2" }),
		]);
		renderer.alpha = 0.5;
		renderer.beginPostEffect(outer);
		// inside the outer pass: drawn at its own opacity
		renderer.alpha = 0.25;
		renderer.beginPostEffect(inner);
		renderer.endPostEffect(inner);
		renderer.endPostEffect(outer);
		expect(alphas).toEqual(["i1@1", "i2@0.25", "o1@1", "o2@0.5"]);
	});

	it("nesting: a sprite pass inside a camera pass restores the camera's projection slot", () => {
		const cameraFx = [makeEffect({ name: "c1" }), makeEffect({ name: "c2" })];
		const spriteFx = [makeEffect({ name: "s1" }), makeEffect({ name: "s2" })];
		const camera = makeRenderable(cameraFx, { camera: true });
		const sprite = makeRenderable(spriteFx);

		renderer.projectionMatrix.translate(7, 0, 0);
		const cameraProjection = renderer.projectionMatrix.clone();

		renderer.beginPostEffect(camera);
		renderer.projectionMatrix.identity();
		renderer.beginPostEffect(sprite);
		expect(renderer._postEffects.depth).toBe(2);
		renderer.endPostEffect(sprite);
		expect(renderer._postEffects.depth).toBe(1);
		renderer.endPostEffect(camera);

		expect(renderer._postEffects.depth).toBe(0);
		// the OUTER slot restored the camera's projection, not the sprite's
		expect(renderer.projectionMatrix.equals(cameraProjection)).toBe(true);
	});

	it("the single-effect non-camera case takes the fast path (no pool, no bracket)", () => {
		const fx = makeEffect({ name: "solo" });
		const sprite = makeRenderable([fx]);
		expect(renderer.beginPostEffect(sprite)).toBe(false);
		expect(renderer.customShader).toBe(fx);
		expect(log).toEqual([]);
		renderer.endPostEffect(sprite);
		expect(log).toEqual([]);
	});

	// A renderable that draws with primitives cannot use that fast path: the
	// primitive batcher never reads `customShader`, so its one effect would
	// apply to nothing. `postEffectNeedsCapture` sends it through the pool
	// instead, and BOTH ends have to agree, since a `begin` that opens a target
	// an `end` declines to resolve draws the renderable into a buffer nobody
	// reads and it disappears.
	it("postEffectNeedsCapture sends a single effect through the pool instead", () => {
		const fx = makeEffect({ name: "solo" });
		const bar = makeRenderable([fx]);
		bar.postEffectNeedsCapture = true;

		expect(renderer.beginPostEffect(bar)).toBe(true);
		expect(renderer.customShader).toBeUndefined();
		log.push("---content---");
		renderer.endPostEffect(bar);

		expect(log).toEqual([
			"save",
			// a sprite-style pass opens on a transparent clear, unscissored
			"target:rt0",
			"descissor",
			"clear:rt0",
			"---content---",
			"drain:rt0",
			// back to the parent, then the one effect blits straight across
			// with no ping-pong, keeping the blend for non-camera content
			"target:canvas",
			"blit:rt0→solo:keep=true",
			"restore",
			"pushGlobals",
		]);
	});

	it("both ends agree, so the pass depth comes back to where it started", () => {
		const bar = makeRenderable([makeEffect({ name: "solo" })]);
		bar.postEffectNeedsCapture = true;
		expect(renderer._postEffects.depth).toBe(0);
		renderer.beginPostEffect(bar);
		expect(renderer._postEffects.depth).toBe(1);
		renderer.endPostEffect(bar);
		expect(renderer._postEffects.depth).toBe(0);
	});

	it("leaves a renderable that has not opted in on the fast path", () => {
		const fx = makeEffect({ name: "solo" });
		const sprite = makeRenderable([fx]);
		sprite.postEffectNeedsCapture = false;
		expect(renderer.beginPostEffect(sprite)).toBe(false);
		expect(renderer.customShader).toBe(fx);
		expect(log).toEqual([]);
		renderer.endPostEffect(sprite);
		expect(log).toEqual([]);
	});

	it("disabled effects are filtered before any pooling decision", () => {
		const sprite = makeRenderable([
			makeEffect({ name: "off", enabled: false }),
		]);
		expect(renderer.beginPostEffect(sprite)).toBe(false);
		expect(renderer.customShader).toBeUndefined();
	});
});
