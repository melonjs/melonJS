/** a `.wasm` file, embedded as base64 by the build (see scripts/wasm.ts) */
declare module "*.wasm?base64" {
	const base64: string;
	export default base64;
}

/** Google's Draco decoder for glTF, its Emscripten module factory */
declare module "draco3dgltf/draco_decoder_gltf_nodejs.js" {
	const DracoDecoderModule: (config: object) => unknown;
	export default DracoDecoderModule;
}
