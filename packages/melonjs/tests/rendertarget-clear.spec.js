/**
 * `RenderTarget#clear`, on each kind of render target by itself: what it
 * leaves in the target, and, on WebGPU, which can only clear a target as a
 * pass opens on it, when it happens. The frames of a game are in
 * `target-clear-frames.spec.js`.
 */
import "./helpers/webgpu-globals.js";
import { beforeEach, describe, expect, it } from "vitest";
import {
	CanvasRenderTarget,
	Color,
	RenderTarget,
	video,
	WebGPURenderer,
} from "../src/index.js";
import { clearValueOf } from "../src/video/rendertarget/clearvalue.ts";
import WebGLRenderTarget from "../src/video/rendertarget/webglrendertarget.js";
import WebGPURenderTarget from "../src/video/rendertarget/webgpurendertarget.js";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";
import { withScreen } from "./helpers/webgpu-screen.js";

const SIZE = 8;

/** every pixel of a target the same, and which one it is */
function onlyPixel({ data }) {
	const first = Array.from(data.subarray(0, 4));
	for (let i = 0; i < data.length; i += 4) {
		expect(Array.from(data.subarray(i, i + 4))).toEqual(first);
	}
	return first;
}

function near(actual, expected) {
	for (let i = 0; i < 4; i++) {
		expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(1);
	}
}

describe("the value a GPU clear writes", () => {
	it("is transparent with no color", () => {
		expect(clearValueOf()).toEqual([0, 0, 0, 0]);
	});

	it("is the color, multiplied by its alpha", () => {
		expect(clearValueOf(new Color(255, 0, 255))).toEqual([1, 0, 1, 1]);
		expect(clearValueOf(new Color(255, 0, 0, 0.5))).toEqual([0.5, 0, 0, 0.5]);
	});

	it("reads a CSS color", () => {
		expect(clearValueOf("#00ff00")).toEqual([0, 1, 0, 1]);
		expect(clearValueOf("rgba(0,0,0,0)")).toEqual([0, 0, 0, 0]);
	});

	it("is the color as it is when opaque", () => {
		expect(clearValueOf(new Color(255, 0, 0, 0.5), true)).toEqual([1, 0, 0, 1]);
		expect(clearValueOf("rgba(255,0,0,0.5)", true)).toEqual([1, 0, 0, 1]);
	});

	it("does not follow the color afterwards, nor change it", () => {
		const color = new Color(255, 0, 0, 0.5);
		const value = clearValueOf(color);
		color.setColor(0, 0, 255, 1);
		expect(value).toEqual([0.5, 0, 0, 0.5]);
		clearValueOf(color);
		expect(Array.from(color.toArray())).toEqual([0, 0, 1, 1]);
	});
});

describe("RenderTarget#clear (the base class)", () => {
	it("names the class that lacks it, with or without a color", () => {
		class Mine extends RenderTarget {}
		const target = new Mine();
		expect(() => {
			target.clear();
		}).toThrow("Mine does not implement clear()");
		expect(() => {
			target.clear(new Color(255, 0, 0));
		}).toThrow("Mine does not implement clear(#FF0000)");
	});
});

describe("CanvasRenderTarget#clear", () => {
	let target;
	const pixel = () => {
		return onlyPixel(target.getImageData(0, 0, SIZE, SIZE));
	};

	beforeEach(() => {
		target = new CanvasRenderTarget(SIZE, SIZE);
		target.context.fillStyle = "#0000ff";
		target.context.fillRect(0, 0, SIZE, SIZE);
	});

	it("leaves it transparent with no color", () => {
		target.clear();
		expect(pixel()).toEqual([0, 0, 0, 0]);
	});

	it("leaves it the color, as a Color or a CSS color", () => {
		target.clear(new Color(255, 0, 0));
		expect(pixel()).toEqual([255, 0, 0, 255]);
		target.clear("#00ff00");
		expect(pixel()).toEqual([0, 255, 0, 255]);
	});

	it("replaces what was there with a half transparent color", () => {
		target.clear(new Color(255, 0, 0, 0.5));
		near(pixel(), [255, 0, 0, 128]);
	});

	it("covers it all whatever was set to draw, and leaves that as it was", () => {
		const { context } = target;
		context.fillStyle = "#123456";
		context.globalAlpha = 0.25;
		context.globalCompositeOperation = "destination-over";
		context.translate(5, 5);
		target.clear("#ff0000");
		expect(pixel()).toEqual([255, 0, 0, 255]);
		expect(context.fillStyle).toBe("#123456");
		expect(context.globalAlpha).toBe(0.25);
		expect(context.globalCompositeOperation).toBe("destination-over");
		// `clear()` always put the transform back to none
		expect(context.getTransform().isIdentity).toBe(true);
	});
});

