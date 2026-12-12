import type { GLTFUtils } from "melonjs";
import { once } from "./load.ts";

/**
 * meshoptimizer's decoder (by Arseny Kapoulkine, MIT), from its official
 * package, which embeds its WebAssembly. Imported when a model first needs
 * it, so bundlers put it in a chunk of its own.
 */
const loadMeshopt = once(async () => {
	const { MeshoptDecoder } = await import("meshoptimizer/decoder");
	await MeshoptDecoder.ready;
	return MeshoptDecoder;
});

/**
 * Decodes the buffer views of `EXT_meshopt_compression` and
 * `KHR_meshopt_compression`.
 * @ignore
 */
export const meshoptDecoder: GLTFUtils.GLTFBufferViewDecoder = {
	async decodeBufferView(view) {
		const decoder = await loadMeshopt();
		const target = new Uint8Array(view.count * view.byteStride);
		decoder.decodeGltfBuffer(
			target,
			view.count,
			view.byteStride,
			view.source,
			view.mode,
			view.filter,
		);
		return target;
	},
};
