import { Vector2d, vector2dPool } from "../../../math/vector2d.ts";
import { boundsPool } from "../../../physics/bounds.ts";
import TileMapRenderer from "./TileMapRenderer.js";

/**
 * additional import for TypeScript
 * @import TileMap from "../../tiled/TileMap.js";
 */
// scope global variables & constants
const offsetsStaggerX = [
	{ x: 0, y: 0 },
	{ x: +1, y: -1 },
	{ x: +1, y: 0 },
	{ x: +2, y: 0 },
];
const offsetsStaggerY = [
	{ x: 0, y: 0 },
	{ x: -1, y: +1 },
	{ x: 0, y: +1 },
	{ x: 0, y: +2 },
];

/**
 * an Hexagonal Map Renderer
 * @category Tilemap
 */
export default class HexagonalRenderer extends TileMapRenderer {
	/**
	 * @param {TileMap} map - the TMX map
	 */
	constructor(map) {
		super(map.cols, map.rows, map.tilewidth, map.tileheight);

		this.hexsidelength = map.hexsidelength || 0;
		this.staggerX = map.staggeraxis === "x";
		this.staggerEven = map.staggerindex === "even";
		// a hexagonal map's tiles can be rotated, where a staggered one's
		// are flipped along their diagonal
		this.hexagonal = map.orientation === "hexagonal";

		this.sidelengthx = 0;
		this.sidelengthy = 0;

		if (this.hexagonal) {
			if (this.staggerX) {
				this.sidelengthx = this.hexsidelength;
			} else {
				this.sidelengthy = this.hexsidelength;
			}
		}

		// In whole numbers, as Tiled's own (libtiled's hexagonal
		// `RenderParams`): what a side leaves of a tile is halved, and when
		// that is an odd number of pixels the half pixel is dropped.
		// Columns and rows stay on whole pixels, where Tiled has them
		this.sideoffsetx = Math.trunc((map.tilewidth - this.sidelengthx) / 2);
		this.sideoffsety = Math.trunc((map.tileheight - this.sidelengthy) / 2);

		this.columnwidth = this.sideoffsetx + this.sidelengthx;
		this.rowheight = this.sideoffsety + this.sidelengthy;

		// and the cell a tile stands on is made of those: the map's tile
		// size, less the pixel dropped (63 x 31 tiles of a staggered map
		// stand on 62 x 30 cells)
		this.tilewidth = this.columnwidth + this.sideoffsetx;
		this.tileheight = this.rowheight + this.sideoffsety;

		this.centers = [
			new Vector2d(),
			new Vector2d(),
			new Vector2d(),
			new Vector2d(),
		];
	}

	/**
	 * return true if the renderer can render the specified layer
	 * @ignore
	 * @internal
	 */
	canRender(layer) {
		return layer.orientation === "hexagonal" && super.canRender(layer);
	}

	/**
	 * return the bounding rect for this map renderer
	 * @ignore
	 * @internal
	 */
	getBounds(layer) {
		const isLayer = layer !== undefined;
		const bounds = isLayer ? boundsPool.get() : this.bounds;
		// a layer can have more cells than the map (an infinite map's)
		const cols = isLayer ? layer.cols : this.cols;
		const rows = isLayer ? layer.rows : this.rows;

		// The map size is the same regardless of which indexes are shifted.
		if (this.staggerX) {
			bounds.setMinMax(
				0,
				0,
				cols * this.columnwidth + this.sideoffsetx,
				rows * (this.tileheight + this.sidelengthy),
			);
			if (bounds.width > 1) {
				bounds.height += this.rowheight;
			}
		} else {
			bounds.setMinMax(
				0,
				0,
				cols * (this.tilewidth + this.sidelengthx),
				rows * this.rowheight + this.sideoffsety,
			);
			if (bounds.height > 1) {
				bounds.width += this.columnwidth;
			}
		}
		return bounds;
	}

	/**
	 * @ignore
	 * @internal
	 */
	doStaggerX(x) {
		return this.staggerX && (x & 1) ^ this.staggerEven;
	}

	/**
	 * @ignore
	 * @internal
	 */
	doStaggerY(y) {
		return !this.staggerX && (y & 1) ^ this.staggerEven;
	}

	/**
	 * @ignore
	 * @internal
	 */
	topLeft(x, y, v) {
		const ret = v || vector2dPool.get();

		if (!this.staggerX) {
			if ((y & 1) ^ this.staggerEven) {
				ret.set(x, y - 1);
			} else {
				ret.set(x - 1, y - 1);
			}
		} else {
			if ((x & 1) ^ this.staggerEven) {
				ret.set(x - 1, y);
			} else {
				ret.set(x - 1, y - 1);
			}
		}
		return ret;
	}

