import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { Application, boot, GLTFUtils, loader, video } from "../src/index.js";
import { getDecoder, setDecoder } from "../src/level/gltf/GLTFUtils.js";
import { isBasisKTX2 } from "../src/loader/parsers/compressed_textures/compressed_image.js";
import { parseGLTF } from "../src/loader/parsers/gltf.js";

/**
 * The glTF loader's decoder hook (#1895): `GLTFUtils.setDecoder` gives the
 * loader a decoder for meshopt buffer views, Draco primitives or KTX2 textures
 * in Basis Universal, which `@melonjs/gltf-compression-plugin` provides.
 *
 * These drive the hook with decoders written here (a byte XOR stands for
 * meshopt, JSON for Draco, a marker object for the texture), so what is
 * checked is the engine's half: what a decoder is given, how its result is
 * read, which copy of the data a model is read from, and what is said when no
 * decoder is set. The plugin's tests decode real files.
 */

const EXTENSIONS = [
	"EXT_meshopt_compression",
	"KHR_meshopt_compression",
	"KHR_draco_mesh_compression",
	"KHR_texture_basisu",
];

afterEach(() => {
	for (const ext of EXTENSIONS) {
		setDecoder(ext, undefined);
	}
});

/** pack a glTF JSON and one binary buffer into a GLB */
function packGLB(json, bin) {
	const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
	const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
	const binPad = (4 - (bin.length % 4)) % 4;
	const total = 12 + 8 + jsonBytes.length + jsonPad + 8 + bin.length + binPad;
	const ab = new ArrayBuffer(total);
	const dv = new DataView(ab);
	const u8 = new Uint8Array(ab);
	dv.setUint32(0, 0x46546c67, true);
	dv.setUint32(4, 2, true);
	dv.setUint32(8, total, true);
	let o = 12;
	dv.setUint32(o, jsonBytes.length + jsonPad, true);
	dv.setUint32(o + 4, 0x4e4f534a, true);
	o += 8;
	u8.set(jsonBytes, o);
	u8.fill(0x20, o + jsonBytes.length, o + jsonBytes.length + jsonPad);
	o += jsonBytes.length + jsonPad;
	dv.setUint32(o, bin.length + binPad, true);
	dv.setUint32(o + 4, 0x004e4942, true);
	o += 8;
	u8.set(bin, o);
	return ab;
}

/** a .gltf (JSON) file, as the bytes the loader is given */
const gltfFile = (json) => {
	return new TextEncoder().encode(JSON.stringify(json)).buffer;
};

/** lay blocks of bytes end to end, 4-byte aligned: the bin and a view of each */
function layout(blocks) {
	const views = [];
	let size = 0;
	for (const block of blocks) {
		views.push({ buffer: 0, byteOffset: size, byteLength: block.byteLength });
		size += block.byteLength + ((4 - (block.byteLength % 4)) % 4);
	}
	const bin = new Uint8Array(size);
	blocks.forEach((block, i) => {
		bin.set(
			new Uint8Array(block.buffer, block.byteOffset, block.byteLength),
			views[i].byteOffset,
		);
	});
	return { bin, views };
}

const bytesOf = (typed) => {
	return new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
};

const base64 = (bytes) => {
	let text = "";
	for (const byte of bytes) {
		text += String.fromCharCode(byte);
	}
	return btoa(text);
};

/** silence and collect console warnings for the length of `run` */
const withWarnings = async (run) => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	try {
		return await run(warn);
	} finally {
		warn.mockRestore();
	}
};

const POSITIONS = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
// another triangle: what an uncompressed copy holds, to tell the two apart
const COPY = new Float32Array([5, 5, 5, 6, 5, 5, 5, 6, 5]);

