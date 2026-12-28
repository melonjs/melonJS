/**
 * Synthetic .aseprite files, assembled in memory (header + chunks), so the
 * parser and the loader are exercised without binary fixtures.
 *
 * Spec reference: https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md
 */

// --- byte-stream writer used to assemble synthetic .aseprite buffers ---
export class Writer {
	constructor() {
		this.parts = [];
		this.length = 0;
	}
	push(arr) {
		this.parts.push(arr);
		this.length += arr.length;
	}
	u8(v) {
		this.push(new Uint8Array([v & 0xff]));
	}
	u16(v) {
		const b = new Uint8Array(2);
		new DataView(b.buffer).setUint16(0, v, true);
		this.push(b);
	}
	i16(v) {
		const b = new Uint8Array(2);
		new DataView(b.buffer).setInt16(0, v, true);
		this.push(b);
	}
	u32(v) {
		const b = new Uint8Array(4);
		new DataView(b.buffer).setUint32(0, v, true);
		this.push(b);
	}
	bytes(arr) {
		this.push(arr);
	}
	zeros(n) {
		this.push(new Uint8Array(n));
	}
	str(s) {
		const enc = new TextEncoder().encode(s);
		this.u16(enc.length);
		this.bytes(enc);
	}
	toBuffer() {
		const out = new Uint8Array(this.length);
		let off = 0;
		for (const p of this.parts) {
			out.set(p, off);
			off += p.length;
		}
		return out.buffer;
	}
}

// patch a u32 length field after the fact (chunk/frame size is known once
// the contents are written)
export function patchU32(buffer, offset, value) {
	const view = new DataView(buffer);
	view.setUint32(offset, value, true);
}

// build a minimal valid aseprite file header (128 bytes total)
// named fields occupy the first 34 bytes; pad the rest to 128
export function writeHeader(
	w,
	{ frames, width, height, depth = 32, flags = 1 },
) {
	const start = w.length;
	w.u32(0); // file size — patched later
	w.u16(0xa5e0); // magic
	w.u16(frames); // frame count
	w.u16(width);
	w.u16(height);
	w.u16(depth);
	w.u32(flags); // bit 1: the opacity of the layers is valid
	w.u16(100); // speed (deprecated)
	w.u32(0);
	w.u32(0);
	w.u8(0); // transparent palette index
	w.zeros(3);
	w.u16(0); // num colors
	w.zeros(128 - (w.length - start));
}

// write a layer chunk (visible) — produces a 6-byte chunk header + body
export function writeLayerChunk(
	w,
	name,
	opacity = 255,
	{ flags = 1, type = 0, level = 0, blendMode = 0 } = {},
) {
	const sizeOffset = w.length;
	w.u32(0); // chunk size — patched
	w.u16(0x2004); // chunk type: layer
	w.u16(flags); // 1: visible
	w.u16(type); // 0: normal, 1: group
	w.u16(level); // child level
	w.u16(0); // default width
	w.u16(0); // default height
	w.u16(blendMode); // 0: normal
	w.u8(opacity);
	w.zeros(3);
	w.str(name);
	const end = w.length;
	patchU32WriterPart(w, sizeOffset, end - sizeOffset);
}

// write a raw-image cel chunk at (x,y) on `layer`. The `rgbaPixels` name is
// historical — for non-RGBA color depths the caller passes the raw per-pixel
// bytes (2 per pixel for grayscale, 1 per pixel for indexed).
export function writeRawCelChunk(
	w,
	{ layer, x, y, width, height, opacity = 255, zIndex = 0, rgbaPixels },
) {
	const sizeOffset = w.length;
	w.u32(0); // chunk size — patched
	w.u16(0x2005); // chunk type: cel
	w.u16(layer);
	w.i16(x);
	w.i16(y);
	w.u8(opacity);
	w.u16(0); // cel type 0 = raw image
	w.i16(zIndex);
	w.zeros(5);
	w.u16(width);
	w.u16(height);
	w.bytes(rgbaPixels);
	const end = w.length;
	patchU32WriterPart(w, sizeOffset, end - sizeOffset);
}

// write a linked cel referring to a previous frame's same-layer cel
export function writeLinkedCelChunk(
	w,
	{ layer, x, y, opacity = 255, zIndex = 0, linkFrame },
) {
	const sizeOffset = w.length;
	w.u32(0);
	w.u16(0x2005);
	w.u16(layer);
	w.i16(x);
	w.i16(y);
	w.u8(opacity);
	w.u16(1); // cel type 1 = linked
	w.i16(zIndex);
	w.zeros(5);
	w.u16(linkFrame);
	const end = w.length;
	patchU32WriterPart(w, sizeOffset, end - sizeOffset);
}

// write a compressed cel chunk — RGBA pixels are zlib-compressed at test time
export async function writeCompressedCelChunk(
	w,
	{ layer, x, y, width, height, rgbaPixels },
) {
	const compressed = await deflateZlib(rgbaPixels);
	const sizeOffset = w.length;
	w.u32(0);
	w.u16(0x2005);
	w.u16(layer);
	w.i16(x);
	w.i16(y);
	w.u8(255);
	w.u16(2); // cel type 2 = compressed image
	w.zeros(7);
	w.u16(width);
	w.u16(height);
	w.bytes(compressed);
	const end = w.length;
	patchU32WriterPart(w, sizeOffset, end - sizeOffset);
}

