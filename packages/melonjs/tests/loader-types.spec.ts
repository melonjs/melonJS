import { expect, expectTypeOf, it } from "vitest";
import {
	type CompressedImage,
	loader,
	type MeshSettings,
	type ParticleEmitterSettings,
	type Sprite,
	type TextureAtlas,
} from "../src/index.js";

type LoadedImage = NonNullable<ReturnType<typeof loader.getImage>>;

it("types a loaded image as what it is", async () => {
	expectTypeOf<LoadedImage>().toEqualTypeOf<
		ImageBitmap | HTMLImageElement | HTMLCanvasElement | CompressedImage
	>();
	const pixel = document.createElement("canvas");
	pixel.width = pixel.height = 1;
	await loader.load({
		name: "loader-types-pixel",
		type: "image",
		src: pixel.toDataURL("image/png"),
	});
	// a PNG is a bitmap, and not the `HTMLImageElement` it was once typed as
	expect(loader.getImage("loader-types-pixel")).toBeInstanceOf(ImageBitmap);
	loader.unload({ name: "loader-types-pixel", type: "image", src: "" });
});

it("takes a loaded image wherever an image is asked for", () => {
	type SpriteImage = ConstructorParameters<typeof Sprite>[2]["image"];
	type AtlasImage = NonNullable<ConstructorParameters<typeof TextureAtlas>[1]>;
	expectTypeOf<LoadedImage>().toExtend<SpriteImage>();
	expectTypeOf<LoadedImage>().toExtend<AtlasImage>();
	expectTypeOf<LoadedImage>().toExtend<ParticleEmitterSettings["image"]>();
	expectTypeOf<LoadedImage>().toExtend<MeshSettings["texture"]>();
});