describe("GLTFUtils.setDecoder", () => {
	it("is the engine's GLTFUtils namespace", () => {
		expect(GLTFUtils.setDecoder).toBe(setDecoder);
		expect(GLTFUtils.getDecoder).toBe(getDecoder);
	});

	it("sets, returns and removes a decoder", () => {
		const decoder = { decodePrimitive: () => {} };
		expect(getDecoder("KHR_draco_mesh_compression")).toBeUndefined();
		setDecoder("KHR_draco_mesh_compression", decoder);
		expect(getDecoder("KHR_draco_mesh_compression")).toBe(decoder);
		setDecoder("KHR_draco_mesh_compression", undefined);
		expect(getDecoder("KHR_draco_mesh_compression")).toBeUndefined();
	});

	it("throws for an extension it takes no decoder for, naming those it does", () => {
		expect(() => {
			setDecoder("KHR_draco_compression", { decodePrimitive: () => {} });
		}).toThrow(TypeError);
		expect(() => {
			setDecoder("EXT_texture_webp", { decodeImage: () => {} });
		}).toThrow(/KHR_draco_mesh_compression/);
	});

	it("throws for a decoder without the method its extension calls", () => {
		for (const [ext, method] of [
			["EXT_meshopt_compression", "decodeBufferView"],
			["KHR_meshopt_compression", "decodeBufferView"],
			["KHR_draco_mesh_compression", "decodePrimitive"],
			["KHR_texture_basisu", "decodeImage"],
		]) {
			expect(() => {
				setDecoder(ext, { decode: () => {} });
			}).toThrow(new RegExp(`${method}\\(\\)`));
			expect(getDecoder(ext)).toBeUndefined();
		}
	});
});

