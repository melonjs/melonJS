import { describe, expect, it, vi } from "vitest";
import {
	applyTextureTransform,
	parseGLTF,
	readFloatAccessor,
} from "../src/loader/parsers/gltf.js";

/**
 * Quantized glTF and `KHR_texture_transform` (#1891).
 *
 * `KHR_mesh_quantization` stores positions, normals and texture coordinates as
 * 8- or 16-bit integers, which makes a model's download much smaller; gltfpack
 * does it by default, and maps its integer texture coordinates back with
 * `KHR_texture_transform`. The loader used to read such a model with no error
 * and draw it wrong: a normalized coordinate arrived as 0 to 65535, a
 * normalized normal unscaled, and the texture transform was ignored.
 *
 * The real-file check at the bottom compares a model with the copy gltfpack
 * makes of it, with its default settings: `rock.glb` is the Jungle Rabbit
 * example's rock (MIT, made for melonJS), and `rock-quantized.glb` is
 * `gltfpack -i rock.glb -o rock-quantized.glb` (gltfpack 1.3.0).
 */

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
	o += jsonBytes.length;
	for (let i = 0; i < jsonPad; i++) {
		u8[o++] = 0x20;
	}
	dv.setUint32(o, bin.length + binPad, true);
	dv.setUint32(o + 4, 0x004e4942, true);
	o += 8;
	u8.set(bin, o);
	return ab;
}

/**
 * Lay out several typed arrays in one buffer, 4-byte aligned, and describe
 * each as a buffer view: what a quantized file's binary chunk looks like.
 */
function layout(arrays) {
	const views = [];
	let length = 0;
	for (const a of arrays) {
		length += (4 - (length % 4)) % 4;
		views.push({ buffer: 0, byteOffset: length, byteLength: a.byteLength });
		length += a.byteLength;
	}
	const bin = new Uint8Array(length);
	arrays.forEach((a, i) => {
		bin.set(
			new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
			views[i].byteOffset,
		);
	});
	return { bin, views };
}

/** a one-accessor document over `data`, for `readFloatAccessor` */
const accessorOf = (data, componentType, normalized, type = "SCALAR") => {
	const per = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type];
	return {
		json: {
			accessors: [
				{
					bufferView: 0,
					componentType,
					count: data.length / per,
					type,
					...(normalized ? { normalized: true } : {}),
				},
			],
			bufferViews: [{ buffer: 0, byteLength: data.byteLength }],
		},
		buffers: [new Uint8Array(data.buffer)],
	};
};

describe("readFloatAccessor", () => {
	const read = (data, componentType, normalized) => {
		const { json, buffers } = accessorOf(data, componentType, normalized);
		return Array.from(readFloatAccessor(json, buffers, 0));
	};

	it("scales normalized unsigned bytes and shorts to 0..1", () => {
		const bytes = read(new Uint8Array([0, 51, 255]), 5121, true);
		expect(bytes[0]).toBe(0);
		expect(bytes[1]).toBeCloseTo(0.2, 6);
		expect(bytes[2]).toBe(1);
		expect(read(new Uint16Array([0, 65535]), 5123, true)).toEqual([0, 1]);
	});

	it("scales normalized signed bytes and shorts to -1..1, the extra negative value clamped at -1", () => {
		expect(read(new Int8Array([-128, -127, 0, 127]), 5120, true)).toEqual([
			-1, -1, 0, 1,
		]);
		expect(read(new Int16Array([-32768, 0, 32767]), 5122, true)).toEqual([
			-1, 0, 1,
		]);
	});

	it("converts integers that are not normalized as they are: the node's transform scales them", () => {
		const out = read(new Uint16Array([0, 300, 65535]), 5123, false);
		expect(out).toEqual([0, 300, 65535]);
	});

	it("returns floats as floats", () => {
		const { json, buffers } = accessorOf(
			new Float32Array([0.5, -2]),
			5126,
			false,
		);
		const out = readFloatAccessor(json, buffers, 0);
		expect(out).toBeInstanceOf(Float32Array);
		expect(Array.from(out)).toEqual([0.5, -2]);
	});

	it("refuses an unsigned int marked normalized, which the spec does not allow", () => {
		const { json, buffers } = accessorOf(new Uint32Array([1]), 5125, true);
		expect(() => {
			return readFloatAccessor(json, buffers, 0);
		}).toThrow(/cannot be normalized/);
	});
});

