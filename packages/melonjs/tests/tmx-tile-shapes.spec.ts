/**
 * The shapes drawn on a tile in Tiled's collision editor: a tile object
 * collides as them, where its picture is, stretched, flipped and turned.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	type Body,
	boot,
	createLevelObject,
	Ellipse,
	Line,
	level,
	loader,
	Matrix2d,
	Polygon,
	Renderable,
	registerObjectClass,
	type TMXObject,
	Vector2d,
	video,
} from "../src/index.js";
import TileMap from "../src/level/tiled/TileMap.js";
import MapObject from "../src/level/tiled/TMXObject.js";
import { parse } from "../src/level/tiled/TMXUtils.js";

const TILE = 32;
const FLIP_H = 0x80000000;
const FLIP_V = 0x40000000;
const FLIP_AD = 0x20000000;

/** the shapes on the tiles of the set, by tile id */
const DRAWN: Record<number, object[]> = {
	0: [{ x: 4, y: 8, width: 10, height: 6 }],
	1: [{ x: 16, y: 6, width: 8, height: 8, ellipse: true }],
	2: [{ x: 2, y: 3, width: 20, height: 8, ellipse: true, rotation: 30 }],
	3: [
		{
			x: 6,
			y: 2,
			// an L: concave
			polygon: [
				{ x: 0, y: 0 },
				{ x: 8, y: 0 },
				{ x: 8, y: 16 },
				{ x: 20, y: 16 },
				{ x: 20, y: 24 },
				{ x: 0, y: 24 },
			],
		},
	],
	4: [
		{ x: 0, y: 4, width: 10, height: 4, rotation: 90 },
		{
			x: 20,
			y: 20,
			polyline: [
				{ x: 0, y: 0 },
				{ x: 5, y: 2 },
				{ x: 8, y: 9 },
			],
		},
		{ x: 1, y: 1, point: true },
	],
	5: [{ x: 1, y: 1, point: true }],
	6: [{ x: 5, y: 5, width: 20, height: 10, capsule: true }],
	7: [{ x: 9, y: 9, width: 0, height: 0 }],
};

const setOf = (tiles: unknown) => {
	return {
		firstgid: 1,
		name: "shapes",
		image: "shapes-tiles",
		tilewidth: TILE,
		tileheight: TILE,
		columns: 4,
		tilecount: 16,
		imagewidth: 4 * TILE,
		imageheight: 4 * TILE,
		margin: 0,
		spacing: 0,
		tiles,
	};
};

const mapOf = (objects: object[], orientation = "orthogonal") => {
	return {
		type: "map",
		version: "1.10",
		orientation,
		renderorder: "right-down",
		width: 10,
		height: 10,
		tilewidth: TILE,
		tileheight: orientation === "isometric" ? TILE / 2 : TILE,
		infinite: false,
		tilesets: [
			setOf(
				Object.entries(DRAWN).map(([id, shapes]) => {
					return {
						id: Number(id),
						objectgroup: { type: "objectgroup", objects: shapes },
					};
				}),
			),
		],
		layers: [{ type: "objectgroup", name: "objects", objects }],
	};
};

// the object of a map, with its shapes as what they are
const shapesOf = (map: TileMap, object: object) => {
	// reads the map, tilesets and all
	map.getObjects(false);
	const settings = new MapObject(map, object, 0);
	return Object.assign(settings, {
		shapes: (settings.shapes ?? []) as Polygon[],
	});
};

// the settings a map gives the class of an object
const placed = (object: object, orientation?: string) => {
	return shapesOf(new TileMap("shapes", mapOf([object], orientation)), object);
};

const pointsOf = (shape: Polygon) => {
	return shape.points.map(({ x, y }) => {
		return [
			Math.round((shape.pos.x + x) * 1e6) / 1e6,
			Math.round((shape.pos.y + y) * 1e6) / 1e6,
		];
	});
};

