/**
 * Stand-ins for a `Mesh` as the WebGPU mesh batcher reads it, for the specs
 * that drive the batcher on a mock device (see `webgpu-mock-renderer.js`):
 * plain objects carrying only the fields the batcher reads.
 */
import { Vector2d } from "../../src/index.js";
import { instanceRecordLayout } from "../../src/video/gpu/instancerecord.ts";

/**
 * A quad shaped for the retained path. Each call has its own texture object,
 * so two of them never share a draw unless a test gives them one.
 * @param {object} [overrides] - fields to replace
 * @returns {object} the mesh stand-in
 */
export function makeRetainedMesh(overrides = {}) {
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

/**
 * The same, plus the per-instance fields `instanceBufferFor` consumes: an
 * `InstancedMesh` of two instances.
 * @param {object} [overrides] - fields to replace
 * @returns {object} the instanced mesh stand-in
 */
export function makeInstancedMesh(overrides = {}) {
	const layout = instanceRecordLayout(false, false);
	const instanceCount = 2;
	return makeRetainedMesh({
		instanceLayout: layout,
		instanceCount,
		visibleInstanceCount: instanceCount,
		instanceBuffer: new Float32Array(
			(instanceCount * layout.stride) / Float32Array.BYTES_PER_ELEMENT,
		),
		instanceUpload: () => {
			return { full: true, first: 0, count: instanceCount, revision: 1 };
		},
		clearInstanceDirty: () => {},
		...overrides,
	});
}

/**
 * A quad the batcher may hold for automatic instancing: what grouping reads
 * off a real `Mesh`. Meshes share a draw only on the same texture object, so
 * the caller passes one.
 * @param {object} texture - the texture object, shared by the meshes that
 * should group
 * @param {object} [overrides] - fields to replace
 * @returns {object} the mesh stand-in
 */
export function makeGroupableMesh(texture, overrides = {}) {
	return makeRetainedMesh({
		texture,
		uvScale: new Vector2d(1, 1),
		uvOffset: new Vector2d(0, 0),
		uvPivot: new Vector2d(0, 0),
		_autoInstances: () => {
			return true;
		},
		...overrides,
	});
}
