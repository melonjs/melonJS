import BASIS from "../vendor/basis/basis_transcoder.js";
import wasm from "../vendor/basis/basis_transcoder.wasm?base64";
import type { BasisModule } from "./basis.ts";
import { fromBase64 } from "./load.ts";

/**
 * Compile the Basis Universal transcoder (by Binomial LLC, Apache-2.0), from
 * the WebAssembly embedded in this chunk.
 * @returns the transcoder, once it is ready
 */
export async function createBasis(): Promise<BasisModule> {
	const basis = (await BASIS({ wasmBinary: fromBase64(wasm) })) as BasisModule;
	basis.initializeBasis();
	return basis;
}
