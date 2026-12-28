import { fetchData } from "../../utils/fetchdata.ts";
import { createCanvas } from "../../video/canvas_factory.js";
import { imgList, jsonList } from "../cache.js";

// Aseprite file format spec: https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md
const ASE_MAGIC_FILE = 0xa5e0;
const ASE_MAGIC_FRAME = 0xf1fa;

// chunk types we handle (others are skipped)
const CHUNK_OLD_PALETTE_04 = 0x0004;
const CHUNK_OLD_PALETTE_11 = 0x0011;
const CHUNK_LAYER = 0x2004;
const CHUNK_CEL = 0x2005;
const CHUNK_PALETTE = 0x2019;
const CHUNK_TAGS = 0x2018;
// Aseprite's own tilemap feature — authored inside Aseprite as a tilemap layer.
// The tileset chunk carries the per-tile bitmap, and tilemap cels (type 3)
// carry tile indices instead of pixels. We deliberately reject these files
// rather than produce a silent empty composite.
const CHUNK_TILESET = 0x2023;

// cel types
const CEL_RAW_IMAGE = 0;
const CEL_LINKED = 1;
const CEL_COMPRESSED_IMAGE = 2;
const CEL_COMPRESSED_TILEMAP = 3;

const ERR_TILEMAP_MODE =
	"aseprite: this file uses Aseprite's tilemap mode (tileset chunk or " +
	"tilemap-cel), which is not supported. Export the sprite to a regular PNG " +
	"(File → Export Sprite Sheet) or flatten the tilemap layer to pixel layers.";

// color depths
const DEPTH_RGBA = 32;
const DEPTH_GRAYSCALE = 16;
const DEPTH_INDEXED = 8;

// header flags
const HEADER_LAYER_OPACITY = 1; // the opacity of the layers is valid
const HEADER_GROUP_BLENDING = 2; // so are the opacity and blend mode of the groups

// layer flags
const LAYER_FLAG_VISIBLE = 1;
const LAYER_FLAG_BACKGROUND = 8;
const LAYER_FLAG_REFERENCE = 64;

const LAYER_TYPE_GROUP = 1;

// Blend modes, by their number in the file: the ones a canvas has, then the
// ones it does not, as what each does to a channel (0-255) of the backdrop
// `b` and of the layer `s`.
const CANVAS_BLEND_MODES = [
	"source-over",
	"multiply",
	"screen",
	"overlay",
	"darken",
	"lighten",
	"color-dodge",
	"color-burn",
	"hard-light",
	"soft-light",
	"difference",
	"exclusion",
	"hue",
	"saturation",
	"color",
	"luminosity",
];
const PIXEL_BLEND_MODES = {
	// addition
	16: (b, s) => {
		return Math.min(b + s, 255);
	},
	// subtract
	17: (b, s) => {
		return Math.max(b - s, 0);
	},
	// divide
	18: (b, s) => {
		return b === 0 ? 0 : b >= s ? 255 : (b * 255) / s;
	},
};

const TAG_DIRECTIONS = ["forward", "reverse", "pingpong", "pingpong_reverse"];

/**
 * lightweight little-endian binary reader over an ArrayBuffer.
 */
class Reader {
	constructor(buffer, offset = 0) {
		this.view = new DataView(buffer);
		this.bytes = new Uint8Array(buffer);
		this.offset = offset;
	}
	u8() {
		return this.view.getUint8(this.offset++);
	}
	u16() {
		const v = this.view.getUint16(this.offset, true);
		this.offset += 2;
		return v;
	}
	i16() {
		const v = this.view.getInt16(this.offset, true);
		this.offset += 2;
		return v;
	}
	u32() {
		const v = this.view.getUint32(this.offset, true);
		this.offset += 4;
		return v;
	}
	i32() {
		const v = this.view.getInt32(this.offset, true);
		this.offset += 4;
		return v;
	}
	str() {
		const len = this.u16();
		const slice = this.bytes.subarray(this.offset, this.offset + len);
		this.offset += len;
		return new TextDecoder("utf-8").decode(slice);
	}
	skip(n) {
		this.offset += n;
	}
	slice(n) {
		const out = this.bytes.subarray(this.offset, this.offset + n);
		this.offset += n;
		return out;
	}
}

/**
 * Decompress a zlib-compressed Uint8Array via the DecompressionStream API
 * (zlib format = "deflate" stream type per the WHATWG Compression Streams spec).
 * @ignore
 * @internal
 */