describe("applyTextureTransform", () => {
	it("follows the extension's worked example: the lower-left quarter, turned", () => {
		const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
		applyTextureTransform(uvs, {
			offset: [0, 1],
			rotation: Math.PI / 2,
			scale: [0.5, 0.5],
		});
		const expected = [0, 1, 0, 0.5, 0.5, 0.5, 0.5, 1];
		for (let i = 0; i < 8; i++) {
			expect(uvs[i]).toBeCloseTo(expected[i], 6);
		}
	});

	it("leaves the coordinates untouched for an identity transform", () => {
		const uvs = new Float32Array([0.1, 0.2, 0.3, 0.4]);
		applyTextureTransform(uvs, { texCoord: 0 });
		expect(Array.from(uvs)).toEqual(
			Array.from(new Float32Array([0.1, 0.2, 0.3, 0.4])),
		);
	});
});

describe("parseGLTF with quantized data", () => {
	/**
	 * One triangle stored as a quantizer writes it: positions as plain shorts
	 * scaled back by the node, normals as normalized bytes, texture
	 * coordinates as normalized shorts mapped back by KHR_texture_transform.
	 */
	const quantizedTriangle = (extra = {}, count = 1) => {
		// x, y, z and a padding short per vertex
		const positions = new Int16Array([
			0, 0, 0, 0, 1000, 0, 0, 0, 0, 1000, 0, 0,
		]);
		const normals = new Int8Array([0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0]);
		const uvs = new Uint16Array([0, 0, 65535, 0, 0, 65535]);
		const { bin, views } = layout([positions, normals, uvs]);
		// positions and normals are padded to 4 bytes per element, as the
		// spec requires for vertex attributes
		views[0].byteStride = 8;
		views[1].byteStride = 4;
		return packGLB(
			{
				asset: { version: "2.0" },
				extensionsUsed: ["KHR_mesh_quantization", "KHR_texture_transform"],
				extensionsRequired: ["KHR_mesh_quantization"],
				scene: 0,
				scenes: [{ nodes: [0] }],
				nodes: [{ mesh: 0, scale: [0.001, 0.001, 0.001] }],
				meshes: [
					{
						// `count` primitives sharing one material
						primitives: Array.from({ length: count }, () => {
							return {
								attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
								material: 0,
							};
						}),
					},
				],
				materials: [
					{
						pbrMetallicRoughness: {
							baseColorTexture: {
								index: 0,
								extensions: {
									KHR_texture_transform: {
										offset: [0.5, 0],
										scale: [2, 2],
										...extra,
									},
								},
							},
						},
					},
				],
				textures: [{}],
				accessors: [
					{
						bufferView: 0,
						componentType: 5122,
						count: 3,
						type: "VEC3",
						min: [0, 0, 0],
						max: [1000, 1000, 0],
					},
					{
						bufferView: 1,
						componentType: 5120,
						normalized: true,
						count: 3,
						type: "VEC3",
					},
					{
						bufferView: 2,
						componentType: 5123,
						normalized: true,
						count: 3,
						type: "VEC2",
					},
				],
				bufferViews: views,
				buffers: [{ byteLength: bin.length }],
			},
			bin,
		);
	};

	it("reads positions, normals and texture coordinates as the floats they stand for", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const scene = await parseGLTF(quantizedTriangle());
			const node = scene.nodes[0];
			expect(node.vertices).toBeInstanceOf(Float32Array);
			expect(Array.from(node.vertices)).toEqual([
				0, 0, 0, 1000, 0, 0, 0, 1000, 0,
			]);
			// the node's scale brings them back to model units
			expect(scene.bounds.max[0]).toBeCloseTo(1, 6);
			expect(scene.bounds.max[1]).toBeCloseTo(1, 6);
			expect(Array.from(node.normals)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
			// 0..1, then scaled by 2 and moved by 0.5 along U
			expect(Array.from(node.uvs)).toEqual([0.5, 0, 2.5, 0, 0.5, 2]);
			// a file that requires only what the loader reads loads quietly
			expect(warn).not.toHaveBeenCalled();
		} finally {
			warn.mockRestore();
		}
	});

	it("says once that a second set of texture coordinates is not read, and uses the first", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			// two primitives asking for it: still one warning
			const scene = await parseGLTF(quantizedTriangle({ texCoord: 1 }, 2));
			expect(scene.nodes).toHaveLength(2);
			expect(scene.nodes[0].uvs[0]).toBeCloseTo(0.5, 6);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toMatch(/texCoord 1/);
		} finally {
			warn.mockRestore();
		}
	});

	it("reads a rotation track stored as normalized shorts", async () => {
		const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
		const times = new Float32Array([0, 1]);
		// identity, then half a turn about Y: (0, 1, 0, 0)
		const rotations = new Int16Array([0, 0, 0, 32767, 0, 32767, 0, 0]);
		const { bin, views } = layout([positions, times, rotations]);
		const scene = await parseGLTF(
			packGLB(
				{
					asset: { version: "2.0" },
					scene: 0,
					scenes: [{ nodes: [0] }],
					nodes: [{ mesh: 0 }],
					meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
					accessors: [
						{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
						{
							bufferView: 1,
							componentType: 5126,
							count: 2,
							type: "SCALAR",
							min: [0],
							max: [1],
						},
						{
							bufferView: 2,
							componentType: 5122,
							normalized: true,
							count: 2,
							type: "VEC4",
						},
					],
					animations: [
						{
							channels: [{ sampler: 0, target: { node: 0, path: "rotation" } }],
							samplers: [{ input: 1, output: 2 }],
						},
					],
					bufferViews: views,
					buffers: [{ byteLength: bin.length }],
				},
				bin,
			),
		);
		const values = Array.from(scene.animations[0].channels[0].values);
		expect(values).toEqual([0, 0, 0, 1, 0, 1, 0, 0]);
	});
});

