/**
 * `Mesh#transparent` where there is no transparent pass: a mesh drawn
 * without a matrix, as under a 2D camera, is blended in its place in the
 * drawing order, and leaves the state of the draws around it alone.
 */
import "./helpers/webgpu-globals.js";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { Color, TextureAtlas } from "../src/index.js";
import WebGPUMeshBatcher from "../src/video/webgpu/batchers/mesh_batcher.js";
import WebGPURenderer from "../src/video/webgpu/webgpu_renderer.js";
import { readPixel } from "./helpers/pixels.js";
import {
	getWebGLRenderer,
	releaseWebGLRenderer,
} from "./helpers/webgl-context.js";
import { createMockWebGPURenderer } from "./helpers/webgpu-mock-renderer.js";

const SIZE = 64;

const quad = (settings) => {
	return {
		vertices: new Float32Array([
			0,
			0,
			0,
			SIZE,
			0,
			0,
			SIZE,
			SIZE,
			0,
			0,
			SIZE,
			0,
		]),
		uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
		indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
		vertexCount: 4,
		cullBackFaces: false,
		alphaCutoff: 0,
		...settings,
	};
};

const close = (pixel, expected) => {
	for (let i = 0; i < 3; i++) {
		expect(Math.abs(pixel[i] - expected[i])).toBeLessThanOrEqual(3);
	}
};

describe("a transparent mesh under a 2D camera (WebGL)", () => {
	let renderer;
	let red;
	let green;

	beforeAll(async () => {
		renderer = await getWebGLRenderer(SIZE, SIZE);
		if (renderer === null || renderer === undefined) {
			return;
		}
		const plain = (color) => {
			const image = document.createElement("canvas");
			image.width = image.height = 4;
			const context = image.getContext("2d");
			context.fillStyle = color;
			context.fillRect(0, 0, 4, 4);
			return new TextureAtlas(
				{ framewidth: 4, frameheight: 4, image, name: `plain_${color}` },
				image,
				false,
			);
		};
		red = plain("#ff0000");
		green = plain("#00ff00");
	});

	afterAll(() => {
		releaseWebGLRenderer();
	});

	/** blue all over, then what `draw` draws at half alpha */
	const over = async (draw) => {
		renderer.setGlobalAlpha(1);
		renderer.setTint(new Color(255, 255, 255));
		renderer.setBlendMode("normal");
		renderer.clear();
		renderer.setColor("#0000ff");
		renderer.fillRect(0, 0, SIZE, SIZE);
		renderer.setGlobalAlpha(0.5);
		draw();
		renderer.setGlobalAlpha(1);
		return readPixel(renderer, SIZE / 2, SIZE / 4);
	};

	it("is blended with what is behind it", async (ctx) => {
		ctx.skip(!renderer, "no WebGL here");
		close(
			await over(() => {
				renderer.drawMesh(quad({ texture: red, transparent: true }));
			}),
			[128, 0, 128],
		);
	});

	it("is opaque unless it says so, as before", async (ctx) => {
		ctx.skip(!renderer, "no WebGL here");
		for (const transparent of [undefined, false]) {
			close(
				await over(() => {
					renderer.drawMesh(quad({ texture: red, transparent }));
				}),
				[128, 0, 0],
			);
		}
	});

	it("follows the blend mode", async (ctx) => {
		ctx.skip(!renderer, "no WebGL here");
		close(
			await over(() => {
				renderer.setBlendMode("additive");
				renderer.drawMesh(quad({ texture: red, transparent: true }));
			}),
			[128, 0, 255],
		);
	});

	it("writes no depth, so a mesh drawn after it shows, on either side", async (ctx) => {
		ctx.skip(!renderer, "no WebGL here");
		const after = async (transparent, z) => {
			const pixel = await over(() => {
				renderer.drawMesh(quad({ texture: red, transparent }));
				const other = quad({ texture: green });
				for (let i = 2; i < 12; i += 3) {
					other.vertices[i] = z;
				}
				renderer.drawMesh(other);
			});
			return pixel[1] > 100;
		};
		expect(await after(true, 0.5)).toBe(true);
		expect(await after(true, -0.5)).toBe(true);
		// an opaque one hides what is further
		expect((await after(false, 0.5)) && (await after(false, -0.5))).toBe(false);
	});

	it("is hidden by a nearer mesh, unless `depthTest` is off", async (ctx) => {
		ctx.skip(!renderer, "no WebGL here");
		const shows = async (depthTest, z) => {
			const pixel = await over(() => {
				const other = quad({ texture: green });
				for (let i = 2; i < 12; i += 3) {
					other.vertices[i] = z;
				}
				renderer.drawMesh(other);
				renderer.drawMesh(quad({ texture: red, transparent: true, depthTest }));
			});
			return pixel[0] > 60;
		};
		expect((await shows(true, 0.5)) && (await shows(true, -0.5))).toBe(false);
		expect(await shows(false, 0.5)).toBe(true);
		expect(await shows(false, -0.5)).toBe(true);
		// and the test is back on for the next mesh
		const gl = renderer.gl;
		expect(gl.isEnabled(gl.DEPTH_TEST)).toBe(true);
		expect(gl.getParameter(gl.DEPTH_WRITEMASK)).toBe(true);
	});

	it("leaves the next mesh opaque and the next shape blended", async (ctx) => {
		ctx.skip(!renderer, "no WebGL here");
		close(
			await over(() => {
				renderer.drawMesh(quad({ texture: red, transparent: true }));
				renderer.drawMesh(quad({ texture: red }));
			}),
			[128, 0, 0],
		);
		close(
			await over(() => {
				renderer.setBlendMode("additive");
				renderer.drawMesh(quad({ texture: red, transparent: true }));
				renderer.setBlendMode("normal");
				renderer.setColor("#00ff00");
				renderer.fillRect(0, 0, SIZE, SIZE);
			}),
			[64, 128, 128],
		);
	});

	it("puts the state back when a draw throws", (ctx) => {
		ctx.skip(!renderer, "no WebGL here");
		const gl = renderer.gl;
		renderer.setGlobalAlpha(1);
		expect(() => {
			renderer.drawMesh(quad({ texture: null, transparent: true }));
		}).toThrow();
		expect(gl.getParameter(gl.DEPTH_WRITEMASK)).toBe(true);
		expect(gl.isEnabled(gl.BLEND)).toBe(false);
	});
});

