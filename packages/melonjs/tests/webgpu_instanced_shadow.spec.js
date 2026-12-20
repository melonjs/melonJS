import "./helpers/webgpu-globals.js";
import { beforeEach, describe, expect, it } from "vitest";
import { Matrix3d } from "../src/index.js";
import WebGPUMeshBatcher, {
	MESH_UNIFORM_SIZE,
} from "../src/video/webgpu/batchers/mesh_batcher.js";
import meshWGSL from "../src/video/webgpu/shaders/mesh.wgsl";
import meshShadowWGSL from "../src/video/webgpu/shaders/mesh-shadow-instanced.wgsl";
import {
	makeInstancedMesh,
	makeRetainedMesh,
} from "./helpers/webgpu-mesh-stubs.js";
import { createMockWebGPURenderer } from "./helpers/webgpu-mock-renderer.js";

/**
 * What an instanced ground shadow hands its WebGPU module (#1933).
 *
 * The module builds each blob from its own instance and from what the set
 * shares: the prototype's box, its middle, the stretch and tilt, and the
 * floor's height. Those sixteen floats ride the per-draw mesh uniform block,
 * in the four slots the mesh module fills with its material and a blob never
 * reads. Nothing here compiles WGSL (headless Chromium has no adapter), so
 * the two halves of that contract are checked apart: where the batcher
 * writes the values, and that the module's struct reads them from there.
 * `instanced-shadow-pixels.spec.js` draws them, where there is a GPU.
 */

/** the members of `struct MeshUniforms`, as `[name, type]` */
const members = (source) => {
	const body = source.match(/struct MeshUniforms \{([\s\S]*?)\};/)[1];
	return [...body.matchAll(/^\s*(\w+)\s*:\s*([\w<>]+),/gm)].map((m) => {
		return [m[1], m[2]];
	});
};
/** one column of those: 0 the names, 1 the types */
const column = (list, i) => {
	return list.map((member) => {
		return member[i];
	});
};

describe("WebGPU instanced ground shadow (#1933)", () => {
	let renderer;
	let batcher;

	beforeEach(() => {
		renderer = createMockWebGPURenderer();
		batcher = new WebGPUMeshBatcher(renderer);
	});

	const uniformWrite = () => {
		const writes = renderer.calls.writes.filter((w) => {
			return w.size === MESH_UNIFORM_SIZE;
		});
		expect(writes.length).toBeGreaterThan(0);
		return writes.at(-1).floats;
	};

	it("writes the set's values over floats 36 to 51", () => {
		const params = Float32Array.from({ length: 16 }, (_, i) => {
			return i + 0.5;
		});
		renderer._replayBlend = "normal";
		batcher.drawInstancedShadow(
			makeInstancedMesh({ _shadowParams: params }),
			new Matrix3d(),
			0xff000000,
			makeRetainedMesh(),
		);
		expect(Array.from(uniformWrite().slice(36, 52))).toEqual(
			Array.from(params),
		);
	});

	it("leaves an ordinary mesh's material where it was", () => {
		batcher.drawRetainedMesh(
			makeRetainedMesh({ alphaCutoff: 0.25 }),
			new Matrix3d(),
			0xffffffff,
		);
		// the alpha cutoff, the first of those floats
		expect(uniformWrite()[36]).toBeCloseTo(0.25, 6);
	});

	it("reads them from the slots the batcher writes", () => {
		const mesh = members(meshWGSL);
		const shadow = members(meshShadowWGSL);
		// the same block, slot for slot: only the names of four differ
		expect(column(shadow, 1)).toEqual(column(mesh, 1));
		// model and view (two mat4), the tint, then the four (floats 36-51)
		expect(column(mesh.slice(3, 7), 0)).toEqual([
			"params",
			"emissive",
			"specular",
			"eye",
		]);
		expect(column(shadow.slice(3, 7), 0)).toEqual([
			"shadowSize",
			"shadowCentre",
			"shadowWarp",
			"shadowPlane",
		]);
		expect(shadow.slice(0, 3)).toEqual(mesh.slice(0, 3));
		expect(shadow.slice(7)).toEqual(mesh.slice(7));
	});
});
