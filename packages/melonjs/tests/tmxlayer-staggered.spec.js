/**
 * Staggered and hexagonal maps drawn tile by tile, and baked into one image,
 * on the Canvas renderer: held to the picture Tiled draws (a tile stands on
 * its cell and follows its tileset's `tileoffset`, as on every other map, and
 * on a hexagonal map is turned by Tiled's third and fourth flags).
 * The GPU renderers are held to the same in
 * `helpers/tile-layer-staggered-scenarios.js`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Tile, Vector2d, video } from "../src/index.js";
import { grabFrame } from "./helpers/pixels.js";
import {
	diff,
	drawIn,
	drawn,
	FLIP_AD,
	FLIP_H,
	FLIP_V,
	fill,
	makeApp,
	makeMap,
	makeTileset,
	ROTATE_120,
	reference,
	show,
} from "./helpers/tile-layer-compare.js";
import {
	HEIGHT,
	HEX_TURNS,
	STAGGERED_SCENES,
	STAGGERED_VIEWS,
	TURNED_SCENES,
	turnedScene,
	turnedTileset,
	WIDTH,
} from "./helpers/tile-layer-staggered-scenarios.js";

describe("staggered and hexagonal maps, as Tiled draws them (Canvas renderer)", () => {
	let app;
	beforeAll(async () => {
		app = await makeApp(video.CANVAS, "CANVAS", WIDTH, HEIGHT);
	});
	afterAll(() => {
		app?.destroy();
		vi.restoreAllMocks();
	});

	for (const { label, scene: build } of [
		...STAGGERED_SCENES,
		...TURNED_SCENES,
	]) {
		it(label, async () => {
			const scene = build();
			let total = 0;
			for (const mode of ["perTile", "prerender"]) {
				const layers = show(app, makeMap(scene), mode);
				for (const [x, y] of STAGGERED_VIEWS) {
					app.viewport.moveTo(x, y);
					const { frame } = await drawIn(app, layers, mode);
					const d = diff(reference(scene, x, y, WIDTH, HEIGHT), frame);
					expect(d.different, `${mode}, view (${x}, ${y}): ${d.first}`).toBe(0);
					total += drawn(frame);
				}
			}
			expect(total).toBeGreaterThan(0);
		});
	}

	// the two ways the Canvas renderer draws a layer, each against the reference
	const asTiled = async (scene, views, said) => {
		let total = 0;
		for (const mode of ["perTile", "prerender"]) {
			const layers = show(app, makeMap(scene), mode);
			for (const view of views) {
				const [x, y] =
					typeof view === "function" ? view(layers[0], scene) : view;
				app.viewport.moveTo(x, y);
				const { frame } = await drawIn(app, layers, mode);
				const d = diff(reference(scene, x, y, WIDTH, HEIGHT), frame);
				const at = `${said}, ${mode}, view (${x}, ${y})`;
				expect(d.different, `${at}: ${d.first}`).toBe(0);
				expect(drawn(frame), at).toBeGreaterThan(0);
				total += drawn(frame);
			}
		}
		return total;
	};

	it("views that hold only the last pixels a turned tile shows outside its box", async () => {
		// the farthest view past a side of the layer's grid that the scene
		// still reaches
		const farthest = (dx, dy) => {
			return (layer, scene) => {
				const { left, top, right, bottom } = layer.getBounds();
				let x = dx < 0 ? left - WIDTH : dx > 0 ? right : left;
				let y = dy < 0 ? top - HEIGHT : dy > 0 ? bottom : top;
				while (drawn(reference(scene, x + dx, y + dy, WIDTH, HEIGHT)) > 0) {
					x += dx;
					y += dy;
				}
				return [x, y];
			};
		};
		const above = farthest(0, -1);
		const below = farthest(0, 1);
		const before = farthest(-1, 0);
		const after = farthest(1, 0);
		for (const [tiles, views] of [
			// turned a sixth, a tile the size of its cell passes its box
			// above and below
			[{ tw: 28, th: 24 }, [above, below]],
			// one much wider than tall by more than half its height
			[{ tw: 60, th: 20 }, [above, below]],
			// and one much taller than wide, on either side, by more than
			// half its width
			[{ tw: 20, th: 60 }, [before, after]],
		]) {
			for (const axis of ["y", "x"]) {
				for (const turn of [FLIP_AD, ROTATE_120]) {
					const scene = turnedScene(axis, "odd", turnedTileset(tiles), () => {
						return turn;
					});
					await asTiled(
						scene,
						views,
						`${tiles.tw} x ${tiles.th}, axis ${axis}`,
					);
				}
			}
		}
	});

	it("one cell drawn by the map's renderer is turned as the layer draws it", async () => {
		const scene = turnedScene("y", "odd", turnedTileset({ tw: 28, th: 24 }));
		const data = scene.layers[0].data;
		data.fill(0);
		const layers = show(app, makeMap(scene), "perTile");
		const layer = layers[0];
		app.viewport.moveTo(0, 0);
		await drawIn(app, layers, "perTile");
		for (const [col, row, gid, mask, flags] of [
			[2, 2, 3, 4 + 1, FLIP_AD + FLIP_H],
			[5, 3, 6, 8 + 2, ROTATE_120 + FLIP_V],
			[7, 5, 2, 12, FLIP_AD + ROTATE_120],
		]) {
			data[row * layer.cols + col] = gid + flags;
			layer
				.getRenderer()
				.drawTileRaw(
					app.renderer,
					col,
					row,
					gid,
					mask,
					layer.tilesets.getTilesetByGid(gid),
				);
		}
		const frame = await grabFrame(app.renderer);
		const d = diff(reference(scene, 0, 0, WIDTH, HEIGHT), frame);
		expect(d.different, d.first).toBe(0);
		expect(drawn(frame)).toBeGreaterThan(0);
	});

	it("Tiled's fourth flag on a map that is not hexagonal: cleared, and its tile drawn without it", async () => {
		const flips = [
			0,
			FLIP_H,
			FLIP_V,
			FLIP_H + FLIP_V,
			FLIP_AD,
			FLIP_H + FLIP_AD,
			FLIP_V + FLIP_AD,
			FLIP_H + FLIP_V + FLIP_AD,
		];
		for (const [orientation, tw, th, size, extra] of [
			["orthogonal", 32, 32, 32, {}],
			["isometric", 64, 32, 64, {}],
			["staggered", 64, 32, 64, { staggeraxis: "y", staggerindex: "odd" }],
		]) {
			// square tiles: a diagonal flip turns the image a quarter
			const scene = {
				orientation,
				cols: 6,
				rows: 6,
				tw,
				th,
				tilesets: [makeTileset({ tw: size, th: size })],
				layers: [
					{
						data: fill(6, 6, (c, r) => {
							return 1 + ((c + r) % 8) + flips[(c * 3 + r) % 8] + ROTATE_120;
						}),
					},
				],
				extra,
			};
			await asTiled(
				scene,
				[
					[0, 0],
					[-50, -40],
				],
				orientation,
			);
			const layer = makeMap(scene).getLayers()[0];
			const data = layer.layerData;
			for (let i = 0; i < data.length; i += 2) {
				expect(data[i], orientation).toBeLessThanOrEqual(8);
				expect(data[i + 1], orientation).toBeLessThan(8);
			}
			// nor is it kept from a cell set while the game runs
			layer.setCell(0, 0, 1, 15);
			expect(data[1], orientation).toBe(7);
			layer.setTile(layer.getTileById(1 + ROTATE_120, 1, 0), 1, 0);
			expect(data[3], orientation).toBe(0);
			expect(layer.cellAt(1, 0).rotatedHexagonal120, orientation).toBe(false);
			expect(layer.cellAt(1, 0).flipped, orientation).toBe(false);
		}
	});

	it("half a turn is both flips: the same picture, on a layer between two pixels too", async () => {
		// tiles drawn to their edge, which a renderer smooths when the tile
		// is not on whole pixels
		const tileset = makeTileset({ tw: 28, th: 24 });
		const frames = [];
		for (const flags of [FLIP_AD + ROTATE_120, FLIP_H + FLIP_V]) {
			const scene = turnedScene("y", "even", tileset, () => {
				return flags;
			});
			const layers = show(app, makeMap(scene), "perTile");
			layers[0].pos.x += 0.4;
			layers[0].pos.y += 0.3;
			app.viewport.moveTo(0, 0);
			frames.push((await drawIn(app, layers, "perTile")).frame);
		}
		const d = diff(frames[0], frames[1]);
		expect(d.different, d.first).toBe(0);
		expect(drawn(frames[0])).toBeGreaterThan(0);
	});

	it("a hexagonal layer keeps the four flags of each cell, and gives them back", () => {
		const scene = turnedScene("x", "odd", turnedTileset({ tw: 28, th: 24 }));
		const layer = makeMap(scene).getLayers()[0];
		const seen = new Set();
		scene.layers[0].data.forEach((raw, i) => {
			const flags = [FLIP_H, FLIP_V, FLIP_AD, ROTATE_120].map((flag) => {
				return (raw & flag) !== 0;
			});
			expect(layer.layerData[i * 2]).toBe(raw & 0x0fffffff);
			expect(layer.layerData[i * 2 + 1]).toBe(
				flags.reduce((mask, set, bit) => {
					return mask | (set ? 1 << bit : 0);
				}, 0),
			);
			const tile = layer.cellAt(i % layer.cols, Math.floor(i / layer.cols));
			expect(tile.tileId).toBe(raw & 0x0fffffff);
			expect([
				tile.flippedX,
				tile.flippedY,
				tile.flippedAD,
				tile.rotatedHexagonal120,
			]).toEqual(flags);
			seen.add(layer.layerData[i * 2 + 1]);
		});
		expect(seen.size).toBe(HEX_TURNS.length);
	});

	// where Tiled puts a point of a tile's box: flipped, then turned about
	// the box's centre
	const placed = (raw, x, y, w, h) => {
		const turn =
			((((raw & FLIP_AD) !== 0 ? 60 : 0) +
				((raw & ROTATE_120) !== 0 ? 120 : 0)) *
				Math.PI) /
			180;
		const fx = (x - w / 2) * ((raw & FLIP_H) !== 0 ? -1 : 1);
		const fy = (y - h / 2) * ((raw & FLIP_V) !== 0 ? -1 : 1);
		return [
			w / 2 + fx * Math.cos(turn) - fy * Math.sin(turn),
			h / 2 + fx * Math.sin(turn) + fy * Math.cos(turn),
		];
	};
	const places = (tile, raw, said) => {
		const { width: w, height: h } = tile;
		for (const [x, y] of [
			[0, 0],
			[w, 0],
			[0, h],
		]) {
			const at = tile.currentTransform.apply(new Vector2d(x, y));
			const [px, py] = placed(raw, x, y, w, h);
			expect(at.x, `${said}, (${x}, ${y})`).toBeCloseTo(px, 3);
			expect(at.y, `${said}, (${x}, ${y})`).toBeCloseTo(py, 3);
		}
	};

	it("a tile read from a hexagonal layer is turned as its cell is drawn", () => {
		const scene = turnedScene("y", "even", turnedTileset({ tw: 28, th: 24 }));
		const layer = makeMap(scene).getLayers()[0];
		let turned = 0;
		scene.layers[0].data.forEach((raw, i) => {
			const tile = layer.cellAt(i % layer.cols, Math.floor(i / layer.cols));
			const flags = raw - (raw & 0x0fffffff);
			expect(tile.flipped, `flags ${flags}`).toBe(flags !== 0);
			if (flags !== 0) {
				places(tile, raw, `flags ${flags}`);
				turned++;
			}
		});
		expect(turned).toBeGreaterThan(HEX_TURNS.length);
	});

	it("a tile made for another kind of map, set in a hexagonal layer: kept, or read again when its third flag is set", () => {
		const scene = turnedScene(
			"y",
			"odd",
			turnedTileset({ tw: 28, th: 24 }),
			() => {
				return 0;
			},
		);
		const layer = makeMap(scene).getLayers()[0];
		const tileset = layer.cellAt(0, 0).tileset;
		const across = new Tile(1, 1, 2 + FLIP_H, tileset);
		layer.setTile(across, 1, 1);
		expect(layer.cellAt(1, 1)).toBe(across);
		// a diagonal flip where it was made, 60 degrees here
		const diagonal = new Tile(2, 1, 2 + FLIP_AD, tileset);
		layer.setTile(diagonal, 2, 1);
		const read = layer.cellAt(2, 1);
		expect(read).not.toBe(diagonal);
		expect(read.flippedAD).toBe(true);
		places(read, FLIP_AD, "read again");
		// and the other way round
		const square = makeTileset({ tw: 24, th: 24 });
		const other = makeMap({
			orientation: "orthogonal",
			cols: 4,
			rows: 4,
			tw: 24,
			th: 24,
			tilesets: [square],
			layers: [
				{
					data: fill(4, 4, () => {
						return 1;
					}),
				},
			],
			extra: {},
		}).getLayers()[0];
		other.cellAt(0, 0);
		const rotated = layer.getTileById(2 + FLIP_AD + ROTATE_120, 1, 1);
		other.setTile(rotated, 1, 1);
		const flipped = other.cellAt(1, 1);
		expect(flipped).not.toBe(rotated);
		expect([flipped.flippedAD, flipped.rotatedHexagonal120]).toEqual([
			true,
			false,
		]);
		expect(other.layerData[(1 * 4 + 1) * 2 + 1]).toBe(4);
	});

	it("tiles rotated while the game runs, by a tile and by a cell's flags, and read back", async () => {
		for (const mode of ["perTile", "prerender"]) {
			const scene = turnedScene(
				"y",
				"odd",
				turnedTileset({ tw: 28, th: 24 }),
				() => {
					return 0;
				},
			);
			const layers = show(app, makeMap(scene), mode);
			const layer = layers[0];
			const data = scene.layers[0].data;
			const set = (col, row, gid, flags, byTile) => {
				data[row * layer.cols + col] = gid + flags;
				if (byTile) {
					layer.setTile(layer.getTileById(gid + flags, col, row), col, row);
				} else {
					layer.setCell(
						col,
						row,
						gid,
						(flags & FLIP_H ? 1 : 0) |
							(flags & FLIP_V ? 2 : 0) |
							(flags & FLIP_AD ? 4 : 0) |
							(flags & ROTATE_120 ? 8 : 0),
					);
				}
				const tile = layer.cellAt(col, row);
				expect(tile.tileId).toBe(gid);
				expect([
					tile.flippedX,
					tile.flippedY,
					tile.flippedAD,
					tile.rotatedHexagonal120,
				]).toEqual([
					(flags & FLIP_H) !== 0,
					(flags & FLIP_V) !== 0,
					(flags & FLIP_AD) !== 0,
					(flags & ROTATE_120) !== 0,
				]);
				expect(tile.flipped).toBe(flags !== 0);
			};
			HEX_TURNS.forEach((flags, i) => {
				set(i % 8, 2 + (i >> 3), 1 + (i % 8), flags, true);
				set(i % 8, 6 + (i >> 3), 1 + ((i + 3) % 8), flags, false);
			});
			// and in the top row, where a rotated tile passes the grid
			for (let col = 0; col < layer.cols; col++) {
				set(col, 0, 2, FLIP_AD, col % 2 === 0);
			}
			for (const [x, y] of [
				[0, 0],
				[layer.getBounds().left, layer.getBounds().top - HEIGHT - 1],
			]) {
				app.viewport.moveTo(x, y);
				const { frame } = await drawIn(app, layers, mode);
				const d = diff(reference(scene, x, y, WIDTH, HEIGHT), frame);
				expect(d.different, `${mode}, view (${x}, ${y}): ${d.first}`).toBe(0);
				expect(drawn(frame), `${mode}, view (${x}, ${y})`).toBeGreaterThan(0);
			}
		}
	});
});