for (const [name, backend] of GPU_BACKENDS) {
	describe(`a GPU target's clear, in pixels (${name})`, () => {
		const getApp = useGPUApp(backend, 32);
		const make = (renderer, samples) => {
			return backend === video.WEBGPU
				? new WebGPURenderTarget(renderer, SIZE, SIZE, {
						sampleCount: Math.max(samples, 1),
						format: "rgba8unorm",
					})
				: new WebGLRenderTarget(renderer.gl, SIZE, SIZE, { samples });
		};

		for (const samples of [0, 4]) {
			it(`holds the color last cleared to, ${samples} samples`, async (ctx) => {
				const { renderer } = getApp(ctx);
				const target = make(renderer, samples);
				const cleared = async (...args) => {
					target.clear(...args);
					return onlyPixel(await target.toImageData());
				};
				expect(await cleared("#ff0000")).toEqual([255, 0, 0, 255]);
				expect(await cleared(new Color(0, 0, 255))).toEqual([0, 0, 255, 255]);
				// a target holds its colors multiplied by their alpha, and reading
				// them back gives them as they were
				near(await cleared(new Color(200, 0, 0, 0.5)), [200, 0, 0, 128]);
				expect(await cleared()).toEqual([0, 0, 0, 0]);
				target.destroy();
				renderer.flush();
			});
		}
	});
}

/**
 * The renderer's real methods over a device that records the passes opened:
 * what each starts from, on which target.
 */
function makeRenderer() {
	const passes = [];
	const log = [];
	let made = 0;
	const texture = (label) => {
		return {
			label,
			destroy() {},
			createView() {
				return { texture: label };
			},
		};
	};
	const canvas = { width: SIZE, height: SIZE };
	const renderer = Object.create(WebGPURenderer.prototype);
	Object.assign(renderer, {
		passes,
		log,
		preferredFormat: "bgra8unorm",
		canvasFormat: "bgra8unorm",
		canvasSampleCount: 1,
		commandEncoder: null,
		renderPass: null,
		pendingStencilClear: false,
		pendingDepthClear: false,
		meshDepthActive: false,
		viewportRect: null,
		renderState: { _scissorActive: false },
		maskLevel: 0,
		uniformRing: null,
		currentFrameBinding: null,
		pipelineCache: { inFrame: false },
		batchers: new Map(),
		retiredTextures: [],
		retiredViews: [],
		createDepthTexture() {
			this.depthTexture = texture("depth");
		},
		applyViewport() {},
		_applyScissor() {},
		getCanvas() {
			return canvas;
		},
		context: {
			getCurrentTexture() {
				return texture(`canvas ${++made}`);
			},
		},
		device: {
			createTexture({ label }) {
				return texture(label);
			},
			createCommandEncoder() {
				return {
					beginRenderPass({ colorAttachments, depthStencilAttachment }) {
						const [{ view, loadOp, clearValue }] = colorAttachments;
						passes.push({
							on: view.texture,
							loadOp,
							clearValue,
							stencil: depthStencilAttachment.stencilLoadOp,
						});
						log.push(`open ${loadOp}`);
						return {
							setStencilReference() {},
							end() {
								log.push("end");
							},
						};
					},
					finish() {},
				};
			},
			queue: {
				submit() {
					log.push("submit");
				},
			},
		},
		currentBatcher: {
			queued: 0,
			flush() {
				if (this.queued > 0) {
					this.queued = 0;
					renderer.ensurePass();
					log.push("draw");
				}
			},
		},
	});
	return withScreen(renderer);
}

