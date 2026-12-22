import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	Container,
	GLTFModel,
	InstancedMesh,
	Mesh,
	video,
} from "../src/index.js";
import GLTFScene from "../src/level/gltf/GLTFScene.js";
import { gltfList } from "../src/loader/cache.js";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** a part of a loaded file: one triangle, 2 wide and 4 high */
const part = (name, extra = {}) => {
	const image = document.createElement("canvas");
	image.width = image.height = 4;
	return {
		name,
		world: IDENTITY.slice(),
		vertices: new Float32Array([0, 0, 0, 2, 0, 0, 0, 4, 1]),
		normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
		uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
		indices: new Uint16Array([0, 1, 2]),
		vertexCount: 3,
		image,
		doubleSided: false,
		...extra,
	};
};

const file = (...nodes) => {
	return {
		nodes,
		cameras: [],
		lights: [],
		animations: [],
		bounds: { min: [0, 0, 0], max: [2, 4, 1] },
		graph: {
			roots: nodes.map((_, i) => {
				return i;
			}),
			nodes: nodes.map((primitive) => {
				return {
					name: primitive.name,
					matrix: primitive.world,
					children: [],
					primitives: [primitive],
				};
			}),
		},
	};
};

// turned a quarter about y and doubled in height, away from the origin
const TURNED = [0, 0, -1, 0, 0, 2, 0, 0, 1, 0, 0, 0, 50, 60, 70, 1];
// mirrored along x
const MIRRORED = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