// write a palette chunk changing the colors from `first` on
export function writePaletteChunk(w, first, colors) {
	const sizeOffset = w.length;
	w.u32(0);
	w.u16(0x2019); // chunk type: palette
	w.u32(first + colors.length);
	w.u32(first);
	w.u32(first + colors.length - 1);
	w.zeros(8);
	for (const color of colors) {
		w.u16(0); // no name
		w.bytes(new Uint8Array(color));
	}
	patchU32WriterPart(w, sizeOffset, w.length - sizeOffset);
}

// write an old palette chunk (opaque colors) changing the ones from `first` on
export function writeOldPaletteChunk(w, first, colors) {
	const sizeOffset = w.length;
	w.u32(0);
	w.u16(0x0004); // chunk type: old palette
	w.u16(1); // 1 packet
	w.u8(first); // entries to skip
	w.u8(colors.length);
	for (const color of colors) {
		w.bytes(new Uint8Array(color.slice(0, 3)));
	}
	patchU32WriterPart(w, sizeOffset, w.length - sizeOffset);
}

// write a tags chunk
export function writeTagsChunk(w, tags) {
	const sizeOffset = w.length;
	w.u32(0);
	w.u16(0x2018); // chunk type: tags
	w.u16(tags.length);
	w.zeros(8);
	for (const tag of tags) {
		w.u16(tag.from);
		w.u16(tag.to);
		w.u8(tag.direction ?? 0); // 0 = forward
		w.u16(tag.repeat ?? 0); // 0 = play forever
		w.zeros(6); // reserved
		w.zeros(3); // deprecated RGB
		w.zeros(1);
		w.str(tag.name);
	}
	const end = w.length;
	patchU32WriterPart(w, sizeOffset, end - sizeOffset);
}

// write a frame header with the given chunk-emitting body fn
// bodyFn may be async (e.g. when emitting compressed cels via zlib)
export async function writeFrame(w, { duration }, bodyFn) {
	const frameStart = w.length;
	w.u32(0); // frame size — patched
	w.u16(0xf1fa); // frame magic
	w.u16(0xffff); // old chunks count: 0xFFFF means "use the 32-bit field below"
	w.u16(duration);
	w.zeros(2);
	const chunkCountOffset = w.length;
	w.u32(0); // new chunks count — patched

	let chunkCount = 0;
	await bodyFn({
		layer: (name, opacity, settings) => {
			writeLayerChunk(w, name, opacity, settings);
			chunkCount++;
		},
		palette: (first, colors) => {
			writePaletteChunk(w, first, colors);
			chunkCount++;
		},
		rawCel: (opts) => {
			writeRawCelChunk(w, opts);
			chunkCount++;
		},
		linkedCel: (opts) => {
			writeLinkedCelChunk(w, opts);
			chunkCount++;
		},
		compressedCel: async (opts) => {
			await writeCompressedCelChunk(w, opts);
			chunkCount++;
		},
		oldPalette: (first, colors) => {
			writeOldPaletteChunk(w, first, colors);
			chunkCount++;
		},
		tags: (tags) => {
			writeTagsChunk(w, tags);
			chunkCount++;
		},
	});

	const end = w.length;
	patchU32WriterPart(w, frameStart, end - frameStart);
	patchU32WriterPart(w, chunkCountOffset, chunkCount);
}

// the writer holds Uint8Array parts before we concat to a buffer, so an
// in-place patch must walk the parts list and mutate the right one. We could
// alternately concat-then-patch, but patching the parts keeps construction
// order simple.
export function patchU32WriterPart(w, byteOffset, value) {
	let off = 0;
	for (const part of w.parts) {
		if (byteOffset >= off && byteOffset < off + part.length) {
			new DataView(part.buffer, part.byteOffset, part.byteLength).setUint32(
				byteOffset - off,
				value,
				true,
			);
			return;
		}
		off += part.length;
	}
	throw new Error("patchU32: offset out of range");
}

export async function deflateZlib(bytes) {
	const stream = new Response(bytes).body.pipeThrough(
		new CompressionStream("deflate"),
	);
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

// 2×2 RGBA test pattern: TL=red, TR=green, BL=blue, BR=white
export const PATTERN_2X2 = new Uint8Array([
	255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
]);

/**
 * A whole .aseprite file: one 2×2 frame of {@link PATTERN_2X2}, on one layer.
 * @returns {Promise<ArrayBuffer>} the file
 */
export async function minimalAseprite() {
	const w = new Writer();
	writeHeader(w, { frames: 1, width: 2, height: 2 });
	await writeFrame(w, { duration: 100 }, ({ layer, rawCel }) => {
		layer("layer0");
		rawCel({
			layer: 0,
			x: 0,
			y: 0,
			width: 2,
			height: 2,
			rgbaPixels: PATTERN_2X2,
		});
	});
	const buffer = w.toBuffer();
	patchU32(buffer, 0, buffer.byteLength); // file size
	return buffer;
}