async function inflate(bytes) {
	const stream = new Response(bytes).body.pipeThrough(
		new DecompressionStream("deflate"),
	);
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Decode a cel's pixel buffer (per the file's color depth) into a flat
 * RGBA Uint8ClampedArray sized for ImageData.
 * @ignore
 * @internal
 */
function decodeCelPixels(raw, w, h, depth, palette, transparentIndex) {
	const out = new Uint8ClampedArray(w * h * 4);
	switch (depth) {
		case DEPTH_RGBA:
			// already RGBA; copy through
			out.set(raw);
			break;
		case DEPTH_GRAYSCALE:
			for (let i = 0, j = 0; i < w * h; i++, j += 4) {
				const v = raw[i * 2];
				const a = raw[i * 2 + 1];
				out[j] = v;
				out[j + 1] = v;
				out[j + 2] = v;
				out[j + 3] = a;
			}
			break;
		case DEPTH_INDEXED:
			for (let i = 0, j = 0; i < w * h; i++, j += 4) {
				const idx = raw[i];
				if (idx === transparentIndex) {
					out[j] = 0;
					out[j + 1] = 0;
					out[j + 2] = 0;
					out[j + 3] = 0;
				} else {
					const p = palette[idx];
					if (p) {
						out[j] = p[0];
						out[j + 1] = p[1];
						out[j + 2] = p[2];
						out[j + 3] = p[3];
					}
				}
			}
			break;
		default:
			throw new Error("aseprite: unsupported color depth " + depth);
	}
	return out;
}

/**
 * Parse an Aseprite binary file into an intermediate structure:
 * { width, height, depth, transparentIndex, blendGroups, layers, tags,
 *   frames: [{ duration, palette, cels }] }.
 * Cel image data is already decompressed at this stage but still per-cel —
 * compositing happens in a second pass so linked cels can resolve.
 * @ignore
 * @internal
 */
