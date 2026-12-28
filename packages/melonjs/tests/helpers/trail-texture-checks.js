/**
 * A `Trail` drawn with a texture: which part of the image each segment draws,
 * where it lands, and what tints and fades it. The same checks for each
 * renderer, an application at a time: see `trail-texture-canvas.spec.js` and
 * `trail-texture-webgl.spec.js`.
 */
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { NoiseTexture2d, TextureAtlas, Trail, video } from "../../src/index.js";
import { imgList } from "../../src/loader/cache.js";
import { drawIn, makeApp } from "./tile-layer-compare.js";

const WIDTH = 160;
const HEIGHT = 120;
// the texture: red over green on its left half, blue on its right half
const TEX_W = 16;
const TEX_H = 8;
// where the same picture sits in the atlas page, which is magenta around it
const AT_X = 16;
const AT_Y = 8;
const BACKGROUND = [16, 24, 48];

const paint = (ctx, x, y) => {
	ctx.fillStyle = "#ff0000";
	ctx.fillRect(x, y, TEX_W / 2, TEX_H / 2);
	ctx.fillStyle = "#00ff00";
	ctx.fillRect(x, y + TEX_H / 2, TEX_W / 2, TEX_H / 2);
	ctx.fillStyle = "#0000ff";
	ctx.fillRect(x + TEX_W / 2, y, TEX_W / 2, TEX_H);
};

const makeImage = () => {
	const canvas = document.createElement("canvas");
	canvas.width = TEX_W;
	canvas.height = TEX_H;
	paint(canvas.getContext("2d"), 0, 0);
	return canvas;
};

// two pages, as a multipack atlas has: the region is on the second one. Their
// images are `scale` times the size the atlas gives, as one exported for
// another screen density is
const makeAtlas = (rotated = false, scale = 1) => {
	const page = (image, frames) => {
		const canvas = document.createElement("canvas");
		const w = AT_X + TEX_W;
		const h = AT_Y + TEX_H;
		canvas.width = w * scale;
		canvas.height = h * scale;
		const ctx = canvas.getContext("2d");
		ctx.scale(scale, scale);
		ctx.fillStyle = "#ff00ff";
		ctx.fillRect(0, 0, w, h);
		return {
			canvas,
			ctx,
			json: {
				frames,
				meta: {
					app: "texturepacker",
					image,
					size: { w, h },
					scale: "1",
				},
			},
		};
	};
	const frame = (filename) => {
		return {
			filename,
			frame: { x: AT_X, y: AT_Y, w: TEX_W, h: TEX_H },
			rotated,
			trimmed: false,
			spriteSourceSize: { x: 0, y: 0, w: TEX_W, h: TEX_H },
			sourceSize: { w: TEX_W, h: TEX_H },
		};
	};
	const first = page("trail-first", [frame("other")]);
	const second = page("trail-second", [frame("ribbon")]);
	paint(second.ctx, AT_X, AT_Y);
	// each page finds its image by name
	imgList["trail-first"] = first.canvas;
	imgList["trail-second"] = second.canvas;
	return new TextureAtlas([first.json, second.json]);
};

/**
 * The checks of a textured trail, on one renderer.
 * @param {number} backend - `video.CANVAS` or `video.WEBGL`
 * @param {string} type - the `renderer.type` expected
 */
