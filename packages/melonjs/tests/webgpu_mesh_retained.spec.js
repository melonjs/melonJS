import "./helpers/webgpu-globals.js";
import { beforeEach, describe, expect, it } from "vitest";
import { Matrix3d, Vector2d, WebGPURenderer } from "../src/index.js";
import WebGPUMeshBatcher from "../src/video/webgpu/batchers/mesh_batcher.js";
import { createMockWebGPURenderer } from "./helpers/webgpu-mock-renderer.js";

/**
 * The retained mesh path on WebGPU — the GL retained-geometry contract
 * (upload once, placement by uniforms, `needsUpdate` invalidation) plus
 * the queue-law hardening this backend demands: a version bump on a mesh
 * that already drew this frame lands in FRESH buffers with the old pair
 * retired, never an in-place write.
 */
function makeRetainedMesh(overrides = {}) {
	return {
		originalVertices: new Float32Array([
			-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
		]),
		uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
		_indicesOriginal: new Uint16Array([0, 1, 2, 0, 2, 3]),
		_geometryVersion: 0,
		vertexCount: 4,
		texture: { id: "atlas" },
		textureRepeat: undefined,
		vertexColors: undefined,
		alphaCutoff: 0,
		emissive: undefined,
		lit: false,
		cullBackFaces: true,
		rightHanded: false,
		...overrides,
	};
}

const MODEL = (() => {
	// stand-in model matrix: identity with a translation — only .val is read
	const val = new Float32Array(16);
	val[0] = val[5] = val[10] = val[15] = 1;
	val[12] = 32;
	val[13] = 16;
	return { val };
})();