describe("when a WebGPU target is cleared", () => {
	let renderer;
	let offscreen;
	const draw = () => {
		renderer.currentBatcher.queued++;
		renderer.currentBatcher.flush();
	};

	beforeEach(() => {
		renderer = makeRenderer();
		offscreen = new WebGPURenderTarget(renderer, SIZE, SIZE);
	});

	for (const kind of ["an offscreen target", "the screen"]) {
		describe(kind, () => {
			let target;
			let other;

			beforeEach(() => {
				const screen = renderer.screenTarget;
				[target, other] =
					kind === "the screen" ? [screen, offscreen] : [offscreen, screen];
				renderer.setRenderTarget(target);
			});

			it("waits for something to be drawn", () => {
				target.clear("#ff0000");
				expect(renderer.passes).toHaveLength(0);
				draw();
				expect(renderer.passes).toHaveLength(1);
				expect(renderer.passes[0]).toMatchObject({
					loadOp: "clear",
					clearValue: [1, 0, 0, 1],
				});
			});

			it("happens once: the next pass keeps what is there", () => {
				target.clear();
				draw();
				renderer.endPass();
				draw();
				expect(renderer.log).toEqual([
					"open clear",
					"draw",
					"end",
					"open load",
					"draw",
				]);
			});

			it("is kept while something else is drawn into", () => {
				target.clear("#00ff00");
				renderer.setRenderTarget(other);
				draw();
				expect(renderer.passes[0].loadOp).toBe("load");
				renderer.setRenderTarget(target);
				draw();
				expect(renderer.passes[1]).toMatchObject({
					loadOp: "clear",
					clearValue: [0, 1, 0, 1],
				});
			});

			it("does not clear the other target", () => {
				target.clear("#ff0000");
				other.clear("#0000ff");
				draw();
				renderer.setRenderTarget(other);
				draw();
				expect(
					renderer.passes.map((pass) => {
						return pass.clearValue;
					}),
				).toEqual([
					[1, 0, 0, 1],
					[0, 0, 1, 1],
				]);
			});

			it("is to the last color asked for", () => {
				target.clear("#ff0000");
				target.clear("#0000ff");
				draw();
				expect(renderer.passes).toHaveLength(1);
				expect(renderer.passes[0].clearValue).toEqual([0, 0, 1, 1]);
			});

			it("comes after what was drawn before it, queued draws included", () => {
				draw();
				renderer.currentBatcher.queued++;
				target.clear();
				draw();
				expect(renderer.log).toEqual([
					"open load",
					"draw",
					"draw",
					"end",
					"open clear",
					"draw",
				]);
			});

			it("is done by the flush when nothing was drawn", () => {
				target.clear("#ff0000");
				renderer.flush();
				expect(renderer.log).toEqual(["open clear", "end", "submit"]);
				expect(target.pendingClear).toBe(null);
			});

			it("a color changed after the call does not change it", () => {
				const color = new Color(255, 0, 0);
				target.clear(color);
				color.setColor(0, 255, 0);
				draw();
				expect(renderer.passes[0].clearValue).toEqual([1, 0, 0, 1]);
			});
		});
	}

	it("clearing a target that is not drawn into leaves the open pass alone", () => {
		draw();
		offscreen.clear();
		draw();
		expect(renderer.log).toEqual(["open load", "draw", "draw"]);
	});

	it("opens no pass when nothing was cleared nor drawn", () => {
		renderer.setRenderTarget(offscreen);
		renderer.setRenderTarget(null);
		renderer.flush();
		expect(renderer.log).toEqual([]);
	});

	it("leaves the mask data alone, which every target shares", () => {
		renderer.setRenderTarget(offscreen);
		offscreen.clear();
		draw();
		expect(renderer.passes[0].stencil).toBe("load");
	});

	it("a frame that is dropped takes the clear of the screen with it", () => {
		renderer.screenTarget.clear("#ff0000");
		renderer.abandonFrame();
		draw();
		expect(renderer.passes[0].loadOp).toBe("load");
	});

	it("the screen has one texture a frame, and a new one the next", () => {
		draw();
		renderer.endPass();
		draw();
		renderer.flush();
		draw();
		expect(
			renderer.passes.map((pass) => {
				return pass.on;
			}),
		).toEqual(["canvas 1", "canvas 1", "canvas 2"]);
	});

	it("asks for the canvas's texture only once the canvas is drawn into", () => {
		renderer.screenTarget.clear();
		renderer.setRenderTarget(offscreen);
		draw();
		renderer.setRenderTarget(null);
		draw();
		expect(
			renderer.passes.map((pass) => {
				return pass.on;
			}),
		).toEqual(["melonJS render target", "canvas 1"]);
	});
});
