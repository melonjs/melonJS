import "./helpers/webgpu-globals.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { InstancedMesh, Matrix3d, Mesh, Vector2d } from "../src/index.js";
import { resetWarnOnce } from "../src/lang/console.js";
import {
	meshHasUVTransform,
	meshMappingMode,
	meshSamplerRepeat,
	meshUsesLitPipeline,
	meshUVMappingInto,
	meshUVTransformInto,
} from "../src/video/gpu/meshmaterial.js";
import WebGPUMeshBatcher, {
	MESH_UNIFORM_SIZE,
} from "../src/video/webgpu/batchers/mesh_batcher.js";
import meshWGSL from "../src/video/webgpu/shaders/mesh.wgsl";
import {
	buildInstancedMeshWGSL,
	LIT_INSTANCED,
	UNLIT_INSTANCED,
} from "../src/video/webgpu/shaders/mesh-instanced.js";
import meshLitWGSL from "../src/video/webgpu/shaders/mesh-lit.wgsl";
import {
	getWebGLRenderer,
	releaseWebGLRenderer,
	requireWebGL,
} from "./helpers/webgl-context.js";
import { createMockWebGPURenderer } from "./helpers/webgpu-mock-renderer.js";

/**
 * The UV transform on meshes (#1891): `uvScale`, `uvOffset`, `uvRotation` and
 * `uvPivot`, folded on the CPU into one affine map that both GPU backends
 * apply to the texture coordinates in the vertex stage.
 *
 * - the map itself, against glTF's `KHR_texture_transform` (whose worked
 *   example settles the rotation's sign, which its GLSL snippet does not);
 * - the settings and properties on `Mesh`;
 * - WebGL pixels, read back from real draws on the unlit, lit and instanced
 *   programs, including a texture scrolled with no geometry re-upload;
 * - the WebGPU per-draw block and the wrap mode handed to the texture store,
 *   on the mock device (a real adapter is checked by the examples).
 */

/** apply the six floats `meshUVTransformInto` writes to one coordinate */
const apply = (t, u, v) => {
	return [u + t[0] * u + t[1] * v + t[4], v + t[2] * u + t[3] * v + t[5]];
};

/** a mesh-shaped object carrying only the transform */
const uvMesh = ({ scale = [1, 1], offset = [0, 0], rotation = 0, pivot }) => {
	return {
		uvScale: new Vector2d(scale[0], scale[1]),
		uvOffset: new Vector2d(offset[0], offset[1]),
		uvRotation: rotation,
		uvPivot: pivot ? new Vector2d(pivot[0], pivot[1]) : undefined,
	};
};

describe("the UV transform map", () => {
	const out = new Float32Array(6);

	it("is all zeros, which the shaders read as the identity, when nothing is set", () => {
		expect(Array.from(meshUVTransformInto(uvMesh({}), out))).toEqual([
			0, 0, 0, 0, 0, 0,
		]);
		// an object without the fields at all (a ground-shadow quad)
		expect(Array.from(meshUVTransformInto({}, out))).toEqual([
			0, 0, 0, 0, 0, 0,
		]);
	});

	it("follows KHR_texture_transform's worked example: π/2, scale 0.5, offset (0, 1) is the lower-left quarter", () => {
		const t = meshUVTransformInto(
			uvMesh({ scale: [0.5, 0.5], offset: [0, 1], rotation: Math.PI / 2 }),
			new Float64Array(6),
		);
		const corners = [
			[0, 0],
			[1, 0],
			[1, 1],
			[0, 1],
		].map(([u, v]) => {
			return apply(t, u, v);
		});
		const us = corners.map((c) => {
			return c[0];
		});
		const vs = corners.map((c) => {
			return c[1];
		});
		// V points down the image, so the lower half is v in [0.5, 1]
		expect(Math.min(...us)).toBeCloseTo(0, 6);
		expect(Math.max(...us)).toBeCloseTo(0.5, 6);
		expect(Math.min(...vs)).toBeCloseTo(0.5, 6);
		expect(Math.max(...vs)).toBeCloseTo(1, 6);
		// and turned: the image's top-left corner lands at the quarter's
		// BOTTOM-left, the top-right corner at its top-left
		expect(apply(t, 0, 0)[1]).toBeCloseTo(1, 6);
		expect(apply(t, 1, 0)[0]).toBeCloseTo(0, 6);
		expect(apply(t, 1, 0)[1]).toBeCloseTo(0.5, 6);
	});

	it("scales first, then rotates, then offsets: T·R·S, as the extension orders them", () => {
		const sx = 2;
		const sy = 3;
		const r = 0.4;
		const ox = 0.25;
		const oy = -0.5;
		const t = meshUVTransformInto(
			uvMesh({ scale: [sx, sy], offset: [ox, oy], rotation: r }),
			new Float64Array(6),
		);
		const u = 0.3;
		const v = 0.7;
		// S, then R = [[cos, sin], [-sin, cos]], then T
		const su = u * sx;
		const sv = v * sy;
		const expected = [
			Math.cos(r) * su + Math.sin(r) * sv + ox,
			-Math.sin(r) * su + Math.cos(r) * sv + oy,
		];
		const got = apply(t, u, v);
		expect(got[0]).toBeCloseTo(expected[0], 6);
		expect(got[1]).toBeCloseTo(expected[1], 6);
	});

	it("turns and scales about the pivot, which stays where it is", () => {
		const t = meshUVTransformInto(
			uvMesh({ scale: [2, 2], rotation: 1.1, pivot: [0.5, 0.5] }),
			new Float64Array(6),
		);
		const centre = apply(t, 0.5, 0.5);
		expect(centre[0]).toBeCloseTo(0.5, 6);
		expect(centre[1]).toBeCloseTo(0.5, 6);
		// half a turn about the middle mirrors both axes through it
		const half = meshUVTransformInto(
			uvMesh({ rotation: Math.PI, pivot: [0.5, 0.5] }),
			new Float64Array(6),
		);
		const p = apply(half, 0.2, 0.9);
		expect(p[0]).toBeCloseTo(0.8, 6);
		expect(p[1]).toBeCloseTo(0.1, 6);
	});

	it("counts a scale, an offset or a rotation as a transform, but not a pivot alone", () => {
		expect(meshHasUVTransform(uvMesh({}))).toBe(false);
		expect(meshHasUVTransform(uvMesh({ pivot: [0.5, 0.5] }))).toBe(false);
		expect(meshHasUVTransform(uvMesh({ scale: [2, 1] }))).toBe(true);
		expect(meshHasUVTransform(uvMesh({ offset: [0, 0.1] }))).toBe(true);
		expect(meshHasUVTransform(uvMesh({ rotation: 0.1 }))).toBe(true);
	});

	it("samples with repeat while transformed, keeps an explicit textureRepeat, and leaves the white pixel alone", () => {
		const tiled = { ...uvMesh({ scale: [4, 4] }), _samplesTexture: true };
		expect(meshSamplerRepeat(tiled)).toBe("repeat");
		expect(meshSamplerRepeat({ ...tiled, textureRepeat: "no-repeat" })).toBe(
			"no-repeat",
		);
		// identity: the texture's own wrap
		expect(
			meshSamplerRepeat({ ...uvMesh({}), _samplesTexture: true }),
		).toBeUndefined();
		// the shared white pixel never switches wrap
		expect(
			meshSamplerRepeat({ ...tiled, _samplesTexture: false }),
		).toBeUndefined();
	});
});