describe("WebGPU retained mesh geometry (mock device)", () => {
	let renderer;
	let batcher;

	beforeEach(() => {
		renderer = createMockWebGPURenderer();
		batcher = new WebGPUMeshBatcher(renderer);
	});

	function geometryWrites() {
		return renderer.calls.writes.filter((w) => {
			return (
				w.buffer.label === "melonJS retained mesh vertices" ||
				w.buffer.label === "melonJS retained mesh indices"
			);
		});
	}

	it("uploads once and redraws from resident buffers (zero re-upload)", () => {
		const mesh = makeRetainedMesh();
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		expect(geometryWrites()).toHaveLength(2);
		expect(renderer.calls.drawIndexed).toEqual([6]);

		renderer.frameId++;
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		batcher.drawRetainedMesh(mesh, MODEL, 0xff00ff00);
		// still just the original two geometry writes — placement and tint
		// changes ride the uniform snapshot alone
		expect(geometryWrites()).toHaveLength(2);
		expect(renderer.calls.drawIndexed).toEqual([6, 6, 6]);
	});

	it("binds the retained buffers, not the arenas, and stamps the draw frame", () => {
		const mesh = makeRetainedMesh();
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);

		const geometry = batcher.retained.get(mesh);
		expect(geometry).toBeDefined();
		const vBind = renderer.calls.vertexBufferBinds.at(-1);
		expect(vBind.buffer).toBe(geometry.vertexBuffer);
		const iBind = renderer.calls.indexBufferBinds.at(-1);
		expect(iBind.buffer).toBe(geometry.indexBuffer);
		expect(iBind.format).toBe("uint16");
		expect(geometry.lastDrawnFrameId).toBe(renderer.frameId);
	});

	it("the model matrix lands in the uniform snapshot (placement is uniforms, not geometry)", () => {
		batcher.drawRetainedMesh(makeRetainedMesh(), MODEL, 0xffffffff);
		const uniformWrite = renderer.calls.writes.find((w) => {
			return w.buffer === renderer.effectUniformArena.page;
		});
		expect(uniformWrite.floats[12]).toBe(32);
		expect(uniformWrite.floats[13]).toBe(16);
	});

	it("a geometry version bump re-uploads exactly once", () => {
		const mesh = makeRetainedMesh();
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		expect(geometryWrites()).toHaveLength(2);

		renderer.frameId++;
		mesh._geometryVersion++;
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		expect(geometryWrites()).toHaveLength(4);

		renderer.frameId++;
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		expect(geometryWrites()).toHaveLength(4);
	});

	it("a cross-frame version bump re-uses the buffers in place (no retire)", () => {
		const mesh = makeRetainedMesh();
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		const geometry = batcher.retained.get(mesh);
		const vertexBuffer = geometry.vertexBuffer;

		renderer.frameId++;
		mesh._geometryVersion++;
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		expect(geometry.vertexBuffer).toBe(vertexBuffer);
		expect(renderer.calls.retiredBuffers).toHaveLength(0);
	});

	it("a SAME-frame version bump after a draw goes to fresh buffers and retires the old pair (queue law)", () => {
		const mesh = makeRetainedMesh();
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		const geometry = batcher.retained.get(mesh);
		const oldVertexBuffer = geometry.vertexBuffer;
		const oldIndexBuffer = geometry.indexBuffer;

		// same frame (Sprite3d UV animation, a second camera draw)
		mesh._geometryVersion++;
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		expect(geometry.vertexBuffer).not.toBe(oldVertexBuffer);
		expect(renderer.calls.retiredBuffers).toEqual([
			oldVertexBuffer,
			oldIndexBuffer,
		]);
	});

	it("uint32 indices keep their format; odd uint16 counts pad the write to 4 bytes", () => {
		const wide = makeRetainedMesh({
			_indicesOriginal: new Uint32Array([0, 1, 2, 0, 2, 3]),
		});
		batcher.drawRetainedMesh(wide, MODEL, 0xffffffff);
		expect(renderer.calls.indexBufferBinds.at(-1).format).toBe("uint32");

		// one triangle = 3 uint16 = 6 bytes → padded to 8
		const odd = makeRetainedMesh({
			_indicesOriginal: new Uint16Array([0, 1, 2]),
		});
		batcher.drawRetainedMesh(odd, MODEL, 0xffffffff);
		const indexWrite = renderer.calls.writes.find((w) => {
			return w.buffer.label === "melonJS retained mesh indices" && w.size === 8;
		});
		expect(indexWrite).toBeDefined();
		expect(renderer.calls.drawIndexed.at(-1)).toBe(3);
	});

	it("deleteMeshGeometry releases through every batcher and forgets the mesh", () => {
		const mesh = makeRetainedMesh();
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);
		const geometry = batcher.retained.get(mesh);
		const buffers = [geometry.vertexBuffer, geometry.indexBuffer];

		// `deleteMeshGeometry` also purges the transparent queue, so the stub
		// needs that method — the real one lives on the base `Renderer`
		const stub = {
			batchers: new Map([["mesh", batcher]]),
			removeQueuedTransparent: () => {},
		};
		WebGPURenderer.prototype.deleteMeshGeometry.call(stub, mesh);
		expect(batcher.retained.has(mesh)).toBe(false);
		expect(renderer.calls.retiredBuffers).toEqual(buffers);
	});

	it("meshes of the same geometry share one copy, retired with its last user", () => {
		const first = makeRetainedMesh();
		const second = makeRetainedMesh();
		batcher.drawRetainedMesh(first, MODEL, 0xffffffff);
		batcher.drawRetainedMesh(second, MODEL, 0xffffffff);
		// one upload of vertices and indices between them
		expect(geometryWrites()).toHaveLength(2);
		const shared = batcher.retained.get(first);
		expect(batcher.retained.get(second)).toBe(shared);
		expect(batcher.sharedGeometry.size).toBe(1);

		const buffers = [shared.vertexBuffer, shared.indexBuffer];
		batcher.releaseRetained(first);
		expect(renderer.calls.retiredBuffers).toHaveLength(0);
		batcher.releaseRetained(second);
		expect(renderer.calls.retiredBuffers).toEqual(buffers);
		expect(batcher.sharedGeometry.size).toBe(0);
	});

	it("an edit moves only that mesh off the shared copy", () => {
		const edited = makeRetainedMesh();
		const kept = makeRetainedMesh();
		batcher.drawRetainedMesh(edited, MODEL, 0xffffffff);
		batcher.drawRetainedMesh(kept, MODEL, 0xffffffff);
		const shared = batcher.retained.get(kept);

		renderer.frameId++;
		edited.originalVertices[0] = -0.75;
		edited._geometryVersion++;
		batcher.drawRetainedMesh(edited, MODEL, 0xffffffff);
		expect(batcher.retained.get(edited)).not.toBe(shared);
		expect(batcher.retained.get(kept)).toBe(shared);
		// the shared copy is neither rewritten nor retired
		expect(shared.uploadedVersion).toBe(0);
		expect(renderer.calls.retiredBuffers).toHaveLength(0);
	});

	it("meshes with different data do not share", () => {
		const plain = makeRetainedMesh();
		const flipped = makeRetainedMesh({
			uvs: new Float32Array([1, 0, 0, 0, 0, 1, 1, 1]),
		});
		// the same vertices, the triangles wound the other way
		const rewound = makeRetainedMesh({
			_indicesOriginal: new Uint16Array([0, 2, 1, 0, 3, 2]),
		});
		batcher.drawRetainedMesh(plain, MODEL, 0xffffffff);
		batcher.drawRetainedMesh(flipped, MODEL, 0xffffffff);
		batcher.drawRetainedMesh(rewound, MODEL, 0xffffffff);
		expect(batcher.retained.get(flipped)).not.toBe(batcher.retained.get(plain));
		expect(batcher.retained.get(rewound)).not.toBe(batcher.retained.get(plain));
		expect(batcher.sharedGeometry.size).toBe(3);
	});

	it("a device-loss re-init drops every retained geometry", () => {
		batcher.drawRetainedMesh(makeRetainedMesh(), MODEL, 0xffffffff);
		batcher.drawRetainedMesh(makeRetainedMesh(), MODEL, 0xffffffff);
		expect(batcher.retained.size).toBe(2);
		batcher.init(renderer);
		expect(batcher.retained.size).toBe(0);
	});

	it("an accumulated draw right after a retained one flows through the arenas untouched", () => {
		const mesh = makeRetainedMesh();
		batcher.drawRetainedMesh(mesh, MODEL, 0xffffffff);

		batcher.addMesh(
			{
				...makeRetainedMesh(),
				vertices: makeRetainedMesh().originalVertices,
				indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
			},
			0xffffffff,
		);
		batcher.flush();
		const vBind = renderer.calls.vertexBufferBinds.at(-1);
		expect(vBind.buffer).toBe(renderer.vertexArena.page);
		const iBind = renderer.calls.indexBufferBinds.at(-1);
		expect(iBind.buffer).toBe(renderer.indexArena.page);
		expect(renderer.calls.drawIndexed).toEqual([6, 6]);
	});
});

