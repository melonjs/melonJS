/**
 * KTX2 textures in Basis Universal, transcoded for the renderer that draws
 * them, and drawn.
 *
 * The `.ktx2` fixtures were encoded with Binomial's encoder (Basis Universal
 * 1.50.0.2, the release the plugin's transcoder comes from): a 16 × 16 image
 * with a red, a green, a blue and a white quarter, in ETC1S and in UASTC
 * (zstd supercompressed), both with mip levels; the same with its right half
 * transparent; a 6 × 6 one, not a whole number of 4 × 4 blocks; and the rock's
 * 20 × 1 palette, in UASTC. `rock-ktx2.glb` is `rock.glb` with that palette added as a
 * KTX2 image (`KHR_texture_basisu`), its PNG kept as the copy;
 * `rock-ktx2-only.glb` has no copy, and requires the extension.
 */
import { type Application, plugin, type Renderer, video } from "melonjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { basisDecoder } from "../src/basis.ts";
import { GLTFCompressionPlugin } from "../src/index.ts";
import {
	createApp,
	fixtureBytes,
	type GLTFData,
	loadGLTF,
	loadImage,
} from "./helpers.ts";

/** the four quarters, top-left to bottom-right, as [x, y, rgb] in the 16 × 16 image */
const QUARTERS: [number, number, number[]][] = [
	[4, 4, [255, 0, 0]],
	[12, 4, [0, 255, 0]],
	[4, 12, [0, 0, 255]],
	[12, 12, [255, 255, 255]],
];

/** a compressed image, as the decoder returns it */
interface Compressed {
	compressed: true;
	format: number;
	width: number;
	height: number;
	mipmaps: { data: Uint8Array; width: number; height: number }[];
}

/** the GPU formats a KTX2 texture can become, and the bytes of a 4 × 4 block of each */
const ASTC = 0x93b0;
const BC7 = 0x8e8c;
const BC1 = 0x83f0;
const ETC1 = 0x8d64;
const BLOCK_BYTES: Record<number, number> = {
	[ASTC]: 16,
	[BC7]: 16,
	[BC1]: 8,
	[ETC1]: 8,
};

/**
 * expect each mip level to hold its blocks, the last row and column of blocks
 * included
 * @param image - the compressed image
 */
const expectWholeBlocks = (image: Compressed) => {
	for (const level of image.mipmaps) {
		expect(level.data.byteLength).toBe(
			Math.ceil(level.width / 4) *
				Math.ceil(level.height / 4) *
				BLOCK_BYTES[image.format],
		);
	}
};

/**
 * the quarter whose colour is the nearest to a pixel's
 * @param pixel - the pixel
 * @returns its index in `QUARTERS`
 */
const nearestQuarter = (pixel: ArrayLike<number>) => {
	let nearest = -1;
	let best = Infinity;
	QUARTERS.forEach(([, , rgb], i) => {
		const distance = rgb.reduce((sum, value, c) => {
			return sum + (value - pixel[c]) ** 2;
		}, 0);
		if (distance < best) {
			best = distance;
			nearest = i;
		}
	});
	return nearest;
};

const expectColor = (
	pixel: ArrayLike<number>,
	rgb: number[],
	tolerance: number,
) => {
	for (let c = 0; c < 3; c++) {
		expect(Math.abs(pixel[c] - rgb[c])).toBeLessThanOrEqual(tolerance);
	}
};

beforeAll(() => {
	plugin.register(GLTFCompressionPlugin);
});

