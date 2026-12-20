import "./helpers/webgpu-globals.js";
import { beforeEach, describe, expect, it } from "vitest";
import { Matrix3d } from "../src/index.js";
import WebGPULitMeshBatcher from "../src/video/webgpu/batchers/lit_mesh_batcher.js";
import WebGPUMeshBatcher, {
	MESH_UNIFORM_SIZE,
} from "../src/video/webgpu/batchers/mesh_batcher.js";
import {
	buildInstancedMeshWGSL,
	LIT_INSTANCED,
} from "../src/video/webgpu/shaders/mesh-instanced.js";
import meshLitWGSL from "../src/video/webgpu/shaders/mesh-lit.wgsl";
import { makeRetainedMesh as makeMesh } from "./helpers/webgpu-mesh-stubs.js";
import { createMockWebGPURenderer } from "./helpers/webgpu-mock-renderer.js";

/**
 * `Camera3d#setSky` on WebGPU. The pixels are pinned in
 * `camera3d-sky.spec.js`, on WebGPU too where there is an adapter. A headless
 * browser has none, so this pins what WebGPU is handed (the per-draw block,
 * the lights group's sky bindings) and what its shader does with them, plain
 * and instanced, wherever the tests run.
 */
const MODEL = new Matrix3d();

describe("WebGPU sky", () => {
	describe("the per-draw block", () => {
		let renderer;
		let batcher;

		beforeEach(() => {
			renderer = createMockWebGPURenderer();
			batcher = new WebGPUMeshBatcher(renderer);
		});

		const floatsOf = (mesh) => {
			renderer.calls.writes.length = 0;
			batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
			const write = renderer.calls.writes.find((w) => {
				return w.size === MESH_UNIFORM_SIZE;
			});
			expect(write).toBeDefined();
			return write.floats;
		};

		it("carries metallic and roughness at floats 76 and 77", () => {
			const floats = floatsOf(makeMesh({ metallic: 0.25, roughness: 0.5 }));
			expect(Array.from(floats.slice(76, 80))).toEqual([0.25, 0.5, 0, 0]);
		});

		it("flags a metallic-roughness map at float 78", () => {
			expect(floatsOf(makeMesh())[78]).toBe(0);
			expect(
				floatsOf(makeMesh({ metallicRoughnessMap: { id: "mr" } }))[78],
			).toBe(1);
		});

		it("binds the metallic-roughness map in the material group, the diffuse texture as filler", () => {
			const map = { id: "mr" };
			floatsOf(makeMesh({ metallicRoughnessMap: map }));
			const mapped = renderer.calls.textureBindings.at(-1);
			expect(mapped.metalRoughTexture).toBe(map);
			const mesh = makeMesh();
			floatsOf(mesh);
			const plain = renderer.calls.textureBindings.at(-1);
			expect(plain.metalRoughTexture).toBe(mesh.texture);
			// and the wrap/mip options still arrive in their own place
			expect(typeof plain.options.mipmaps).toBe("boolean");
		});

		it("reads the defaults, metallic 0 and roughness 1, and clamps", () => {
			expect(Array.from(floatsOf(makeMesh()).slice(76, 78))).toEqual([0, 1]);
			const out = floatsOf(makeMesh({ metallic: 3, roughness: -2 }));
			expect(Array.from(out.slice(76, 78))).toEqual([1, 0]);
		});

		it("carries the camera's sky at floats 80 to 83", () => {
			renderer._sky3d = {
				texture: { id: "sky" },
				intensity: 0.75,
				rotation: 0.5,
				maxLod: 9,
			};
			expect(Array.from(floatsOf(makeMesh()).slice(80, 84))).toEqual([
				0.75, 0.5, 9, 0,
			]);
		});

		it("flags the backdrop, and only while a sky is installed", () => {
			renderer._sky3d = {
				texture: { id: "sky" },
				intensity: 1,
				rotation: 0,
				maxLod: 0,
			};
			expect(floatsOf(makeMesh({ _skyBackdrop: true }))[83]).toBe(1);
			renderer._sky3d = null;
			renderer.calls.writes.length = 0;
			expect(floatsOf(makeMesh({ _skyBackdrop: true }))[83]).toBe(0);
		});

		it("zeroes the sky when there is none", () => {
			renderer._sky3d = null;
			expect(Array.from(floatsOf(makeMesh()).slice(80, 84))).toEqual([
				0, 0, 0, 0,
			]);
		});
	});

	describe("the lights group", () => {
		it("binds the sky texture and sampler beside the light block", () => {
			const renderer = createMockWebGPURenderer();
			const batcher = new WebGPULitMeshBatcher(renderer);
			const layout = batcher.ensureLightsLayout();
			const entries = layout.descriptor?.entries ?? layout.entries;
			expect(
				entries.map((e) => {
					return e.binding;
				}),
			).toEqual([0, 1, 2]);
			expect(entries[1].texture).toBeDefined();
			expect(entries[2].sampler).toBeDefined();
		});

		it("wraps the sky round across, but not over the top", () => {
			// a vertical wrap blurs the zenith into the ground at the bottom
			// of the image (and the nadir into the sky) on a rough surface
			const renderer = createMockWebGPURenderer();
			const batcher = new WebGPULitMeshBatcher(renderer);
			renderer._sky3d = {
				texture: { id: "sky" },
				intensity: 1,
				rotation: 0,
				maxLod: 6,
			};
			const { sampler } = batcher.skyBinding();
			expect(sampler.repeat).toBe("repeat-x");
			expect(sampler.mipmaps).toBe(true);
		});
	});

	describe("the shader", () => {
		const SAMPLE = /textureSampleLevel\(uSkyMap, uSkySampler/;
		const BACKDROP = /if \(uMesh\.sky\.w > 0\.5\)/;
		const BINDINGS = [
			/@group\(2\) @binding\(1\) var uSkyMap : texture_2d<f32>;/,
			/@group\(2\) @binding\(2\) var uSkySampler : sampler;/,
		];

		it("reads the sky at a given level, and draws the backdrop", () => {
			expect(meshLitWGSL).toMatch(SAMPLE);
			expect(meshLitWGSL).toMatch(BACKDROP);
			for (const binding of BINDINGS) {
				expect(meshLitWGSL).toMatch(binding);
			}
		});

		it("and so does the instanced lit path", () => {
			const instanced = buildInstancedMeshWGSL(meshLitWGSL, LIT_INSTANCED);
			expect(instanced).toMatch(SAMPLE);
			expect(instanced).toMatch(BACKDROP);
		});

		it("samples the metallic-roughness map above the cutout, blue and green", () => {
			expect(meshLitWGSL).toMatch(
				/@group\(1\) @binding\(6\) var uMetalRoughMap : texture_2d<f32>;/,
			);
			const sample = meshLitWGSL.indexOf(
				"textureSample(uMetalRoughMap, uMetalRoughSampler, in.vRegion).bg",
			);
			const cutout = meshLitWGSL.indexOf("if (base.a < uMesh.params.x)");
			expect(sample).toBeGreaterThan(-1);
			// derivatives (an implicit-level sample) are not allowed after a
			// discard in WGSL
			expect(sample).toBeLessThan(cutout);
		});

		it("turns the sky toward +x as rotation grows", () => {
			expect(meshLitWGSL).toMatch(/0\.5 - uMesh\.sky\.y \* 0\.15915494/);
		});
	});
});