describe("Mesh UV settings", () => {
	let renderer;

	beforeAll(async () => {
		renderer = await getWebGLRenderer(128, 128);
	});

	afterAll(() => {
		releaseWebGLRenderer();
	});

	const canvas = () => {
		const c = document.createElement("canvas");
		c.width = 4;
		c.height = 4;
		return c;
	};

	const quad = (extra = {}) => {
		return new Mesh(0, 0, {
			vertices: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
			uvs: [0, 0, 1, 0, 1, 1, 0, 1],
			indices: [0, 1, 2, 0, 2, 3],
			texture: canvas(),
			width: 32,
			...extra,
		});
	};

	it("defaults to the identity: scale (1, 1), offset (0, 0), no rotation, pivot (0, 0)", (ctx) => {
		requireWebGL(ctx, renderer);
		const mesh = quad();
		expect(mesh.uvScale).toBeInstanceOf(Vector2d);
		expect([mesh.uvScale.x, mesh.uvScale.y]).toEqual([1, 1]);
		expect([mesh.uvOffset.x, mesh.uvOffset.y]).toEqual([0, 0]);
		expect(mesh.uvRotation).toBe(0);
		expect([mesh.uvPivot.x, mesh.uvPivot.y]).toEqual([0, 0]);
		expect(meshHasUVTransform(mesh)).toBe(false);
	});

	it("takes one number for both axes, [u, v], a typed array or a Vector2d", (ctx) => {
		requireWebGL(ctx, renderer);
		const mesh = quad({
			uvScale: 32,
			uvOffset: [0.25, 0.5],
			uvPivot: new Vector2d(0.5, 0.75),
			uvRotation: 1.5,
		});
		expect([mesh.uvScale.x, mesh.uvScale.y]).toEqual([32, 32]);
		expect([mesh.uvOffset.x, mesh.uvOffset.y]).toEqual([0.25, 0.5]);
		expect([mesh.uvPivot.x, mesh.uvPivot.y]).toEqual([0.5, 0.75]);
		expect(mesh.uvRotation).toBe(1.5);
		mesh.uvScale = new Float32Array([2, 3]);
		expect([mesh.uvScale.x, mesh.uvScale.y]).toEqual([2, 3]);
	});

	it("copies what it is given: one settings object shared by two meshes ties nothing together", (ctx) => {
		requireWebGL(ctx, renderer);
		const offset = new Vector2d(0.1, 0.2);
		const a = quad({ uvOffset: offset });
		const b = quad({ uvOffset: offset });
		expect(a.uvOffset).not.toBe(offset);
		expect(a.uvOffset).not.toBe(b.uvOffset);
		a.uvOffset.x = 0.9;
		offset.y = 0.7;
		expect(b.uvOffset.x).toBeCloseTo(0.1, 6);
		expect(a.uvOffset.y).toBeCloseTo(0.2, 6);
	});

	it("is changed in place or by assignment, and keeps its own vector either way", (ctx) => {
		requireWebGL(ctx, renderer);
		const mesh = quad();
		const own = mesh.uvOffset;
		mesh.uvOffset.x += 0.5;
		mesh.uvOffset = [0.25, 0.75];
		expect(mesh.uvOffset).toBe(own);
		expect([own.x, own.y]).toEqual([0.25, 0.75]);
		expect(meshHasUVTransform(mesh)).toBe(true);
	});

	it("refuses a value that is not a finite number, rather than blanking the mesh", (ctx) => {
		requireWebGL(ctx, renderer);
		expect(() => {
			return quad({ uvScale: [1, Number.NaN] });
		}).toThrow(TypeError);
		const mesh = quad();
		expect(() => {
			mesh.uvOffset = "left";
		}).toThrow(/uvOffset/);
		expect(() => {
			mesh.uvPivot = [Number.POSITIVE_INFINITY, 0];
		}).toThrow(/uvPivot/);
	});

	it("knows whether it samples a texture of its own, or the white pixel", (ctx) => {
		requireWebGL(ctx, renderer);
		expect(quad()._samplesTexture).toBe(true);
		const plain = new Mesh(0, 0, {
			vertices: [-1, -1, 0, 1, -1, 0, 1, 1, 0],
			uvs: [0, 0, 1, 0, 1, 1],
			indices: [0, 1, 2],
			width: 32,
			uvScale: 4,
		});
		expect(plain._samplesTexture).toBe(false);
		expect(meshSamplerRepeat(plain)).toBeUndefined();
	});
});