	/**
	 * @ignore
	 * @internal
	 */
	topRight(x, y, v) {
		const ret = v || vector2dPool.get();

		if (!this.staggerX) {
			if ((y & 1) ^ this.staggerEven) {
				ret.set(x + 1, y - 1);
			} else {
				ret.set(x, y - 1);
			}
		} else {
			if ((x & 1) ^ this.staggerEven) {
				ret.set(x + 1, y);
			} else {
				ret.set(x + 1, y - 1);
			}
		}
		return ret;
	}

	/**
	 * @ignore
	 * @internal
	 */
	bottomLeft(x, y, v) {
		const ret = v || vector2dPool.get();

		if (!this.staggerX) {
			if ((y & 1) ^ this.staggerEven) {
				ret.set(x, y + 1);
			} else {
				ret.set(x - 1, y + 1);
			}
		} else {
			if ((x & 1) ^ this.staggerEven) {
				ret.set(x - 1, y + 1);
			} else {
				ret.set(x - 1, y);
			}
		}
		return ret;
	}

	/**
	 * @ignore
	 * @internal
	 */
	bottomRight(x, y, v) {
		const ret = v || vector2dPool.get();

		if (!this.staggerX) {
			if ((y & 1) ^ this.staggerEven) {
				ret.set(x + 1, y + 1);
			} else {
				ret.set(x, y + 1);
			}
		} else {
			if ((x & 1) ^ this.staggerEven) {
				ret.set(x + 1, y + 1);
			} else {
				ret.set(x + 1, y);
			}
		}
		return ret;
	}

	/**
	 * return the tile position corresponding to the specified pixel
	 * @ignore
	 * @internal
	 */
	pixelToTileCoords(x, y, v) {
		const ret = v || vector2dPool.get();

		if (this.staggerX) {
			//flat top
			x -= this.staggerEven ? this.tilewidth : this.sideoffsetx;
		} else {
			//pointy top
			y -= this.staggerEven ? this.tileheight : this.sideoffsety;
		}

		// Start with the coordinates of a grid-aligned tile
		const referencePoint = vector2dPool.get(
			Math.floor(x / (this.columnwidth * 2)),
			Math.floor(y / (this.rowheight * 2)),
		);

		// Relative x and y position on the base square of the grid-aligned tile
		const rel = vector2dPool.get(
			x - referencePoint.x * (this.columnwidth * 2),
			y - referencePoint.y * (this.rowheight * 2),
		);

		// Adjust the reference point to the correct tile coordinates
		if (this.staggerX) {
			referencePoint.x = referencePoint.x * 2;
			if (this.staggerEven) {
				++referencePoint.x;
			}
		} else {
			referencePoint.y = referencePoint.y * 2;
			if (this.staggerEven) {
				++referencePoint.y;
			}
		}

		// Determine the nearest hexagon tile by the distance to the center
		let left;
		let top;
		let centerX;
		let centerY;
		if (this.staggerX) {
			left = this.sidelengthx / 2;
			centerX = left + this.columnwidth;
			centerY = this.tileheight / 2;

			this.centers[0].set(left, centerY);
			this.centers[1].set(centerX, centerY - this.rowheight);
			this.centers[2].set(centerX, centerY + this.rowheight);
			this.centers[3].set(centerX + this.columnwidth, centerY);
		} else {
			top = this.sidelengthy / 2;
			centerX = this.tilewidth / 2;
			centerY = top + this.rowheight;

			this.centers[0].set(centerX, top);
			this.centers[1].set(centerX - this.columnwidth, centerY);
			this.centers[2].set(centerX + this.columnwidth, centerY);
			this.centers[3].set(centerX, centerY + this.rowheight);
		}

		let nearest = 0;
		let minDist = Number.MAX_VALUE;
		for (let i = 0; i < 4; ++i) {
			// calculate squared distance without mutating this.centers[i]
			const dx = this.centers[i].x - rel.x;
			const dy = this.centers[i].y - rel.y;
			const dc = dx * dx + dy * dy;
			if (dc < minDist) {
				minDist = dc;
				nearest = i;
			}
		}

		const offsets = this.staggerX ? offsetsStaggerX : offsetsStaggerY;

		ret.set(
			referencePoint.x + offsets[nearest].x,
			referencePoint.y + offsets[nearest].y,
		);

		vector2dPool.release(referencePoint);
		vector2dPool.release(rel);

		return ret;
	}