describe("WebGPU automatic instancing (mock device)", () => {
	let renderer;
	let batcher;
	const texture = { id: "atlas" };

	/** a mesh the batcher may hold: what grouping reads off a real `Mesh` */
	const groupable = () => {
		return makeRetainedMesh({
			texture,
			uvScale: new Vector2d(1, 1),
			uvOffset: new Vector2d(0, 0),
			uvPivot: new Vector2d(0, 0),
			_autoInstances: () => {
				return true;
			},
		});
	};
	const at = (x, y) => {
		return new Matrix3d().translate(x, y, 0);
	};
	const instanceCounts = () => {
		return renderer.calls.drawIndexedArgs.map((a) => {
			return a.instanceCount ?? 1;
		});
	};
	/** the records written to the vertex arena */
	const records = () => {
		return renderer.calls.writes.filter((w) => {
			return w.buffer === renderer.vertexArena.page;
		});
	};
	/** the per-draw uniform snapshots, in the order they were written */
	const uniforms = () => {
		return renderer.calls.writes.filter((w) => {
			return w.buffer === renderer.effectUniformArena.page;
		});
	};

	beforeEach(() => {
		renderer = createMockWebGPURenderer();
		renderer.supportsInstancing = true;
		// the mock arena hands out one region: give each allocation its own,
		// as the real one does, so the regions can be told apart
		let offset = 0;
		renderer.vertexArena.pageSize = 1 << 16;
		renderer.vertexArena.alloc = function (bytes) {
			const region = { buffer: this.page, offset };
			offset += bytes;
			return region;
		};
		batcher = new WebGPUMeshBatcher(renderer);
	});

	it("holds identical meshes, and draws them as one instanced draw when flushed", () => {
		batcher.drawRetainedMesh(groupable(), at(10, 20), 0xffffffff);
		batcher.drawRetainedMesh(groupable(), at(30, 40), 0x80ff0000);
		expect(renderer.calls.drawIndexed).toEqual([]);
		batcher.flush();
		expect(instanceCounts()).toEqual([2]);
		const [write] = records();
		const f = write.floats;
		// each record: three transposed rows, translation in the last column,
		// then the tint as RGBA
		expect([f[3], f[7], f[19], f[23]]).toEqual([10, 20, 30, 40]);
		expect(Array.from(f.subarray(12, 16))).toEqual([1, 1, 1, 1]);
		expect(Array.from(f.subarray(28, 32))).toEqual([
			1,
			0,
			0,
			Math.fround(128 / 255),
		]);
		// and those records are the draw's instance buffer
		expect(renderer.calls.vertexBufferBinds.at(-1)).toMatchObject({
			slot: 1,
			buffer: write.buffer,
			offset: write.offset,
		});
	});

	it("splits a group larger than a vertex arena page, each part in a region of its own", () => {
		// three records a page
		renderer.vertexArena.pageSize = 3 * 64;
		for (let i = 0; i < 7; i++) {
			batcher.drawRetainedMesh(groupable(), at(i, 0), 0xffffffff);
		}
		batcher.flush();
		// the seventh, alone, draws as a plain retained draw
		expect(instanceCounts()).toEqual([3, 3, 1]);
		expect(
			records().map((w) => {
				return w.offset;
			}),
		).toEqual([0, 192]);
	});

	it("a mesh drawn through the 2D path after a held draw is drawn with its own placement", () => {
		batcher.drawRetainedMesh(groupable(), at(10, 20), 0xffffffff);
		batcher.addMesh(
			{
				vertices: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
				uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
				indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
				vertexCount: 4,
				texture,
				alphaCutoff: 0,
				lit: false,
			},
			0xff00ff00,
		);
		batcher.flush();
		// the held draw, then the 2D one
		expect(instanceCounts()).toEqual([1, 1]);
		// the snapshot the 2D draw is drawn with is the last written: its own
		// identity placement and green tint, not the held mesh's
		const f = uniforms().at(-1).floats;
		expect([f[12], f[13]]).toEqual([0, 0]);
		expect(Array.from(f.subarray(32, 36))).toEqual([0, 1, 0, 1]);
	});

	it("a mesh released while its draw is held is drawn first, and not brought back", () => {
		const mesh = groupable();
		batcher.drawRetainedMesh(groupable(), at(0, 0), 0xffffffff);
		batcher.drawRetainedMesh(mesh, at(10, 0), 0xffffffff);
		batcher.releaseRetained(mesh);
		expect(instanceCounts()).toEqual([2]);
		expect(batcher.meshRun.length).toBe(0);
		batcher.flush();
		expect(batcher.retained.has(mesh)).toBe(false);
	});
});