describe("UV transform, WebGL pixels", () => {
	let renderer;

	beforeAll(async () => {
		renderer = await getWebGLRenderer(128, 128);
	});

	afterAll(() => {
		releaseWebGLRenderer();
	});

	/** 4×4, left half red and right half blue; every row alike */
	const split = (left = "#ff0000", right = "#0000ff") => {
		const c = document.createElement("canvas");
		c.width = 4;
		c.height = 4;
		const g = c.getContext("2d");
		g.fillStyle = left;
		g.fillRect(0, 0, 2, 4);
		g.fillStyle = right;
		g.fillRect(2, 0, 2, 4);
		return c;
	};

	const HALF = 24;
	// the quad spans x 40..88, U running left to right across it
	const xAt = (u) => {
		return Math.round(64 - HALF + u * HALF * 2);
	};

	/** a real quad, drawn on the retained (Camera3d) path like the game would */
	const quad = (settings = {}, Kind = Mesh) => {
		const mesh = new Kind(0, 0, {
			vertices: [
				-HALF,
				-HALF,
				0,
				HALF,
				-HALF,
				0,
				HALF,
				HALF,
				0,
				-HALF,
				HALF,
				0,
			],
			uvs: [0, 0, 1, 0, 1, 1, 0, 1],
			indices: [0, 1, 2, 0, 2, 3],
			texture: split(),
			width: HALF * 2,
			height: HALF * 2,
			...settings,
		});
		mesh.pos.set(64, 64, 0);
		mesh._useWorldSpace = true;
		mesh.cullBackFaces = false;
		return mesh;
	};

	const frame = (mesh) => {
		renderer.clearColor("#000000");
		const proj = new Matrix3d();
		proj.ortho(0, 128, 128, 0, -1000, 1000);
		renderer.setProjection(proj);
		renderer.save();
		mesh.preDraw(renderer);
		mesh.draw(renderer);
		mesh.postDraw(renderer);
		renderer.restore();
		renderer.flush();
	};

	/** "red", "blue" or "black" at texture coordinate u, mid-height */
	const colourAt = (u) => {
		const gl = renderer.gl;
		const px = new Uint8Array(4);
		gl.readPixels(xAt(u), 64, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
		if (px[0] > 200 && px[2] < 60) {
			return "red";
		}
		if (px[2] > 200 && px[0] < 60) {
			return "blue";
		}
		if (px[0] < 30 && px[1] < 30 && px[2] < 30) {
			return "black";
		}
		return `rgb(${px[0]}, ${px[1]}, ${px[2]})`;
	};

	it("draws the texture as authored with no transform", (ctx) => {
		requireWebGL(ctx, renderer);
		frame(quad());
		expect(colourAt(0.25)).toBe("red");
		expect(colourAt(0.75)).toBe("blue");
	});

	it("uvOffset shifts the texture, and the coordinates past 1 wrap without a textureRepeat", (ctx) => {
		requireWebGL(ctx, renderer);
		frame(quad({ uvOffset: [0.5, 0] }));
		// 0.25 + 0.5 = 0.75: the blue half
		expect(colourAt(0.25)).toBe("blue");
		// 0.75 + 0.5 = 1.25, which repeats to 0.25: red, not the clamped edge
		expect(colourAt(0.75)).toBe("red");
	});

	it("uvScale tiles the texture, and an explicit textureRepeat still wins", (ctx) => {
		requireWebGL(ctx, renderer);
		// 0.625 × 2 = 1.25: red where it repeats, the blue edge where it clamps
		frame(quad({ uvScale: [2, 1] }));
		expect(colourAt(0.625)).toBe("red");
		frame(quad({ uvScale: [2, 1], textureRepeat: "no-repeat" }));
		expect(colourAt(0.625)).toBe("blue");
	});

	it("uvRotation turns the texture about uvPivot: half a turn about the middle swaps the halves", (ctx) => {
		requireWebGL(ctx, renderer);
		frame(quad({ uvRotation: Math.PI, uvPivot: [0.5, 0.5] }));
		expect(colourAt(0.25)).toBe("blue");
		expect(colourAt(0.75)).toBe("red");
	});

	it("scrolls with no geometry upload: the offset is read at every draw", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const mesh = quad();
		frame(mesh);
		expect(colourAt(0.25)).toBe("red");
		const bufferData = vi.spyOn(gl, "bufferData");
		const bufferSubData = vi.spyOn(gl, "bufferSubData");
		try {
			mesh.uvOffset.x = 0.5;
			frame(mesh);
			expect(colourAt(0.25)).toBe("blue");
			mesh.uvOffset.x = 0;
			frame(mesh);
			expect(colourAt(0.25)).toBe("red");
			const arrayUploads = [
				...bufferData.mock.calls,
				...bufferSubData.mock.calls,
			].filter((call) => {
				return call[0] === gl.ARRAY_BUFFER;
			});
			expect(arrayUploads).toHaveLength(0);
		} finally {
			bufferData.mockRestore();
			bufferSubData.mockRestore();
		}
	});

	it("moves the alpha map with the texture", (ctx) => {
		requireWebGL(ctx, renderer);
		// opaque on the left, cut on the right
		frame(
			quad({
				alphaMap: split("#ffffff", "#000000"),
				alphaCutoff: 0.5,
				uvOffset: [0.5, 0],
			}),
		);
		// 0.25 → 0.75: the cut half of the map
		expect(colourAt(0.25)).toBe("black");
		// 0.75 → 0.25: kept, and the base texture there is red
		expect(colourAt(0.75)).toBe("red");
	});

	it("applies on the lit program too", (ctx) => {
		requireWebGL(ctx, renderer);
		// lit with no light in the scene draws under a white ambient: the
		// colours are the texture's, through the lit shaders
		frame(quad({ lit: true, uvOffset: [0.5, 0] }));
		expect(colourAt(0.25)).toBe("blue");
		expect(colourAt(0.75)).toBe("red");
	});

	it("applies to an InstancedMesh, one transform for the set", (ctx) => {
		requireWebGL(ctx, renderer);
		const set = quad({ instanceCount: 1, uvOffset: [0.5, 0] }, InstancedMesh);
		set.setInstance(0, new Matrix3d());
		frame(set);
		expect(colourAt(0.25)).toBe("blue");
		expect(colourAt(0.75)).toBe("red");
	});

	it("applies to a lit InstancedMesh too", (ctx) => {
		requireWebGL(ctx, renderer);
		const set = quad(
			{ instanceCount: 1, lit: true, uvOffset: [0.5, 0] },
			InstancedMesh,
		);
		set.setInstance(0, new Matrix3d());
		frame(set);
		expect(colourAt(0.25)).toBe("blue");
		expect(colourAt(0.75)).toBe("red");
	});
});

