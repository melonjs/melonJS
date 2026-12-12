/**
 * Compressed models, made by the tools games use, loaded the way a game loads
 * them (`loader.load`), each compared with the same model uncompressed.
 *
 * - `rock.glb` is the Jungle Rabbit example's rock (MIT, made for melonJS).
 *   `rock-quantized.glb` is `gltfpack -i rock.glb -kn` (gltfpack 1.3.0, its
 *   default quantization), and `rock-meshopt.glb` / `rock-meshopt-khr.glb`
 *   add `-c` / `-c -ce khr`: the same data, compressed with meshopt, so they
 *   decode to the very same values.
 * - `rock-draco.glb` is `gltf-transform draco rock.glb` (glTF Transform
 *   4.5.1, Google's encoder, its default quantization).
 * - `rock-draco-quantized.glb` is `rock-quantized.glb`'s integers compressed
 *   with Draco, lossless: int16 positions, normalized int8 normals and
 *   uint16 texture coordinates (over their whole range), uint8 indices
 *   (`tests/fixtures/README.md`).
 * - `character-quantized.glb` and `character-meshopt.glb` are the 3D
 *   Platformer example's character (Kenney, CC0) through gltfpack `-kn`, and
 *   `-kn -cc`, whose meshopt filters (octahedral normals, quaternion
 *   rotations, exponential translations and scales) are lossy.
 */
import { type Application, GLTFUtils, plugin } from "melonjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GLTFCompressionPlugin } from "../src/index.ts";
import {
	createApp,
	type GLTFData,
	type GLTFJson,
	loadEditedGLB,
	loadGLTF,
} from "./helpers.ts";

type GLTFNode = GLTFData["nodes"][number];

/** a parsed animation clip */
interface Clip {
	name: string;
	channels: { path: string; times: Float32Array; values: Float32Array }[];
}

/**
 * each vertex of a node in world space, as [x, y, z]
 * @param node - the node
 */
const worldPositions = (node: GLTFNode): number[][] => {
	const m = node.world;
	const out: number[][] = [];
	for (let i = 0; i < node.vertexCount; i++) {
		const x = node.vertices[i * 3];
		const y = node.vertices[i * 3 + 1];
		const z = node.vertices[i * 3 + 2];
		out.push([
			m[0] * x + m[4] * y + m[8] * z + m[12],
			m[1] * x + m[5] * y + m[9] * z + m[13],
			m[2] * x + m[6] * y + m[10] * z + m[14],
		]);
	}
	return out;
};

/**
 * the largest difference between two lists of numbers of the same length
 * @param a - one list
 * @param b - the other
 */
const maxDifference = (a: ArrayLike<number>, b: ArrayLike<number>) => {
	expect(a.length).toBe(b.length);
	let max = 0;
	for (let i = 0; i < a.length; i++) {
		max = Math.max(max, Math.abs(a[i] - b[i]));
	}
	return max;
};

/** one triangle's corners in world space, with their normals and uvs */
interface Triangle {
	corners: number[][];
	normals: number[][];
	uvs: number[][];
}

/**
 * the triangles of a node
 * @param node - the node
 */
const triangles = (node: GLTFNode): Triangle[] => {
	const positions = worldPositions(node);
	const out: Triangle[] = [];
	for (let i = 0; i < node.indices.length; i += 3) {
		const ids = [node.indices[i], node.indices[i + 1], node.indices[i + 2]];
		out.push({
			corners: ids.map((id) => {
				return positions[id];
			}),
			normals: ids.map((id) => {
				return Array.from(node.normals.subarray(id * 3, id * 3 + 3));
			}),
			uvs: ids.map((id) => {
				return [node.uvs[id * 2], node.uvs[id * 2 + 1]];
			}),
		});
	}
	return out;
};

const close = (a: number[], b: number[], tolerance: number) => {
	return a.every((value, i) => {
		return Math.abs(value - b[i]) <= tolerance;
	});
};

/**
 * Expect two nodes to draw the same triangles, each corner in the same place
 * with the same normal and uv, within the tolerances. A compressor may
 * reorder vertices and triangles, so they are compared as a set: each
 * triangle of one, in the same winding but starting at any corner, among
 * those of the other.
 * @param node - the node
 * @param other - the node to compare it with
 * @param tolerance - how far each value may be
 * @param tolerance.position - for a position, in world units
 * @param tolerance.normal - for a normal
 * @param tolerance.uv - for a texture coordinate
 */