describe("parseGLTF and the extensions a file requires", () => {
	const requiring = (ext) => {
		const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
		return packGLB(
			{
				asset: { version: "2.0" },
				extensionsUsed: [ext],
				extensionsRequired: [ext],
				scene: 0,
				scenes: [{ nodes: [0] }],
				nodes: [{ mesh: 0 }],
				meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
				accessors: [
					{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
				],
				bufferViews: [{ buffer: 0, byteLength: positions.byteLength }],
				buffers: [{ byteLength: positions.byteLength }],
			},
			new Uint8Array(positions.buffer),
		);
	};

	it("fails on required KTX2 textures, naming the extension, rather than on an image that does not decode", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			await expect(parseGLTF(requiring("KHR_texture_basisu"))).rejects.toThrow(
				/KTX2.*KHR_texture_basisu.*PNG or JPEG/,
			);
		} finally {
			warn.mockRestore();
		}
	});

	it("loads a file requiring an extension it does not read, and says which", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const scene = await parseGLTF(
				requiring("KHR_materials_pbrSpecularGlossiness"),
			);
			expect(scene.nodes).toHaveLength(1);
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toMatch(
				/requires KHR_materials_pbrSpecularGlossiness.*loaded without it/,
			);
		} finally {
			warn.mockRestore();
		}
	});

	for (const ext of [
		"KHR_mesh_quantization",
		"KHR_texture_transform",
		"KHR_materials_unlit",
		"KHR_materials_emissive_strength",
		"KHR_lights_punctual",
		"EXT_mesh_gpu_instancing",
	]) {
		it(`loads a file requiring ${ext} without a word`, async () => {
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			try {
				await parseGLTF(requiring(ext));
				expect(warn).not.toHaveBeenCalled();
			} finally {
				warn.mockRestore();
			}
		});
	}
});