describe("UV transform, WebGPU block and wrap (mock device)", () => {
	const MODEL = new Matrix3d();

	const makeMesh = (overrides = {}) => {
		const quad = new Float32Array([
			-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
		]);
		return {
			originalVertices: quad,
			vertices: quad,
			indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
			_indicesOriginal: new Uint16Array([0, 1, 2, 0, 2, 3]),
			_geometryVersion: 0,
			uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
			vertexCount: 4,
			texture: { id: "atlas" },
			textureRepeat: undefined,
			_samplesTexture: true,
			vertexColors: undefined,
			alphaCutoff: 0,
			emissive: undefined,
			specular: undefined,
			shininess: 0,
			alphaMap: undefined,
			lit: false,
			cullBackFaces: true,
			rightHanded: false,
			textureGroups: undefined,
			uvScale: new Vector2d(1, 1),
			uvOffset: new Vector2d(0, 0),
			uvRotation: 0,
			uvPivot: new Vector2d(0, 0),
			...overrides,
		};
	};

	const draw = (mesh) => {
		const renderer = createMockWebGPURenderer();
		const batcher = new WebGPUMeshBatcher(renderer);
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		const block = renderer.calls.writes.find((w) => {
			return w.size === MESH_UNIFORM_SIZE;
		});
		expect(block).toBeDefined();
		const binding = renderer.calls.textureBindings.at(-1);
		return { floats: block.floats, options: binding.options };
	};

	it("writes the transform at floats 64 to 69, after the fog height", () => {
		const mesh = makeMesh({
			uvScale: new Vector2d(3, 2),
			uvOffset: new Vector2d(0.25, 0.5),
			uvRotation: 0.3,
			uvPivot: new Vector2d(0.5, 0.5),
		});
		const { floats } = draw(mesh);
		const expected = meshUVTransformInto(mesh, new Float32Array(6));
		expect(Array.from(floats.slice(64, 70))).toEqual(Array.from(expected));
		// the two reserved floats stay zero, and so does the projection
		expect(floats[70]).toBe(0);
		expect(floats[71]).toBe(0);
		expect(Array.from(floats.slice(72, 76))).toEqual([0, 0, 0, 0]);
	});

	it("writes zeros, the identity, for a mesh with no transform", () => {
		const { floats } = draw(makeMesh());
		expect(Array.from(floats.slice(64, 76))).toEqual([
			0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
		]);
	});

	it("hands the texture store a repeating wrap while transformed, and the mesh's own when set", () => {
		expect(draw(makeMesh()).options.repeat).toBeUndefined();
		expect(
			draw(makeMesh({ uvOffset: new Vector2d(0.1, 0) })).options.repeat,
		).toBe("repeat");
		expect(
			draw(
				makeMesh({
					uvOffset: new Vector2d(0.1, 0),
					textureRepeat: "repeat-x",
				}),
			).options.repeat,
		).toBe("repeat-x");
	});

	it("every mesh vertex stage reads the transform, the instanced ones included", () => {
		const line =
			"out.vRegion = select(aRegion + vec2f(dot(uMesh.uvTransform.xy, aRegion), dot(uMesh.uvTransform.zw, aRegion)) + uMesh.uvOffset.xy, aRegion, uMesh.uvMapping.x > 0.5);";
		const modules = {
			mesh: meshWGSL,
			lit: meshLitWGSL,
			instanced: buildInstancedMeshWGSL(meshWGSL, UNLIT_INSTANCED),
			litInstanced: buildInstancedMeshWGSL(meshLitWGSL, LIT_INSTANCED),
		};
		for (const [name, code] of Object.entries(modules)) {
			expect(code.includes(line), name).toBe(true);
			// and the struct carries the three members right after
			// fogHeight, where the batcher writes them (float 64 = byte 256)
			expect(
				/fogHeight : vec4f,[\s\S]*?uvTransform : vec4f,[\s\S]*?uvOffset : vec4f,[\s\S]*?uvMapping : vec4f,\s*\}/.test(
					code,
				),
				name,
			).toBe(true);
		}
	});
});