async function parseAsepriteFile(buffer) {
	const r = new Reader(buffer);

	// --- file header (128 bytes total — see Aseprite format spec) ---
	r.u32(); // file size (we trust the buffer length)
	const magic = r.u16();
	if (magic !== ASE_MAGIC_FILE) {
		throw new Error(
			"aseprite: invalid file magic 0x" +
				magic.toString(16) +
				" (expected 0xA5E0)",
		);
	}
	const frameCount = r.u16();
	const width = r.u16();
	const height = r.u16();
	const depth = r.u16();
	const headerFlags = r.u32();
	r.u16(); // deprecated speed
	r.u32();
	r.u32();
	const transparentIndex = r.u8();
	r.skip(3);
	r.u16(); // number of colors (unused)
	// the remaining 92 bytes of the header (pixel ratio, grid x/y/w/h, 84 reserved)
	// aren't used here; seek to the absolute end of the 128-byte header so the
	// first frame starts at the correct offset
	r.offset = 128;

	const palette = []; // index → [r,g,b,a]
	// the old palette chunks are ignored in a file that has new ones
	let hasNewPalette = false;
	const layers = []; // [{ flags, name, parent, group, visible, opacity, blendMode }]
	const tags = []; // [{ name, from, to, direction }]
	const frames = []; // [{ duration, palette, cels: Map(layer index → { x, y, opacity, zIndex, w, h, raw|linkFrame }) }]
	// the last layer seen at each "child level". Layer chunks arrive in tree
	// order, children after their group: the parent of a layer is the last one
	// seen at the level above.
	const lastAtLevel = [];

	for (let f = 0; f < frameCount; f++) {
		const frameStart = r.offset;
		const frameSize = r.u32();
		const fmagic = r.u16();
		if (fmagic !== ASE_MAGIC_FRAME) {
			throw new Error(
				"aseprite: invalid frame magic at frame " +
					f +
					" (got 0x" +
					fmagic.toString(16) +
					")",
			);
		}
		let chunkCount = r.u16();
		const duration = r.u16();
		r.skip(2);
		const newChunks = r.u32();
		// per spec: the 32-bit chunk count is only authoritative when the
		// 16-bit field is saturated (0xFFFF). Older Aseprite versions wrote
		// zero into the new field, so a non-zero new field doesn't imply the
		// old one is invalid.
		if (chunkCount === 0xffff) {
			chunkCount = newChunks;
		}

		const cels = new Map();

		for (let c = 0; c < chunkCount; c++) {
			const chunkStart = r.offset;
			const chunkSize = r.u32();
			const chunkType = r.u16();
			const chunkEnd = chunkStart + chunkSize;

			switch (chunkType) {
				case CHUNK_LAYER: {
					const flags = r.u16();
					const group = r.u16() === LAYER_TYPE_GROUP;
					const childLevel = r.u16();
					r.u16(); // default width (unused)
					r.u16(); // default height (unused)
					const blendMode = r.u16();
					const opacity = r.u8();
					r.skip(3);
					const name = r.str();
					const parent = lastAtLevel[childLevel - 1];
					const layer = {
						index: layers.length,
						flags,
						name,
						parent,
						group,
						// hidden along with any group it is in
						visible:
							(flags & LAYER_FLAG_VISIBLE) !== 0 && parent?.visible !== false,
						// (that of a group is only used in a file that blends its groups)
						opacity:
							group || headerFlags & HEADER_LAYER_OPACITY ? opacity : 255,
						blendMode,
					};
					lastAtLevel[childLevel] = layer;
					layers.push(layer);
					break;
				}
				case CHUNK_CEL: {
					const layer = r.u16();
					const x = r.i16();
					const y = r.i16();
					const opacity = r.u8();
					const celType = r.u16();
					const zIndex = r.i16();
					r.skip(5);
					if (celType === CEL_RAW_IMAGE) {
						const cw = r.u16();
						const ch = r.u16();
						const pixelBytes = cw * ch * (depth / 8);
						const raw = r.slice(pixelBytes);
						cels.set(layer, { x, y, opacity, zIndex, w: cw, h: ch, raw });
					} else if (celType === CEL_LINKED) {
						const linkFrame = r.u16();
						cels.set(layer, { x, y, opacity, zIndex, linkFrame });
					} else if (celType === CEL_COMPRESSED_IMAGE) {
						const cw = r.u16();
						const ch = r.u16();
						const compressed = r.slice(chunkEnd - r.offset);
						// decompress; pixel decode happens after we know depth+palette
						// for the final composite pass
						const inflated = await inflate(compressed);
						cels.set(layer, {
							x,
							y,
							opacity,
							zIndex,
							w: cw,
							h: ch,
							raw: inflated,
						});
					} else if (celType === CEL_COMPRESSED_TILEMAP) {
						throw new Error(ERR_TILEMAP_MODE);
					}
					// unknown cel types are skipped via chunkEnd
					break;
				}
				case CHUNK_PALETTE: {
					hasNewPalette = true;
					const size = r.u32();
					const first = r.u32();
					const last = r.u32();
					r.skip(8);
					for (let i = first; i <= last; i++) {
						const flags = r.u16();
						const cr = r.u8();
						const cg = r.u8();
						const cb = r.u8();
						const ca = r.u8();
						if (flags & 1) {
							r.str();
						} // skip color name
						palette[i] = [cr, cg, cb, ca];
					}
					// keep size for sanity; chunkEnd will realign
					void size;
					break;
				}
				case CHUNK_OLD_PALETTE_04:
				case CHUNK_OLD_PALETTE_11: {
					// only use the old palette chunk if no new palette has been read.
					// 0x0004 stores RGB as full bytes (0-255); 0x0011 uses 6-bit values
					// (0-63) — scale them up so both decode to the same color space.
					const isLegacy6Bit = chunkType === CHUNK_OLD_PALETTE_11;
					if (!hasNewPalette) {
						const packets = r.u16();
						let idx = 0;
						for (let p = 0; p < packets; p++) {
							idx += r.u8(); // skip entries
							let entries = r.u8();
							if (entries === 0) {
								entries = 256;
							}
							for (let e = 0; e < entries; e++) {
								let cr = r.u8();
								let cg = r.u8();
								let cb = r.u8();
								if (isLegacy6Bit) {
									// expand 6-bit (0-63) to 8-bit (0-255)
									cr = (cr << 2) | (cr >> 4);
									cg = (cg << 2) | (cg >> 4);
									cb = (cb << 2) | (cb >> 4);
								}
								palette[idx++] = [cr, cg, cb, 255];
							}
						}
					}
					break;
				}
				case CHUNK_TAGS: {
					const count = r.u16();
					r.skip(8);
					for (let t = 0; t < count; t++) {
						const from = r.u16();
						const to = r.u16();
						const dir = r.u8();
						// per spec: WORD repeat count (0 = play forever), then
						// 6 bytes reserved. Older files predate the repeat field
						// and write zero here, which naturally maps to "infinite".
						const repeat = r.u16();
						r.skip(6);
						r.skip(3); // RGB (deprecated)
						r.skip(1);
						const name = r.str();
						tags.push({
							name,
							from,
							to,
							direction: TAG_DIRECTIONS[dir] || "forward",
							repeat,
						});
					}
					break;
				}
				case CHUNK_TILESET:
					throw new Error(ERR_TILEMAP_MODE);
				default:
					// unknown / unhandled chunk — skip via chunkEnd
					break;
			}

			// jump to end of chunk regardless of how much we consumed
			r.offset = chunkEnd;
		}

		// a frame keeps the colors of the ones before it until it changes them
		frames.push({ duration, cels, palette: palette.slice() });
		// jump to end of frame to handle trailing data / padding
		r.offset = frameStart + frameSize;
	}

	return {
		width,
		height,
		depth,
		transparentIndex,
		blendGroups: (headerFlags & HEADER_GROUP_BLENDING) !== 0,
		layers,
		tags,
		frames,
	};
}