describe("on the WebGL renderer", () => {
	let app: Application;
	let gl: WebGL2RenderingContext;

	beforeAll(async () => {
		app = await createApp(video.WEBGL, 32);
		gl = (app.renderer as Renderer & { gl: WebGL2RenderingContext }).gl;
	});

	afterAll(() => {
		app.destroy();
	});

	/**
	 * draw an image at the top-left corner of a black frame, and read a pixel back
	 * @param image - the image
	 */
	const draw = (image: unknown) => {
		const renderer = app.renderer;
		renderer.backgroundColor.parseCSS("#000000");
		renderer.clear();
		renderer.drawImage(image as HTMLImageElement, 0, 0, 16, 16, 0, 0, 16, 16);
		renderer.flush();
		return (x: number, y: number) => {
			const pixel = new Uint8Array(4);
			gl.readPixels(x, 31 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			return pixel;
		};
	};

	for (const file of ["quadrants-etc1s.ktx2", "quadrants-uastc.ktx2"]) {
		it(`${file} becomes a GPU format the renderer reads, every mip level, and draws`, async () => {
			const image = (await loadImage(file)) as Compressed;
			expect(image.compressed).toBe(true);
			expect(app.renderer.hasSupportedCompressedFormats(image.format)).toBe(
				true,
			);
			expect(
				image.mipmaps.map((level) => {
					return level.width;
				}),
			).toEqual([16, 8, 4, 2, 1]);
			expectWholeBlocks(image);
			const read = draw(image);
			for (const [x, y, rgb] of QUARTERS) {
				expectColor(read(x, y), rgb, 24);
			}
		});
	}

	it("a texture with alpha becomes plain pixels, and its transparent part is drawn transparent", async () => {
		// compressed blocks cannot be premultiplied, as the renderer blends
		const image = await loadImage("quadrants-alpha-etc1s.ktx2");
		expect((image as Compressed).compressed).toBeUndefined();
		const read = draw(image);
		expectColor(read(4, 4), [255, 0, 0], 24);
		expectColor(read(4, 12), [0, 0, 255], 24);
		// the transparent half shows the black frame
		expectColor(read(12, 4), [0, 0, 0], 24);
		expectColor(read(12, 12), [0, 0, 0], 24);
	});

	it("a texture that is not a whole number of 4 × 4 blocks becomes plain pixels", async () => {
		const image = (await loadImage(
			"quadrants-6x6-etc1s.ktx2",
		)) as HTMLCanvasElement;
		expect((image as unknown as Compressed).compressed).toBeUndefined();
		expect(image.width).toBe(6);
		expect(image.height).toBe(6);
		// each corner in its quarter's colour: rows read 6 pixels apart, not a
		// whole block's 8
		const context = image.getContext("2d") as CanvasRenderingContext2D;
		const corners = [
			[0, 0],
			[5, 0],
			[0, 5],
			[5, 5],
		].map(([x, y]) => {
			return nearestQuarter(context.getImageData(x, y, 1, 1).data);
		});
		expect(corners).toEqual([0, 1, 2, 3]);
	});
});

describe("on the Canvas renderer", () => {
	let app: Application;

	beforeAll(async () => {
		app = await createApp(video.CANVAS, 32);
	});

	afterAll(() => {
		app.destroy();
	});

	it("a KTX2 texture becomes plain pixels", async () => {
		const image = (await loadImage(
			"quadrants-etc1s.ktx2",
		)) as HTMLCanvasElement;
		const context = image.getContext("2d") as CanvasRenderingContext2D;
		for (const [x, y, rgb] of QUARTERS) {
			expectColor(context.getImageData(x, y, 1, 1).data, rgb, 24);
		}
	});

	it("a glTF model shows its KTX2 texture, not its PNG copy, without a word", async () => {
		const warn = vi.spyOn(console, "warn");
		let models: GLTFData[];
		try {
			models = [await loadGLTF("rock-ktx2.glb"), await loadGLTF("rock.glb")];
			expect(warn).not.toHaveBeenCalled();
		} finally {
			warn.mockRestore();
		}
		const ktx2 = models[0].nodes[0].image as HTMLCanvasElement;
		const png = models[1].nodes[0].image as ImageBitmap;
		// the PNG would be an ImageBitmap: a 20 × 1 palette becomes a canvas
		expect(ktx2).toBeInstanceOf(HTMLCanvasElement);
		expect([ktx2.width, ktx2.height]).toEqual([png.width, png.height]);
		const reference = document.createElement("canvas");
		reference.width = png.width;
		reference.height = png.height;
		const g = reference.getContext("2d") as CanvasRenderingContext2D;
		g.drawImage(png, 0, 0);
		const expected = g.getImageData(0, 0, png.width, png.height).data;
		const decoded = (
			ktx2.getContext("2d") as CanvasRenderingContext2D
		).getImageData(0, 0, png.width, png.height).data;
		let worst = 0;
		for (let i = 0; i < expected.length; i++) {
			worst = Math.max(worst, Math.abs(expected[i] - decoded[i]));
		}
		// UASTC: ETC1S, which shares colours across a 4 × 4 block, was 101 off
		expect(worst).toBeLessThanOrEqual(8);
	});

	it("a glTF model whose textures are KTX2 only loads", async () => {
		const model = await loadGLTF("rock-ktx2-only.glb");
		const image = model.nodes[0].image as HTMLCanvasElement;
		expect(image.width).toBe(20);
	});

	it("a KTX2 file the transcoder cannot read fails the load, saying so", async () => {
		// a KTX2 identifier saying Basis Universal (vkFormat 0), and nothing else
		const bytes = new Uint8Array(104);
		bytes.set([
			0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
		]);
		const url = URL.createObjectURL(new Blob([bytes]));
		try {
			// the loader goes by the extension: the fragment gives it one
			await expect(loadImage(`${url}#.ktx2`)).rejects.toThrow(/^Basis: /);
		} finally {
			URL.revokeObjectURL(url);
		}
	});
});

describe("the GPU format a KTX2 texture becomes", () => {
	/**
	 * a renderer that reads the given families of compressed formats
	 * @param families - the families it reads (`astc`, `bptc`, `s3tc`, `etc1`)
	 */
	const rendererReading = (families: string[]): Renderer => {
		const stub: Pick<
			Renderer,
			"getSupportedCompressedTextureFormats" | "createCanvas"
		> = {
			getSupportedCompressedTextureFormats() {
				const supported: Record<string, object | null> = {
					astc: null,
					bptc: null,
					s3tc: null,
					etc1: null,
				};
				for (const family of families) {
					supported[family] = {};
				}
				return supported;
			},
			createCanvas(width: number, height: number) {
				return Object.assign(document.createElement("canvas"), {
					width,
					height,
				});
			},
		};
		// the decoder calls nothing else of the renderer
		return stub as Renderer;
	};

	/**
	 * transcode a fixture for a renderer
	 * @param file - the fixture
	 * @param renderer - the renderer
	 * @returns the GPU format, or "canvas" for plain pixels
	 */
	const formatFor = async (file: string, renderer: Renderer | undefined) => {
		// the engine hands no renderer to a texture loaded before app.init()
		const decode = basisDecoder.decodeImage as (
			bytes: Uint8Array,
			renderer: Renderer | undefined,
		) => Promise<Compressed | HTMLCanvasElement>;
		const image = await decode(await fixtureBytes(file), renderer);
		if (image instanceof HTMLCanvasElement) {
			return "canvas";
		}
		expectWholeBlocks(image);
		return image.format;
	};

	// UASTC goes to ASTC, BC7, ETC1 then BC1; ETC1S to ETC1, BC7, BC1 then ASTC
	const CASES: [string[], number | "canvas", number | "canvas"][] = [
		[["astc", "bptc", "s3tc", "etc1"], ASTC, ETC1],
		[["bptc", "s3tc", "etc1"], BC7, ETC1],
		[["astc", "bptc", "s3tc"], ASTC, BC7],
		[["s3tc", "etc1"], ETC1, ETC1],
		[["astc", "s3tc"], ASTC, BC1],
		[["s3tc"], BC1, BC1],
		[["astc"], ASTC, ASTC],
		[[], "canvas", "canvas"],
	];
	for (const [families, uastc, etc1s] of CASES) {
		it(`on a renderer reading ${families.join(", ") || "none"}`, async () => {
			const renderer = rendererReading(families);
			expect(await formatFor("quadrants-uastc.ktx2", renderer)).toBe(uastc);
			expect(await formatFor("quadrants-etc1s.ktx2", renderer)).toBe(etc1s);
		});
	}

	it("with no renderer, plain pixels", async () => {
		expect(await formatFor("quadrants-uastc.ktx2", undefined)).toBe("canvas");
	});
});