/**
 * World mapping (#1891): `uvMapping` "object" or "world" projects the texture
 * along three axes and blends by the surface's normal (triplanar mapping).
 * It draws through the lit pipeline, lit or not, since only that one carries
 * normals; an unlit mesh is shaded unlit there.
 */
describe("texture projection: the parameters", () => {
	const projected = (over = {}) => {
		return {
			...uvMesh({}),
			uvMapping: "world",
			uvBlendSharpness: 1,
			_mappingActive: true,
			_samplesTexture: true,
			...over,
		};
	};

	it("is on only for a draw that has a Camera3d", () => {
		expect(meshMappingMode(projected())).toBe(2);
		expect(meshMappingMode(projected({ uvMapping: "object" }))).toBe(1);
		expect(meshMappingMode(projected({ uvMapping: "uv" }))).toBe(0);
		// the 2D path: the mesh's own coordinates
		expect(meshMappingMode(projected({ _mappingActive: false }))).toBe(0);
	});

	it("routes a projected mesh to the lit pipeline, lit or not, and nothing else that was unlit", () => {
		expect(meshUsesLitPipeline(projected())).toBe(true);
		expect(meshUsesLitPipeline(projected({ lit: true }))).toBe(true);
		expect(meshUsesLitPipeline(projected({ _mappingActive: false }))).toBe(
			false,
		);
		expect(meshUsesLitPipeline({ lit: false })).toBe(false);
		expect(meshUsesLitPipeline({ lit: true })).toBe(true);
	});

	it("hands the lit shaders mode, sharpness, the unlit flag and the bridge's z sign", () => {
		const out = new Float32Array(4);
		expect(Array.from(meshUVMappingInto(projected(), out))).toEqual([
			2, 1, 1, 1,
		]);
		expect(
			Array.from(
				meshUVMappingInto(
					projected({
						uvMapping: "object",
						lit: true,
						uvBlendSharpness: 4,
						rightHanded: true,
					}),
					out,
				),
			),
		).toEqual([1, 4, 0, -1]);
		// a negative sharpness is no sharpness: the three blend evenly
		expect(meshUVMappingInto(projected({ uvBlendSharpness: -2 }), out)[1]).toBe(
			0,
		);
		// no projection: all zeros
		expect(
			Array.from(meshUVMappingInto(projected({ uvMapping: "uv" }), out)),
		).toEqual([0, 0, 0, 0]);
	});

	it("carries scale, cos, sin and the turned offset under a projection, the pivot in repeats", () => {
		const r = 0.5;
		const mesh = projected({
			uvScale: new Vector2d(1 / 64, 1 / 32),
			uvOffset: new Vector2d(0.25, 0.5),
			uvRotation: r,
			uvPivot: new Vector2d(0.5, 0.5),
		});
		const t = meshUVTransformInto(mesh, new Float64Array(6));
		expect(t[0]).toBeCloseTo(1 / 64, 9);
		expect(t[1]).toBeCloseTo(1 / 32, 9);
		expect(t[2]).toBeCloseTo(Math.cos(r), 9);
		expect(t[3]).toBeCloseTo(Math.sin(r), 9);
		// the pivot stays where it is: R·p + t = p + offset
		const px = 0.5;
		const py = 0.5;
		const turnedX = Math.cos(r) * px + Math.sin(r) * py;
		const turnedY = -Math.sin(r) * px + Math.cos(r) * py;
		expect(turnedX + t[4]).toBeCloseTo(px + 0.25, 9);
		expect(turnedY + t[5]).toBeCloseTo(py + 0.5, 9);
	});

	it("repeats the texture under a projection, unless textureRepeat says otherwise", () => {
		expect(meshSamplerRepeat(projected())).toBe("repeat");
		expect(meshSamplerRepeat(projected({ textureRepeat: "no-repeat" }))).toBe(
			"no-repeat",
		);
	});
});