/**
 * a 2D context to draw in, on a canvas of its own. Some blend modes read the
 * pixels back.
 * @ignore
 * @internal
 */
function createContext(width, height) {
	return createCanvas(width, height, true).getContext("2d", {
		willReadFrequently: true,
	});
}

/**
 * Draw an image over what a context holds, with an opacity (0-1) and one of
 * the blend modes of Aseprite. Both are given as the 2D context of a canvas.
 * @ignore
 * @internal
 */
function blend(ctx, image, x, y, opacity, blendMode) {
	const mix = PIXEL_BLEND_MODES[blendMode];
	if (mix === undefined) {
		ctx.globalAlpha = opacity;
		// (a mode this does not know is drawn as a normal one)
		ctx.globalCompositeOperation =
			CANVAS_BLEND_MODES[blendMode] ?? "source-over";
		ctx.drawImage(image.canvas, x, y);
		return;
	}
	// not a mode of the canvas: what a canvas does with the others, by hand,
	// where the two overlap
	const left = Math.max(x, 0);
	const top = Math.max(y, 0);
	const width = Math.min(x + image.canvas.width, ctx.canvas.width) - left;
	const height = Math.min(y + image.canvas.height, ctx.canvas.height) - top;
	if (width <= 0 || height <= 0) {
		return;
	}
	const src = image.getImageData(left - x, top - y, width, height).data;
	const result = ctx.getImageData(left, top, width, height);
	const dst = result.data;
	for (let i = 0; i < dst.length; i += 4) {
		const srcAlpha = (src[i + 3] / 255) * opacity;
		if (srcAlpha === 0) {
			continue;
		}
		const dstAlpha = dst[i + 3] / 255;
		const alpha = srcAlpha + dstAlpha * (1 - srcAlpha);
		for (let c = i; c < i + 3; c++) {
			// only as much of the blend as there is a backdrop to blend with
			const color = src[c] + (mix(dst[c], src[c]) - src[c]) * dstAlpha;
			dst[c] = (color * srcAlpha + dst[c] * dstAlpha * (1 - srcAlpha)) / alpha;
		}
		dst[i + 3] = alpha * 255;
	}
	ctx.putImageData(result, left, top);
}

/**
 * Draw the pixels of a cel, from the frame it is linked to if it is.
 * @ignore
 * @internal
 */
function drawCel(ctx, parsed, frame, cel, layer) {
	let source = cel;
	if (cel.linkFrame !== undefined) {
		source = parsed.frames[cel.linkFrame]?.cels.get(layer.index);
		if (!source?.raw) {
			return;
		}
	}
	const { raw, w, h } = source;
	const rgba = decodeCelPixels(
		raw,
		w,
		h,
		parsed.depth,
		frame.palette,
		// a background layer has no transparent color
		layer.flags & LAYER_FLAG_BACKGROUND ? -1 : parsed.transparentIndex,
	);
	// putImageData replaces the pixels, transparent ones included: on a
	// canvas of its own first, to be drawn over the layers below
	const pixels = createContext(w, h);
	pixels.putImageData(new ImageData(rgba, w, h), 0, 0);
	blend(
		ctx,
		pixels,
		cel.x,
		cel.y,
		(cel.opacity * layer.opacity) / (255 * 255),
		layer.blendMode,
	);
}

/**
 * Draw the layers of a group, or of the sprite without one, from back to front.
 * @ignore
 * @internal
 */
