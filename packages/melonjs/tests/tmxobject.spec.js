import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Application, boot, video } from "../src/index.js";
import TMXObject from "../src/level/tiled/TMXObject.js";

// minimal mock map to satisfy TMXObject constructor
function mockMap(orientation = "orthogonal") {
	return {
		orientation,
		isEditor: true, // skip adjustPosition
		tilesets: {
			getTilesetByGid: () => {
				return null;
			},
		},
	};
}

describe("TMXObject", () => {
	let app;
	beforeAll(async () => {
		boot();
		app = new Application(128, 128, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
		});
		await app.init();
	});

	afterAll(() => {
		// release the WebGL context this describe owns — browsers cap
		// live contexts, and a leak surfaces as UNRELATED specs failing
		app?.destroy();
	});

	describe("shape detection", () => {
		it("should detect rectangle (default, no shape marker)", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "rect", x: 0, y: 0, width: 64, height: 32 },
				0,
			);
			expect(obj.isEllipse).toEqual(false);
			expect(obj.isCapsule).toEqual(false);
			expect(obj.isPoint).toEqual(false);
			expect(obj.isPolygon).toEqual(false);
			expect(obj.isPolyLine).toEqual(false);
		});

		it("should detect ellipse", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "ell", x: 0, y: 0, width: 64, height: 32, ellipse: true },
				0,
			);
			expect(obj.isEllipse).toEqual(true);
			expect(obj.isCapsule).toEqual(false);
		});

		it("should detect capsule", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "cap", x: 0, y: 0, width: 64, height: 32, capsule: true },
				0,
			);
			expect(obj.isCapsule).toEqual(true);
			expect(obj.isEllipse).toEqual(false);
			expect(obj.isPolygon).toEqual(false);
		});

		it("should detect capsule from XML-parsed empty object", () => {
			// XML parser sets capsule to {} (empty parsed element)
			const obj = new TMXObject(
				mockMap(),
				{ name: "cap", x: 0, y: 0, width: 64, height: 32, capsule: {} },
				0,
			);
			expect(obj.isCapsule).toEqual(true);
		});

		it("should detect point", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "pt", x: 10, y: 20, point: true },
				0,
			);
			expect(obj.isPoint).toEqual(true);
		});

		it("should detect polygon", () => {
			const obj = new TMXObject(
				mockMap(),
				{
					name: "poly",
					x: 0,
					y: 0,
					polygon: [
						{ x: 0, y: 0 },
						{ x: 64, y: 0 },
						{ x: 64, y: 32 },
					],
				},
				0,
			);
			expect(obj.isPolygon).toEqual(true);
		});

		it("should detect polyline", () => {
			const obj = new TMXObject(
				mockMap(),
				{
					name: "line",
					x: 0,
					y: 0,
					polyline: [
						{ x: 0, y: 0 },
						{ x: 100, y: 0 },
					],
				},
				0,
			);
			expect(obj.isPolyLine).toEqual(true);
		});
	});

	describe("parseTMXShapes", () => {
		it("should create a polygon for rectangle", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 64, height: 32 },
				0,
			);
			expect(obj.shapes).toBeDefined();
			expect(obj.shapes.length).toEqual(1);
			expect(obj.shapes[0].type).toEqual("Polygon");
			expect(obj.shapes[0].points.length).toEqual(4);
		});

		it("should create an ellipse shape", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 64, height: 32, ellipse: true },
				0,
			);
			expect(obj.shapes.length).toEqual(1);
			expect(obj.shapes[0].type).toEqual("Ellipse");
		});

		it("should create a RoundRect for capsule", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 100, height: 40, capsule: true },
				0,
			);
			expect(obj.shapes.length).toEqual(1);
			expect(obj.shapes[0].type).toEqual("RoundRect");
			expect(obj.shapes[0].radius).toEqual(20); // min(100, 40) / 2
		});

		it("should create a horizontal capsule (width > height)", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 120, height: 40, capsule: true },
				0,
			);
			expect(obj.shapes[0].radius).toEqual(20); // 40 / 2
			expect(obj.shapes[0].width).toEqual(120);
			expect(obj.shapes[0].height).toEqual(40);
		});

		it("should create a vertical capsule (height > width)", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 30, height: 80, capsule: true },
				0,
			);
			expect(obj.shapes[0].radius).toEqual(15); // 30 / 2
		});

		it("should create a square capsule (circle-like)", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 50, height: 50, capsule: true },
				0,
			);
			expect(obj.shapes[0].radius).toEqual(25); // 50 / 2
		});

		it("capsule shape should be convex", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 100, height: 40, capsule: true },
				0,
			);
			expect(obj.shapes[0].isConvex()).toEqual(true);
		});

		it("capsule shape should have more than 4 vertices", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 100, height: 40, capsule: true },
				0,
			);
			expect(obj.shapes[0].points.length).toBeGreaterThan(4);
		});

		it("should create a polygon for convex polygon object", () => {
			const obj = new TMXObject(
				mockMap(),
				{
					name: "",
					x: 0,
					y: 0,
					polygon: [
						{ x: 0, y: 0 },
						{ x: 64, y: 0 },
						{ x: 64, y: 32 },
						{ x: 0, y: 32 },
					],
				},
				0,
			);
			expect(obj.shapes.length).toEqual(1);
			expect(obj.shapes[0].type).toEqual("Polygon");
		});

		it("should create line segments for polyline", () => {
			const obj = new TMXObject(
				mockMap(),
				{
					name: "",
					x: 0,
					y: 0,
					polyline: [
						{ x: 0, y: 0 },
						{ x: 50, y: 0 },
						{ x: 100, y: 50 },
					],
				},
				0,
			);
			// 3 points = 2 segments
			expect(obj.shapes.length).toEqual(2);
			// Line extends Polygon, type is "Polygon"
			expect(obj.shapes[0].type).toEqual("Polygon");
		});

		it("should create a point shape", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 10, y: 20, point: true },
				0,
			);
			expect(obj.shapes.length).toEqual(1);
			expect(obj.shapes[0].type).toEqual("Point");
		});

		it("should split a concave polygon into convex pieces, without a warning", () => {
			const warn = vi.spyOn(console, "warn");
			// L-shaped concave polygon
			const obj = new TMXObject(
				mockMap(),
				{
					name: "",
					x: 0,
					y: 0,
					polygon: [
						{ x: 0, y: 0 },
						{ x: 100, y: 0 },
						{ x: 100, y: 50 },
						{ x: 50, y: 50 },
						{ x: 50, y: 100 },
						{ x: 0, y: 100 },
					],
				},
				0,
			);
			// two convex pieces, where it used to be four triangles
			expect(obj.shapes.length).toEqual(2);
			const outline = obj.shapes[0]._sourcePolygon;
			expect(outline.points.length).toEqual(6);
			let area = 0;
			for (const shape of obj.shapes) {
				expect(shape.type).toEqual("Polygon");
				expect(shape.isConvex()).toEqual(true);
				expect(shape._sourcePolygon).toBe(outline);
				const p = shape.points;
				for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
					area += (p[j].x * p[i].y - p[i].x * p[j].y) / 2;
				}
			}
			expect(Math.abs(area)).toBeCloseTo(7500, 6);
			expect(warn).not.toHaveBeenCalled();
			warn.mockRestore();
		});

		it("should turn a concave polygon's pieces, and its outline, by the object's rotation", () => {
			const obj = new TMXObject(
				mockMap(),
				{
					name: "",
					x: 0,
					y: 0,
					rotation: 90,
					polygon: [
						{ x: 0, y: 0 },
						{ x: 100, y: 0 },
						{ x: 100, y: 50 },
						{ x: 50, y: 50 },
						{ x: 50, y: 100 },
						{ x: 0, y: 100 },
					],
				},
				0,
			);
			// a quarter turn takes (100, 0) to (0, 100)
			const outline = obj.shapes[0]._sourcePolygon;
			expect(outline.points[1].x).toBeCloseTo(0, 6);
			expect(outline.points[1].y).toBeCloseTo(100, 6);
			for (const shape of obj.shapes) {
				for (const p of shape.points) {
					expect(
						outline.points.some((q) => {
							return Math.abs(q.x - p.x) < 1e-9 && Math.abs(q.y - p.y) < 1e-9;
						}),
					).toBe(true);
				}
			}
		});

		it("should apply rotation to rectangle shape", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 100, height: 50, rotation: 45 },
				0,
			);
			expect(obj.shapes.length).toEqual(1);
			// rotated polygon — vertices should not be axis-aligned
			const pts = obj.shapes[0].points;
			// point[1] should not be at (100, 0) after 45° rotation
			expect(pts[1].y).not.toEqual(0);
		});

		it("should apply rotation to capsule shape", () => {
			const obj = new TMXObject(
				mockMap(),
				{
					name: "",
					x: 0,
					y: 0,
					width: 100,
					height: 40,
					rotation: 90,
					capsule: true,
				},
				0,
			);
			expect(obj.shapes.length).toEqual(1);
			const [capsule] = obj.shapes;
			expect(capsule.type).toEqual("RoundRect");
			// a quarter turn about its corner: from -40 to 0 across, 0 to 100 down
			expect(capsule.contains(-20, 90)).toEqual(true);
			expect(capsule.contains(50, 20)).toEqual(false);
		});

		it("should apply rotation to ellipse shape", () => {
			const obj = new TMXObject(
				mockMap(),
				{
					name: "",
					x: 0,
					y: 0,
					width: 80,
					height: 40,
					rotation: 30,
					ellipse: true,
				},
				0,
			);
			expect(obj.shapes.length).toEqual(1);
			const [ellipse] = obj.shapes;
			expect(ellipse.type).toEqual("Ellipse");
			expect(ellipse.angle).toBeCloseTo(Math.PI / 6, 6);
			// Tiled turns an object about its position: the centre, (40, 20)
			// from it, turns too
			expect(ellipse.pos.x).toBeCloseTo(40 * Math.sqrt(0.75) - 10, 4);
			expect(ellipse.pos.y).toBeCloseTo(20 + 20 * Math.sqrt(0.75), 4);
		});

		it("should apply rotation to polyline segments", () => {
			const obj = new TMXObject(
				mockMap(),
				{
					name: "",
					x: 0,
					y: 0,
					rotation: 90,
					polyline: [
						{ x: 0, y: 0 },
						{ x: 100, y: 0 },
					],
				},
				0,
			);
			expect(obj.shapes.length).toEqual(1);
			// after 90° rotation, point at (100, 0) should be near (0, 100)
			const pts = obj.shapes[0].points;
			expect(pts[1].x).toBeCloseTo(0, 0);
			expect(pts[1].y).toBeCloseTo(100, 0);
		});

		describe("on isometric maps", () => {
			// where Tiled draws a point (x, y) of an object relative to the
			// object position: (x - y) * tilewidth / (2 * tileheight), (x + y) / 2
			const project = (tw, th, x, y) => {
				return [((x - y) * tw) / (2 * th), (x + y) / 2];
			};
			const isoMap = (tilewidth, tileheight) => {
				return { ...mockMap("isometric"), tilewidth, tileheight };
			};
			const expectPoints = (shape, expected) => {
				const pts = shape.points.map((p) => {
					return [p.x + shape.pos.x, p.y + shape.pos.y];
				});
				expect(pts.length).toEqual(expected.length);
				for (let i = 0; i < pts.length; i++) {
					expect(pts[i][0]).toBeCloseTo(expected[i][0], 6);
					expect(pts[i][1]).toBeCloseTo(expected[i][1], 6);
				}
			};

			for (const [tw, th] of [
				[64, 32],
				[128, 32],
				[186, 108],
				[32, 32],
			]) {
				it(`should project a rectangle with ${tw}x${th} tiles`, () => {
					const obj = new TMXObject(
						isoMap(tw, th),
						{ name: "", x: 0, y: 0, width: 96, height: 48 },
						0,
					);
					expectPoints(obj.shapes[0], [
						project(tw, th, 0, 0),
						project(tw, th, 96, 0),
						project(tw, th, 96, 48),
						project(tw, th, 0, 48),
					]);
				});

				it(`should project a polygon with ${tw}x${th} tiles`, () => {
					const obj = new TMXObject(
						isoMap(tw, th),
						{
							name: "",
							x: 0,
							y: 0,
							polygon: [
								{ x: 0, y: 0 },
								{ x: 60, y: 10 },
								{ x: 20, y: 70 },
							],
						},
						0,
					);
					expectPoints(obj.shapes[0], [
						project(tw, th, 0, 0),
						project(tw, th, 60, 10),
						project(tw, th, 20, 70),
					]);
				});

				it(`should project polyline segments with ${tw}x${th} tiles`, () => {
					const obj = new TMXObject(
						isoMap(tw, th),
						{
							name: "",
							x: 0,
							y: 0,
							polyline: [
								{ x: 0, y: 0 },
								{ x: 50, y: 0 },
								{ x: 50, y: 40 },
							],
						},
						0,
					);
					expectPoints(obj.shapes[0], [
						project(tw, th, 0, 0),
						project(tw, th, 50, 0),
					]);
					expectPoints(obj.shapes[1], [
						project(tw, th, 50, 0),
						project(tw, th, 50, 40),
					]);
				});
			}

			describe("ellipses", () => {
				// where Tiled puts the point at angle t of the ellipse inside
				// the object's box, the box turned by `rotation` about the
				// object's position
				const onEllipse = (tw, th, w, h, t, rotation = 0) => {
					const x = w / 2 + (w / 2) * Math.cos(t);
					const y = h / 2 + (h / 2) * Math.sin(t);
					const c = Math.cos(rotation);
					const s = Math.sin(rotation);
					return project(tw, th, x * c - y * s, x * s + y * c);
				};
				const ellipse = (map, w, h, rotation = 0) => {
					return new TMXObject(
						map,
						{
							name: "",
							x: 0,
							y: 0,
							width: w,
							height: h,
							rotation,
							ellipse: true,
						},
						0,
					);
				};

				for (const [tw, th] of [
					[64, 32],
					[128, 32],
					[186, 108],
				]) {
					it.each([[0], [30]])(
						`projects a circle turned by %s degrees with ${tw}x${th} tiles, as an ellipse`,
						(degrees) => {
							const rotation = (degrees * Math.PI) / 180;
							const shape = ellipse(isoMap(tw, th), 100, 100, degrees)
								.shapes[0];
							expect(shape.type).toEqual("Ellipse");
							// every point of the projected circle lies on it
							for (let k = 0; k < 16; k++) {
								const [x, y] = onEllipse(
									tw,
									th,
									100,
									100,
									(k * Math.PI) / 8,
									rotation,
								);
								const u = (x - shape.pos.x) / shape.radiusV.x;
								const v = (y - shape.pos.y) / shape.radiusV.y;
								expect(u * u + v * v).toBeCloseTo(1, 6);
							}
						},
					);

					it(`projects any other ellipse with ${tw}x${th} tiles, as a polygon on it`, () => {
						const shape = ellipse(isoMap(tw, th), 216, 108).shapes[0];
						expect(shape.type).toEqual("Polygon");
						const expected = [];
						for (let k = 0; k < 16; k++) {
							expected.push(onEllipse(tw, th, 216, 108, (k * Math.PI) / 8));
						}
						expectPoints(shape, expected);
					});
				}

				it("turns any other ellipse with the object before projecting it", () => {
					const rotation = Math.PI / 6;
					const shape = ellipse(isoMap(186, 108), 216, 108, 30).shapes[0];
					const expected = [];
					for (let k = 0; k < 16; k++) {
						expected.push(
							onEllipse(186, 108, 216, 108, (k * Math.PI) / 8, rotation),
						);
					}
					expectPoints(shape, expected);
				});

				it("leaves an ellipse on an orthogonal map as it was", () => {
					const shape = ellipse(mockMap(), 216, 108).shapes[0];
					expect(shape.type).toEqual("Ellipse");
					expect(shape.pos.x).toEqual(108);
					expect(shape.pos.y).toEqual(54);
					expect(shape.radiusV.x).toEqual(108);
					expect(shape.radiusV.y).toEqual(54);
				});
			});
		});
	});

	describe("basic properties", () => {
		it("should set position and dimensions", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "test", x: 10, y: 20, width: 100, height: 50 },
				5,
			);
			expect(obj.x).toEqual(10);
			expect(obj.y).toEqual(20);
			expect(obj.width).toEqual(100);
			expect(obj.height).toEqual(50);
			expect(obj.z).toEqual(5);
			expect(obj.name).toEqual("test");
		});

		it("should set rotation in radians", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 10, height: 10, rotation: 90 },
				0,
			);
			expect(obj.rotation).toBeCloseTo(Math.PI / 2);
		});

		it("should default rotation to 0", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, width: 10, height: 10 },
				0,
			);
			expect(obj.rotation).toEqual(0);
		});

		it("should set class from class attribute", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, class: "enemy" },
				0,
			);
			expect(obj.class).toEqual("enemy");
		});

		it("should fall back class to type (Tiled 1.10+)", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, type: "platform" },
				0,
			);
			expect(obj.class).toEqual("platform");
		});

		it("should set opacity (Tiled 1.12+)", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, opacity: 0.5 },
				0,
			);
			expect(obj.opacity).toEqual(0.5);
		});

		it("should default opacity to 1", () => {
			const obj = new TMXObject(mockMap(), { name: "", x: 0, y: 0 }, 0);
			expect(obj.opacity).toEqual(1);
		});

		it("should set visible flag", () => {
			const obj = new TMXObject(
				mockMap(),
				{ name: "", x: 0, y: 0, visible: 0 },
				0,
			);
			expect(obj.visible).toEqual(false);
		});
	});
});
