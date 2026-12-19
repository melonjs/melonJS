/**
 * glTF metallic and roughness factors reach the mesh, for the sky's
 * reflection (`Camera3d#setSky`). Each defaults to 1 when the material does
 * not state it, as the glTF specification has it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

describe("glTF metallic and roughness", () => {
	it("reads the factors as authored", async () => {
		const scene = await parseGLTF(
			await buildGLB({
				pbrMetallicRoughness: { metallicFactor: 0.25, roughnessFactor: 0.5 },
			}),
		);
		expect(scene.nodes[0].metallic).toBe(0.25);
		expect(scene.nodes[0].roughness).toBe(0.5);
	});

	it("takes 1 for a factor the material does not state, as the spec does", async () => {
		const scene = await parseGLTF(
			await buildGLB({ pbrMetallicRoughness: { metallicFactor: 0 } }),
		);
		expect(scene.nodes[0].metallic).toBe(0);
		expect(scene.nodes[0].roughness).toBe(1);
		const bare = await parseGLTF(await buildGLB({}));
		expect(bare.nodes[0].metallic).toBe(1);
		expect(bare.nodes[0].roughness).toBe(1);
	});

	it("reads the metallic-roughness texture, apart from the base colour", async () => {
		const scene = await parseGLTF(
			await buildGLB({
				pbrMetallicRoughness: {
					baseColorTexture: { index: 0 },
					metallicRoughnessTexture: { index: 1 },
				},
			}),
		);
		const node = scene.nodes[0];
		expect(node.metallicRoughnessMap).toBeInstanceOf(ImageBitmap);
		expect(node.metallicRoughnessMap).not.toBe(node.image);
		expect(
			(await parseGLTF(await buildGLB({}))).nodes[0].metallicRoughnessMap,
		).toBeUndefined();
	});

	describe("the meshes built from it", () => {
		const NAME = "__gltf_metal_rough";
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
					pbrMetallicRoughness: {
						metallicFactor: 1,
						roughnessFactor: 0.2,
						metallicRoughnessTexture: { index: 1 },
					},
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

		it("gives a GLTFModel part the factors", () => {
			const [part] = meshesOf(new GLTFModel(parsed, { scale: 1 }));
			expect(part.metallic).toBe(1);
			expect(part.roughness).toBe(0.2);
			expect(part.metallicRoughnessMap).toBeInstanceOf(TextureAtlas);
		});

		it("gives a GLTFScene mesh the factors", () => {
			const container = {
				autoDepth: true,
				kids: [],
				addChild(c) {
					this.kids.push(c);
				},
			};
			new GLTFScene(NAME).addTo(container, { scale: 1 });
			const [mesh] = meshesOf(container);
			expect(mesh.metallic).toBe(1);
			expect(mesh.roughness).toBe(0.2);
			expect(mesh.metallicRoughnessMap).toBeInstanceOf(TextureAtlas);
		});
	});
});