const expectSameTriangles = (
	node: GLTFNode,
	other: GLTFNode,
	tolerance: { position: number; normal: number; uv: number },
) => {
	const decoded = triangles(node);
	const expected = triangles(other);
	expect(decoded).toHaveLength(expected.length);
	for (const triangle of decoded) {
		const match = expected.find((candidate) => {
			return [0, 1, 2].some((shift) => {
				return [0, 1, 2].every((k) => {
					const j = (k + shift) % 3;
					return (
						close(
							triangle.corners[k],
							candidate.corners[j],
							tolerance.position,
						) &&
						close(
							triangle.normals[k],
							candidate.normals[j],
							tolerance.normal,
						) &&
						close(triangle.uvs[k], candidate.uvs[j], tolerance.uv)
					);
				});
			});
		});
		expect(match).toBeDefined();
	}
};

/**
 * the largest difference between two lists of quaternions, each compared with
 * the other's or its negation: q and -q are the same rotation, and the
 * quaternion filter does not keep which one was stored
 * @param a - one list
 * @param b - the other
 */
const maxQuaternionDifference = (a: Float32Array, b: Float32Array) => {
	expect(a.length).toBe(b.length);
	let max = 0;
	for (let i = 0; i < a.length; i += 4) {
		let same = 0;
		let negated = 0;
		for (let k = 0; k < 4; k++) {
			same = Math.max(same, Math.abs(a[i + k] - b[i + k]));
			negated = Math.max(negated, Math.abs(a[i + k] + b[i + k]));
		}
		max = Math.max(max, Math.min(same, negated));
	}
	return max;
};

let app: Application;

beforeAll(async () => {
	app = await createApp();
	plugin.register(GLTFCompressionPlugin);
});

afterAll(() => {
	app.destroy();
});

describe("GLTFCompressionPlugin", () => {
	it("sets a decoder for each compression extension", () => {
		expect(GLTFUtils.getDecoder("EXT_meshopt_compression")).toBeDefined();
		expect(GLTFUtils.getDecoder("KHR_meshopt_compression")).toBe(
			GLTFUtils.getDecoder("EXT_meshopt_compression"),
		);
		expect(GLTFUtils.getDecoder("KHR_draco_mesh_compression")).toBeDefined();
		expect(GLTFUtils.getDecoder("KHR_texture_basisu")).toBeDefined();
	});
});

describe("meshopt", () => {
	for (const file of ["rock-meshopt.glb", "rock-meshopt-khr.glb"]) {
		it(`${file} decodes to the very data of its uncompressed copy`, async () => {
			const [compressed, plain] = await Promise.all([
				loadGLTF(file),
				loadGLTF("rock-quantized.glb"),
			]);
			expect(compressed.nodes).toHaveLength(plain.nodes.length);
			compressed.nodes.forEach((node, i) => {
				const other = plain.nodes[i];
				expect(Array.from(node.vertices)).toEqual(Array.from(other.vertices));
				expect(Array.from(node.normals)).toEqual(Array.from(other.normals));
				expect(Array.from(node.uvs)).toEqual(Array.from(other.uvs));
				expect(Array.from(node.indices)).toEqual(Array.from(other.indices));
				expect(node.world).toEqual(other.world);
			});
		});
	}

	it("filtered data (octahedral, quaternion, exponential) decodes close to its uncompressed copy", async () => {
		const [compressed, plain] = await Promise.all([
			loadGLTF("character-meshopt.glb"),
			loadGLTF("character-quantized.glb"),
		]);
		expect(compressed.nodes).toHaveLength(plain.nodes.length);
		// -cc orders vertices for a smaller file, and keeps positions as floats
		// where the quantized copy keeps integers scaled by their node
		compressed.nodes.forEach((node, i) => {
			expectSameTriangles(node, plain.nodes[i], {
				position: 1e-3,
				normal: 0.02,
				uv: 1e-3,
			});
		});

		const clips = compressed.animations as Clip[];
		const plainClips = plain.animations as Clip[];
		expect(clips).toHaveLength(plainClips.length);
		let channels = 0;
		clips.forEach((animation, a) => {
			const other = plainClips[a];
			expect(animation.name).toBe(other.name);
			animation.channels.forEach((channel, c) => {
				const twin = other.channels[c];
				expect(channel.path).toBe(twin.path);
				expect(maxDifference(channel.times, twin.times)).toBeLessThan(1e-4);
				expect(
					channel.path === "rotation"
						? maxQuaternionDifference(channel.values, twin.values)
						: maxDifference(channel.values, twin.values),
				).toBeLessThan(1e-3);
				channels++;
			});
		});
		expect(channels).toBeGreaterThan(0);
	});

	it("a buffer view that does not decode fails the load, saying so", async () => {
		await expect(
			loadEditedGLB("rock-meshopt.glb", (json, bin) => {
				const data = json.bufferViews[1].extensions?.EXT_meshopt_compression;
				if (data === undefined) {
					throw new Error("the fixture has changed");
				}
				const start = data.byteOffset ?? 0;
				bin.fill(0xff, start, start + data.byteLength);
			}),
		).rejects.toThrow(/Malformed buffer data/);
	});
});

