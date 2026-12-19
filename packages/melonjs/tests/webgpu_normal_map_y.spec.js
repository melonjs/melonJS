import "./helpers/webgpu-globals.js";
import { beforeEach, describe, expect, it } from "vitest";
import { Matrix3d } from "../src/index.js";
import { meshNormalMapY } from "../src/video/gpu/meshmaterial.js";
import meshLitGLSL from "../src/video/webgl/shaders/mesh-lit.frag";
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
 * The normal-map convention on both GPU backends: OpenGL-style by default,
 * DirectX-style under `Mesh#normalMapInvertY`.
 *
 * The pixels are pinned in `mesh-normal-map-direction.spec.js`, on WebGPU
 * too where there is an adapter. A headless browser has none, so this pins
 * what WebGPU is handed (the sign in the per-draw block) and what its shaders
 * do with it, plain and instanced, wherever the tests run.
 */
const MODEL = new Matrix3d();

describe("normal map convention", () => {
	it("reads OpenGL-style (-1) unless the mesh asks for DirectX-style (1)", () => {
		expect(meshNormalMapY({})).toBe(-1);
		expect(meshNormalMapY({ normalMapInvertY: false })).toBe(-1);
		expect(meshNormalMapY({ normalMapInvertY: true })).toBe(1);
	});

	describe("the WebGPU per-draw block", () => {
		let renderer;
		let batcher;

		beforeEach(() => {
			renderer = createMockWebGPURenderer();
			batcher = new WebGPUMeshBatcher(renderer);
		});

		const floatsOf = (mesh) => {
			batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
			const write = renderer.calls.writes.find((w) => {
				return w.size === MESH_UNIFORM_SIZE;
			});
			expect(write).toBeDefined();
			return write.floats;
		};

		it("carries the sign in uvOffset.z, float 70", () => {
			expect(floatsOf(makeMesh())[70]).toBe(-1);
		});

		it("carries 1 for a DirectX-style map", () => {
			expect(floatsOf(makeMesh({ normalMapInvertY: true }))[70]).toBe(1);
		});

		it("leaves the UV offset itself alone", () => {
			const floats = floatsOf(makeMesh({ normalMapInvertY: true }));
			expect([floats[68], floats[69], floats[71]]).toEqual([0, 0, 0]);
		});
	});

	describe("the shaders", () => {
		const SAMPLE_SIGN = /sampled\.y \* uMesh\.uvOffset\.z/;

		it("WGSL applies the sign to the sampled green", () => {
			expect(meshLitWGSL).toMatch(SAMPLE_SIGN);
		});

		it("WGSL applies it on the instanced lit path too", () => {
			expect(buildInstancedMeshWGSL(meshLitWGSL, LIT_INSTANCED)).toMatch(
				SAMPLE_SIGN,
			);
		});

		// WebGPU's framebuffer y runs down where GL's window y runs up, so its
		// `dpdy` is the negative of GLSL's `dFdy`. Taken as it comes, the
		// tangent frame turns both axes of every map around on WebGPU alone:
		// bumps lit as dents, which is how WebGPU drew normal maps before
		// 20.22. The direction spec sees it at the pixel where WebGPU runs;
		// this keeps the two derivatives negated where it does not.
		const FRAME_IN_GL_DIRECTION = [
			/let dp2 = -dpdy\(worldPos\);/,
			/let duv2 = -dpdy\(uv\);/,
		];

		it("WGSL takes the vertical derivatives in GL's direction", () => {
			for (const pattern of FRAME_IN_GL_DIRECTION) {
				expect(meshLitWGSL).toMatch(pattern);
			}
		});

		it("and so does the instanced lit path", () => {
			const instanced = buildInstancedMeshWGSL(meshLitWGSL, LIT_INSTANCED);
			for (const pattern of FRAME_IN_GL_DIRECTION) {
				expect(instanced).toMatch(pattern);
			}
		});

		it("GLSL applies the sign to the sampled green", () => {
			expect(meshLitGLSL).toMatch(/mapped\.y \*= uNormalMapY;/);
		});
	});
});
