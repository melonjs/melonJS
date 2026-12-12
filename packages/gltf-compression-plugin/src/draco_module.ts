import wasm from "draco3dgltf/draco_decoder_gltf.wasm?base64";
import DracoDecoderModule from "draco3dgltf/draco_decoder_gltf_nodejs.js";
import type { DracoModule } from "./draco.ts";
import { fromBase64 } from "./load.ts";

/**
 * Compile Google's Draco decoder for glTF (Apache-2.0, from its official
 * `draco3dgltf` package), from the WebAssembly embedded in this chunk.
 * @returns the Draco module, once it is ready
 */
export function createDraco(): Promise<DracoModule> {
	return new Promise<{ draco: DracoModule }>((resolve, reject) => {
		DracoDecoderModule({
			wasmBinary: fromBase64(wasm),
			// wrapped: an Emscripten module can look like a promise itself
			onModuleLoaded(draco: DracoModule) {
				resolve({ draco });
			},
			onAbort(what: unknown) {
				reject(
					new Error(`Draco: the decoder failed to start (${String(what)})`),
				);
			},
		});
	}).then(({ draco }) => {
		return draco;
	});
}