function drawLayers(ctx, parsed, frame, group) {
	const { layers, blendGroups } = parsed;
	// A group is one image, drawn apart then blended as a layer is. In a file
	// that does not blend its groups they only sort the layers: all are drawn
	// as one list.
	const members = blendGroups
		? layers.filter((layer) => {
				return layer.parent === group;
			})
		: layers;
	const ordered = members
		.map((layer, index) => {
			const cel = frame.cels.get(layer.index);
			const zIndex = cel?.zIndex ?? 0;
			return { layer, cel, zIndex, order: index + zIndex };
		})
		.sort((a, b) => {
			return a.order - b.order || a.zIndex - b.zIndex;
		});
	for (const { layer, cel } of ordered) {
		if (!layer.visible || layer.flags & LAYER_FLAG_REFERENCE) {
			continue;
		}
		if (cel !== undefined) {
			drawCel(ctx, parsed, frame, cel, layer);
		} else if (layer.group && blendGroups) {
			const image = createContext(parsed.width, parsed.height);
			drawLayers(image, parsed, frame, layer);
			blend(ctx, image, 0, 0, layer.opacity / 255, layer.blendMode);
		}
	}
}

/**
 * Composite all frames into a single horizontal sprite-strip canvas.
 * Returns the composited canvas (HTMLCanvasElement or OffscreenCanvas).
 * @ignore
 * @internal
 */
function composite(parsed) {
	const { width, height, frames } = parsed;
	const strip = createContext(width * frames.length, height);
	// one frame at a time: a cel can be larger than the sprite, and what is
	// out of it is not to be drawn on the frames beside
	const image = createContext(width, height);
	frames.forEach((frame, f) => {
		image.clearRect(0, 0, width, height);
		drawLayers(image, parsed, frame);
		strip.drawImage(image.canvas, f * width, 0);
	});
	return strip.canvas;
}

/**
 * Build the JSON sidecar in the shape expected by parseAseprite()
 * in src/video/texture/parser/aseprite.js — meta.app includes
 * "aseprite" so identifyFormat() picks the right route.
 * @ignore
 * @internal
 */
function buildAtlasJSON(parsed, imageName) {
	const { width, height, frames, tags } = parsed;
	const out = {};
	for (let i = 0; i < frames.length; i++) {
		out[String(i)] = {
			frame: { x: i * width, y: 0, w: width, h: height },
			rotated: false,
			trimmed: false,
			spriteSourceSize: { x: 0, y: 0, w: width, h: height },
			sourceSize: { w: width, h: height },
			duration: frames[i].duration,
		};
	}
	return {
		frames: out,
		meta: {
			app: "http://www.aseprite.org/",
			version: "binary",
			image: imageName,
			format: "RGBA8888",
			size: { w: width * frames.length, h: height },
			scale: "1",
			frameTags: tags,
		},
	};
}

/**
 * Convert a canvas to an ImageBitmap when possible (matches the regular image
 * parser's cache shape so the renderer's texture cache treats it identically).
 * @ignore
 * @internal
 */
async function canvasToBitmap(canvas) {
	if (
		typeof canvas.transferToImageBitmap === "function" &&
		typeof createImageBitmap === "function"
	) {
		return canvas.transferToImageBitmap();
	}
	if (typeof createImageBitmap === "function") {
		return await createImageBitmap(canvas);
	}
	return canvas;
}

/**
 * Parse a raw .aseprite ArrayBuffer into a composited bitmap and an atlas-style
 * JSON sidecar. Exported for advanced use cases (e.g. runtime-generated sprites)
 * — the preload path below is the usual entry point.
 */
export async function parseAseprite(buffer, imageName = "default") {
	const parsed = await parseAsepriteFile(buffer);
	const canvas = composite(parsed);
	const bitmap = await canvasToBitmap(canvas);
	const json = buildAtlasJSON(parsed, imageName);
	return { bitmap, json };
}

/**
 * preload an .aseprite binary file: fetches the file, parses + composites it,
 * then stores the resulting bitmap in `imgList` and the JSON sidecar in
 * `jsonList` under the same asset name — so TextureAtlas, TMXTileset, etc.
 * can resolve it via the usual getImage() / getJSON() lookups.
 * @param {loader.Asset} data - asset descriptor
 * @param {Function} [onload]
 * @param {Function} [onerror]
 * @param {Object} [settings]
 * @returns {number}
 * @ignore
 * @internal
 */
export function preloadAseprite(data, onload, onerror, settings) {
	fetchData(data.src, "arrayBuffer", settings)
		.then(async (buffer) => {
			const { bitmap, json } = await parseAseprite(buffer, data.name);
			imgList[data.name] = bitmap;
			jsonList[data.name] = json;
			if (typeof onload === "function") {
				onload();
			}
		})
		.catch((error) => {
			// surface the real error — the loader's generic onerror only knows
			// "this asset failed", which makes binary-format issues impossible
			// to debug from the outside
			console.error(`Failed to parse aseprite asset "${data.name}":`, error);
			if (typeof onerror === "function") {
				onerror(error);
			}
		});

	return 1;
}
