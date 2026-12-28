import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, TileMap, video } from "../src/index.js";
import {
	TMX_FLIP_AD,
	TMX_FLIP_H,
	TMX_FLIP_V,
} from "../src/level/tiled/constants.js";
import Tile, { buildFlipTransform } from "../src/level/tilemap/Tile.js";
import { imgList } from "../src/loader/cache.js";
import { Matrix2d } from "../src/math/matrix2d.ts";
import CanvasRenderer from "../src/video/canvas/canvas_renderer.js";

// flip-mask bit layout (mirrors TMXLayer / TMXTile)
const FLIP_H_BIT = 1 << 0;
const FLIP_V_BIT = 1 << 1;
const FLIP_AD_BIT = 1 << 2;

function paintGradientCanvas(name, w, h, colors) {
	// build a canvas with distinct colored tile cells so we can detect
	// flips / wrong tile selection by reading pixels
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext("2d");
	// 2x2 grid of distinct flat colors for a 2-column tileset
	const cellW = w / 2;
	const cellH = h / 2;
	for (let i = 0; i < colors.length; i++) {
		const col = i % 2;
		const row = Math.floor(i / 2);
		ctx.fillStyle = colors[i];
		ctx.fillRect(col * cellW, row * cellH, cellW, cellH);
	}
	imgList[name] = canvas;
	return canvas;
}

const tilesetData = {
	firstgid: 1,
	name: "rawtest",
	tilewidth: 32,
	tileheight: 32,
	spacing: 0,
	margin: 0,
	tilecount: 4,
	columns: 2,
	image: "rawtest.png",
};

function buildOrthogonalMap(data, cols = 4, rows = 3) {
	return {
		width: cols,
		height: rows,
		tilewidth: 32,
		tileheight: 32,
		orientation: "orthogonal",
		renderorder: "right-down",
		infinite: false,
		version: "1.10",
		tiledversion: "1.12.0",
		tilesets: [tilesetData],
		layers: [
			{
				type: "tilelayer",
				name: "Background",
				width: cols,
				height: rows,
				data,
				visible: true,
				opacity: 1,
			},
		],
	};
}

function makeOrthogonalLayer(data, cols = 4, rows = 3) {
	const map = new TileMap("rawtest", buildOrthogonalMap(data, cols, rows));
	return map.getLayers()[0];
}

// minimal renderer mock that records every drawImage call — sufficient to
// detect tileset selection, source-rect lookup, and destination position
function makeRecordingRenderer() {
	const calls = [];
	const transformStack = [];
	let current = { tx: 0, ty: 0 };
	return {
		drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
			calls.push({
				image,
				sx,
				sy,
				sw,
				sh,
				dx: dx + current.tx,
				dy: dy + current.ty,
				dw,
				dh,
			});
		},
		save() {
			transformStack.push({ tx: current.tx, ty: current.ty });
		},
		restore() {
			current = transformStack.pop() ?? { tx: 0, ty: 0 };
		},
		translate(x, y) {
			current.tx += x;
			current.ty += y;
		},
		transform() {
			// the orientation-renderer flips multiply the matrix into the
			// renderer's transform stack; we don't need to model the matrix
			// in detail for this test — we already verify the math separately
		},
		__calls: () => {
			return calls;
		},
	};
}