describe("the shapes drawn on a tile in Tiled", () => {
	let app: Application;

	beforeAll(async () => {
		boot();
		app = new Application(320, 240, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
		const canvas = document.createElement("canvas");
		canvas.width = 4 * TILE;
		canvas.height = 4 * TILE;
		await new Promise<void>((resolve) => {
			void loader.load(
				{ name: "shapes-tiles", type: "image", src: canvas.toDataURL() },
				() => {
					resolve();
				},
			);
		});
	});

	afterAll(() => {
		app.destroy();
	});

	it("are the shapes of the objects placed from it", () => {
		const { shapes } = placed({ gid: 1, x: 100, y: 100 });
		expect(shapes).toHaveLength(1);
		expect(pointsOf(shapes[0])).toEqual([
			[4, 8],
			[14, 8],
			[14, 14],
			[4, 14],
		]);
	});

	it("are placed on the body of the tile, in the world", () => {
		const settings = placed({ gid: 1, x: 100, y: 100 });
		const tile = createLevelObject(settings);
		app.world.addChild(tile);
		const bounds = (tile.body as Body).getBounds();
		expect([bounds.width, bounds.height]).toEqual([10, 6]);
		// Tiled places a tile object by its bottom left
		expect([tile.pos.x + bounds.x, tile.pos.y + bounds.y]).toEqual([104, 76]);
		app.world.removeChildNow(tile);
	});

	it("reach a class of the game's as settings.shapes", () => {
		let shapes: unknown[] = [];
		class Rock extends Renderable {
			constructor(x: number, y: number, settings: TMXObject) {
				super(x, y, settings.width, settings.height);
				shapes = settings.shapes ?? [];
			}
		}
		registerObjectClass("ShapesRock", Rock);
		createLevelObject(placed({ gid: 2, x: 0, y: 0, class: "ShapesRock" }));
		expect(shapes).toHaveLength(1);
		expect(shapes[0]).toBeInstanceOf(Ellipse);
	});

	it("leave a tile with none, or nothing that collides, as its whole box", () => {
		for (const gid of [9, 6, 8]) {
			const { shapes } = placed({ gid, x: 0, y: 0 });
			expect(shapes).toHaveLength(1);
			expect(pointsOf(shapes[0])).toEqual([
				[0, 0],
				[32, 0],
				[32, 32],
				[0, 32],
			]);
		}
	});

	it("keep a circle round, and are stretched with the object", () => {
		const [circle] = placed({ gid: 2, x: 0, y: 0 })
			.shapes as object[] as Ellipse[];
		expect([circle.pos.x, circle.pos.y]).toEqual([20, 10]);
		expect([circle.radiusV.x, circle.radiusV.y]).toEqual([4, 4]);
		const [wide] = placed({ gid: 2, x: 0, y: 0, width: 96, height: 64 })
			.shapes as object[] as Ellipse[];
		expect(wide).toBeInstanceOf(Ellipse);
		expect([wide.pos.x, wide.pos.y]).toEqual([60, 20]);
		expect([wide.radiusV.x, wide.radiusV.y]).toEqual([12, 8]);
	});

	it("go round an ellipse that leans", () => {
		const [shape] = placed({ gid: 3, x: 0, y: 0 }).shapes;
		expect(shape).toBeInstanceOf(Polygon);
		// every point is on it: turned back, x²/10² + y²/4² = 1
		for (const [x, y] of pointsOf(shape)) {
			const own = new Vector2d(x - 2, y - 3).rotate(-Math.PI / 6);
			const on = ((own.x - 10) / 10) ** 2 + ((own.y - 4) / 4) ** 2;
			expect(on).toBeCloseTo(1, 4);
		}
	});

	it("cut a concave outline in convex pieces, of the same area", () => {
		const { shapes } = placed({ gid: 4, x: 0, y: 0 });
		expect(shapes.length).toBeGreaterThan(1);
		let area = 0;
		for (const shape of shapes) {
			expect(shape.isConvex()).toBe(true);
			const points = pointsOf(shape);
			area += Math.abs(
				points.reduce((sum, [x, y], i) => {
					const [nx, ny] = points[(i + 1) % points.length];
					return sum + (x * ny - nx * y) / 2;
				}, 0),
			);
		}
		expect(area).toBeCloseTo(8 * 24 + 12 * 8, 3);
	});

	it("take a turned box and a polyline, and leave a point out", () => {
		const { shapes } = placed({ gid: 5, x: 0, y: 0 });
		expect(shapes).toHaveLength(3);
		expect(pointsOf(shapes[0])).toEqual([
			[0, 4],
			[0, 14],
			[-4, 14],
			[-4, 4],
		]);
		expect(shapes[1]).toBeInstanceOf(Line);
		expect(pointsOf(shapes[1])).toEqual([
			[20, 20],
			[25, 22],
		]);
		expect(pointsOf(shapes[2])).toEqual([
			[25, 22],
			[28, 29],
		]);
	});

	it("take a capsule, inside its box", () => {
		const [capsule] = placed({ gid: 7, x: 0, y: 0 }).shapes;
		const bounds = capsule.getBounds();
		expect(bounds.left).toBeCloseTo(5, 3);
		expect(bounds.right).toBeCloseTo(25, 3);
		expect(bounds.top).toBeCloseTo(5, 3);
		expect(bounds.bottom).toBeCloseTo(15, 3);
		expect(capsule.points.length).toBeGreaterThan(4);
	});

	// the picture is right, by the tests of `getRenderable`: the shape has to
	// be where the same transform takes the pixels it was drawn on
	for (const [name, flip] of [
		["not flipped", 0],
		["flipped across", FLIP_H],
		["flipped down", FLIP_V],
		["turned a quarter", FLIP_AD | FLIP_H],
		["flipped every way", FLIP_AD | FLIP_H | FLIP_V],
	] as const) {
		it(`stay on the picture: ${name}`, () => {
			for (const size of [{}, { width: 64, height: 48 }]) {
				for (const rotation of [0, 90, 35]) {
					const settings = placed({
						gid: (flip | 1) >>> 0,
						x: 50,
						y: 60,
						rotation,
						...size,
					});
					const { currentTransform } = createLevelObject(settings);
					const expected = [
						[4, 8],
						[14, 8],
						[14, 14],
						[4, 14],
					].map(([x, y]) => {
						const point = new Vector2d(x, y);
						(currentTransform as unknown as Matrix2d).apply(point);
						return [point.x, point.y];
					});
					const got = pointsOf(settings.shapes[0]);
					for (let i = 0; i < 4; i++) {
						expect(got[i][0]).toBeCloseTo(expected[i][0], 3);
						expect(got[i][1]).toBeCloseTo(expected[i][1], 3);
					}
				}
			}
		});
	}

	it("are not projected on an isometric map, whose tiles stand upright", () => {
		const { shapes } = placed({ gid: 1, x: 0, y: 0 }, "isometric");
		expect(pointsOf(shapes[0])).toEqual([
			[4, 8],
			[14, 8],
			[14, 14],
			[4, 14],
		]);
	});

	it("are read from a TMX file too", () => {
		const xml = new DOMParser().parseFromString(
			`<map version="1.10" orientation="orthogonal" renderorder="right-down" width="10" height="10" tilewidth="32" tileheight="32" infinite="0">
 <tileset firstgid="1" name="shapes" tilewidth="32" tileheight="32" tilecount="16" columns="4">
  <image source="shapes-tiles" width="128" height="128"/>
  <tile id="0"><objectgroup draworder="index" id="2"><object id="1" x="4" y="8" width="10" height="6"/><object id="2" x="16" y="6" width="8" height="8"><ellipse/></object></objectgroup></tile>
 </tileset>
 <objectgroup id="3" name="objects"><object id="1" gid="1" x="100" y="100" width="32" height="32"/></objectgroup>
</map>`,
			"text/xml",
		);
		const map = new TileMap("shapes-tmx", (parse(xml) as { map: object }).map);
		const { shapes } = shapesOf(map, { gid: 1, x: 100, y: 100 });
		expect(shapes).toHaveLength(2);
		expect(pointsOf(shapes[0])).toEqual([
			[4, 8],
			[14, 8],
			[14, 14],
			[4, 14],
		]);
		expect(shapes[1]).toBeInstanceOf(Ellipse);
	});

	it("are there in a level loaded into the world", async () => {
		void loader.load({
			name: "shapes-level",
			type: "tmx",
			data: mapOf([{ id: 7, gid: 1, x: 100, y: 100 }]),
		} as never);
		await new Promise<void>((onLoaded) => {
			level.load("shapes-level", { container: app.world, onLoaded });
		});
		const [tile] = app.world.getChildByProp("id", 7);
		expect((tile.body as Body).getBounds().width).toBe(10);
	});
});