describe("texture projection: Mesh", () => {
	let renderer;

	beforeAll(async () => {
		renderer = await getWebGLRenderer(128, 128);
	});

	afterAll(() => {
		releaseWebGLRenderer();
	});

	const canvas = () => {
		const c = document.createElement("canvas");
		c.width = 4;
		c.height = 4;
		return c;
	};

	const quad = (extra = {}) => {
		const mesh = new Mesh(0, 0, {
			vertices: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
			uvs: [0, 0, 1, 0, 1, 1, 0, 1],
			indices: [0, 1, 2, 0, 2, 3],
			texture: canvas(),
			width: 32,
			height: 32,
			...extra,
		});
		mesh.pos.set(64, 64, 0);
		mesh.cullBackFaces = false;
		return mesh;
	};

	const drawOnce = (mesh, worldSpace) => {
		mesh._useWorldSpace = worldSpace;
		const proj = new Matrix3d();
		proj.ortho(0, 128, 128, 0, -1000, 1000);
		renderer.setProjection(proj);
		renderer.save();
		mesh.preDraw(renderer);
		mesh.draw(renderer);
		mesh.postDraw(renderer);
		renderer.restore();
		renderer.flush();
	};

	it("defaults to the mesh's own coordinates and a blend sharpness of 1", (ctx) => {
		requireWebGL(ctx, renderer);
		const mesh = quad();
		expect(mesh.uvMapping).toBe("uv");
		expect(mesh.uvBlendSharpness).toBe(1);
		expect(quad({ uvMapping: "world" }).uvMapping).toBe("world");
		expect(quad({ uvMapping: "object" }).uvMapping).toBe("object");
		// anything else is the default, as `outlineMode` treats its own
		expect(quad({ uvMapping: "planar" }).uvMapping).toBe("uv");
		expect(quad({ uvBlendSharpness: 6 }).uvBlendSharpness).toBe(6);
	});

	it("gives an unlit projected mesh normals at construction, and leaves a plain one without", (ctx) => {
		requireWebGL(ctx, renderer);
		expect(quad().originalNormals).toBeUndefined();
		expect(quad({ uvMapping: "world" }).originalNormals).toBeInstanceOf(
			Float32Array,
		);
	});

	it("generates them on the first projected draw when the mapping is switched on later", (ctx) => {
		requireWebGL(ctx, renderer);
		const mesh = quad();
		const version = mesh._geometryVersion;
		mesh.uvMapping = "world";
		drawOnce(mesh, true);
		expect(mesh.originalNormals).toBeInstanceOf(Float32Array);
		// so the retained geometry is uploaded again, with them
		expect(mesh._geometryVersion).toBe(version + 1);
	});

	it("projects on a 3D draw only, and says so once when the app's camera is 2D", (ctx) => {
		requireWebGL(ctx, renderer);
		resetWarnOnce();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const mesh = quad({ uvMapping: "world" });
			drawOnce(mesh, true);
			expect(mesh._mappingActive).toBe(true);
			expect(warn).not.toHaveBeenCalled();
			drawOnce(mesh, false);
			drawOnce(mesh, false);
			expect(mesh._mappingActive).toBe(false);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toMatch(/uvMapping.*Camera2d/);
		} finally {
			warn.mockRestore();
		}
	});

	it("says once that a normal map is not applied under a projection", (ctx) => {
		requireWebGL(ctx, renderer);
		resetWarnOnce();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const mesh = quad({ uvMapping: "world", lit: true });
			mesh.normalMap = renderer.cache.get(canvas());
			drawOnce(mesh, true);
			drawOnce(mesh, true);
			const calls = warn.mock.calls.filter((c) => {
				return /normalMap/.test(c[0]);
			});
			expect(calls).toHaveLength(1);
		} finally {
			warn.mockRestore();
		}
	});
});