describe("meshopt compression", () => {
	// the stand-in codec: every byte XORed with 0x5a
	const encode = (bytes) => {
		return bytes.map((b) => {
			return b ^ 0x5a;
		});
	};
	const xorDecoder = (calls = []) => {
		return {
			decodeBufferView(view) {
				calls.push(view);
				return encode(view.source);
			},
		};
	};

	/**
	 * one triangle whose positions are in a compressed view. The view's own
	 * place is the second half of buffer 1, the fallback: its uncompressed
	 * copy when the fallback has data.
	 */
	const model = (ext, { required = true, fallbackUri, filter } = {}) => {
		const compressed = encode(bytesOf(POSITIONS));
		return {
			asset: { version: "2.0" },
			extensionsUsed: [ext],
			extensionsRequired: required ? [ext] : undefined,
			scene: 0,
			scenes: [{ nodes: [0] }],
			nodes: [{ mesh: 0 }],
			meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
			accessors: [
				{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
			],
			bufferViews: [
				{
					buffer: 1,
					byteOffset: 36,
					byteLength: 36,
					byteStride: 12,
					extensions: {
						[ext]: {
							buffer: 0,
							byteOffset: 0,
							byteLength: compressed.byteLength,
							byteStride: 12,
							count: 3,
							mode: "ATTRIBUTES",
							filter,
						},
					},
				},
			],
			buffers: [
				{
					byteLength: compressed.byteLength,
					uri: `data:application/octet-stream;base64,${base64(compressed)}`,
				},
				{
					byteLength: 72,
					uri: fallbackUri,
					extensions: { [ext]: { fallback: true } },
				},
			],
		};
	};

	for (const ext of ["EXT_meshopt_compression", "KHR_meshopt_compression"]) {
		it(`${ext}: the decoder is given the view, and its bytes are read`, async () => {
			const calls = [];
			setDecoder(ext, xorDecoder(calls));
			const scene = await parseGLTF(gltfFile(model(ext)));
			expect(Array.from(scene.nodes[0].vertices)).toEqual(
				Array.from(POSITIONS),
			);
			expect(calls).toHaveLength(1);
			expect(calls[0].count).toBe(3);
			expect(calls[0].byteStride).toBe(12);
			expect(calls[0].mode).toBe("ATTRIBUTES");
			expect(calls[0].filter).toBe("NONE");
			expect(calls[0].source.byteLength).toBe(36);
		});
	}

	it("passes the view's filter through", async () => {
		const calls = [];
		setDecoder("EXT_meshopt_compression", xorDecoder(calls));
		await parseGLTF(
			gltfFile(model("EXT_meshopt_compression", { filter: "OCTAHEDRAL" })),
		);
		expect(calls[0].filter).toBe("OCTAHEDRAL");
	});

	it("waits for a decoder that answers with a promise", async () => {
		setDecoder("EXT_meshopt_compression", {
			decodeBufferView(view) {
				return Promise.resolve(encode(view.source));
			},
		});
		const scene = await parseGLTF(gltfFile(model("EXT_meshopt_compression")));
		expect(Array.from(scene.nodes[0].vertices)).toEqual(Array.from(POSITIONS));
	});

	it("reads a model from a GLB, its fallback buffer empty", async () => {
		setDecoder("EXT_meshopt_compression", xorDecoder());
		const compressed = encode(bytesOf(POSITIONS));
		const json = model("EXT_meshopt_compression");
		delete json.buffers[0].uri;
		const scene = await parseGLTF(packGLB(json, compressed));
		expect(Array.from(scene.nodes[0].vertices)).toEqual(Array.from(POSITIONS));
	});

	it("fails on a decoder that returns the wrong size", async () => {
		setDecoder("EXT_meshopt_compression", {
			decodeBufferView: () => {
				return new Uint8Array(12);
			},
		});
		await expect(
			parseGLTF(gltfFile(model("EXT_meshopt_compression"))),
		).rejects.toThrow(/meshopt decoder returned a Uint8Array of 12.*36 bytes/);
	});

	it("required, with no decoder: warns, and fails naming the extension and the plugin", async () => {
		await withWarnings(async (warn) => {
			await expect(
				parseGLTF(gltfFile(model("EXT_meshopt_compression"))),
			).rejects.toThrow(
				/meshopt.*EXT_meshopt_compression.*@melonjs\/gltf-compression-plugin/,
			);
			expect(warn).toHaveBeenCalledTimes(1);
		});
	});

	it("only used, with no decoder: reads the uncompressed copy, and says so", async () => {
		await withWarnings(async (warn) => {
			const json = model("EXT_meshopt_compression", {
				required: false,
				fallbackUri: `data:application/octet-stream;base64,${base64(
					new Uint8Array([...new Uint8Array(36), ...bytesOf(COPY)]),
				)}`,
			});
			const scene = await parseGLTF(gltfFile(json));
			expect(Array.from(scene.nodes[0].vertices)).toEqual(Array.from(COPY));
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toMatch(
				/uncompressed copy.*@melonjs\/gltf-compression-plugin/,
			);
		});
	});

	it("only used, with no decoder and no copy after all: fails naming the plugin", async () => {
		await withWarnings(async () => {
			await expect(
				parseGLTF(
					gltfFile(model("EXT_meshopt_compression", { required: false })),
				),
			).rejects.toThrow(
				/meshopt.*EXT_meshopt_compression.*@melonjs\/gltf-compression-plugin/,
			);
		});
	});

	it("only used, with a decoder: decodes, and does not download the copy", async () => {
		await withWarnings(async (warn) => {
			setDecoder("EXT_meshopt_compression", xorDecoder());
			// a copy that is not there: fetching it would fail the load
			const json = model("EXT_meshopt_compression", {
				required: false,
				fallbackUri: "no-such-copy.bin",
			});
			const scene = await parseGLTF(
				gltfFile(json),
				`${location.origin}/data/models/x.gltf`,
			);
			expect(Array.from(scene.nodes[0].vertices)).toEqual(
				Array.from(POSITIONS),
			);
			expect(warn).not.toHaveBeenCalled();
		});
	});
});

describe("Draco compression", () => {
	const UVS = new Uint16Array([0, 0, 65535, 0, 0, 65535]);
	const INDICES = new Uint16Array([0, 1, 2]);
	const NORMALS = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
	const TYPED = { 5126: Float32Array, 5123: Uint16Array };

	// the stand-in codec: the primitive's values as JSON, by attribute id
	const blob = new TextEncoder().encode(
		JSON.stringify({
			7: Array.from(POSITIONS),
			9: Array.from(UVS),
			indices: Array.from(INDICES),
		}),
	);
	const jsonDecoder = (calls = []) => {
		return {
			decodePrimitive(primitive) {
				calls.push(primitive);
				const values = JSON.parse(new TextDecoder().decode(primitive.source));
				const attributes = {};
				for (const [name, spec] of Object.entries(primitive.attributes)) {
					attributes[name] = TYPED[spec.componentType].from(values[spec.id]);
				}
				return {
					attributes,
					indices:
						primitive.indices === undefined
							? undefined
							: TYPED[primitive.indices.componentType].from(values.indices),
				};
			},
		};
	};

	/**
	 * one triangle: POSITION and TEXCOORD_0 (normalized shorts) and the
	 * indices compressed, NORMAL not. With `copy`, the compressed accessors
	 * also have uncompressed data of their own; without `indexed`, the
	 * primitive has no indices, and its three vertices are the triangle.
	 */
	const model = ({ required = true, copy = false, indexed = true } = {}) => {
		const { bin, views } = layout([
			blob,
			NORMALS,
			// the copy's positions 4 bytes into their view
			...(copy ? [new Float32Array([0, ...COPY]), UVS, INDICES] : []),
		]);
		const ext = "KHR_draco_mesh_compression";
		return packGLB(
			{
				asset: { version: "2.0" },
				extensionsUsed: [ext],
				extensionsRequired: required ? [ext] : undefined,
				scene: 0,
				scenes: [{ nodes: [0] }],
				nodes: [{ mesh: 0 }],
				meshes: [
					{
						primitives: [
							{
								attributes: { POSITION: 0, TEXCOORD_0: 1, NORMAL: 3 },
								indices: indexed ? 2 : undefined,
								extensions: {
									[ext]: {
										bufferView: 0,
										attributes: { POSITION: 7, TEXCOORD_0: 9 },
									},
								},
							},
						],
					},
				],
				accessors: [
					{
						bufferView: copy ? 2 : undefined,
						byteOffset: copy ? 4 : undefined,
						componentType: 5126,
						count: 3,
						type: "VEC3",
					},
					{
						bufferView: copy ? 3 : undefined,
						componentType: 5123,
						normalized: true,
						count: 3,
						type: "VEC2",
					},
					{
						bufferView: copy ? 4 : undefined,
						componentType: 5123,
						count: 3,
						type: "SCALAR",
					},
					{ bufferView: 1, componentType: 5126, count: 3, type: "VEC3" },
				],
				bufferViews: views,
				buffers: [{ byteLength: bin.byteLength }],
			},
			bin,
		);
	};

	it("the decoder is given each attribute's id and layout, and its values are read", async () => {
		const calls = [];
		setDecoder("KHR_draco_mesh_compression", jsonDecoder(calls));
		const node = (await parseGLTF(model())).nodes[0];
		expect(Array.from(node.vertices)).toEqual(Array.from(POSITIONS));
		// normalized shorts, read as the accessor says: 65535 is 1
		expect(Array.from(node.uvs)).toEqual([0, 0, 1, 0, 0, 1]);
		expect(Array.from(node.indices)).toEqual([0, 1, 2]);
		// NORMAL is not in the extension: read from its own accessor
		expect(Array.from(node.normals)).toEqual(Array.from(NORMALS));

		expect(calls).toHaveLength(1);
		expect(calls[0].attributes).toEqual({
			POSITION: { id: 7, componentType: 5126, itemSize: 3, normalized: false },
			TEXCOORD_0: { id: 9, componentType: 5123, itemSize: 2, normalized: true },
		});
		expect(calls[0].indices).toEqual({ componentType: 5123 });
		expect(new TextDecoder().decode(calls[0].source)).toBe(
			new TextDecoder().decode(blob),
		);
	});

	it("a primitive without indices asks for none, and is read without", async () => {
		const calls = [];
		setDecoder("KHR_draco_mesh_compression", jsonDecoder(calls));
		const node = (await parseGLTF(model({ indexed: false }))).nodes[0];
		expect(calls[0].indices).toBeUndefined();
		expect(Array.from(node.vertices)).toEqual(Array.from(POSITIONS));
		expect(Array.from(node.uvs)).toEqual([0, 0, 1, 0, 0, 1]);
	});

	it("fails on values in another type than the accessor's", async () => {
		setDecoder("KHR_draco_mesh_compression", {
			decodePrimitive() {
				return {
					attributes: {
						POSITION: new Float32Array(POSITIONS),
						TEXCOORD_0: new Float32Array(6),
					},
					indices: new Uint16Array(INDICES),
				};
			},
		});
		await expect(parseGLTF(model())).rejects.toThrow(
			/Draco decoder returned a Float32Array of 6 for TEXCOORD_0, expected 6 values of Uint16Array/,
		);
	});

	it("fails on too few values, and on none", async () => {
		setDecoder("KHR_draco_mesh_compression", {
			decodePrimitive() {
				return {
					attributes: {
						POSITION: new Float32Array(6),
						TEXCOORD_0: new Uint16Array(UVS),
					},
				};
			},
		});
		await expect(parseGLTF(model())).rejects.toThrow(
			/for POSITION, expected 9 values/,
		);
		setDecoder("KHR_draco_mesh_compression", {
			decodePrimitive() {
				return {
					attributes: {
						POSITION: new Float32Array(POSITIONS),
						TEXCOORD_0: new Uint16Array(UVS),
					},
				};
			},
		});
		await expect(parseGLTF(model())).rejects.toThrow(
			/returned undefined for indices/,
		);
	});

	it("required, with no decoder: warns, and fails naming the extension and the plugin", async () => {
		await withWarnings(async (warn) => {
			await expect(parseGLTF(model())).rejects.toThrow(
				/Draco.*KHR_draco_mesh_compression.*@melonjs\/gltf-compression-plugin/,
			);
			expect(warn).toHaveBeenCalledTimes(1);
		});
	});

	it("only used, with no decoder: reads the uncompressed copy, and says so", async () => {
		await withWarnings(async (warn) => {
			const node = (await parseGLTF(model({ required: false, copy: true })))
				.nodes[0];
			expect(Array.from(node.vertices)).toEqual(Array.from(COPY));
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toMatch(/uncompressed copy/);
		});
	});

	it("only used, with a decoder: reads the decoded values, without a word", async () => {
		await withWarnings(async (warn) => {
			setDecoder("KHR_draco_mesh_compression", jsonDecoder());
			const node = (await parseGLTF(model({ required: false, copy: true })))
				.nodes[0];
			expect(Array.from(node.vertices)).toEqual(Array.from(POSITIONS));
			expect(warn).not.toHaveBeenCalled();
		});
	});

	it("only used, but with no copy after all: fails naming the plugin", async () => {
		await withWarnings(async () => {
			await expect(parseGLTF(model({ required: false }))).rejects.toThrow(
				/Draco.*@melonjs\/gltf-compression-plugin/,
			);
		});
	});
});

describe("KTX2 textures (KHR_texture_basisu)", () => {
	let app;

	beforeAll(async () => {
		boot();
		app = new Application(16, 16, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
		});
		await app.init();
	});

	afterAll(() => {
		app?.destroy();
	});

	const KTX2 = new TextEncoder().encode("a KTX2 file");

	/** a 2×2 PNG, red */
	const png = async () => {
		const canvas = document.createElement("canvas");
		canvas.width = 2;
		canvas.height = 2;
		const g = canvas.getContext("2d");
		g.fillStyle = "#ff0000";
		g.fillRect(0, 0, 2, 2);
		const blob = await new Promise((resolve) => {
			canvas.toBlob(resolve, "image/png");
		});
		return new Uint8Array(await blob.arrayBuffer());
	};

	/**
	 * one textured triangle. Its texture shows image 1, a KTX2, and has image
	 * 0 as its PNG copy unless `copy` is false; `pngBytes` replaces the PNG
	 * (bytes that do not decode show it was not decoded).
	 */
	const model = async ({
		copy = true,
		pngBytes,
		ktx2Image = { bufferView: 4, mimeType: "image/ktx2" },
		required = !copy,
	} = {}) => {
		const uvs = new Float32Array([0, 0, 1, 0, 0, 1]);
		const indices = new Uint16Array([0, 1, 2]);
		const image = pngBytes ?? (await png());
		const { bin, views } = layout([POSITIONS, uvs, indices, image, KTX2]);
		return packGLB(
			{
				asset: { version: "2.0" },
				extensionsUsed: ["KHR_texture_basisu"],
				extensionsRequired: required ? ["KHR_texture_basisu"] : undefined,
				scene: 0,
				scenes: [{ nodes: [0] }],
				nodes: [{ mesh: 0 }],
				meshes: [
					{
						primitives: [
							{
								attributes: { POSITION: 0, TEXCOORD_0: 1 },
								indices: 2,
								material: 0,
							},
						],
					},
				],
				materials: [
					{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
				],
				textures: [
					{
						source: copy ? 0 : undefined,
						extensions: { KHR_texture_basisu: { source: 1 } },
					},
				],
				images: [{ bufferView: 3, mimeType: "image/png" }, ktx2Image],
				accessors: [
					{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
					{ bufferView: 1, componentType: 5126, count: 3, type: "VEC2" },
					{ bufferView: 2, componentType: 5123, count: 3, type: "SCALAR" },
				],
				bufferViews: views,
				buffers: [{ byteLength: bin.byteLength }],
			},
			bin,
		);
	};

	const markerDecoder = (calls = []) => {
		const marker = document.createElement("canvas");
		return {
			marker,
			decodeImage(bytes, renderer) {
				calls.push({ bytes, renderer });
				return marker;
			},
		};
	};

	it("with a decoder: shows the KTX2 image, decoded for the renderer in use, and never the PNG", async () => {
		const calls = [];
		const decoder = markerDecoder(calls);
		setDecoder("KHR_texture_basisu", decoder);
		// a PNG that does not decode: decoding it would fail the load
		const scene = await withWarnings(async (warn) => {
			const loaded = await parseGLTF(
				await model({ pngBytes: new Uint8Array([1, 2, 3, 4]) }),
			);
			expect(warn).not.toHaveBeenCalled();
			return loaded;
		});
		expect(scene.nodes[0].image).toBe(decoder.marker);
		expect(calls).toHaveLength(1);
		expect(new TextDecoder().decode(calls[0].bytes)).toBe("a KTX2 file");
		expect(calls[0].renderer).toBe(app.renderer);
	});

	it("with a decoder, a texture with no PNG copy loads", async () => {
		const decoder = markerDecoder();
		setDecoder("KHR_texture_basisu", decoder);
		const scene = await parseGLTF(await model({ copy: false }));
		expect(scene.nodes[0].image).toBe(decoder.marker);
	});

	it("is decoded for the latest application's renderer", async () => {
		const second = new Application(16, 16, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
		});
		await second.init();
		try {
			const calls = [];
			setDecoder("KHR_texture_basisu", markerDecoder(calls));
			await parseGLTF(await model());
			expect(calls[0].renderer).toBe(second.renderer);
		} finally {
			second.destroy();
		}
	});

	it("reads a KTX2 image from a data URI", async () => {
		const calls = [];
		setDecoder("KHR_texture_basisu", markerDecoder(calls));
		await parseGLTF(
			await model({
				ktx2Image: { uri: `data:image/ktx2;base64,${base64(KTX2)}` },
			}),
		);
		expect(new TextDecoder().decode(calls[0].bytes)).toBe("a KTX2 file");
	});

	it("reads a KTX2 image from a file beside the model", async () => {
		const calls = [];
		setDecoder("KHR_texture_basisu", markerDecoder(calls));
		await parseGLTF(
			await model({ ktx2Image: { uri: "../img/basis-stub.ktx2" } }),
			`${location.origin}/data/models/x.glb`,
		);
		expect(calls[0].bytes.byteLength).toBe(104);
		expect(isBasisKTX2(calls[0].bytes)).toBe(true);
	});

	it("a KTX2 file beside a model parsed from bytes alone fails naming it, not decoded", async () => {
		const calls = [];
		setDecoder("KHR_texture_basisu", markerDecoder(calls));
		await expect(
			parseGLTF(await model({ ktx2Image: { uri: "basis-stub.ktx2" } })),
		).rejects.toThrow(
			/external image "basis-stub\.ktx2" cannot be resolved without the asset URL/,
		);
		expect(calls).toEqual([]);
	});

	it("with no decoder: shows the PNG copy, and says so once", async () => {
		await withWarnings(async (warn) => {
			const scene = await parseGLTF(await model());
			expect(scene.nodes[0].image.width).toBe(2);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toMatch(
				/KHR_texture_basisu.*PNG or JPEG copies.*@melonjs\/gltf-compression-plugin/,
			);
		});
	});

	it("with no decoder and no copy: warns, and fails naming the plugin", async () => {
		await withWarnings(async (warn) => {
			await expect(parseGLTF(await model({ copy: false }))).rejects.toThrow(
				/KHR_texture_basisu.*no PNG or JPEG copy.*@melonjs\/gltf-compression-plugin/,
			);
			expect(warn).toHaveBeenCalledTimes(1);
		});
	});

	it("a decoder's failure fails the load", async () => {
		setDecoder("KHR_texture_basisu", {
			decodeImage() {
				throw new Error("not a KTX2 file");
			},
		});
		await expect(parseGLTF(await model())).rejects.toThrow(/not a KTX2 file/);
	});
});

describe("a .ktx2 image in Basis Universal, loaded on its own", () => {
	let app;

	beforeAll(async () => {
		boot();
		app = new Application(16, 16, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
		});
		await app.init();
	});

	afterAll(() => {
		app?.destroy();
	});

	it("is told from a KTX2 in a GPU format, and from other files", () => {
		const header = new Uint8Array(104);
		header.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb]);
		expect(isBasisKTX2(header)).toBe(true);
		// vkFormat 145, BC7
		header[12] = 145;
		expect(isBasisKTX2(header)).toBe(false);
		expect(isBasisKTX2(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
	});

	it("is decoded by the decoder set, for the renderer in use", async () => {
		const marker = document.createElement("canvas");
		const calls = [];
		setDecoder("KHR_texture_basisu", {
			decodeImage(bytes, renderer) {
				calls.push({ bytes, renderer });
				return marker;
			},
		});
		await loader.load({
			name: "basis-stub",
			type: "image",
			src: "/data/img/basis-stub.ktx2",
		});
		try {
			expect(loader.getImage("basis-stub")).toBe(marker);
			expect(calls[0].bytes.byteLength).toBe(104);
			expect(calls[0].renderer).toBe(app.renderer);
		} finally {
			loader.unload({ name: "basis-stub", type: "image" });
		}
	});

	it("with no decoder, fails naming the plugin", async () => {
		await expect(
			loader.load({
				name: "basis-stub-2",
				type: "image",
				src: "/data/img/basis-stub.ktx2",
			}),
		).rejects.toThrow(/Basis Universal.*@melonjs\/gltf-compression-plugin/);
	});

	it("with no decoder, the next source in the list loads", async () => {
		await loader.load({
			name: "basis-or-png",
			type: "image",
			src: ["/data/img/basis-stub.ktx2", "/data/img/rect.png"],
		});
		try {
			const image = loader.getImage("basis-or-png");
			expect(image).toBeTruthy();
			expect(image.compressed).toBeUndefined();
		} finally {
			loader.unload({ name: "basis-or-png", type: "image" });
		}
	});
});