	/**
	 * return the pixel position corresponding of the specified tile
	 * @ignore
	 * @internal
	 */
	tileToPixelCoords(x, y, v) {
		const tileX = Math.floor(x);
		const tileY = Math.floor(y);
		const ret = v || vector2dPool.get();

		if (this.staggerX) {
			ret.y = tileY * (this.tileheight + this.sidelengthy);
			if (this.doStaggerX(tileX)) {
				ret.y += this.rowheight;
			}
			ret.x = tileX * this.columnwidth;
		} else {
			ret.x = tileX * (this.tilewidth + this.sidelengthx);
			if (this.doStaggerY(tileY)) {
				ret.x += this.columnwidth;
			}
			ret.y = tileY * this.rowheight;
		}

		return ret;
	}

	/**
	 * draw the tile map (legacy entry point — accepts a fully-constructed Tile)
	 * @ignore
	 * @internal
	 */
	drawTile(renderer, x, y, tmxTile) {
		const tileset = tmxTile.tileset;
		const point = this.tileToPixelCoords(x, y, vector2dPool.get());

		// draw the tile
		tileset.drawTile(
			renderer,
			tileset.tileoffset.x + point.x,
			tileset.tileoffset.y + point.y + (this.tileheight - tileset.tileheight),
			tmxTile,
		);

		vector2dPool.release(point);
	}

	/**
	 * draw a tile from raw (gid, flipMask, tileset) data — used by the hot
	 * rendering loop to bypass Tile construction
	 * @ignore
	 * @internal
	 */
	drawTileRaw(renderer, x, y, gid, flipMask, tileset) {
		const point = this.tileToPixelCoords(x, y, vector2dPool.get());

		tileset.drawTileRaw(
			renderer,
			tileset.tileoffset.x + point.x,
			tileset.tileoffset.y + point.y + (this.tileheight - tileset.tileheight),
			gid,
			flipMask,
			this.hexagonal,
		);

		vector2dPool.release(point);
	}