describe("texture projection: WebGL pixels", () => {
	let renderer;

	beforeAll(async () => {
		renderer = await getWebGLRenderer(128, 128);
	});

	afterAll(() => {
		releaseWebGLRenderer();
	});

	/** 4×4: left half red and right half blue, or top red and bottom blue */
	const split = (vertical = false) => {
		const c = document.createElement("canvas");
		c.width = 4;
		c.height = 4;
		const g = c.getContext("2d");
		g.fillStyle = "#ff0000";
		g.fillRect(0, 0, vertical ? 4 : 2, vertical ? 2 : 4);
		g.fillStyle = "#0000ff";
		g.fillRect(
			vertical ? 0 : 2,
			vertical ? 2 : 0,
			vertical ? 4 : 2,
			vertical ? 2 : 4,
		);
		return c;
	};

	// the quad faces the camera: render space looks along +z, so its normal
	// is -z (the bridge negates y only, so the source normal is -z too)
	const TOWARD = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];

	const quad = (half, x, y, extra = {}, Kind = Mesh) => {
		const mesh = new Kind(0, 0, {
			vertices: [
				-half,
				-half,
				0,
				half,
				-half,
				0,
				half,
				half,
				0,
				-half,
				half,
				0,
			],
			uvs: [0, 0, 1, 0, 1, 1, 0, 1],
			indices: [0, 1, 2, 0, 2, 3],
			normals: TOWARD,
			texture: split(),
			width: half * 2,
			height: half * 2,
			...extra,
		});
		mesh.pos.set(x, y, 0);
		mesh._useWorldSpace = true;
		mesh.cullBackFaces = false;
		return mesh;
	};

	const frame = (...meshes) => {
		renderer.clearColor("#000000");
		// a new frame clears depth too: the next mesh draw does it, as at a
		// real frame boundary (the tilted floor below writes depth nearer
		// than the flat quads drawn after it)
		renderer._meshDepthDirty = true;
		const proj = new Matrix3d();
		proj.ortho(0, 128, 128, 0, -1000, 1000);
		renderer.setProjection(proj);
		for (const mesh of meshes) {
			renderer.save();
			mesh.preDraw(renderer);
			mesh.draw(renderer);
			mesh.postDraw(renderer);
			renderer.restore();
		}
		renderer.flush();
	};

	/** "R", "B" or "." per pixel along a row, from x0 to x1 */
	const row = (y, x0, x1) => {
		const gl = renderer.gl;
		const px = new Uint8Array(4);
		let out = "";
		for (let x = x0; x < x1; x++) {
			gl.readPixels(x, 128 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
			out +=
				px[0] > 200 && px[2] < 60
					? "R"
					: px[2] > 200 && px[0] < 60
						? "B"
						: px[0] + px[1] + px[2] < 60
							? "."
							: "?";
		}
		return out;
	};

	it("world: two meshes of different sizes tile at the same density, in step", (ctx) => {
		requireWebGL(ctx, renderer);
		const settings = { uvMapping: "world", uvScale: 1 / 16 };
		frame(quad(48, 64, 32, settings), quad(24, 64, 96, settings));
		// one repeat every 16 units, wherever the mesh is: red where the
		// world x falls in the first half of a repeat (x = 32 to 39, 48 to
		// 55…), blue in the second
		const big = row(32, 40, 88);
		const small = row(96, 40, 88);
		expect(big).toBe("BBBBBBBBRRRRRRRR".repeat(3));
		expect(small).toBe(big);
	});

	it("world: the texture stays put as the mesh moves; object: it moves with it", (ctx) => {
		requireWebGL(ctx, renderer);
		const world = quad(24, 64, 64, { uvMapping: "world", uvScale: 1 / 16 });
		frame(world);
		const before = row(64, 48, 80);
		world.pos.x += 4;
		frame(world);
		expect(row(64, 48, 80)).toBe(before);

		const object = quad(24, 64, 64, { uvMapping: "object", uvScale: 2 });
		frame(object);
		const start = row(64, 44, 76);
		object.pos.x += 4;
		frame(object);
		// the same pattern, four pixels to the right
		expect(row(64, 48, 80)).toBe(start);
	});

	it("object: counts repeats across a mesh fitted to its width, reading left to right", (ctx) => {
		requireWebGL(ctx, renderer);
		frame(quad(24, 64, 64, { uvMapping: "object", uvScale: 2 }));
		// two repeats over 48 px: 12 red, 12 blue, twice
		expect(row(64, 40, 88)).toBe(
			"R".repeat(12) + "B".repeat(12) + "R".repeat(12) + "B".repeat(12),
		);
	});

	it("stands a wall's texture upright: V runs down the screen", (ctx) => {
		requireWebGL(ctx, renderer);
		frame(
			quad(24, 64, 64, {
				texture: split(true),
				uvMapping: "world",
				uvScale: 1 / 48,
			}),
		);
		// a column through the quad, which spans y 40 to 88; one repeat every
		// 48 units, so y 48 to 71 is the top half of one (red, the top of the
		// image) and 72 to 95 its bottom half
		const gl = renderer.gl;
		const px = new Uint8Array(4);
		const at = (y) => {
			gl.readPixels(64, 128 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
			return px[0] > 200 ? "R" : px[2] > 200 ? "B" : "?";
		};
		expect(at(44)).toBe("B");
		expect(at(52)).toBe("R");
		expect(at(68)).toBe("R");
		expect(at(76)).toBe("B");
		expect(at(84)).toBe("B");
	});

	it("on a floor, uvScale.x runs along both horizontal axes: x and z alike", (ctx) => {
		requireWebGL(ctx, renderer);
		// a quad tilted so its depth follows the screen's y, its normal set
		// to face up (-y, render space being Y-down): the floor projection
		// reads (x, z), and an orthographic view still shows it whole
		const half = 24;
		const floor = new Mesh(0, 0, {
			vertices: [
				-half,
				-half,
				-half,
				half,
				-half,
				-half,
				half,
				half,
				half,
				-half,
				half,
				half,
			],
			uvs: [0, 0, 1, 0, 1, 1, 0, 1],
			indices: [0, 1, 2, 0, 2, 3],
			normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
			texture: split(true),
			width: half * 2,
			height: half * 2,
			// 16 units a repeat horizontally, 48 vertically: a floor has no
			// vertical axis, so z must tile every 16 as x does
			uvMapping: "world",
			uvScale: [1 / 16, 1 / 48],
		});
		floor.pos.set(64, 64, 0);
		floor._useWorldSpace = true;
		floor.cullBackFaces = false;
		frame(floor);
		// a column down the quad: the image's top (red) and bottom (blue)
		// halves alternate every 8 px of depth, so every run inside is 8 long
		const gl = renderer.gl;
		const px = new Uint8Array(4);
		let column = "";
		for (let y = 44; y < 84; y++) {
			gl.readPixels(64, 128 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
			column += px[0] > 200 ? "R" : px[2] > 200 ? "B" : "?";
		}
		const runs = column.match(/R+|B+|\?+/g);
		// the first and last runs are cut by the window; the rest are whole
		const inner = runs.slice(1, -1).map((r) => {
			return r.length;
		});
		expect(inner.length).toBeGreaterThanOrEqual(3);
		for (const length of inner) {
			expect(length).toBe(8);
		}
	});

	it("projects the alpha map with the texture", (ctx) => {
		requireWebGL(ctx, renderer);
		const mask = document.createElement("canvas");
		mask.width = 4;
		mask.height = 4;
		const g = mask.getContext("2d");
		g.fillStyle = "#ffffff";
		g.fillRect(0, 0, 2, 4);
		g.fillStyle = "#000000";
		g.fillRect(2, 0, 2, 4);
		frame(
			quad(24, 64, 64, {
				uvMapping: "world",
				uvScale: 1 / 16,
				alphaMap: mask,
				alphaCutoff: 0.5,
			}),
		);
		// kept where the texture is red, cut where it is blue
		expect(row(64, 48, 80)).toBe("RRRRRRRR........".repeat(2));
	});

	it("draws an unlit mesh through the lit program, flagged unlit; a lit one, not", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		const read = () => {
			const shader = renderer.currentBatcher.currentShader;
			const location = gl.getUniformLocation(shader.program, "uUVMapping");
			return Array.from(gl.getUniform(shader.program, location));
		};
		frame(quad(24, 64, 64, { uvMapping: "world", uvBlendSharpness: 3 }));
		expect(renderer.currentBatcher).toBe(renderer.batchers.get("litMesh"));
		expect(read()).toEqual([2, 3, 1, 1]);
		frame(quad(24, 64, 64, { uvMapping: "object", lit: true }));
		expect(read()).toEqual([1, 1, 0, 1]);
	});

	it("uses the mesh's own coordinates on a 2D draw, through the unlit batcher", (ctx) => {
		requireWebGL(ctx, renderer);
		const mesh = quad(24, 64, 64, { uvMapping: "world", uvScale: 1 / 16 });
		mesh._useWorldSpace = false;
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			frame(mesh);
		} finally {
			warn.mockRestore();
		}
		// the lean unlit batcher, with no projection on this draw
		expect(renderer.currentBatcher).toBe(renderer.batchers.get("mesh"));
		expect(meshMappingMode(mesh)).toBe(0);
	});

	it("projects an InstancedMesh, each instance where it stands", (ctx) => {
		requireWebGL(ctx, renderer);
		const set = quad(
			16,
			0,
			0,
			{ instanceCount: 2, uvMapping: "world", uvScale: 1 / 16 },
			InstancedMesh,
		);
		// instances are placed in the geometry's own units, which the mesh
		// fits to its 32 px width: about 26 px left and 27 px right of x 64
		set.pos.set(64, 64, 0);
		set.setInstance(0, new Matrix3d().translate(-0.8, 0, 0));
		set.setInstance(1, new Matrix3d().translate(0.85, 0, 0));
		// a plain mesh with the same projection first: the instanced draw
		// then switches program, and must send the projection to the new
		// one rather than trust what the batcher sent the last
		frame(quad(16, 64, 64, { uvMapping: "world", uvScale: 1 / 16 }));
		frame(set);
		// both instances show the world's stripes, in step with each other
		const left = row(64, 32, 48);
		const right = row(64, 80, 96);
		expect(left).toBe("RRRRRRRRBBBBBBBB");
		expect(right).toBe(left);
	});
});

