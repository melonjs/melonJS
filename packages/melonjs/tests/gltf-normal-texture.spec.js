/**
 * glTF `normalTexture`: a material's normal map reaches the mesh.
 *
 * The loader used to read only the base colour texture, so a model exported
 * with normal maps (stone, tiles, bark) arrived flat, while the same model
 * exported as OBJ + MTL kept its relief through `map_bump`. A normal map is
 * drawn with the mesh's one set of texture coordinates, so the loader also
 * decides which texture transform those coordinates are read with.
 */
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import {
	Application,
	boot,
	GLTFModel,
	Mesh,
	TextureAtlas,
	video,
} from "../src/index.js";
import GLTFScene from "../src/level/gltf/GLTFScene.js";
import { gltfList } from "../src/loader/cache.js";
import { parseGLTF } from "../src/loader/parsers/gltf.js";
import { buildGLB } from "./helpers/gltf-material.js";

/** the green channel of a decoded image's first pixel */
function greenOf(image) {
	const canvas = document.createElement("canvas");
	canvas.width = image.width;
	canvas.height = image.height;
	const c2d = canvas.getContext("2d");
	c2d.drawImage(image, 0, 0);
	return c2d.getImageData(0, 0, 1, 1).data[1];
}

const BASE = { baseColorTexture: { index: 0 } };

describe("glTF normalTexture", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe("the loader", () => {
		it("reads a material's normal map, apart from its base colour", async () => {
			const scene = await parseGLTF(
				await buildGLB({
					pbrMetallicRoughness: BASE,
					normalTexture: { index: 1 },
				}),
			);
			const node = scene.nodes[0];
			expect(node.normalMap).toBeInstanceOf(ImageBitmap);
			expect(node.normalMap).not.toBe(node.image);
			// the normal map's own pixels, not the base colour's
			expect(greenOf(node.normalMap)).toBeGreaterThan(200);
			expect(greenOf(node.image)).toBeLessThan(20);
		});

		it("leaves it undefined on a material with none", async () => {
			const scene = await parseGLTF(
				await buildGLB({ pbrMetallicRoughness: BASE }),
			);
			expect(scene.nodes[0].normalMap).toBeUndefined();
		});

		it("reads the coordinates with the normal map's transform when there is no base colour texture", async () => {
			const scene = await parseGLTF(
				await buildGLB({
					normalTexture: {
						index: 1,
						extensions: { KHR_texture_transform: { offset: [0.5, 0.25] } },
					},
				}),
			);
			const uvs = scene.nodes[0].uvs;
			expect([uvs[0], uvs[1]]).toEqual([0.5, 0.25]);
		});

		it("draws a normal map moved differently from its base colour where the base colour is, and says so once", async () => {
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			// two primitives of that material: said once, not once each
			const scene = await parseGLTF(
				await buildGLB(
					{
						pbrMetallicRoughness: {
							baseColorTexture: {
								index: 0,
								extensions: { KHR_texture_transform: { offset: [0.25, 0] } },
							},
						},
						normalTexture: {
							index: 1,
							extensions: { KHR_texture_transform: { offset: [0.5, 0] } },
						},
					},
					2,
				),
			);
			expect(scene.nodes.length).toBe(2);
			const uvs = scene.nodes[0].uvs;
			expect(uvs[0]).toBe(0.25);
			const said = warn.mock.calls.filter(([m]) => {
				return String(m).includes("moves a normal map differently");
			});
			expect(said.length).toBe(1);
		});

		it("does not warn when both are moved alike", async () => {
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			const same = { KHR_texture_transform: { offset: [0.25, 0] } };
			await parseGLTF(
				await buildGLB({
					pbrMetallicRoughness: {
						baseColorTexture: { index: 0, extensions: same },
					},
					normalTexture: { index: 1, extensions: same },
				}),
			);
			expect(warn).not.toHaveBeenCalled();
		});

		it("reads a normal map of another strength at full strength, and says so", async () => {
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			const scene = await parseGLTF(
				await buildGLB({
					pbrMetallicRoughness: BASE,
					normalTexture: { index: 1, scale: 0.5 },
				}),
			);
			expect(scene.nodes[0].normalMap).toBeInstanceOf(ImageBitmap);
			expect(
				warn.mock.calls.some(([m]) => {
					return String(m).includes("normalTexture.scale");
				}),
			).toBe(true);
		});

		it("says so when a normal map asks for a second set of coordinates", async () => {
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			await parseGLTF(
				await buildGLB({
					pbrMetallicRoughness: BASE,
					normalTexture: { index: 1, texCoord: 1 },
				}),
			);
			expect(
				warn.mock.calls.some(([m]) => {
					return String(m).includes("texCoord 1");
				}),
			).toBe(true);
		});
	});

	describe("the meshes built from it", () => {
		const NAME = "__gltf_normal_texture";
		let app;
		let parsed;

		beforeAll(async () => {
			boot();
			app = new Application(800, 600, {
				parent: "screen",
				scale: "auto",
				renderer: video.CANVAS,
			});
			await app.init();
			parsed = await parseGLTF(
				await buildGLB({
					pbrMetallicRoughness: BASE,
					normalTexture: { index: 1 },
				}),
			);
			gltfList[NAME] = parsed;
		});

		afterAll(() => {
			delete gltfList[NAME];
			app?.destroy();
		});

		const meshesOf = (root) => {
			const found = [];
			const walk = (node) => {
				for (const child of node.getChildren?.() ?? node.kids ?? []) {
					if (child instanceof Mesh) {
						found.push(child);
					}
					walk(child);
				}
			};
			walk(root);
			return found;
		};

		it("gives a GLTFModel part the normal map", () => {
			const model = new GLTFModel(parsed, { scale: 1 });
			const parts = meshesOf(model);
			expect(parts.length).toBe(1);
			expect(parts[0].normalMap).toBeInstanceOf(TextureAtlas);
			expect(parts[0].normalMap).not.toBe(parts[0].texture);
		});

		it("gives a GLTFScene mesh the normal map", () => {
			const container = {
				autoDepth: true,
				kids: [],
				addChild(c) {
					this.kids.push(c);
				},
			};
			new GLTFScene(NAME).addTo(container, { scale: 1 });
			const meshes = meshesOf(container);
			expect(meshes.length).toBe(1);
			expect(meshes[0].normalMap).toBeInstanceOf(TextureAtlas);
		});
	});
});
