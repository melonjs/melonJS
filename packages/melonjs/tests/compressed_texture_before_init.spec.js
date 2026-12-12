import { afterEach, describe, expect, it } from "vitest";
import { loader } from "../src/index.js";
import { setDecoder } from "../src/level/gltf/GLTFUtils.js";
import { parseCompressedImage } from "../src/loader/parsers/compressed_textures/compressed_image.js";

/**
 * A compressed texture is made for the renderer that draws it: which GPU
 * formats it can be read in, or transcoded to, is only known once
 * `app.init()` has made one. This file never makes an Application (each spec
 * file runs in a page of its own), so every load here comes before it.
 */
describe("a compressed texture loaded before app.init()", () => {
	afterEach(() => {
		setDecoder("KHR_texture_basisu", undefined);
	});

	it("a KTX2 in Basis Universal fails naming app.init(), and is not transcoded for no renderer", async () => {
		const calls = [];
		setDecoder("KHR_texture_basisu", {
			decodeImage(bytes, renderer) {
				calls.push(renderer);
				return document.createElement("canvas");
			},
		});
		await expect(
			loader.load({
				name: "basis-before-init",
				type: "image",
				src: "/data/img/basis-stub.ktx2",
			}),
		).rejects.toThrow(
			/basis-stub\.ktx2 is a compressed texture.*app\.init\(\)/,
		);
		expect(calls).toEqual([]);
	});

	it("a texture in a GPU format fails naming app.init() too, not with a TypeError", () => {
		expect(() => {
			return parseCompressedImage(new ArrayBuffer(128), "dds");
		}).toThrow(/a \.dds image is a compressed texture.*app\.init\(\)/);
	});
});