describe("texture projection: WebGPU block (mock device)", () => {
	const MODEL = new Matrix3d();
	const draw = (mesh) => {
		const renderer = createMockWebGPURenderer();
		const batcher = new WebGPUMeshBatcher(renderer);
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		return renderer.calls.writes.find((w) => {
			return w.size === MESH_UNIFORM_SIZE;
		}).floats;
	};
	const quadMesh = (over) => {
		const v = new Float32Array([
			-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
		]);
		return {
			originalVertices: v,
			vertices: v,
			originalNormals: new Float32Array(12),
			indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
			_indicesOriginal: new Uint16Array([0, 1, 2, 0, 2, 3]),
			_geometryVersion: 0,
			uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
			vertexCount: 4,
			texture: { id: "atlas" },
			_samplesTexture: true,
			alphaCutoff: 0,
			shininess: 0,
			cullBackFaces: true,
			uvScale: new Vector2d(1 / 64, 1 / 32),
			uvOffset: new Vector2d(0, 0),
			uvRotation: 0,
			uvPivot: new Vector2d(0, 0),
			uvMapping: "world",
			uvBlendSharpness: 2,
			_mappingActive: true,
			...over,
		};
	};

	it("writes the projection at floats 72 to 75 and its transform at 64 to 69", () => {
		const floats = draw(quadMesh());
		expect(floats[64]).toBeCloseTo(1 / 64, 9);
		expect(floats[65]).toBeCloseTo(1 / 32, 9);
		expect(floats[66]).toBe(1);
		expect(floats[67]).toBe(0);
		expect(Array.from(floats.slice(72, 76))).toEqual([2, 2, 1, 1]);
	});

	it("writes mode 0 on a draw without a Camera3d", () => {
		const floats = draw(quadMesh({ _mappingActive: false }));
		expect(Array.from(floats.slice(72, 76))).toEqual([0, 0, 0, 0]);
	});

	it("the lit module projects, skips the normal map under it, and shades an unlit mesh unlit", () => {
		expect(meshLitWGSL).toContain(
			"let t = triplanar(in.vMapPos, in.vMapNormal);",
		);
		expect(meshLitWGSL).toContain("if (uMesh.params.z > 0.5 && !projected) {");
		expect(meshLitWGSL).toContain(
			"if (nLength < 1e-6 || uMesh.uvMapping.z > 0.5) {",
		);
		// and the instanced lit module carries the projection's inputs
		const instanced = buildInstancedMeshWGSL(meshLitWGSL, {
			...LIT_INSTANCED,
			hasData: true,
			hasColor: true,
		});
		expect(instanced).toContain("out.vMapPos = ");
		expect(instanced).toContain("out.vMapNormal = ");
	});
});