	/**
	 * draw the tile map
	 * @ignore
	 * @internal
	 */
	drawTileLayer(renderer, layer, rect) {
		// The cells whose tile can reach the view. A tile stands on the
		// bottom left of its cell, as on every map: one larger than the cell
		// reaches up and to the right of it, so the cells that matter past
		// the view are those to its left and below it, a tileset's
		// `tileoffset` moves its tiles either way, and a tile rotated on a
		// hexagonal map passes its box on every side.
		const overX = Math.max(
			(layer.maxTileSize?.width ?? this.tilewidth) - this.tilewidth,
			0,
		);
		const overY = Math.max(
			(layer.maxTileSize?.height ?? this.tileheight) - this.tileheight,
			0,
		);
		const offsetX = (layer.maxTileOffset?.x ?? 0) + (layer.maxTileTurn?.x ?? 0);
		const offsetY = (layer.maxTileOffset?.y ?? 0) + (layer.maxTileTurn?.y ?? 0);
		const left = rect.pos.x - overX - offsetX;
		const top = rect.pos.y - offsetY;
		const right = rect.right + offsetX;
		const bottom = rect.bottom + overY + offsetY;

		// the tile at the top-left corner of the area, rounded down to its
		// column and row (a staggered map's renderer gives a point's place
		// within its tile too)
		const startTile = this.pixelToTileCoords(
			left,
			top,
			vector2dPool.get(),
		).floorSelf();

		// and where it is drawn
		let startPos = this.tileToPixelCoords(
			startTile.x,
			startTile.y,
			vector2dPool.get(),
		);

		const rowTile = vector2dPool.get().setV(startTile);
		const rowPos = vector2dPool.get().setV(startPos);

		/* Determine in which half of the tile the top-left corner of the area we
		 * need to draw is. If we're in the upper half, we need to start one row
		 * up due to those tiles being visible as well. How we go up one row
		 * depends on whether we're in the left or right half of the tile.
		 */
		const inUpperHalf = top - startPos.y < this.sideoffsety;
		const inLeftHalf = left - startPos.x < this.sideoffsetx;

		if (inUpperHalf) {
			startTile.y--;
		}
		if (inLeftHalf) {
			startTile.x--;
		}

		const endX = layer.cols;
		const endY = layer.rows;

		// shared hot-loop state for both stagger branches — read (gid, flipMask)
		// straight from the typed array and resolve the tileset with a
		// short-circuit cache.
		// NOTE: the hex hot loop bypasses `this.drawTileRaw` and calls
		// `tilesetCache.drawTileRaw` directly because it maintains pre-computed
		// pixel coords (`rowPos.x`, `rowPos.y`) incrementally across the
		// staggered iteration; going through drawTileRaw would re-derive them
		// from layer-cell coords via tileToPixelCoords and lose the gain.
		const layerCols = layer.cols;
		const data = layer.layerData;
		const hexagonal = this.hexagonal;
		const tilesets = layer.tilesets;
		let tilesetCache = layer.tileset;
		if (tilesetCache === null) {
			vector2dPool.release(startTile);
			vector2dPool.release(startPos);
			return;
		}

		if (this.staggerX) {
			//ensure we are in the valid tile range
			startTile.x = Math.max(0, startTile.x);
			startTile.y = Math.max(0, startTile.y);

			// the loop draws a row's shifted columns after its unshifted
			// ones: start on an unshifted column, or the unshifted half of
			// the first row, higher up on screen and as much in view, is
			// skipped (one column left; a column left of 0 draws nothing)
			if (this.doStaggerX(startTile.x)) {
				startTile.x--;
			}

			startPos = this.tileToPixelCoords(startTile.x, startTile.y, startPos);

			let staggeredRow = this.doStaggerX(startTile.x);

			// main drawing loop
			for (; startPos.y < bottom && startTile.y < endY; ) {
				rowTile.setV(startTile);
				rowPos.setV(startPos);

				for (; rowPos.x < right && rowTile.x < endX; rowTile.x += 2) {
					if (rowTile.x >= 0 && rowTile.y >= 0 && rowTile.y < layer.rows) {
						const idx = (rowTile.y * layerCols + rowTile.x) * 2;
						const gid = data[idx];
						if (gid) {
							const flipMask = data[idx + 1];
							if (!tilesetCache.contains(gid)) {
								tilesetCache = tilesets.getTilesetByGid(gid);
							}
							// standing on its cell, and moved by its
							// tileset's offset: where `drawTile` draws it
							tilesetCache.drawTileRaw(
								renderer,
								tilesetCache.tileoffset.x + rowPos.x,
								tilesetCache.tileoffset.y +
									rowPos.y +
									(this.tileheight - tilesetCache.tileheight),
								gid,
								flipMask,
								hexagonal,
							);
						}
					}
					// the next cell of the line, two columns on: where
					// `tileToPixelCoords` puts it (a side of odd length
					// leaves the tile's width a pixel more than that)
					rowPos.x += this.columnwidth * 2;
				}

				if (staggeredRow) {
					startTile.x -= 1;
					startTile.y += 1;
					startPos.x -= this.columnwidth;
					staggeredRow = false;
				} else {
					startTile.x += 1;
					startPos.x += this.columnwidth;
					staggeredRow = true;
				}

				startPos.y += this.rowheight;
			}
			vector2dPool.release(rowTile);
			vector2dPool.release(rowPos);
		} else {
			//ensure we are in the valid tile range
			startTile.x = Math.max(0, startTile.x);
			startTile.y = Math.max(0, startTile.y);

			startPos = this.tileToPixelCoords(startTile.x, startTile.y, startPos);

			// Odd row shifting is applied in the rendering loop, so un-apply it here
			if (this.doStaggerY(startTile.y)) {
				startPos.x -= this.columnwidth;
			}

			// main drawing loop
			for (; startPos.y < bottom && startTile.y < endY; startTile.y++) {
				rowTile.setV(startTile);
				rowPos.setV(startPos);

				if (this.doStaggerY(startTile.y)) {
					rowPos.x += this.columnwidth;
				}

				for (; rowPos.x < right && rowTile.x < endX; rowTile.x++) {
					if (rowTile.x >= 0 && rowTile.y >= 0 && rowTile.y < layer.rows) {
						const idx = (rowTile.y * layerCols + rowTile.x) * 2;
						const gid = data[idx];
						if (gid) {
							const flipMask = data[idx + 1];
							if (!tilesetCache.contains(gid)) {
								tilesetCache = tilesets.getTilesetByGid(gid);
							}
							// standing on its cell, and moved by its
							// tileset's offset: where `drawTile` draws it
							tilesetCache.drawTileRaw(
								renderer,
								tilesetCache.tileoffset.x + rowPos.x,
								tilesetCache.tileoffset.y +
									rowPos.y +
									(this.tileheight - tilesetCache.tileheight),
								gid,
								flipMask,
								hexagonal,
							);
						}
					}
					// the next cell of the line, two columns on: where
					// `tileToPixelCoords` puts it (a side of odd length
					// leaves the tile's width a pixel more than that)
					rowPos.x += this.columnwidth * 2;
				}
				startPos.y += this.rowheight;
			}
			vector2dPool.release(rowTile);
			vector2dPool.release(rowPos);
		}

		vector2dPool.release(startTile);
		vector2dPool.release(startPos);
	}
}