describe("a transparent mesh under a 2D camera (WebGPU, mock device)", () => {
	let renderer;
	let batcher;

	beforeEach(() => {
		renderer = createMockWebGPURenderer();
		batcher = new WebGPUMeshBatcher(renderer);
	});

	/** the blend mode and the depth axes of the pipeline of a flush */
	const pipelineOf = (flatBlend, flatDepthTest) => {
		batcher.flatBlend = flatBlend;
		batcher.flatDepthTest = flatDepthTest;
		const get = vi.spyOn(renderer.pipelineCache, "get");
		batcher.addMesh(quad({ texture: { id: "atlas" } }), 0xffffffff);
		batcher.flush();
		const [, , blend, premultiplied, , state] = get.mock.calls.at(-1);
		get.mockRestore();
		return {
			blend,
			premultiplied,
			depthWrite: state.depthWrite,
			depthTest: state.depthTest,
		};
	};

	it("is drawn with its blend mode, premultiplied, writing no depth", () => {
		expect(pipelineOf("additive", undefined)).toEqual({
			blend: "additive",
			premultiplied: true,
			depthWrite: false,
			depthTest: undefined,
		});
		expect(pipelineOf("normal", false).depthTest).toBe(false);
	});

	it("leaves the next mesh opaque", () => {
		pipelineOf("normal", false);
		expect(pipelineOf(null, false)).toMatchObject({
			blend: "none",
			depthWrite: undefined,
			depthTest: undefined,
		});
	});

	it("is what `drawMesh` asks for, one mesh at a time", () => {
		const flushes = [];
		vi.spyOn(batcher, "flush").mockImplementation(() => {
			flushes.push([batcher.flatBlend, batcher.flatDepthTest]);
		});
		vi.spyOn(batcher, "addMesh").mockImplementation(() => {});
		const flat = [];
		const target = {
			batchers: new Map([["mesh", batcher]]),
			currentTint: new Color(255, 255, 255),
			currentBlendMode: "additive",
			meshDepthActive: true,
			getGlobalAlpha: () => {
				return 1;
			},
			setBatcher() {
				// what an advanced blend mode is opened for
				flat.push(this._flatMeshDraw);
				return batcher;
			},
		};
		const draw = (settings) => {
			WebGPURenderer.prototype.drawMesh.call(target, quad(settings));
			expect(batcher.flatBlend).toBeNull();
			expect(target._flatMeshDraw).toBe(false);
		};
		draw({ transparent: true });
		draw({ transparent: true, depthTest: false });
		draw({});
		draw({ transparent: false, depthTest: false });
		expect(
			flushes.map(([blend]) => {
				return blend;
			}),
		).toEqual(["additive", "additive", null, null]);
		expect(flushes[1][1]).toBe(false);
		expect(flat).toEqual([false, true, false, false]);
	});
});