describe("a glTF model by its name", () => {
	beforeAll(async () => {
		boot();
		const app = new Application(100, 100, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
		gltfList["byname-one"] = file(
			part("tree", {
				alphaCutoff: 0.5,
				emissive: [0.1, 0.2, 0.3],
				doubleSided: true,
				textureRepeat: "repeat",
				roughness: 0.25,
				colors: new Uint32Array([1, 2, 3]),
			}),
		);
		gltfList["byname-kit"] = file(
			part("rock_01"),
			part("rock_02", { world: TURNED }),
			part("sign", { unlit: true }),
			part("house"),
			part("house"),
			part("mirror", { world: MIRRORED }),
		);
	});

	afterAll(() => {
		delete gltfList["byname-one"];
		delete gltfList["byname-kit"];
	});

	describe("Mesh", () => {
		it("takes the geometry and the material of a file of one part", () => {
			const node = gltfList["byname-one"].nodes[0];
			const mesh = new Mesh(10, 20, { model: "byname-one", scale: 5 });
			// the loader's own arrays, shared by every mesh made from them
			expect(mesh.originalVertices).toBe(node.vertices);
			expect(mesh.uvs).toBe(node.uvs);
			expect(mesh.indices).toBe(node.indices);
			expect(mesh.originalNormals).toBe(node.normals);
			expect(mesh.vertexColors).toBe(node.colors);
			expect(mesh.texture.sources.values().next().value).toBe(node.image);
			expect(mesh.alphaCutoff).toBe(0.5);
			expect(Array.from(mesh.emissive)).toEqual([
				expect.closeTo(0.1),
				expect.closeTo(0.2),
				expect.closeTo(0.3),
			]);
			expect(mesh.cullBackFaces).toBe(false);
			expect(mesh.textureRepeat).toBe("repeat");
			expect(mesh.roughness).toBe(0.25);
		});

		it("keeps the size the file was modelled at, times `scale`", () => {
			const mesh = new Mesh(0, 0, { model: "byname-one", scale: 5 });
			expect(mesh.meshScale).toBe(5);
			expect(mesh.rightHanded).toBe(true);
			expect([mesh.width, mesh.height]).toEqual([10, 20]);
			// and without one, one unit is one unit
			const asIs = new Mesh(0, 0, { model: "byname-one" });
			expect(asIs.meshScale).toBe(1);
			expect([asIs.width, asIs.height]).toEqual([2, 4]);
		});

		it("is fitted to a `width` and a `height` given instead, as an OBJ is", () => {
			const node = gltfList["byname-one"].nodes[0];
			const mesh = new Mesh(0, 0, {
				model: "byname-one",
				width: 100,
				height: 100,
			});
			expect([mesh.width, mesh.height]).toEqual([100, 100]);
			const largest = Math.max(...mesh.originalVertices.map(Math.abs));
			expect(largest).toBeLessThanOrEqual(0.5);
			// the file's own geometry is not the one that was resized
			expect(Array.from(node.vertices)).toEqual([0, 0, 0, 2, 0, 0, 0, 4, 1]);
		});

		it("lets a setting win over the file, but not an undefined one", () => {
			const settings = Object.freeze({
				model: "byname-one",
				scale: 5,
				alphaCutoff: 0,
				cullBackFaces: true,
				rightHanded: false,
				roughness: undefined,
				lit: true,
			});
			const mesh = new Mesh(0, 0, settings);
			expect(mesh.alphaCutoff).toBe(0);
			expect(mesh.cullBackFaces).toBe(true);
			expect(mesh.rightHanded).toBe(false);
			expect(mesh.roughness).toBe(0.25);
			expect(mesh.lit).toBe(true);
		});

		it("takes one part of a kit, by its name or its index", () => {
			const { nodes } = gltfList["byname-kit"];
			const kit = { model: "byname-kit", scale: 1 };
			const named = new Mesh(0, 0, { ...kit, node: "rock_01" });
			expect(named.originalVertices).toBe(nodes[0].vertices);
			const counted = new Mesh(0, 0, { ...kit, node: 4 });
			expect(counted.originalVertices).toBe(nodes[4].vertices);
		});

		it("turns and sizes a part as its file does, about the part's own origin", () => {
			const node = gltfList["byname-kit"].nodes[1];
			const settings = { model: "byname-kit", node: "rock_02", scale: 1 };
			const mesh = new Mesh(0, 0, settings);
			// what the whole scene draws for it, less where the scene puts it
			const world = new Container(0, 0, 1000, 1000);
			new GLTFScene("byname-kit").addTo(world, { lights: false });
			const placed = world.getChildren().find((child) => {
				return child.name === "rock_02";
			});
			const m = placed.currentTransform.val;
			const wanted = [];
			for (let i = 0; i < 9; i += 3) {
				const [x, y, z] = node.vertices.slice(i, i + 3);
				wanted.push(
					m[0] * x + m[4] * y + m[8] * z,
					m[1] * x + m[5] * y + m[9] * z,
					m[2] * x + m[6] * y + m[10] * z,
				);
			}
			expect(Array.from(mesh.originalVertices)).toEqual(
				wanted.map((v) => {
					return expect.closeTo(v);
				}),
			);
			expect(Array.from(mesh.originalNormals.slice(0, 3))).toEqual([
				expect.closeTo(1),
				expect.closeTo(0),
				expect.closeTo(0),
			]);
			// two meshes of it share the geometry, and the file keeps its own
			expect(new Mesh(0, 0, settings).originalVertices).toBe(
				mesh.originalVertices,
			);
			expect(Array.from(node.vertices)).toEqual([0, 0, 0, 2, 0, 0, 0, 4, 1]);
		});

		it("keeps the front of a mirrored part in front", () => {
			const mesh = new Mesh(0, 0, {
				model: "byname-kit",
				node: "mirror",
				scale: 1,
			});
			const v = mesh.originalVertices;
			const [a, b, c] = Array.from(mesh.indices).map((i) => {
				return [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
			});
			// the way its triangle faces, from its winding, and its normal
			const facing =
				(b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
			expect(Math.sign(facing)).toBe(1);
			expect(mesh.originalNormals[2]).toBeCloseTo(1);
		});

		it("does not light a material with its lighting painted in", () => {
			const kit = { model: "byname-kit", scale: 1, lit: true };
			expect(new Mesh(0, 0, { ...kit, node: "sign" }).lit).toBe(false);
			expect(new Mesh(0, 0, { ...kit, node: "rock_01" }).lit).toBe(true);
		});

		it("says what is wrong with the name", () => {
			const make = (settings) => {
				return () => {
					return new Mesh(0, 0, settings);
				};
			};
			expect(make({ model: "nothing", scale: 1 })).toThrow(
				/'nothing' model not found/,
			);
			expect(make({ model: "byname-kit" })).toThrow(
				/6 parts.*"node".*rock_01, rock_02, sign.*GLTFModel/,
			);
			expect(make({ model: "byname-kit", node: "rock_09" })).toThrow(
				/no part named 'rock_09'.*rock_01/,
			);
			expect(make({ model: "byname-kit", node: 6 })).toThrow(/no part 6/);
			expect(make({ model: "byname-kit", node: "house" })).toThrow(
				/2 materials.*GLTFModel/,
			);
		});
	});

	it("InstancedMesh takes a name too", () => {
		const trees = new InstancedMesh(0, 0, {
			model: "byname-one",
			scale: 5,
			instanceCount: 3,
		});
		expect(trees.instanceCount).toBe(3);
		expect(trees.originalVertices).toBe(
			gltfList["byname-one"].nodes[0].vertices,
		);
	});

	describe("GLTFModel", () => {
		it("takes a name, or the loaded data as before", () => {
			const named = new GLTFModel("byname-kit", { scale: 2 });
			const given = new GLTFModel(gltfList["byname-kit"], { scale: 2 });
			expect(named.getChildren()).toHaveLength(6);
			expect(given.getChildren()).toHaveLength(6);
			expect(named.getChildren()[0].originalVertices).toBe(
				given.getChildren()[0].originalVertices,
			);
		});

		it("says so when nothing is loaded under the name", () => {
			expect(() => {
				return new GLTFModel("nothing");
			}).toThrow(/'nothing' glTF model not found/);
		});
	});
});
