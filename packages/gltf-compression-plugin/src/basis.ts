import type { GLTFUtils, Renderer } from "melonjs";
import { whileUsed } from "./load.ts";

/** a KTX2 file opened by the transcoder */
interface KTX2File {
	isValid(): boolean;
	isHDR(): boolean;
	getWidth(): number;
	getHeight(): number;
	getLevels(): number;
	getLayers(): number;
	getFaces(): number;
	getHasAlpha(): boolean;
	isUASTC(): boolean;
	startTranscoding(): boolean;
	getImageLevelInfo(
		level: number,
		layer: number,
		face: number,
	): { origWidth: number; origHeight: number };
	getImageTranscodedSizeInBytes(
		level: number,
		layer: number,
		face: number,
		format: number,
	): number;
	transcodeImage(
		target: Uint8Array,
		level: number,
		layer: number,
		face: number,
		format: number,
		alphaForOpaque: number,
		channel0: number,
		channel1: number,
	): boolean;
	close(): void;
	delete(): void;
}

/**
 * The parts of the Basis Universal transcoder the decoder uses.
 * @ignore
 */
export interface BasisModule {
	initializeBasis(): void;
	KTX2File: new (bytes: Uint8Array) => KTX2File;
	transcoder_texture_format: Record<string, { value: number }>;
}

/**
 * A format to transcode to: the transcoder's name for it, and the WebGL
 * constant a `CompressedImage` carries for the renderer.
 */
interface Target {
	family: string;
	basis: string;
	format: number;
}

// what each target needs of the renderer (`getSupportedCompressedTextureFormats`)
const ASTC: Target = {
	family: "astc",
	basis: "cTFASTC_4x4_RGBA",
	format: 0x93b0,
};
const BC7: Target = { family: "bptc", basis: "cTFBC7_RGBA", format: 0x8e8c };
const BC1: Target = { family: "s3tc", basis: "cTFBC1_RGB", format: 0x83f0 };
// ETC1 data: the renderer uploads it as ETC2 where it can (ETC2 reads it)
const ETC1: Target = {
	family: "etc1",
	basis: "cTFETC1_RGB",
	format: 0x8d64,
};

/**
 * The GPU formats to try for an opaque texture, best first. ETC1S data
 * transcodes to ETC1 as it is, and well to the others; UASTC is ASTC in all
 * but name, and loses least going to ASTC and BC7.
 * @param uastc - the file holds UASTC, not ETC1S
 * @returns the targets to try, in order
 */
function preferences(uastc: boolean): Target[] {
	return uastc ? [ASTC, BC7, ETC1, BC1] : [ETC1, BC7, BC1, ASTC];
}

/**
 * The best format the renderer reads, or undefined to transcode to plain
 * pixels: on the Canvas renderer, a renderer without compressed textures, a
 * texture whose size is not a whole number of 4 × 4 blocks, and a texture with
 * an alpha channel. melonJS blends premultiplied colours, which it makes as it
 * uploads plain pixels; compressed blocks cannot be premultiplied, and would
 * draw the colour of their transparent texels.
 * @param renderer - the renderer the texture is for
 * @param file - the texture
 * @returns the target, or undefined
 */
function chooseTarget(
	renderer: Renderer | undefined,
	file: KTX2File,
): Target | undefined {
	if (
		renderer === undefined ||
		file.getHasAlpha() ||
		// a side that is not a whole number of blocks
		((file.getWidth() | file.getHeight()) & 3) !== 0
	) {
		return undefined;
	}
	const supported = renderer.getSupportedCompressedTextureFormats() as Record<
		string,
		unknown
	>;
	return preferences(file.isUASTC()).find((target) => {
		return (
			supported[target.family] !== null &&
			supported[target.family] !== undefined
		);
	});
}

/**
 * The Basis Universal transcoder, imported and compiled when a texture first
 * needs it, so bundlers put it in a chunk of its own, and let go when idle.
 */
const withBasis = whileUsed(async () => {
	const { createBasis } = await import("./basis_module.ts");
	return createBasis();
});

/**
 * Transcode one level of the texture.
 * @param basis - the transcoder
 * @param file - the texture
 * @param level - the mip level
 * @param format - the transcoder's name for the format
 * @returns the level's data
 */
function transcode(
	basis: BasisModule,
	file: KTX2File,
	level: number,
	format: string,
): Uint8Array<ArrayBuffer> {
	const value = basis.transcoder_texture_format[format].value;
	const data = new Uint8Array(
		file.getImageTranscodedSizeInBytes(level, 0, 0, value),
	);
	if (!file.transcodeImage(data, level, 0, 0, value, 0, -1, -1)) {
		throw new Error(`Basis: mip level ${level} does not transcode`);
	}
	return data;
}

/**
 * Decodes KTX2 textures in Basis Universal (`KHR_texture_basisu`, and `.ktx2`
 * images loaded on their own).
 * @ignore
 */
export const basisDecoder: GLTFUtils.GLTFImageDecoder = {
	decodeImage(bytes, renderer) {
		return withBasis((basis) => {
			return transcodeFile(basis, bytes, renderer);
		});
	},
};

/**
 * Transcode a KTX2 file for the renderer.
 * @param basis - the transcoder
 * @param bytes - the file
 * @param renderer - the renderer the texture is for
 * @returns a compressed image, or a canvas of plain pixels
 */
function transcodeFile(
	basis: BasisModule,
	bytes: Uint8Array,
	renderer: Renderer | undefined,
) {
	const file = new basis.KTX2File(bytes);
	try {
		if (!file.isValid()) {
			throw new Error("Basis: not a KTX2 file in Basis Universal");
		}
		if (file.isHDR()) {
			throw new Error("Basis: HDR textures are not supported");
		}
		if (file.getLayers() > 1 || file.getFaces() > 1) {
			throw new Error("Basis: texture arrays and cube maps are not supported");
		}
		if (!file.startTranscoding()) {
			throw new Error("Basis: the texture does not transcode");
		}
		const width = file.getWidth();
		const height = file.getHeight();
		const target = chooseTarget(renderer, file);
		if (target !== undefined) {
			const mipmaps = [];
			for (let level = 0; level < file.getLevels(); level++) {
				const info = file.getImageLevelInfo(level, 0, 0);
				mipmaps.push({
					data: transcode(basis, file, level, target.basis),
					width: info.origWidth,
					height: info.origHeight,
				});
			}
			return {
				mipmaps,
				width,
				height,
				format: target.format,
				compressed: true,
				generateMipmap: false,
			};
		}
		// plain pixels, for any renderer
		const pixels = transcode(basis, file, 0, "cTFRGBA32");
		const canvas =
			renderer?.createCanvas(width, height) ??
			Object.assign(document.createElement("canvas"), { width, height });
		const context = canvas.getContext("2d") as CanvasRenderingContext2D;
		context.putImageData(
			new ImageData(new Uint8ClampedArray(pixels.buffer), width, height),
			0,
			0,
		);
		return canvas as HTMLCanvasElement;
	} finally {
		file.close();
		file.delete();
	}
}
