import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Application, GLShader, video } from "../src/index.js";
import { TILELAYER_ORIENTATIONS } from "../src/video/gpu/tilelayer_orientation.js";
import FirstDraws from "../src/video/webgl/utils/firstdraws.js";
import {
	getWebGLRenderer,
	releaseWebGLRenderer,
	requireWebGL,
} from "./helpers/webgl-context.js";

/**
 * `KHR_parallel_shader_compile` during a warm-up (#1990). Headless Chromium
 * has the extension off: it is stood in for here, on the real context.
 */
describe("linking in parallel during a warm-up", () => {
	const COMPLETION_STATUS_KHR = 0x91b1;
	const EXTENSION = "KHR_parallel_shader_compile";
	const parallel = { COMPLETION_STATUS_KHR };

	const vertex =
		"attribute vec2 aVertex; uniform mat4 uProjectionMatrix; void main() { gl_Position = uProjectionMatrix * vec4(aVertex, 0.0, 1.0); }";
	const fragment =
		"uniform vec4 uColor; void main() { gl_FragColor = uColor; }";
	const broken = "uniform vec4 uColor; void main() { gl_FragColor = nothing; }";

	const keys = [
		"mesh|fog",
		"instanced|0",
		"instanced|1",
		"instanced|2",
		"instanced|3",
		"instanced|4",
		"instanced|5",
		"instanced|6",
		"instanced|7",
		"shadow",
		"shadow|fog",
	].sort();

	let renderer;
	let gl;
	/** whether the stand-in reports the links done */
	let done;
	let made;

	const standIn = (supported) => {
		const getProgramParameter = gl.getProgramParameter;
		gl.getProgramParameter = (program, name) => {
			return name === COMPLETION_STATUS_KHR
				? done
				: getProgramParameter.call(gl, program, name);
		};
		const extension = renderer.extension;
		renderer.extension = (name) => {
			if (name === EXTENSION) {
				return supported ? parallel : null;
			}
			return extension.call(renderer, name);
		};
	};

	const linking = (batcher) => {
		return [...batcher.shaderVariants.values()].filter((shader) => {
			return shader._linking !== undefined;
		});
	};

	const empty = (batcher) => {
		for (const shader of batcher.shaderVariants.values()) {
			shader.destroy();
		}
		batcher.shaderVariants.clear();
	};

	const deferred = (fragmentSource = fragment) => {
		const shader = new GLShader(gl, {
			vertex,
			fragment: fragmentSource,
			parallel,
		});
		made.push(shader);
		return shader;
	};

	beforeAll(async () => {
		renderer = await getWebGLRenderer(256, 256);
		gl = renderer?.gl;
	});

	afterAll(() => {
		releaseWebGLRenderer();
	});

	afterEach(() => {
		if (renderer !== undefined) {
			delete gl.getProgramParameter;
			delete renderer.extension;
		}
		for (const shader of made ?? []) {
			shader.destroy();
		}
	});

	const setup = (ctx, supported = true) => {
		requireWebGL(ctx, renderer);
		done = false;
		made = [];
		standIn(supported);
	};

	describe("a shader", () => {
		it("is linked on the spot unless asked otherwise", (ctx) => {
			setup(ctx);
			const shader = new GLShader(gl, vertex, fragment);
			made.push(shader);
			expect(shader._linking).toBeUndefined();
			expect(shader._isLinking()).toBe(false);
			expect(shader.uniforms.uColor).toBeDefined();
		});

		it("starts its link without reading anything of the program", (ctx) => {
			setup(ctx);
			const asked = [];
			const getProgramParameter = gl.getProgramParameter;
			gl.getProgramParameter = (program, name) => {
				asked.push(name);
				return getProgramParameter(program, name);
			};
			const getShaderParameter = gl.getShaderParameter;
			gl.getShaderParameter = (...args) => {
				asked.push(args[1]);
				return getShaderParameter.apply(gl, args);
			};
			const getUniformLocation = gl.getUniformLocation;
			gl.getUniformLocation = (...args) => {
				asked.push(args[1]);
				return getUniformLocation.apply(gl, args);
			};
			try {
				const bound = gl.getParameter(gl.CURRENT_PROGRAM);
				const shader = deferred();
				expect(asked).toEqual([]);
				expect(gl.getParameter(gl.CURRENT_PROGRAM)).toBe(bound);
				expect(shader.program).not.toBeNull();
				expect(shader.uniforms).toBeNull();
				// known from the source, with no question to the driver
				expect(shader.getAttribLocation("aVertex")).toBe(0);
				expect(shader._isLinking()).toBe(true);
				done = true;
				expect(shader._isLinking()).toBe(false);
				// completion alone does not read the uniforms
				expect(shader.uniforms).toBeNull();
			} finally {
				delete gl.getShaderParameter;
				delete gl.getUniformLocation;
			}
		});

		it("is finished by the first uniform it is given", (ctx) => {
			setup(ctx);
			const shader = deferred();
			shader.setUniform("uColor", [1, 0, 0, 1]);
			expect(shader._linking).toBeUndefined();
			expect(shader.uniforms.uColor).toBeDefined();
			expect(gl.getParameter(gl.CURRENT_PROGRAM)).toBe(shader.program);
			expect([
				...gl.getUniform(shader.program, shader.uniforms.uColor),
			]).toEqual([1, 0, 0, 1]);
			expect(() => {
				shader.setUniform("uMissing", 1);
			}).toThrow(/undefined \(uMissing\) uniform/);
		});

		it("is finished by being bound", (ctx) => {
			setup(ctx);
			const shader = deferred();
			shader.bind();
			expect(shader._linking).toBeUndefined();
			expect(shader.uniforms.uProjectionMatrix).toBeDefined();
			expect(gl.getParameter(gl.CURRENT_PROGRAM)).toBe(shader.program);
			expect(gl.__meCurrentProgram).toBe(shader.program);
		});

		it("fails as it is finished, with the error of a link on the spot", (ctx) => {
			setup(ctx);
			let expected;
			try {
				made.push(new GLShader(gl, vertex, broken));
			} catch (error) {
				expected = error.message;
			}
			expect(expected).toBeTypeOf("string");

			const shader = deferred(broken);
			expect(shader._linking).toBe(parallel);
			done = true;
			expect(() => {
				shader._finish();
			}).toThrow(expected);
			expect(shader._linking).toBeUndefined();
			expect(shader.program).toBeNull();
		});

		it("has its link started again when the context is restored", (ctx) => {
			setup(ctx);
			const shader = deferred();
			shader._onContextLost();
			expect(shader.suspended).toBe(true);
			expect(shader.program).toBeNull();
			expect(shader._isLinking()).toBe(false);

			shader._onContextRestored();
			expect(shader._linking).toBe(parallel);
			expect(shader.uniforms).toBeNull();
			shader._finish();
			expect(shader.suspended).toBe(false);
			expect(shader.uniforms.uColor).toBeDefined();
		});

		it("is built on the spot when it lost its program to another context", (ctx) => {
			setup(ctx);
			const shader = deferred();
			shader._onContextLost();
			shader._finish();
			expect(shader._linking).toBeUndefined();
			expect(shader.suspended).toBe(false);
			expect(shader.uniforms.uColor).toBeDefined();
		});

		it("does not throw at a restore when it does not compile", (ctx) => {
			setup(ctx);
			const shader = deferred(broken);
			shader._onContextLost();
			shader._onContextRestored();
			expect(shader._linking).toBe(parallel);
			done = true;
			expect(() => {
				shader._finish();
			}).toThrow();
		});

		it("can be destroyed while it links", (ctx) => {
			setup(ctx);
			const shader = deferred();
			shader.destroy();
			expect(shader._linking).toBeUndefined();
			expect(shader._isLinking()).toBe(false);
			shader._finish();
			shader.bind();
			expect(shader.program).toBeNull();
		});

		it("is left out of the first draws until it is finished", (ctx) => {
			setup(ctx);
			const draws = new FirstDraws(renderer);
			const shader = deferred();
			draws.add(renderer.batchers.get("quad"), shader, ["normal"]);
			expect(draws.queue.length).toBe(0);
			shader._finish();
			draws.add(renderer.batchers.get("quad"), shader, ["normal"]);
			expect(draws.queue.length).toBe(1);
			draws.destroy();
		});
	});

	describe("a mesh batcher", () => {
		it("starts every link before it waits for one", async (ctx) => {
			setup(ctx);
			const batcher = renderer.batchers.get("mesh");
			empty(batcher);
			const warm = batcher.prewarm();

			expect([...batcher.shaderVariants.keys()].sort()).toEqual(keys);
			expect(linking(batcher).length).toBe(keys.length);

			await new Promise((resolve) => {
				setTimeout(resolve, 50);
			});
			expect(linking(batcher).length).toBe(keys.length);

			done = true;
			await warm;
			expect([...batcher.shaderVariants.keys()].sort()).toEqual(keys);
			expect(linking(batcher)).toEqual([]);
			for (const shader of batcher.shaderVariants.values()) {
				expect(shader.uniforms).not.toBeNull();
				expect(shader.destroyed).toBe(false);
			}
		});

		it("reports each variant as it is finished", async (ctx) => {
			setup(ctx);
			const batcher = renderer.batchers.get("mesh");
			empty(batcher);
			const shares = [];
			const progress = {
				add: (units) => {
					expect(units).toBe(keys.length);
					return (share) => {
						shares.push(share);
					};
				},
			};
			const warm = batcher.prewarm([], progress);
			expect(shares).toEqual([]);
			done = true;
			await warm;
			expect(shares.slice(0, keys.length)).toEqual(
				keys.map((_, i) => {
					return (i + 1) / keys.length;
				}),
			);
			expect(shares.at(-1)).toBe(1);
		});

		it("finishes on the spot a variant a draw needs first", async (ctx) => {
			setup(ctx);
			const batcher = renderer.batchers.get("mesh");
			const fog = renderer._fog3d;
			empty(batcher);
			const warm = batcher.prewarm();
			try {
				renderer._fog3d = {};
				const started = batcher.shaderVariants.get("mesh|fog");
				expect(started._linking).toBe(parallel);
				const shader = batcher.meshShader();
				expect(shader).toBe(started);
				expect(shader._linking).toBeUndefined();
				expect(shader.uniforms).not.toBeNull();
				expect(linking(batcher).length).toBe(keys.length - 1);
			} finally {
				renderer._fog3d = fog;
			}
			done = true;
			await warm;
			expect(linking(batcher)).toEqual([]);
			expect(batcher.shaderVariants.size).toBe(keys.length);
		});

		it("does not keep a variant that fails as it is finished", (ctx) => {
			setup(ctx);
			const batcher = renderer.batchers.get("mesh");
			const sources = { vertex, fragment: broken };
			batcher._parallel = parallel;
			let started;
			try {
				started = batcher.shaderVariant("test|broken", sources, "", "");
			} finally {
				batcher._parallel = undefined;
			}
			expect(started._linking).toBe(parallel);
			done = true;
			expect(() => {
				batcher.shaderVariant("test|broken", sources, "", "");
			}).toThrow();
			expect(batcher.shaderVariants.has("test|broken")).toBe(false);
			expect(started.destroyed).toBe(true);
		});

		it("gives up waiting for a driver that never answers", async (ctx) => {
			setup(ctx);
			const batcher = renderer.batchers.get("mesh");
			empty(batcher);
			const start = performance.now();
			await batcher.prewarm();
			expect(performance.now() - start).toBeGreaterThanOrEqual(2000);
			expect([...batcher.shaderVariants.keys()].sort()).toEqual(keys);
			expect(linking(batcher)).toEqual([]);
		});

		it("does not wait on a hidden page, where it is given no task to wait in", async (ctx) => {
			setup(ctx);
			const batcher = renderer.batchers.get("mesh");
			empty(batcher);
			Object.defineProperty(document, "hidden", {
				configurable: true,
				value: true,
			});
			let asked = 0;
			const standing = gl.getProgramParameter;
			gl.getProgramParameter = (program, name) => {
				asked += name === COMPLETION_STATUS_KHR ? 1 : 0;
				return standing(program, name);
			};
			try {
				await batcher.prewarm();
				// a wait would ask again and again, with no task in between
				expect(asked).toBeLessThanOrEqual(2 * keys.length);
			} finally {
				delete document.hidden;
			}
			expect([...batcher.shaderVariants.keys()].sort()).toEqual(keys);
			expect(linking(batcher)).toEqual([]);
		});

		it("links one after the other without the extension", async (ctx) => {
			setup(ctx, false);
			const batcher = renderer.batchers.get("mesh");
			empty(batcher);
			const warm = batcher.prewarm();
			expect(batcher.shaderVariants.size).toBe(1);
			expect(linking(batcher)).toEqual([]);
			await warm;
			expect([...batcher.shaderVariants.keys()].sort()).toEqual(keys);
			expect(linking(batcher)).toEqual([]);
		});
	});

	describe("the renderer", () => {
		const orientations = Object.keys(TILELAYER_ORIENTATIONS);

		const tilesLinking = () => {
			return [...(renderer._tileLayerRenderers?.values() ?? [])].filter(
				(layers) => {
					return layers?.shader._linking !== undefined;
				},
			);
		};

		const cold = () => {
			renderer._prewarmed = undefined;
			for (const layers of renderer._tileLayerRenderers?.values() ?? []) {
				layers?.shader.destroy();
			}
			renderer._tileLayerRenderers = undefined;
			for (const name of ["mesh", "litMesh"]) {
				empty(renderer.batchers.get(name));
			}
		};

		it("starts the tile layer shaders with those of the batchers", async (ctx) => {
			setup(ctx);
			await renderer.prewarm();
			cold();
			const warm = renderer.prewarm();

			expect(linking(renderer.batchers.get("mesh")).length).toBe(keys.length);
			expect(linking(renderer.batchers.get("litMesh")).length).toBe(
				keys.length,
			);
			expect(tilesLinking().length).toBe(orientations.length);

			done = true;
			await warm;
			expect(linking(renderer.batchers.get("mesh"))).toEqual([]);
			expect(linking(renderer.batchers.get("litMesh"))).toEqual([]);
			expect(tilesLinking()).toEqual([]);
			expect(renderer._tileLayerRenderers.size).toBe(orientations.length);
			for (const layers of renderer._tileLayerRenderers.values()) {
				expect(layers.shader.uniforms).not.toBeNull();
			}
		});

		it("reads no program before every link is started", async (ctx) => {
			setup(ctx);
			await renderer.prewarm();
			cold();
			done = true;
			const warm = renderer.prewarm();
			for (const name of ["mesh", "litMesh"]) {
				expect(linking(renderer.batchers.get(name)).length).toBe(keys.length);
			}
			expect(tilesLinking().length).toBe(orientations.length);
			await warm;
			expect(tilesLinking()).toEqual([]);
		});

		it("finishes on the spot the shader of a map drawn first", async (ctx) => {
			setup(ctx);
			await renderer.prewarm();
			cold();
			const warm = renderer.prewarm();
			const [orientation] = orientations;
			const layers = renderer._getTileLayerRendererFor(orientation);
			expect(layers.shader._linking).toBeUndefined();
			expect(layers.shader.uniforms).not.toBeNull();
			expect(tilesLinking().length).toBe(orientations.length - 1);
			done = true;
			await warm;
			expect(renderer._getTileLayerRendererFor(orientation)).toBe(layers);
		});

		it("falls back to the legacy renderer for a shader that fails as it is finished", async (ctx) => {
			setup(ctx);
			await renderer.prewarm();
			cold();
			const [orientation] = orientations;
			renderer._startTileLayerLinks();
			const layers = renderer._tileLayerRenderers.get(orientation);
			const getProgramParameter = gl.getProgramParameter;
			gl.getProgramParameter = (program, name) => {
				return program === layers.shader.program && name === gl.LINK_STATUS
					? false
					: getProgramParameter(program, name);
			};
			// the second build, on the spot, fails as the first did
			gl.linkProgram = () => {};
			const warn = console.warn;
			const warned = [];
			console.warn = (...args) => {
				warned.push(args[0]);
			};
			try {
				expect(renderer._getTileLayerRendererFor(orientation)).toBeUndefined();
			} finally {
				console.warn = warn;
				delete gl.linkProgram;
			}
			expect(warned).toEqual([
				"melonJS: GPU tilemap shader failed to compile, falling back to legacy renderer",
			]);
			expect(renderer._tileLayerRenderers.get(orientation)).toBeNull();
			expect(layers.shader.destroyed).toBe(true);
			cold();
			done = true;
			await renderer.prewarm();
		});

		it("destroys the tile layer shaders with the renderer", async (ctx) => {
			setup(ctx);
			const app = new Application(48, 48, {
				parent: "screen",
				renderer: video.WEBGL,
				failIfMajorPerformanceCaveat: false,
				consoleHeader: false,
			});
			await app.init();
			const [orientation] = orientations;
			const layers = app.renderer._getTileLayerRendererFor(orientation);
			app.destroy();
			expect(layers.shader.destroyed).toBe(true);
		});

		it("starts nothing ahead without the extension", async (ctx) => {
			setup(ctx, false);
			await renderer.prewarm();
			cold();
			const warm = renderer.prewarm();
			expect(renderer._tileLayerRenderers).toBeUndefined();
			expect(renderer.batchers.get("mesh").shaderVariants.size).toBe(1);
			expect(linking(renderer.batchers.get("mesh"))).toEqual([]);
			await warm;
			expect(renderer._tileLayerRenderers.size).toBe(orientations.length);
			expect(tilesLinking()).toEqual([]);
		});
	});
});