describe("Tile rendering raw path (drawTileRaw)", () => {
	let app;
	beforeAll(async () => {
		boot();
		app = new Application(128, 128, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
		paintGradientCanvas("rawtest", 64, 64, [
			"#ff0000",
			"#00ff00",
			"#0000ff",
			"#ffff00",
		]);
	});

	afterAll(() => {
		// release the WebGL context this describe owns — browsers cap
		// live contexts, and a leak surfaces as UNRELATED specs failing
		app?.destroy();
	});

	describe("buildFlipTransform helper", () => {
		// Matrix2d.val is column-major: [a, c, e, b, d, f, 0, 0, 1]
		// For a pure axis-aligned scale-around-center transform, expected (a, d)
		// components must match. Translate components (e, f) should sum to 0
		// after the round-trip.
		const cases = [
			[0, "identity", { a: 1, d: 1 }],
			[FLIP_H_BIT, "H", { a: -1, d: 1 }],
			[FLIP_V_BIT, "V", { a: 1, d: -1 }],
			[FLIP_H_BIT | FLIP_V_BIT, "H+V", { a: -1, d: -1 }],
		];

		for (const [mask, label, expected] of cases) {
			it(`builds matrix for flipMask=${label}`, () => {
				const m = new Matrix2d();
				buildFlipTransform(m, mask, 32, 32);
				// val layout: val[0]=a, val[3]=b, val[1]=c, val[4]=d, val[2]=e, val[5]=f
				expect(Math.round(m.val[0] * 1e6) / 1e6).toBe(expected.a);
				expect(Math.round(m.val[4] * 1e6) / 1e6).toBe(expected.d);
			});
		}

		it("AD-flipped matrix has non-zero off-diagonal terms (rotation present)", () => {
			const m = new Matrix2d();
			buildFlipTransform(m, FLIP_AD_BIT, 32, 32);
			// AD flip = rotate(-90) + scale(-1, 1) — off-diagonal terms must be non-zero
			expect(Math.abs(m.val[3]) + Math.abs(m.val[1])).toBeGreaterThan(0.5);
		});

		it("matches Tile.setTileTransform output on the legacy path", () => {
			const layer = makeOrthogonalLayer([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
			for (const flipBits of [
				0,
				TMX_FLIP_H,
				TMX_FLIP_V,
				TMX_FLIP_AD,
				TMX_FLIP_H | TMX_FLIP_V,
				TMX_FLIP_H | TMX_FLIP_AD,
				TMX_FLIP_V | TMX_FLIP_AD,
				TMX_FLIP_H | TMX_FLIP_V | TMX_FLIP_AD,
			]) {
				const tile = new Tile(0, 0, (1 | flipBits) >>> 0, layer.tileset);

				const fromFlags = new Matrix2d();
				tile.setTileTransform(fromFlags);

				const fromMask = new Matrix2d();
				const flipMask =
					(tile.flippedX ? FLIP_H_BIT : 0) |
					(tile.flippedY ? FLIP_V_BIT : 0) |
					(tile.flippedAD ? FLIP_AD_BIT : 0);
				buildFlipTransform(fromMask, flipMask, 32, 32);

				// every component of val[] must match (within float precision)
				for (let i = 0; i < 9; i++) {
					expect(fromMask.val[i]).toBeCloseTo(fromFlags.val[i], 5);
				}
			}
		});
	});

	describe("TMXTileset.drawTileRaw", () => {
		it("emits the same source rect + destination as drawTile for a non-flipped tile", () => {
			const layer = makeOrthogonalLayer([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
			const tileset = layer.tileset;
			const rawRenderer = makeRecordingRenderer();
			const oldRenderer = makeRecordingRenderer();

			tileset.drawTileRaw(rawRenderer, 100, 200, 1, 0);
			tileset.drawTile(oldRenderer, 100, 200, new Tile(0, 0, 1, tileset));

			const rawCall = rawRenderer.__calls()[0];
			const oldCall = oldRenderer.__calls()[0];
			expect(rawCall.sx).toBe(oldCall.sx);
			expect(rawCall.sy).toBe(oldCall.sy);
			expect(rawCall.sw).toBe(oldCall.sw);
			expect(rawCall.sh).toBe(oldCall.sh);
			expect(rawCall.dx).toBe(oldCall.dx);
			expect(rawCall.dy).toBe(oldCall.dy);
			expect(rawCall.dw).toBe(oldCall.dw);
			expect(rawCall.dh).toBe(oldCall.dh);
			expect(rawCall.image).toBe(oldCall.image);
		});

		it("selects the correct atlas source rect for each GID", () => {
			const layer = makeOrthogonalLayer([1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0]);
			const tileset = layer.tileset;

			for (const gid of [1, 2, 3, 4]) {
				const renderer = makeRecordingRenderer();
				tileset.drawTileRaw(renderer, 0, 0, gid, 0);
				const call = renderer.__calls()[0];
				const expectedOffset = tileset.atlas[tileset.getViewTileId(gid)].offset;
				expect(call.sx).toBe(expectedOffset.x);
				expect(call.sy).toBe(expectedOffset.y);
			}
		});

		it("non-flipped tile produces no save/restore (no transform pass)", () => {
			const layer = makeOrthogonalLayer([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
			const tileset = layer.tileset;
			let saved = 0;
			let restored = 0;
			const renderer = {
				drawImage() {},
				save() {
					saved++;
				},
				restore() {
					restored++;
				},
				translate() {},
				transform() {},
			};
			tileset.drawTileRaw(renderer, 0, 0, 1, 0);
			expect(saved).toBe(0);
			expect(restored).toBe(0);
		});

		it("flipped tile wraps drawImage with save/restore", () => {
			const layer = makeOrthogonalLayer([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
			const tileset = layer.tileset;
			let saved = 0;
			let restored = 0;
			const renderer = {
				drawImage() {},
				save() {
					saved++;
				},
				restore() {
					restored++;
				},
				translate() {},
				transform() {},
			};
			tileset.drawTileRaw(renderer, 0, 0, 1, FLIP_H_BIT);
			expect(saved).toBe(1);
			expect(restored).toBe(1);
		});

		it("matches drawTile for every flip combination", () => {
			const layer = makeOrthogonalLayer([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
			const tileset = layer.tileset;

			const flipCases = [
				[0, 0],
				[TMX_FLIP_H, FLIP_H_BIT],
				[TMX_FLIP_V, FLIP_V_BIT],
				[TMX_FLIP_AD, FLIP_AD_BIT],
				[TMX_FLIP_H | TMX_FLIP_V, FLIP_H_BIT | FLIP_V_BIT],
				[TMX_FLIP_H | TMX_FLIP_AD, FLIP_H_BIT | FLIP_AD_BIT],
				[TMX_FLIP_V | TMX_FLIP_AD, FLIP_V_BIT | FLIP_AD_BIT],
				[
					TMX_FLIP_H | TMX_FLIP_V | TMX_FLIP_AD,
					FLIP_H_BIT | FLIP_V_BIT | FLIP_AD_BIT,
				],
			];

			for (const [legacyFlips, mask] of flipCases) {
				const rawRenderer = makeRecordingRenderer();
				const oldRenderer = makeRecordingRenderer();

				tileset.drawTileRaw(rawRenderer, 50, 50, 1, mask);
				tileset.drawTile(
					oldRenderer,
					50,
					50,
					new Tile(0, 0, (1 | legacyFlips) >>> 0, tileset),
				);

				const r = rawRenderer.__calls()[0];
				const o = oldRenderer.__calls()[0];
				expect(r.sx).toBe(o.sx);
				expect(r.sy).toBe(o.sy);
				expect(r.dx).toBeCloseTo(o.dx, 6);
				expect(r.dy).toBeCloseTo(o.dy, 6);
				expect(r.dw).toBeCloseTo(o.dw, 6);
				expect(r.dh).toBeCloseTo(o.dh, 6);
			}
		});
	});

	describe("an animated tile of an image collection", () => {
		// a torch of three images, the second one taller
		const images = {};
		beforeAll(() => {
			for (const [name, height] of [
				["torch0", 32],
				["torch1", 48],
				["torch2", 32],
			]) {
				const canvas = document.createElement("canvas");
				canvas.width = 32;
				canvas.height = height;
				images[name] = imgList[name] = canvas;
			}
		});

		afterAll(() => {
			for (const name of Object.keys(images)) {
				delete imgList[name];
			}
		});

		/** a layer of one torch; `id` makes the ids strings, as in a TMX file */
		const makeTorchLayer = (id = Number) => {
			const map = buildOrthogonalMap([5], 1, 1);
			map.tilesets = [
				{
					firstgid: 5,
					name: "torches",
					tilewidth: 32,
					tileheight: 48,
					tilecount: 3,
					columns: 0,
					tiles: [0, 1, 2].map((n) => {
						return {
							id: n,
							image: `torch${n}.png`,
							...(n === 0 && {
								animation: [0, 1, 2].map((tileid) => {
									return { tileid: id(tileid), duration: 100 };
								}),
							}),
						};
					}),
				},
			];
			return new TileMap("torches", map).getLayers()[0];
		};

		/** what is drawn after `dt` milliseconds, by each of the two ways */
		const drawnAfter = (tileset, dt) => {
			// a tileset steps once per tick of the game's timer
			tileset._lastUpdate = -1;
			tileset.update(dt);
			const raw = makeRecordingRenderer();
			tileset.drawTileRaw(raw, 0, 0, 5, 0);
			const tile = makeRecordingRenderer();
			tileset.drawTile(tile, 0, 0, new Tile(0, 0, 5, tileset));
			expect(tile.__calls()).toEqual(raw.__calls());
			return raw.__calls()[0];
		};

		it.each([
			["a JSON map", Number],
			["a TMX map", String],
		])("shows the image of its current frame, from %s", (_, id) => {
			const { tileset } = makeTorchLayer(id);
			expect(drawnAfter(tileset, 0).image).toBe(images.torch0);
			expect(drawnAfter(tileset, 100).image).toBe(images.torch1);
			expect(drawnAfter(tileset, 100).image).toBe(images.torch2);
			expect(drawnAfter(tileset, 100).image).toBe(images.torch0);
		});

		it("shows its own image for a frame taken out of the collection", () => {
			const { tileset } = makeTorchLayer();
			tileset.imageCollection.delete(6);
			expect(drawnAfter(tileset, 100).image).toBe(images.torch0);
			expect(drawnAfter(tileset, 100).image).toBe(images.torch2);
		});

		it("draws the whole image of a frame, at the size of the tile", () => {
			const { tileset } = makeTorchLayer();
			const first = drawnAfter(tileset, 0);
			const second = drawnAfter(tileset, 100);
			expect([second.sw, second.sh]).toEqual([32, 48]);
			for (const side of ["dx", "dy", "dw", "dh"]) {
				expect(second[side]).toBe(first[side]);
			}
		});
	});

	describe("a flipped tile scaled to the map's grid", () => {
		const renderers = [];

		afterAll(() => {
			for (const renderer of renderers) {
				renderer.destroy();
			}
			for (const size of [16, 32, 64]) {
				delete imgList[`quarters${size}`];
			}
		});

		/**
		 * a layer of 3x3 cells of 32px, with one tile of `size` pixels, a
		 * color in each quarter, in the middle one
		 */
		const makeLayer = (gid, size, settings, collection = false) => {
			const name = `quarters${size}`;
			paintGradientCanvas(name, size, size, [
				"#ff0000",
				"#00ff00",
				"#0000ff",
				"#ffff00",
			]);
			const image = `${name}.png`;
			const map = buildOrthogonalMap([0, 0, 0, 0, gid, 0, 0, 0, 0], 3, 3);
			map.tilesets = [
				{
					firstgid: 1,
					name,
					tilewidth: size,
					tileheight: size,
					tilecount: 1,
					...(collection
						? { columns: 0, tiles: [{ id: 0, image }] }
						: { columns: 1, image }),
					...settings,
				},
			];
			return new TileMap(name, map).getLayers()[0];
		};

		/** the pixels of the layer, drawn whole or by its one tile */
		const pixels = (layer, draw) => {
			const renderer = new CanvasRenderer({
				width: 96,
				height: 96,
				transparent: true,
				antiAlias: false,
			});
			renderers.push(renderer);
			draw(layer.getRenderer(), renderer);
			return renderer.getContext().getImageData(0, 0, 96, 96).data;
		};
		const asLayer = (layer) => {
			return pixels(layer, (orientation, renderer) => {
				orientation.drawTileLayer(renderer, layer, {
					pos: { x: 0, y: 0 },
					width: 96,
					height: 96,
					right: 96,
					bottom: 96,
				});
			});
		};
		const asTile = (layer) => {
			return pixels(layer, (orientation, renderer) => {
				orientation.drawTile(renderer, 1, 1, layer.cellAt(1, 1, false));
			});
		};

		const flips = [
			["across", TMX_FLIP_H],
			["down", TMX_FLIP_V],
			["both ways", TMX_FLIP_H | TMX_FLIP_V],
			["along its diagonal", TMX_FLIP_AD],
			["to a quarter turn", TMX_FLIP_H | TMX_FLIP_AD],
		];
		const grid = { tilerendersize: "grid" };
		const tilesets = [
			["a larger tile", 64, grid],
			["a smaller tile", 16, grid],
			["a tile of an image collection", 64, grid, true],
		];

		for (const [tileset, ...args] of tilesets) {
			it.each(flips)(`stays in its cell: ${tileset}, flipped %s`, (_, flip) => {
				const gid = (1 | flip) >>> 0;
				// the same picture, on a tile that already has the cell's size
				const expected = asLayer(makeLayer(gid, 32));
				expect(asLayer(makeLayer(gid, ...args))).toEqual(expected);
				expect(asTile(makeLayer(gid, ...args))).toEqual(expected);
			});
		}
	});

	// where Tiled's own renderer (`tmxrasterizer`) draws them
	describe("a tile that is not square, turned a quarter", () => {
		const RED = [255, 0, 0, 255];
		const GREEN = [0, 255, 0, 255];
		const BLUE = [0, 0, 255, 255];
		const YELLOW = [255, 255, 0, 255];
		const NOTHING = [0, 0, 0, 0];
		const names = new Set();
		const renderers = [];

		afterAll(() => {
			for (const renderer of renderers) {
				renderer.destroy();
			}
			for (const name of names) {
				delete imgList[name];
			}
		});

		/** a layer of 5x5 cells, with one tile (a color in each quarter) in the third cell of a row */
		const makeLayer = (
			gid,
			[width, height],
			settings,
			cell = [32, 32],
			row = 2,
		) => {
			const { collection = false, orientation, ...tileset } = settings;
			const name = `turned${width}x${height}`;
			names.add(name);
			paintGradientCanvas(name, width, height, [
				"#ff0000",
				"#00ff00",
				"#0000ff",
				"#ffff00",
			]);
			const image = `${name}.png`;
			const data = new Array(25).fill(0);
			data[row * 5 + 2] = gid >>> 0;
			const map = buildOrthogonalMap(data, 5, 5);
			map.tilewidth = cell[0];
			map.tileheight = cell[1];
			map.orientation = orientation ?? "orthogonal";
			map.tilesets = [
				{
					firstgid: 1,
					name,
					tilewidth: width,
					tileheight: height,
					tilecount: 1,
					...(collection
						? { columns: 0, tiles: [{ id: 0, image }] }
						: { columns: 1, image }),
					...tileset,
				},
			];
			return new TileMap(name, map).getLayers()[0];
		};

		const makeRenderer = () => {
			const renderer = new CanvasRenderer({
				width: 320,
				height: 320,
				transparent: true,
				antiAlias: false,
			});
			renderers.push(renderer);
			return renderer;
		};
		const view = (x, y, width, height) => {
			return {
				pos: { x, y },
				width,
				height,
				right: x + width,
				bottom: y + height,
			};
		};

		/** the box the drawn pixels fill, as [left, top, right, bottom] */
		const extent = (renderer) => {
			const { data, width, height } = renderer
				.getContext()
				.getImageData(0, 0, 320, 320);
			const box = [Infinity, Infinity, -Infinity, -Infinity];
			for (let y = 0; y < height; y++) {
				for (let x = 0; x < width; x++) {
					if (data[(y * width + x) * 4 + 3] !== 0) {
						box[0] = Math.min(box[0], x);
						box[1] = Math.min(box[1], y);
						box[2] = Math.max(box[2], x + 1);
						box[3] = Math.max(box[3], y + 1);
					}
				}
			}
			return box;
		};
		const at = (renderer, x, y) => {
			return [...renderer.getContext().getImageData(x, y, 1, 1).data];
		};

		const grid = { tilerendersize: "grid" };
		const fit = { ...grid, fillmode: "preserve-aspect-fit" };
		// [what, tile, tileset, cell, where Tiled draws it]
		const cases = [
			["wide", [64, 32], {}, [32, 32], [64, 32, 96, 96]],
			["tall", [32, 64], {}, [32, 32], [64, 64, 128, 96]],
			[
				"of an image collection",
				[64, 32],
				{ collection: true },
				[32, 32],
				[64, 32, 96, 96],
			],
			["filling a wide cell", [64, 64], grid, [48, 32], [96, 48, 128, 96]],
			["fitted in a wide cell", [64, 32], fit, [48, 32], [100, 48, 124, 96]],
			["fitted in a square cell", [64, 32], fit, [32, 32], [72, 64, 88, 96]],
		];

		describe.each(cases)("%s", (_, size, settings, cell, box) => {
			// the colors of its corners: top left, top right, bottom left,
			// bottom right
			it.each([
				["alone", 0, [RED, BLUE, GREEN, YELLOW]],
				["and across", TMX_FLIP_H, [BLUE, RED, YELLOW, GREEN]],
				["and down", TMX_FLIP_V, [GREEN, YELLOW, RED, BLUE]],
				["and both", TMX_FLIP_H | TMX_FLIP_V, [YELLOW, GREEN, BLUE, RED]],
			])(
				"stands on the bottom left of its cell: flipped along its diagonal %s",
				(_flip, flip, colors) => {
					const layer = makeLayer(1 | TMX_FLIP_AD | flip, size, settings, cell);
					const orientation = layer.getRenderer();
					const [left, top, right, bottom] = box;

					const whole = makeRenderer();
					orientation.drawTileLayer(whole, layer, view(0, 0, 320, 320));
					const alone = makeRenderer();
					orientation.drawTile(alone, 2, 2, layer.cellAt(2, 2, false));

					for (const renderer of [whole, alone]) {
						expect(extent(renderer)).toEqual(box);
						expect([
							at(renderer, left + 2, top + 2),
							at(renderer, right - 3, top + 2),
							at(renderer, left + 2, bottom - 3),
							at(renderer, right - 3, bottom - 3),
						]).toEqual(colors);
					}
				},
			);
		});

		it.each([
			["when the map has it", false],
			["when it is set later", true],
		])("is drawn while its cell is still below the view, %s", (_, later) => {
			const layer = makeLayer(
				later ? 0 : 1 | TMX_FLIP_AD,
				[128, 32],
				{},
				[32, 32],
				4,
			);
			if (later) {
				layer.setCell(2, 4, 1, FLIP_AD_BIT);
			}
			// the tile goes from 32 to 160 down, and its cell from 128
			const renderer = makeRenderer();
			layer.getRenderer().drawTileLayer(renderer, layer, view(0, 32, 160, 1));
			expect(extent(renderer)).toEqual([64, 32, 96, 160]);
		});

		it("counts in how far the layer reaches past its cells", () => {
			const wide = [64, 32];
			const reach = (gid, settings = {}, size = wide, cell = [32, 32]) => {
				return makeLayer(gid, size, settings, cell)._reach;
			};
			// 64 wide in a cell of 32: to the right as it is, up once turned
			expect(reach(1)).toEqual({ left: 0, top: 0, right: 32, bottom: 0 });
			expect(reach(1 | TMX_FLIP_AD)).toEqual({
				left: 0,
				top: 32,
				right: 32,
				bottom: 0,
			});
			// scaled to a cell of 48x32, it stands 48 tall once turned
			expect(reach(1 | TMX_FLIP_AD, grid, [16, 16], [48, 32]).top).toBe(16);
			expect(reach(1, grid, [16, 16], [48, 32]).top).toBe(0);
			// a square tile takes the same place either way
			expect(reach(1 | TMX_FLIP_AD, {}, [32, 32]).top).toBe(0);
		});

		it("leaves a tile rotated on a hexagonal map about its center", () => {
			const layer = makeLayer(1 | TMX_FLIP_AD, [64, 32], {
				orientation: "hexagonal",
			});
			const orientation = layer.getRenderer();
			const whole = makeRenderer();
			orientation.drawTileLayer(whole, layer, view(0, 0, 320, 320));
			const alone = makeRenderer();
			orientation.drawTile(alone, 2, 2, layer.cellAt(2, 2, false));
			expect(extent(alone)).toEqual(extent(whole));
			const [left, top, right, bottom] = extent(whole);
			const flat = makeRenderer();
			const upright = makeLayer(1, [64, 32], { orientation: "hexagonal" });
			orientation.drawTile(flat, 2, 2, upright.cellAt(2, 2, false));
			const box = extent(flat);
			expect(Math.abs(left + right - box[0] - box[2])).toBeLessThanOrEqual(2);
			expect(Math.abs(top + bottom - box[1] - box[3])).toBeLessThanOrEqual(2);
		});

		it("can be set with an id no tileset has", () => {
			const layer = makeLayer(0, [64, 32], {
				tilewidth: 32,
				tileheight: 16,
				tilecount: 4,
				columns: 2,
			});
			expect(() => {
				layer.setCell(1, 1, 99, FLIP_AD_BIT);
			}).not.toThrow();
		});

		it("is baked whole in a pre-rendered layer", () => {
			// in the first row, so that it passes the top of the layer
			const layer = makeLayer(0, [64, 32], {});
			layer.setCell(1, 0, 1, FLIP_AD_BIT);
			layer._bakePreRender();
			const baked = layer.canvasRenderer;
			const x = 32 - layer._preRenderX;
			const y = -32 - layer._preRenderY;
			expect(at(baked, x + 2, y + 2)).toEqual(RED);
			expect(at(baked, x + 29, y + 61)).toEqual(YELLOW);
			expect(at(baked, x + 40, y + 40)).toEqual(NOTHING);
		});

		it("stands on the bottom left of its cell on an isometric map", () => {
			const layer = makeLayer(
				1 | TMX_FLIP_AD,
				[64, 32],
				{ orientation: "isometric" },
				[64, 32],
			);
			const flat = makeLayer(
				1,
				[64, 32],
				{ orientation: "isometric" },
				[64, 32],
			);
			const turned = makeRenderer();
			layer.getRenderer().drawTileLayer(turned, layer, view(0, 0, 320, 320));
			const upright = makeRenderer();
			flat.getRenderer().drawTileLayer(upright, flat, view(0, 0, 320, 320));
			const [left, , , bottom] = extent(upright);
			expect(extent(turned)).toEqual([left, bottom - 64, left + 32, bottom]);
		});
	});

	describe("OrthogonalRenderer.drawTileRaw", () => {
		it("matches drawTile for every flip combination", () => {
			const layer = makeOrthogonalLayer([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
			const tmxRenderer = layer.getRenderer();
			const tileset = layer.tileset;

			const cases = [
				[0, 0],
				[TMX_FLIP_H, FLIP_H_BIT],
				[TMX_FLIP_V, FLIP_V_BIT],
				[TMX_FLIP_AD, FLIP_AD_BIT],
			];
			for (const [legacyFlips, mask] of cases) {
				const rawRenderer = makeRecordingRenderer();
				const oldRenderer = makeRecordingRenderer();

				tmxRenderer.drawTileRaw(rawRenderer, 2, 1, 1, mask, tileset);
				tmxRenderer.drawTile(
					oldRenderer,
					2,
					1,
					new Tile(2, 1, (1 | legacyFlips) >>> 0, tileset),
				);

				const r = rawRenderer.__calls()[0];
				const o = oldRenderer.__calls()[0];
				expect(r.dx).toBeCloseTo(o.dx, 6);
				expect(r.dy).toBeCloseTo(o.dy, 6);
				expect(r.sx).toBe(o.sx);
				expect(r.sy).toBe(o.sy);
			}
		});
	});

	describe("drawTileLayer hot loop bypasses Tile construction", () => {
		it("Orthogonal: renders a populated layer without constructing any Tile", () => {
			const data = [1, 2, 3, 4, 0, 1, 0, 2, 3, 0, 4, 0];
			const layer = makeOrthogonalLayer(data);

			let tileConstructorCalls = 0;
			const origSetMinMax = Tile.prototype.setMinMax;
			Tile.prototype.setMinMax = function (...args) {
				tileConstructorCalls++;
				return origSetMinMax.apply(this, args);
			};

			try {
				const renderer = makeRecordingRenderer();
				const rect = {
					pos: { x: 0, y: 0 },
					width: 4 * 32,
					height: 3 * 32,
					right: 4 * 32,
					bottom: 3 * 32,
				};
				layer.getRenderer().drawTileLayer(renderer, layer, rect);
				expect(tileConstructorCalls).toBe(0);
				// every non-zero cell produced a drawImage call (8 cells set in `data`)
				expect(renderer.__calls().length).toBe(8);
			} finally {
				Tile.prototype.setMinMax = origSetMinMax;
			}
		});

		it("Orthogonal: hot loop yields the same drawImage sequence as the legacy drawTile path", () => {
			const data = [
				1,
				(2 | TMX_FLIP_H) >>> 0,
				(3 | TMX_FLIP_V) >>> 0,
				(4 | TMX_FLIP_H | TMX_FLIP_V) >>> 0,
				0,
				1,
				0,
				2,
				3,
				0,
				4,
				0,
			];
			const layerNew = makeOrthogonalLayer(data);
			const layerOld = makeOrthogonalLayer(data);

			const tmxNew = layerNew.getRenderer();
			const tmxOld = layerOld.getRenderer();

			// run the new hot loop
			const newRenderer = makeRecordingRenderer();
			const rect = {
				pos: { x: 0, y: 0 },
				width: 4 * 32,
				height: 3 * 32,
				right: 4 * 32,
				bottom: 3 * 32,
			};
			tmxNew.drawTileLayer(newRenderer, layerNew, rect);

			// emulate the legacy hot loop manually (cellAt → drawTile)
			const oldRenderer = makeRecordingRenderer();
			for (let y = 0; y < 3; y++) {
				for (let x = 0; x < 4; x++) {
					const t = layerOld.cellAt(x, y, false);
					if (t) {
						tmxOld.drawTile(oldRenderer, x, y, t);
					}
				}
			}

			const newCalls = newRenderer.__calls();
			const oldCalls = oldRenderer.__calls();
			expect(newCalls.length).toBe(oldCalls.length);
			for (let i = 0; i < newCalls.length; i++) {
				const n = newCalls[i];
				const o = oldCalls[i];
				expect(n.sx).toBe(o.sx);
				expect(n.sy).toBe(o.sy);
				expect(n.sw).toBe(o.sw);
				expect(n.sh).toBe(o.sh);
				expect(n.dx).toBeCloseTo(o.dx, 6);
				expect(n.dy).toBeCloseTo(o.dy, 6);
				expect(n.dw).toBeCloseTo(o.dw, 6);
				expect(n.dh).toBeCloseTo(o.dh, 6);
				expect(n.image).toBe(o.image);
			}
		});

		it("Orthogonal: empty cells produce no drawImage calls", () => {
			const data = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
			const layer = makeOrthogonalLayer(data);
			const renderer = makeRecordingRenderer();
			const rect = {
				pos: { x: 0, y: 0 },
				width: 4 * 32,
				height: 3 * 32,
				right: 4 * 32,
				bottom: 3 * 32,
			};
			layer.getRenderer().drawTileLayer(renderer, layer, rect);
			expect(renderer.__calls().length).toBe(0);
		});

		it("Orthogonal: tileset short-circuit cache works (single-tileset layer = no per-cell lookup)", () => {
			const data = [1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4];
			const layer = makeOrthogonalLayer(data);
			const tilesets = layer.tilesets;

			let lookupCalls = 0;
			const origGetTilesetByGid = tilesets.getTilesetByGid.bind(tilesets);
			tilesets.getTilesetByGid = function (gid) {
				lookupCalls++;
				return origGetTilesetByGid(gid);
			};

			try {
				const renderer = makeRecordingRenderer();
				const rect = {
					pos: { x: 0, y: 0 },
					width: 4 * 32,
					height: 3 * 32,
					right: 4 * 32,
					bottom: 3 * 32,
				};
				layer.getRenderer().drawTileLayer(renderer, layer, rect);
				// all GIDs (1..4) are in the same tileset — short-circuit cache hits, no lookups
				expect(lookupCalls).toBe(0);
				expect(renderer.__calls().length).toBe(12);
			} finally {
				tilesets.getTilesetByGid = origGetTilesetByGid;
			}
		});

		// note: renderorder="left-up" / "right-up" / "left-down" rely on a
		// pre-existing bound-clamping quirk in the orientation renderer (the
		// swap can drive start.x to cols, which is out of layerData range).
		// That behavior is identical before and after this refactor (the old
		// 2D-array path would have thrown TypeError; the new typed-array path
		// reads undefined and skips). Out of scope to fix here.
	});
});
