import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Application, GlowEffect, video } from "../src/index.js";
import FirstDraws from "../src/video/webgl/utils/firstdraws.js";

// a driver finishes a shader on its first draw, so every shader is drawn once
// behind the loading screen, off the canvas
describe("WebGL first draws", () => {
	let app;
	let renderer;

	beforeAll(async () => {
		app = new Application(64, 64, {
			parent: "screen",
			renderer: video.WEBGL,
			prewarm: false,
		});
		await app.init?.();
		renderer = app.renderer;
	});

	afterAll(() => {
		app?.destroy?.();
	});

	const webgl = (ctx) => {
		if (!renderer.gl) {
			ctx.skip();
		}
		return renderer.gl;
	};

	const queued = (batcher) => {
		const draws = new FirstDraws(renderer);
		renderer.batchers.get(batcher).queueFirstDraws(draws);
		return draws;
	};

	it("covers every shader a batcher has built, in the states it draws them in", (ctx) => {
		webgl(ctx);
		const batcher = renderer.batchers.get("litMesh");
		batcher.instancedShaderFor({ hasColor: true, hasData: false });
		const draws = queued("litMesh");
		const modes = (shader) => {
			return draws.queue
				.filter((draw) => {
					return draw.shader === shader;
				})
				.map((draw) => {
					return draw.blendMode;
				});
		};
		expect(modes(batcher.defaultShader)).toEqual([
			"none",
			"normal",
			"additive",
		]);
		for (const [key, shader] of batcher.shaderVariants) {
			expect(modes(shader), key).toContain("normal");
		}
		draws.destroy();
	});

	it("queues a state of a shader once", (ctx) => {
		webgl(ctx);
		const draws = queued("quad");
		const count = draws.queue.length;
		renderer.batchers.get("quad").queueFirstDraws(draws);
		expect(count).toBeGreaterThan(0);
		expect(draws.queue.length).toBe(count);
		draws.destroy();
	});

	it("draws without an error, off the canvas, and puts everything back", async (ctx) => {
		const gl = webgl(ctx);
		renderer.setBatcher("quad");
		renderer.setBlendMode("additive");
		while (gl.getError() !== gl.NO_ERROR) {
			// start clean
		}
		const state = () => {
			return {
				framebuffer: gl.getParameter(gl.FRAMEBUFFER_BINDING),
				vertexArray: gl.getParameter(gl.VERTEX_ARRAY_BINDING),
				buffer: gl.getParameter(gl.ARRAY_BUFFER_BINDING),
				blend: gl.isEnabled(gl.BLEND),
				source: gl.getParameter(gl.BLEND_SRC_RGB),
				destination: gl.getParameter(gl.BLEND_DST_RGB),
				mask: [...gl.getParameter(gl.COLOR_WRITEMASK)],
				mode: renderer.currentBlendMode,
			};
		};
		const before = state();
		const into = [];
		const spies = ["drawElements", "drawElementsInstanced"].map((name) => {
			return vi.spyOn(gl, name).mockImplementation(() => {
				into.push(gl.getParameter(gl.FRAMEBUFFER_BINDING));
				expect(gl.checkFramebufferStatus(gl.FRAMEBUFFER)).toBe(
					gl.FRAMEBUFFER_COMPLETE,
				);
			});
		});
		const draws = new FirstDraws(renderer);
		try {
			for (const batcher of renderer.batchers.values()) {
				batcher.queueFirstDraws(draws);
			}
			await draws.run(Infinity);
			expect(draws.queue.length).toBe(0);
			expect(into.length).toBeGreaterThan(0);
			expect(into).not.toContain(null);
			// one by one: two GL objects are equal to `toEqual` whatever they are
			const after = state();
			for (const key of Object.keys(before)) {
				if (key === "mask") {
					expect(after.mask).toEqual(before.mask);
				} else {
					expect(after[key], key).toBe(before[key]);
				}
			}
			// what the renderer believes is bound is
			expect(gl.getParameter(gl.CURRENT_PROGRAM)).toBe(renderer.currentProgram);
			expect(gl.getError()).toBe(gl.NO_ERROR);
		} finally {
			for (const spy of spies) {
				spy.mockRestore();
			}
			draws.destroy();
			renderer.setBlendMode("normal");
		}
	});

	it("really draws an instanced and a masked shape", async (ctx) => {
		const gl = webgl(ctx);
		const draws = new FirstDraws(renderer);
		const mesh = renderer.batchers.get("mesh");
		mesh.instancedShaderFor({ hasColor: true, hasData: false });
		mesh.queueFirstDraws(draws);
		renderer.batchers.get("primitive").queueFirstDraws(draws);
		draws.queue = draws.queue.filter((draw) => {
			return (
				draw.color === false ||
				(draw.groups !== undefined && draw.blendMode === "none")
			);
		});
		expect(draws.queue.length).toBeGreaterThan(1);
		await draws.run(Infinity);
		expect(gl.getError()).toBe(gl.NO_ERROR);
		draws.destroy();
	});

	it("points each lit shader at the lights, so that the first frame does not have to ask", async (ctx) => {
		const gl = webgl(ctx);
		const batcher = renderer.batchers.get("litMesh");
		const { program } = batcher.instancedShaderFor({
			hasColor: true,
			hasData: true,
		});
		const draws = queued("litMesh");
		draws.queue = draws.queue.filter((draw) => {
			return draw.program === program;
		});
		expect(draws.queue.length).toBeGreaterThan(0);
		await draws.run(Infinity);
		const index = gl.getUniformBlockIndex(program, "Light3dBlock");
		expect(
			gl.getActiveUniformBlockParameter(
				program,
				index,
				gl.UNIFORM_BLOCK_BINDING,
			),
		).toBe(batcher.lightBlock.bindingPoint);
		const ask = vi.spyOn(gl, "getUniformBlockIndex");
		batcher.lightBlock.bindTo(program, "Light3dBlock");
		expect(ask).not.toHaveBeenCalled();
		ask.mockRestore();
		draws.destroy();
	});

	it("leaves a mesh batcher drawing opaque", async (ctx) => {
		const gl = webgl(ctx);
		renderer.setBatcher("mesh");
		const draws = new FirstDraws(renderer);
		draws._settled = () => {};
		draws.add(
			renderer.batchers.get("quad"),
			renderer.batchers.get("quad").defaultShader,
			["normal"],
		);
		await draws.run();
		expect(gl.isEnabled(gl.BLEND)).toBe(false);
		draws.destroy();
		renderer.setBatcher("quad");
	});

	it("draws the likely shaders first, and stops when its time is up", async (ctx) => {
		webgl(ctx);
		const batcher = renderer.batchers.get("quad");
		const draws = new FirstDraws(renderer);
		const made = [];
		draws._step = (draw) => {
			made.push(draw.blendMode);
		};
		// a clock that only the waits move: 40 ms each
		let time = 0;
		const clock = vi.spyOn(performance, "now").mockImplementation(() => {
			return time;
		});
		draws._settled = () => {
			time += 40;
		};
		draws.add(batcher, batcher.defaultShader, ["screen", "multiply"], {
			rank: 1,
		});
		draws.add(batcher, batcher.defaultShader, ["normal", "additive"]);
		try {
			await draws.run(60);
		} finally {
			clock.mockRestore();
		}
		expect(made).toEqual(["normal", "additive"]);
		// what is left is for the frames that need it, not for a later run
		expect(draws.queue.length).toBe(0);
		draws.destroy();
	});

	it("draws more at a time once the driver answers at once", async (ctx) => {
		webgl(ctx);
		const batcher = renderer.batchers.get("quad");
		const draws = new FirstDraws(renderer);
		let made = 0;
		const each = [];
		draws._step = () => {
			made++;
		};
		draws._settled = () => {
			each.push(made);
			made = 0;
		};
		draws.add(batcher, batcher.defaultShader, [
			"normal",
			"additive",
			"screen",
			"multiply",
			"none",
			"darken",
			"lighten",
		]);
		await draws.run();
		expect(each).toEqual([1, 2, 4]);
		draws.destroy();
	});

	it("is part of prewarm, preloaded effects included", async (ctx) => {
		webgl(ctx);
		const effect = new GlowEffect(renderer);
		const gpu = renderer.GPURenderer;
		const run = vi.spyOn(FirstDraws.prototype, "run").mockImplementation(() => {
			return Promise.resolve();
		});
		try {
			// not on a software renderer, which these tests usually run on
			renderer.GPURenderer = "ANGLE (Google, SwiftShader Device)";
			renderer._prewarmed = undefined;
			await renderer.prewarm();
			expect(run).not.toHaveBeenCalled();
			renderer.GPURenderer = "a GPU";
			renderer._prewarmed = undefined;
			await renderer.prewarm();
			expect(run).toHaveBeenCalled();
			await renderer._drawFirst([effect]);
			const programs = renderer._firstDraws.queue.map((draw) => {
				return draw.program;
			});
			expect(programs).toContain(effect._shader.program);
			expect(programs).toContain(
				renderer._tileLayerRenderers.get("orthogonal").shader.program,
			);
		} finally {
			run.mockRestore();
			renderer.GPURenderer = gpu;
			renderer._firstDraws?.destroy();
			renderer._firstDraws = undefined;
			effect.destroy();
		}
	});
});
