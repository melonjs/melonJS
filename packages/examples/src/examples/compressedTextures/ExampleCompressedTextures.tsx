/**
 * melonJS — compressed textures example.
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 * See `packages/examples/LICENSE.md` for full license + asset credits.
 */
import {
	Application,
	loader,
	Sprite,
	Stage,
	state,
	Text,
	video,
} from "melonjs";
import { createExampleComponent } from "../utils";

const PATH = "assets/compressedTextures/";
const WIDTH = 1200;
const HEIGHT = 860;
const COLUMNS = 5;
const PICTURE = 200;

// The same picture in every format. A GPU reads some families and not others:
// S3TC and BPTC are mostly on computers, ETC, ASTC and PVRTC on phones.
const textures = [
	{ file: "shannon-dxt1.dds", label: "DDS, DXT1", family: "s3tc" },
	{ file: "shannon-dxt5.dds", label: "DDS, DXT5", family: "s3tc" },
	{ file: "shannon-bc3.pvr", label: "PVR, DXT5", family: "s3tc" },
	{ file: "shannon-bc1.ktx", label: "KTX, BC1", family: "s3tc" },
	{ file: "shannon-bc1.ktx2", label: "KTX2, BC1", family: "s3tc" },
	{ file: "shannon-etc1.pkm", label: "PKM, ETC1", family: "etc1" },
	{ file: "shannon-etc2.pkm", label: "PKM, ETC2", family: "etc2" },
	{ file: "shannon-etc2.ktx", label: "KTX, ETC2", family: "etc2" },
	// a single channel, for data such as a mask or a height map: GPUs read it as red
	{ file: "shannon-r11.pkm", label: "PKM, R11 EAC (red only)", family: "etc2" },
	{ file: "shannon-astc.ktx", label: "KTX, ASTC 4x4", family: "astc" },
	{ file: "shannon-bc7.ktx", label: "KTX, BC7", family: "bptc" },
	{ file: "shannon-pvrtc-4bpp-rgba.pvr", label: "PVR, PVRTC", family: "pvrtc" },
	{ file: "shannon-pvrtc.ktx", label: "KTX, PVRTC", family: "pvrtc" },
] as const;

const createText = (
	x: number,
	y: number,
	text: string,
	size: number,
	fillStyle: string,
) => {
	return new Text(x, y, {
		font: "Arial",
		size,
		fillStyle,
		textAlign: "center",
		text,
	});
};

const createGame = async () => {
	const app = new Application(WIDTH, HEIGHT, {
		parent: "screen",
		scaleMethod: "fit",
		renderer: video.AUTO,
		antiAlias: true,
	});
	await app.init();

	// null for each family that is not available: it depends on the GPU, and on
	// the renderer (WebGPU has no PVRTC, and Canvas has none of them)
	const formats = app.renderer.getSupportedCompressedTextureFormats();
	const supported = textures.filter(({ family }) => {
		return Boolean(formats[family]);
	});

	// only those: the loader refuses a format the GPU cannot read
	await loader.preload(
		supported.map(({ file, label }) => {
			return { name: label, type: "image", src: PATH + file };
		}),
	);

	class TextureScene extends Stage {
		override onResetEvent(app: Application) {
			app.world.backgroundColor.parseCSS("#0f172a");
			app.world.addChild(
				createText(
					WIDTH / 2,
					22,
					`${supported.length} of ${textures.length} formats available with ${app.renderer.type}`,
					26,
					"#ffffff",
				),
			);

			const spacing = WIDTH / COLUMNS;
			textures.forEach((texture, i) => {
				const x = spacing * ((i % COLUMNS) + 0.5);
				const y = 170 + Math.floor(i / COLUMNS) * 260;
				const isSupported = supported.includes(texture);

				if (isSupported) {
					const picture = new Sprite(x, y, { image: texture.label });
					picture.scale(PICTURE / picture.width);
					app.world.addChild(picture);
				} else {
					app.world.addChild(
						createText(x, y - 10, "not available", 16, "#64748b"),
					);
				}
				app.world.addChild(
					createText(
						x,
						y + PICTURE / 2 + 10,
						texture.label,
						18,
						isSupported ? "#4ade80" : "#f87171",
					),
				);
			});
		}
	}

	state.set(state.PLAY, new TextureScene());
	state.change(state.PLAY);
};

export const ExampleCompressedTextures = createExampleComponent(createGame);