export function trailTextureChecks(backend, type) {
	describe(`a textured Trail (${type})`, () => {
		let app;

		beforeAll(async () => {
			app = await makeApp(backend, type, WIDTH, HEIGHT);
		});
		afterEach(() => {
			vi.restoreAllMocks();
			app?.world.reset();
		});
		afterAll(() => {
			return app?.destroy();
		});

		it("has no texture by default, and stretches one", () => {
			const trail = new Trail();
			expect(trail._image).toBeNull();
			expect(trail.textureMode).toBe("stretch");
			trail.destroy();
		});

		it("takes an image, a loader key, or a region of an atlas", (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			const image = makeImage();
			const fromImage = new Trail({ texture: image });
			expect(fromImage._image).toBe(image);
			expect(fromImage._frame).toMatchObject({ width: TEX_W, height: TEX_H });

			imgList["trail-texture"] = image;
			const fromKey = new Trail({ texture: "trail-texture" });
			expect(fromKey._image).toBe(image);
			delete imgList["trail-texture"];

			const atlas = makeAtlas();
			const fromAtlas = new Trail({ texture: atlas, region: "ribbon" });
			expect(fromAtlas._image).toBe(
				atlas.getTexture(atlas.getRegion("ribbon")),
			);
			expect(fromAtlas._image).not.toBe(atlas.getTexture());
			expect(fromAtlas._frame).toMatchObject({ width: TEX_W, height: TEX_H });

			// a texture that has no regions takes none
			const noise = new NoiseTexture2d({ width: 8, height: 8 });
			expect(new Trail({ texture: noise, region: "ribbon" })._image).toBe(
				noise.getTexture(),
			);

			// the whole page, without a region
			expect(new Trail({ texture: atlas })._frame.width).toBe(AT_X + TEX_W);
		});

		it("refuses what it cannot draw", (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			expect(() => {
				return new Trail({ textureMode: "repeat" });
			}).toThrow(/textureMode/);
			// set later, too: it keeps the one it had
			const trail = new Trail({ textureMode: "fit" });
			expect(() => {
				trail.textureMode = "Tile";
			}).toThrow(/textureMode/);
			expect(trail.textureMode).toBe("fit");
			expect(() => {
				return new Trail({ texture: "no-such-image" });
			}).toThrow(/not found/);
			expect(() => {
				return new Trail({ texture: makeAtlas(), region: "nope" });
			}).toThrow(/not found/);
			expect(() => {
				return new Trail({ texture: makeAtlas(true), region: "ribbon" });
			}).toThrow(/turned/);
		});

		it("sets and removes its texture, and leaves the image alone", () => {
			const image = makeImage();
			const trail = new Trail();
			expect(trail.setTexture(image)).toBe(trail);
			expect(trail._image).toBe(image);
			trail.setTexture(null);
			expect(trail._image).toBeNull();
			trail.setTexture(image);
			trail.destroy();
			expect(trail._image).toBeNull();
			expect(image.width).toBe(TEX_W);
		});

		/**
		 * a level ribbon 20 pixels wide along y = 60, from x = 20 (the tail) to
		 * `head`, a point every 10 pixels, drawn as it is from end to end
		 */
		const ribbon = (settings = {}, head = 100, points = undefined) => {
			const trail = new Trail({
				width: 20,
				widthCurve: [1, 1],
				gradient: ["#ffffff", "#ffffff"],
				length: 50,
				lifetime: 1000,
				minDistance: 0,
				...settings,
			});
			if (points !== undefined) {
				for (const [x, y] of points) {
					trail.addPoint(x, y);
				}
			} else {
				for (let x = 20; x <= head; x += 10) {
					trail.addPoint(x, 60);
				}
			}
			app.world.addChild(trail, settings.z ?? 1);
			return trail;
		};

		/** draw a frame, then read pixels off it */
		const frame = async () => {
			app.world.sortNow();
			const { frame } = await drawIn(app, [], undefined);
			return (x, y) => {
				const o = (y * WIDTH + x) * 4;
				return Array.from(frame.data.subarray(o, o + 3));
			};
		};

		const close = (pixel, [r, g, b], tolerance = 6) => {
			expect(Math.abs(pixel[0] - r)).toBeLessThanOrEqual(tolerance);
			expect(Math.abs(pixel[1] - g)).toBeLessThanOrEqual(tolerance);
			expect(Math.abs(pixel[2] - b)).toBeLessThanOrEqual(tolerance);
		};

		/**
		 * the ribbon as it is drawn: the pairs of vertices of the only mesh of
		 * the frame, oldest first, with where in the image they are, in pixels
		 */
		const drawn = () => {
			const calls = vi.spyOn(app.renderer, "drawMesh");
			return () => {
				expect(calls).toHaveBeenCalledTimes(1);
				const { vertices, uvs, vertexCount, texture } = calls.mock.calls[0][0];
				const { width, height } = texture.getTexture();
				const pairs = [];
				for (let v = 0; v < vertexCount; v += 2) {
					expect(uvs[v * 2]).toBe(uvs[v * 2 + 2]);
					pairs.push({
						left: [vertices[v * 3], vertices[v * 3 + 1]],
						right: [vertices[v * 3 + 3], vertices[v * 3 + 4]],
						u: uvs[v * 2] * width,
						top: uvs[v * 2 + 1] * height,
						bottom: uvs[v * 2 + 3] * height,
					});
				}
				return pairs;
			};
		};

		/** each piece starts where the one before it ends, on both edges */
		const expectJoined = (pairs) => {
			for (let i = 1; i < pairs.length - 1; i += 2) {
				for (const edge of ["left", "right"]) {
					expect(pairs[i + 1][edge][0]).toBeCloseTo(pairs[i][edge][0], 3);
					expect(pairs[i + 1][edge][1]).toBeCloseTo(pairs[i][edge][1], 3);
				}
			}
		};

		it("draws a trail without a texture as before: fills, and no mesh", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			const trail = ribbon({ gradient: ["#ff0000", "#ff0000"] });
			expect(trail._points[0]).toMatchObject({ x: 20, y: 60, age: 0 });
			const drawMesh = vi.spyOn(app.renderer, "drawMesh");
			const fill = vi.spyOn(app.renderer, "fill");
			const at = await frame();
			expect(drawMesh).not.toHaveBeenCalled();
			expect(fill).toHaveBeenCalledTimes(trail._points.length - 1);
			close(at(60, 60), [255, 0, 0]);
			close(at(60, 40), BACKGROUND);
		});

		it("stretches the texture from the head to the tail, across the width", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			ribbon({ texture: makeImage() });
			const ribbonDrawn = drawn();
			const at = await frame();
			// U: the left of the image at the head, its right at the tail
			// V: the top of the image on the left of the way the trail goes
			close(at(90, 55), [255, 0, 0]);
			close(at(90, 65), [0, 255, 0]);
			close(at(70, 55), [255, 0, 0]);
			close(at(50, 60), [0, 0, 255]);
			close(at(30, 60), [0, 0, 255]);
			// no further than the ribbon
			close(at(90, 45), BACKGROUND);
			close(at(90, 75), BACKGROUND);
			close(at(110, 60), BACKGROUND);
			close(at(10, 60), BACKGROUND);

			// one piece per segment, the whole image between them, less half a
			// pixel of it at the most
			const pairs = ribbonDrawn();
			expect(pairs.length).toBe(16);
			expectJoined(pairs);
			// the oldest segment first, which ends on the right of the image
			expect(pairs[0].u).toBeGreaterThanOrEqual(TEX_W - 0.5);
			expect(pairs[0].u).toBeLessThanOrEqual(TEX_W);
			expect(pairs[15].u).toBeGreaterThanOrEqual(0);
			expect(pairs[15].u).toBeLessThanOrEqual(0.5);
			for (const { top, bottom } of pairs) {
				expect(top).toBeGreaterThanOrEqual(0);
				expect(bottom).toBeLessThanOrEqual(TEX_H);
				expect(bottom - top).toBeGreaterThanOrEqual(TEX_H - 1);
			}
		});

		it("leaves no gap on the outside of a turn, nor a step where it narrows", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			// half a circle of radius 30 in eight points, 30 wide: its outer
			// edge is 45 away from the middle
			const turn = [];
			for (let i = 0; i <= 8; i++) {
				const a = Math.PI + (Math.PI * i) / 8;
				turn.push([80 + 30 * Math.cos(a), 80 + 30 * Math.sin(a)]);
			}
			const solid = document.createElement("canvas");
			solid.width = 16;
			solid.height = 16;
			const paintbrush = solid.getContext("2d");
			paintbrush.fillStyle = "#ff0000";
			paintbrush.fillRect(0, 0, 16, 16);
			const wide = ribbon({ texture: solid, width: 30 }, 0, turn);
			const ribbonDrawn = drawn();
			const at = await frame();
			expectJoined(ribbonDrawn());
			for (let i = 4; i <= 60; i++) {
				const a = Math.PI + (Math.PI * i) / 64;
				const x = Math.round(80 + 41 * Math.cos(a));
				const y = Math.round(80 + 41 * Math.sin(a));
				expect(at(x, y)[0], `at ${x}, ${y}`).toBeGreaterThan(180);
			}
			app.world.removeChildNow(wide);

			vi.restoreAllMocks();
			ribbon({ texture: solid, widthCurve: [1, 0] }, 0, turn);
			const narrowing = drawn();
			await frame();
			expectJoined(narrowing());
		});

		it("follows the way the trail goes", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			// downwards: the head at the bottom, the top of the image on the right
			const down = ribbon({ texture: makeImage() }, 0, [
				[80, 20],
				[80, 40],
				[80, 60],
				[80, 80],
				[80, 100],
			]);
			let at = await frame();
			close(at(85, 90), [255, 0, 0]);
			close(at(75, 90), [0, 255, 0]);
			close(at(80, 40), [0, 0, 255]);
			close(at(95, 90), BACKGROUND);
			app.world.removeChildNow(down);

			// to the left: the head on the left, the top of the image below
			ribbon({ texture: makeImage() }, 0, [
				[140, 60],
				[120, 60],
				[100, 60],
				[80, 60],
				[60, 60],
			]);
			at = await frame();
			close(at(70, 65), [255, 0, 0]);
			close(at(70, 55), [0, 255, 0]);
			close(at(120, 60), [0, 0, 255]);
		});

		it("stretches by the length of the ribbon, not by its points", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			// four short segments, then a long one: the middle of the image is
			// at the middle of the ribbon, x = 95
			ribbon({ texture: makeImage() }, 0, [
				[20, 60],
				[30, 60],
				[40, 60],
				[50, 60],
				[170, 60],
			]);
			const at = await frame();
			close(at(100, 55), [255, 0, 0]);
			close(at(150, 65), [0, 255, 0]);
			close(at(90, 60), [0, 0, 255]);
			close(at(25, 60), [0, 0, 255]);
		});

		it("narrows as its widthCurve says", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			ribbon({ texture: makeImage(), widthCurve: [1, 0] });
			const at = await frame();
			// 8 pixels off the middle: inside at the head, outside near the tail
			close(at(95, 52), [255, 0, 0]);
			close(at(35, 52), BACKGROUND);
			close(at(35, 60), [0, 0, 255]);
		});

		it("stretches a texture too thin to repeat", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			// a column of pixels: a repeat would be a third of a pixel long
			const column = document.createElement("canvas");
			column.width = 1;
			column.height = 64;
			// (WebGPU takes no canvas that never had a context)
			column.getContext("2d");
			ribbon({ texture: column, textureMode: "tile" });
			const ribbonDrawn = drawn();
			await frame();
			expect(ribbonDrawn().length).toBe(16);
		});

		it("leaves no gap between the segments", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			ribbon({ texture: makeImage(), gradient: ["#ffffff", "#ffffff"] });
			const at = await frame();
			for (let x = 21; x < 100; x++) {
				expect(at(x, 60)).not.toEqual(BACKGROUND);
			}
		});

		it("draws a region of an atlas, and nothing around it", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			ribbon({ texture: makeAtlas(), region: "ribbon" });
			const ribbonDrawn = drawn();
			const at = await frame();
			close(at(90, 55), [255, 0, 0]);
			close(at(90, 65), [0, 255, 0]);
			close(at(40, 60), [0, 0, 255]);
			// no magenta at its edges, from the page around the region
			for (const [x, y] of [
				[60, 51],
				[60, 68],
				[22, 60],
			]) {
				const [red, , blue] = at(x, y);
				expect(Math.min(red, blue), `at ${x}, ${y}`).toBeLessThan(40);
			}
			for (const { u, top, bottom } of ribbonDrawn()) {
				expect(u).toBeGreaterThan(AT_X);
				expect(u).toBeLessThan(AT_X + TEX_W);
				expect(top).toBeGreaterThan(AT_Y);
				expect(bottom).toBeLessThan(AT_Y + TEX_H);
			}
		});

		it("draws the same region from an image of another size than its atlas gives", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			for (const scale of [0.5, 2]) {
				const trail = ribbon({
					texture: makeAtlas(false, scale),
					region: "ribbon",
				});
				const at = await frame();
				close(at(90, 55), [255, 0, 0]);
				close(at(90, 65), [0, 255, 0]);
				close(at(40, 60), [0, 0, 255]);
				// no magenta at its edges, from the page around the region
				for (const [x, y] of [
					[60, 51],
					[60, 68],
					[22, 60],
				]) {
					const [red, , blue] = at(x, y);
					expect(Math.min(red, blue), `at ${x}, ${y}`).toBeLessThan(40);
				}
				app.world.removeChildNow(trail);
			}
		});

		it("tiles the texture at its own proportions, held where it was laid", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			// 20 wide, and the image twice as long as it is high: every 40 pixels
			const trail = ribbon({
				texture: makeAtlas(),
				region: "ribbon",
				textureMode: "tile",
			});
			const check = (at) => {
				close(at(90, 55), [255, 0, 0]);
				close(at(90, 65), [0, 255, 0]);
				close(at(70, 60), [0, 0, 255]);
				close(at(50, 55), [255, 0, 0]);
				close(at(30, 60), [0, 0, 255]);
			};
			check(await frame());
			// the trail moves on, and loses its oldest point: nothing slides
			trail.addPoint(110, 60);
			trail.addPoint(120, 60);
			trail._points.shift();
			const at = await frame();
			check(at);
			close(at(110, 60), [0, 0, 255]);
			close(at(22, 60), BACKGROUND);
		});

		it("fits a whole number of repeats between the head and the tail", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			// 100 pixels long, a repeat every 40: three of them, 33.3 each
			ribbon({ texture: makeImage(), textureMode: "fit" }, 120);
			const ribbonDrawn = drawn();
			const at = await frame();
			close(at(112, 55), [255, 0, 0]);
			close(at(95, 60), [0, 0, 255]);
			close(at(78, 55), [255, 0, 0]);
			close(at(62, 60), [0, 0, 255]);
			close(at(45, 65), [0, 255, 0]);
			close(at(28, 60), [0, 0, 255]);
			// from one edge of the image at the head to the other at the tail
			const pairs = ribbonDrawn();
			expectJoined(pairs);
			expect(pairs[0].u).toBeGreaterThanOrEqual(TEX_W - 0.5);
			expect(pairs[pairs.length - 1].u).toBeLessThanOrEqual(0.5);
			// U goes down along a piece, and back up where the image starts again
			const restarts = pairs.filter(({ u }, i) => {
				return i > 0 && u > pairs[i - 1].u + 1;
			});
			expect(restarts.length).toBe(2);
		});

		it("tints the texture with the gradient", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			ribbon({ texture: makeImage(), gradient: ["#00ff00", "#0000ff"] });
			const at = await frame();
			// green at the head: the red of the image goes, its green stays
			close(at(95, 55), [0, 0, 0]);
			// (a sixteenth of the way to blue, or on Canvas, where a segment has one
			// color, an eighth: where it starts)
			close(
				at(95, 65),
				backend === video.CANVAS ? [0, 223, 0] : [0, 239, 0],
				12,
			);
			// blue at the tail
			const tail = at(25, 60);
			expect(tail[0]).toBeLessThan(8);
			expect(tail[1]).toBeLessThan(40);
			expect(tail[2]).toBeGreaterThan(200);
		});

		it("fades with the gradient's alpha, the age of its points and its opacity", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			const half = (channel, background) => {
				return Math.round(channel * 0.5 + background * 0.5);
			};
			const halfRed = [half(255, 16), half(0, 24), half(0, 48)];

			// no `color` or `gradient`: white at the head, nothing at the tail
			const faded = ribbon({ texture: makeImage(), gradient: undefined });
			let at = await frame();
			expect(at(93, 53)[0]).toBeGreaterThan(200);
			expect(at(55, 60)[2]).toBeGreaterThan(80);
			expect(at(55, 60)[2]).toBeLessThan(180);
			close(at(21, 60), BACKGROUND, 8);
			app.world.removeChildNow(faded);

			const transparent = ribbon({
				texture: makeImage(),
				gradient: ["#ffffff80", "#ffffff80"],
			});
			at = await frame();
			close(at(93, 53), halfRed, 8);
			// and the same where two pieces of it meet, neither twice as strong
			// nor missing
			for (let x = 62; x < 98; x++) {
				close(at(x, 53), halfRed, 20);
			}
			app.world.removeChildNow(transparent);

			const old = ribbon({ texture: makeImage() });
			for (const point of old._points) {
				point.age = 500;
			}
			at = await frame();
			close(at(93, 53), halfRed, 8);
			app.world.removeChildNow(old);

			ribbon({ texture: makeImage(), opacity: 0.5 });
			at = await frame();
			close(at(93, 53), halfRed, 8);
		});

		it("blends as its blendMode says", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			ribbon({ texture: makeImage(), blendMode: "additive" });
			const at = await frame();
			// added to the background, which a normal blend would cover
			close(at(90, 55), [255, BACKGROUND[1], BACKGROUND[2]]);
		});

		const solid = (color) => {
			const canvas = document.createElement("canvas");
			canvas.width = canvas.height = 16;
			const ctx = canvas.getContext("2d");
			ctx.fillStyle = color;
			ctx.fillRect(0, 0, 16, 16);
			return canvas;
		};

		it("draws a ribbon of any length, whole", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			// 61 points, two pixels apart, added between frames: the ribbon is
			// drawn while it still fits, then once it no longer does
			const trail = ribbon(
				{ texture: solid("#ff0000"), length: 100, minDistance: 2 },
				0,
				[
					[20, 60],
					[22, 60],
				],
			);
			await frame();
			for (let x = 24; x <= 140; x += 2) {
				trail.addPoint(x, 60);
			}
			const calls = vi.spyOn(app.renderer, "drawMesh");
			const ribbonDrawn = drawn();
			const at = await frame();
			const pairs = ribbonDrawn();
			expect(pairs.length).toBe(120);
			expectJoined(pairs);
			expect(pairs[0].left[0]).toBeCloseTo(20, 3);
			expect(pairs[119].left[0]).toBeCloseTo(140, 3);
			// every pair is in a triangle, and nothing past them is
			const { indices, vertexCount } = calls.mock.calls[0][0];
			expect(indices.length).toBe(360);
			expect(new Set(indices).size).toBe(vertexCount);
			expect(Math.max(...indices)).toBe(vertexCount - 1);
			for (let x = 21; x < 139; x++) {
				// (Canvas smooths the edges of each piece)
				close(at(x, 55), [255, 0, 0], backend === video.CANVAS ? 40 : 6);
			}
		});

		it("keeps a tiled texture in place as its oldest points go", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			// 9 points at most: 20 to 100, then 50 to 130
			const trail = ribbon({
				texture: makeImage(),
				textureMode: "tile",
				length: 9,
			});
			for (let x = 110; x <= 130; x += 10) {
				trail.addPoint(x, 60);
			}
			expect(trail._points.length).toBe(9);
			const at = await frame();
			close(at(90, 55), [255, 0, 0]);
			close(at(70, 60), [0, 0, 255]);
			close(at(110, 60), [0, 0, 255]);
			close(at(40, 60), BACKGROUND);
		});

		it("fits the texture once on a ribbon shorter than half of it", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			ribbon({ texture: makeImage(), textureMode: "fit" }, 0, [
				[60, 60],
				[72, 60],
			]);
			const ribbonDrawn = drawn();
			await frame();
			const pairs = ribbonDrawn();
			expect(pairs.length).toBe(2);
			expect(pairs[0].u).toBeGreaterThan(TEX_W * 0.7);
			expect(pairs[1].u).toBeLessThan(TEX_W * 0.3);
		});

		it("draws another texture once it is given one", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			const trail = ribbon({ texture: solid("#ff0000") });
			let at = await frame();
			close(at(60, 60), [255, 0, 0]);
			trail.setTexture(solid("#00ff00"));
			at = await frame();
			close(at(60, 60), [0, 255, 0]);
		});

		it("fades between two points by their ages", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			ctx.skip(backend === video.CANVAS, "one color per triangle there");
			const trail = ribbon({ texture: solid("#ffffff") }, 0, [
				[20, 60],
				[140, 60],
			]);
			// (as old as its lifetime, it would be gone)
			trail._points[0].age = 960;
			const at = await frame();
			expect(at(135, 60)[0]).toBeGreaterThan(200);
			close(at(80, 60), [136, 140, 152], 12);
			close(at(22, 60), BACKGROUND, 20);
		});

		it("is drawn over the scene at its own depth, in no tint nor fog", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			const trail = ribbon({ texture: solid("#ffffff") });
			trail.tint.setColor(255, 0, 0);
			let depth;
			const drawMesh = app.renderer.drawMesh;
			const calls = vi
				.spyOn(app.renderer, "drawMesh")
				.mockImplementation(function (...args) {
					depth = app.renderer.currentDepth;
					return drawMesh.apply(this, args);
				});
			const at = await frame();
			close(at(60, 60), [255, 255, 255]);
			const mesh = calls.mock.calls[0][0];
			expect(mesh).toMatchObject({
				transparent: true,
				depthTest: false,
				alphaCutoff: 0,
				fog: false,
			});
			for (let v = 0; v < mesh.vertexCount; v++) {
				expect(mesh.vertices[v * 3 + 2]).toBe(Math.fround(depth));
			}
		});

		it("blends evenly from end to end, in any blend mode", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			for (const [blendMode, white] of [
				["additive", "#ffffff80"],
				["multiply", "#ffffff80"],
				["screen", "#ffffff80"],
				["overlay", "#ffffff80"],
				["multiply", "#ffffff"],
			]) {
				// over something light, which each of them changes
				const under = ribbon({
					gradient: ["#c0b0a0", "#c0b0a0"],
					width: 60,
					z: 0,
				});
				const trail = ribbon({
					texture: solid("#4060ff"),
					gradient: [white, white],
					blendMode,
				});
				const at = await frame();
				const middle = at(60, 57);
				for (let x = 24; x < 97; x++) {
					// (Canvas smooths the edges of each piece)
					close(at(x, 57), middle, backend === video.CANVAS ? 24 : 12);
				}
				expect(middle, blendMode).not.toEqual(at(65, 38));
				app.world.removeChildNow(trail);
				app.world.removeChildNow(under);
			}
		});

		it("blends as a trail without a texture, in every blend mode", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			const modes = [
				"normal",
				"additive",
				"multiply",
				"screen",
				"overlay",
				"difference",
				"hard-light",
				"color-dodge",
			];
			for (const blendMode of modes) {
				const pixels = [];
				for (const settings of [
					{ gradient: ["#c08040", "#c08040"] },
					{ texture: solid("#c08040") },
				]) {
					const under = ribbon({
						gradient: ["#406080", "#406080"],
						width: 60,
						z: 0,
					});
					const trail = ribbon({ ...settings, blendMode });
					const at = await frame();
					pixels.push(at(65, 57));
					// around it, what was there
					close(at(65, 38), [64, 96, 128]);
					app.world.removeChildNow(trail);
					app.world.removeChildNow(under);
				}
				if (blendMode === "normal") {
					close(pixels[0], [192, 128, 64]);
				} else {
					expect(pixels[0]).not.toEqual([192, 128, 64]);
				}
				expect(
					pixels[1].every((channel, i) => {
						return Math.abs(channel - pixels[0][i]) <= 6;
					}),
					`${blendMode}: ${pixels[1]} for ${pixels[0]}`,
				).toBe(true);
			}
		});

		it("goes back to the plain color when its texture is removed", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			const trail = ribbon({
				texture: makeImage(),
				gradient: ["#ffff00", "#ffff00"],
			});
			trail.setTexture(null);
			const drawMesh = vi.spyOn(app.renderer, "drawMesh");
			const at = await frame();
			expect(drawMesh).not.toHaveBeenCalled();
			close(at(50, 60), [255, 255, 0]);
		});

		it("keeps few tinted copies of its image on Canvas", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			ctx.skip(backend !== video.CANVAS, "the Canvas renderer's cache");
			const image = makeImage();
			const trail = ribbon({
				texture: image,
				gradient: ["#ff0000", "#00ff00", "#0000ff"],
			});
			// a frame at every length the trail goes through
			for (let x = 110; x <= 150; x += 10) {
				await frame();
				trail.addPoint(x, 60);
			}
			await frame();
			expect(app.renderer.cache.tinted.get(image).size).toBeLessThanOrEqual(17);
		});
	});
}
