/**
 * What the specs share: the fixtures, an application to load them into, and
 * loading them the way a game does.
 */
import { Application, boot, loader, type RendererType, video } from "melonjs";
import { vi } from "vitest";

/** what the loader read of a glTF model */
export type GLTFData = NonNullable<ReturnType<typeof loader.getGLTF>>;

/**
 * the address of a fixture
 * @param file - the fixture, in `tests/fixtures/`, or an address (a `blob:`
 * one), kept as it is
 */
export const fixture = (file: string) => {
	return URL.canParse(file)
		? file
		: new URL(`./fixtures/${file}`, import.meta.url).href;
};

/**
 * start melonJS and an application, as a game does
 * @param renderer - the renderer
 * @param size - the width and height of its canvas
 * @returns the application, once it is ready
 */
export const createApp = async (
	renderer: RendererType = video.CANVAS,
	size = 16,
) => {
	boot();
	const app = new Application(size, size, {
		parent: "screen",
		renderer,
		consoleHeader: false,
		failIfMajorPerformanceCaveat: false,
	});
	await app.init();
	return app;
};

let loaded = 0;

/**
 * load a model as a game does, and return what the loader read
 * @param file - a fixture, or an address
 */
export const loadGLTF = async (file: string): Promise<GLTFData> => {
	const name = `model-${loaded++}`;
	await loader.load({ name, type: "gltf", src: fixture(file) });
	return loader.getGLTF(name) as GLTFData;
};

/**
 * load an image as a game does, and return it
 * @param file - a fixture, or an address
 */
export const loadImage = async (file: string): Promise<unknown> => {
	const name = `image-${loaded++}`;
	await loader.load({ name, type: "image", src: fixture(file) });
	return loader.getImage(name);
};

/**
 * the bytes of a fixture
 * @param file - the fixture
 */
export const fixtureBytes = async (file: string) => {
	return new Uint8Array(await (await fetch(fixture(file))).arrayBuffer());
};

/**
 * run a test with fake timers, given back to real ones however it ends
 * @param test - the test
 */
export const withFakeTimers = async (test: () => Promise<void>) => {
	vi.useFakeTimers();
	try {
		await test();
	} finally {
		vi.useRealTimers();
	}
};

/** the parts of a glTF file's JSON the specs change */
export interface GLTFJson {
	accessors: { componentType: number; type: string }[];
	bufferViews: {
		byteOffset?: number;
		byteLength: number;
		extensions?: {
			EXT_meshopt_compression?: { byteOffset?: number; byteLength: number };
		};
	}[];
	meshes: {
		primitives: {
			attributes: Record<string, number>;
			indices?: number;
			extensions?: {
				KHR_draco_mesh_compression?: {
					bufferView: number;
					attributes: Record<string, number>;
				};
			};
		}[];
	}[];
}

/**
 * A GLB fixture changed, then loaded as a game does: `edit` changes its JSON
 * and the bytes of its binary chunk in place.
 * @param file - the fixture
 * @param edit - changes the JSON, and the binary chunk
 * @returns what the loader read
 */
export const loadEditedGLB = async (
	file: string,
	edit: (json: GLTFJson, bin: Uint8Array) => void,
): Promise<GLTFData> => {
	const bytes = await fixtureBytes(file);
	const view = new DataView(bytes.buffer);
	const jsonLength = view.getUint32(12, true);
	const json = JSON.parse(
		new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)),
	) as GLTFJson;
	const binStart = 20 + jsonLength + 8;
	const bin = bytes.slice(
		binStart,
		binStart + view.getUint32(20 + jsonLength, true),
	);
	edit(json, bin);

	// put it back together: the JSON padded with spaces to 4 bytes
	const encoded = new TextEncoder().encode(JSON.stringify(json));
	const text = new Uint8Array((encoded.length + 3) & ~3).fill(0x20);
	text.set(encoded);
	const glb = new Uint8Array(12 + 8 + text.length + 8 + bin.length);
	const out = new DataView(glb.buffer);
	out.setUint32(0, 0x46546c67, true); // "glTF"
	out.setUint32(4, 2, true);
	out.setUint32(8, glb.length, true);
	out.setUint32(12, text.length, true);
	out.setUint32(16, 0x4e4f534a, true); // "JSON"
	glb.set(text, 20);
	out.setUint32(20 + text.length, bin.length, true);
	out.setUint32(24 + text.length, 0x004e4942, true); // "BIN"
	glb.set(bin, 28 + text.length);

	const url = URL.createObjectURL(
		new Blob([glb], { type: "model/gltf-binary" }),
	);
	try {
		return await loadGLTF(url);
	} finally {
		URL.revokeObjectURL(url);
	}
};