describe("Draco", () => {
	it("decodes to the same triangles as the original, within its quantization", async () => {
		const [compressed, original] = await Promise.all([
			loadGLTF("rock-draco.glb"),
			loadGLTF("rock.glb"),
		]);
		expect(compressed.nodes).toHaveLength(original.nodes.length);
		// Draco reorders vertices and triangles
		compressed.nodes.forEach((node, n) => {
			expectSameTriangles(node, original.nodes[n], {
				position: 1e-3,
				normal: 0.02,
				uv: 1e-3,
			});
		});
	});

	it("integer and normalized attributes decode to the very data of their uncompressed copy", async () => {
		const [compressed, plain] = await Promise.all([
			loadGLTF("rock-draco-quantized.glb"),
			loadGLTF("rock-quantized.glb"),
		]);
		expect(compressed.nodes).toHaveLength(plain.nodes.length);
		// lossless, but Draco merges the copy's 8 duplicated vertices; the
		// texture coordinates are 16 times the copy's, its texture transform
		// 16 times smaller
		compressed.nodes.forEach((node, n) => {
			expectSameTriangles(node, plain.nodes[n], {
				position: 1e-5,
				normal: 0,
				uv: 1e-6,
			});
		});
	});

	it("a primitive without indices draws its vertices as they are", async () => {
		const [indexed, unindexed] = await Promise.all([
			loadGLTF("rock-draco.glb"),
			loadEditedGLB("rock-draco.glb", (json) => {
				delete json.meshes[0].primitives[0].indices;
			}),
		]);
		const node = unindexed.nodes[0];
		expect(Array.from(node.vertices)).toEqual(
			Array.from(indexed.nodes[0].vertices),
		);
		// one triangle every three vertices
		expect(Array.from(node.indices)).toEqual(
			Array.from({ length: node.vertexCount }, (_, i) => {
				return i;
			}),
		);
	});

	/**
	 * the Draco extension of the fixture's one primitive
	 * @param json - the fixture's JSON
	 */
	const dracoOf = (json: GLTFJson) => {
		const draco =
			json.meshes[0].primitives[0].extensions?.KHR_draco_mesh_compression;
		if (draco === undefined) {
			throw new Error("the fixture has changed");
		}
		return draco;
	};

	it("a primitive that does not decode fails the load, saying so", async () => {
		await expect(
			loadEditedGLB("rock-draco.glb", (json, bin) => {
				const view = json.bufferViews[dracoOf(json).bufferView];
				const start = view.byteOffset ?? 0;
				bin.fill(0xff, start, start + view.byteLength);
			}),
		).rejects.toThrow(/Draco: the primitive does not decode/);
	});

	it("an attribute the primitive does not have fails the load, saying so", async () => {
		await expect(
			loadEditedGLB("rock-draco.glb", (json) => {
				dracoOf(json).attributes.NORMAL = 9;
			}),
		).rejects.toThrow("Draco: the primitive has no attribute 9 (NORMAL)");
	});

	it("an accessor of another size than its attribute fails the load, saying so", async () => {
		await expect(
			loadEditedGLB("rock-draco.glb", (json) => {
				const { attributes } = json.meshes[0].primitives[0];
				json.accessors[attributes.TEXCOORD_0].type = "VEC3";
			}),
		).rejects.toThrow(
			"Draco: TEXCOORD_0 has 2 values a vertex, its accessor 3",
		);
	});

	it("values Draco cannot convert to the accessor's type fail the load, saying so", async () => {
		// negative coordinates have no unsigned byte
		await expect(
			loadEditedGLB("rock-draco.glb", (json) => {
				const { attributes } = json.meshes[0].primitives[0];
				json.accessors[attributes.POSITION].componentType = 5121;
			}),
		).rejects.toThrow("Draco: cannot read POSITION as Uint8Array");
	});
});