describe("a model and its gltfpack copy", () => {
	const load = async (name) => {
		const response = await fetch(`/data/models/${name}`);
		return parseGLTF(await response.arrayBuffer());
	};

	/** every vertex of a scene in world space, with its normal and uv */
	const worldVertices = (scene) => {
		const out = [];
		for (const node of scene.nodes) {
			const m = node.world;
			for (let i = 0; i < node.vertexCount; i++) {
				const x = node.vertices[i * 3];
				const y = node.vertices[i * 3 + 1];
				const z = node.vertices[i * 3 + 2];
				const p = [
					m[0] * x + m[4] * y + m[8] * z + m[12],
					m[1] * x + m[5] * y + m[9] * z + m[13],
					m[2] * x + m[6] * y + m[10] * z + m[14],
				];
				const nx = node.normals[i * 3];
				const ny = node.normals[i * 3 + 1];
				const nz = node.normals[i * 3 + 2];
				// the normal turned by the node too, then made unit length
				const n = [
					m[0] * nx + m[4] * ny + m[8] * nz,
					m[1] * nx + m[5] * ny + m[9] * nz,
					m[2] * nx + m[6] * ny + m[10] * nz,
				];
				const length = Math.hypot(n[0], n[1], n[2]) || 1;
				out.push({
					p,
					n: n.map((c) => {
						return c / length;
					}),
					uv: [node.uvs[i * 2], node.uvs[i * 2 + 1]],
				});
			}
		}
		return out;
	};

	it("loads the quantized copy as the original: positions, normals and texture coordinates", async () => {
		const original = await load("rock.glb");
		const packed = await load("rock-quantized.glb");

		// the same triangles, and the same box
		const triangles = (scene) => {
			return scene.nodes.reduce((sum, node) => {
				return sum + node.indices.length / 3;
			}, 0);
		};
		expect(triangles(packed)).toBe(triangles(original));
		const extent = Math.max(
			...[0, 1, 2].map((a) => {
				return original.bounds.max[a] - original.bounds.min[a];
			}),
		);
		for (const a of [0, 1, 2]) {
			expect(
				Math.abs(packed.bounds.min[a] - original.bounds.min[a]),
			).toBeLessThan(extent / 1000);
			expect(
				Math.abs(packed.bounds.max[a] - original.bounds.max[a]),
			).toBeLessThan(extent / 1000);
		}

		// gltfpack reorders and merges vertices, so match each of its
		// vertices to the original one closest in position, normal and uv
		const reference = worldVertices(original);
		let worstPosition = 0;
		let worstNormal = 0;
		let worstUV = 0;
		for (const v of worldVertices(packed)) {
			let best;
			let bestScore = Number.POSITIVE_INFINITY;
			for (const r of reference) {
				const dp = Math.hypot(
					v.p[0] - r.p[0],
					v.p[1] - r.p[1],
					v.p[2] - r.p[2],
				);
				const dn = 1 - (v.n[0] * r.n[0] + v.n[1] * r.n[1] + v.n[2] * r.n[2]);
				const du = Math.hypot(v.uv[0] - r.uv[0], v.uv[1] - r.uv[1]);
				const score = dp / extent + dn + du;
				if (score < bestScore) {
					bestScore = score;
					best = { dp, dn, du };
				}
			}
			worstPosition = Math.max(worstPosition, best.dp);
			worstNormal = Math.max(worstNormal, best.dn);
			worstUV = Math.max(worstUV, best.du);
		}
		// 14-bit positions, 8-bit normals and 12-bit texture coordinates:
		// gltfpack's defaults
		expect(worstPosition).toBeLessThan(extent / 2 ** 12);
		// within about 3 degrees
		expect(worstNormal).toBeLessThan(1 - Math.cos((3 * Math.PI) / 180));
		expect(worstUV).toBeLessThan(1 / 2 ** 10);
	});
});
