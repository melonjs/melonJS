/**
 * What a sprite with an `extrusion` draws. What has to hold, on every
 * renderer, wherever the camera is, zoomed, turned and leaning or not:
 *   - its top is where a thing that tall shows, however the sprite is turned,
 *     scaled, flipped or anchored
 *   - its sides are darker than its top, and narrow with `taper`
 *   - its shadow is on the ground, the same way whichever way the view turns
 *   - it is drawn as long as its top is in the view
 *   - nothing of it is left on the renderer for what is drawn next
 *   - a floating sprite is flat
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Renderable, Sprite, state, TextureAtlas } from "../../src/index.js";
import { drawIn, makeApp } from "./tile-layer-compare.js";

const WIDTH = 160;
const HEIGHT = 120;

/** a picture of one color */
const picture = (width, height, color = "#ff0000") => {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	context.fillStyle = color;
	context.fillRect(0, 0, width, height);
	return canvas;
};

/** white, everywhere the camera may look */
class Ground extends Renderable {
	constructor() {
		super(-2000, -2000, 4000, 4000);
		this.anchorPoint.set(0, 0);
	}
	draw(renderer) {
		renderer.setColor("#ffffff");
		renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
	}
}

/**
 * The checks, on one renderer: a file of its own for each, as a second
 * application in one page shares its camera with the first.
 * @param {number} backend - `video.CANVAS`, `video.WEBGL` or `video.WEBGPU`
 * @param {string} type - the `renderer.type` expected
 */
export function extrusionChecks(backend, type) {
	describe(`Sprite#extrusion (${type})`, () => {
		let app, camera;

		beforeAll(async () => {
			app = await makeApp(backend, type, WIDTH, HEIGHT);
			camera = state.current()?.cameras.get("default");
		});
		afterEach(() => {
			if (app !== null) {
				app.world.reset();
				camera.reset(0, 0);
				camera.zoom = 1;
				camera.pitch = 0;
			}
		});
		afterAll(() => {
			return app?.destroy();
		});

		/** draw these over a white ground, then read colors off the frame */
		const scene = async (...renderables) => {
			[new Ground(), ...renderables].forEach((renderable, depth) => {
				app.world.addChild(renderable, depth);
			});
			app.world.sortNow(true);
			const { frame } = await drawIn(app, [], undefined);
			return ({ x, y }) => {
				const at = (Math.floor(y) * WIDTH + Math.floor(x)) * 4;
				return [...frame.data.subarray(at, at + 3)];
			};
		};

		/**
		 * Where on the screen a point `up` above the ground at (x, y) is,
		 * worked out apart from the engine: the eye one view height away from
		 * the middle of the view, leaning back by the camera's pitch.
		 */
		const seen = (x, y, up = 0) => {
			const { zoom, roll, pitch } = camera;
			const dx = x - (camera.pos.x + WIDTH / zoom / 2);
			const dy = y - (camera.pos.y + HEIGHT / zoom / 2);
			const right = dx * Math.cos(-roll) - dy * Math.sin(-roll);
			const down = dx * Math.sin(-roll) + dy * Math.cos(-roll);
			const eye = HEIGHT / zoom;
			const away = eye - down * Math.sin(pitch) - up * Math.cos(pitch);
			const scale = (zoom * eye) / away;
			return {
				x: WIDTH / 2 + right * scale,
				y: HEIGHT / 2 + (down * Math.cos(pitch) - up * Math.sin(pitch)) * scale,
			};
		};

		const RED = [255, 0, 0];
		const WHITE = [255, 255, 255];
		const tall = { height: 30, shadowOpacity: 0 };

		it("finds the ground where the camera does", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.moveTo(300, 200);
			camera.zoom = 2;
			camera.roll = -0.7;
			camera.pitch = 0.5;
			const at = camera.worldToLocal(320, 240);
			expect(seen(320, 240).x).toBeCloseTo(at.x, 2);
			expect(seen(320, 240).y).toBeCloseTo(at.y, 2);
		});

		for (const [view, zoom, roll, x, y] of [
			["leaning back", 1, 0, 0, 0],
			["elsewhere in the world", 1, 0, 640, 480],
			["zoomed", 1.6, 0, 640, 480],
			["turned", 1, 2.2, 640, 480],
			["zoomed and turned", 0.7, -0.8, 640, 480],
		]) {
			it(`stands its top over its picture, the view ${view}`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				camera.zoom = zoom;
				camera.moveTo(x, y);
				camera.roll = -roll;
				camera.pitch = 0.6;
				const at = [x + (80 + 24) / zoom, y + (60 - 10) / zoom];
				const color = await scene(
					new Sprite(...at, { image: picture(12, 12), extrusion: tall }),
				);
				expect(color(seen(...at, 30))).toEqual(RED);
				// up the side of it, in the shade
				const [red, green] = color(seen(...at, 10));
				expect(green).toBe(0);
				expect(red).toBeGreaterThan(100);
				expect(red).toBeLessThan(250);
				// and nothing higher than its top
				expect(color(seen(...at, 48))).toEqual(WHITE);
			});
		}

		for (const [how, place] of [
			[
				"turned",
				(sprite) => {
					return sprite.rotate(1);
				},
			],
			[
				"scaled",
				(sprite) => {
					return sprite.scale(2, 0.8);
				},
			],
			[
				"flipped",
				(sprite) => {
					return sprite.flipX().flipY();
				},
			],
			[
				"anchored by its corner",
				(sprite) => {
					sprite.anchorPoint.set(0, 0);
					sprite.pos.x -= 6;
					sprite.pos.y -= 6;
				},
			],
		]) {
			it(`stands up the same when ${how}`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				camera.moveTo(200, 100);
				camera.pitch = 0.6;
				const sprite = new Sprite(260, 150, {
					image: picture(12, 12),
					extrusion: tall,
				});
				place(sprite);
				const color = await scene(sprite);
				expect(color(seen(260, 150, 30))).toEqual(RED);
				expect(color(seen(260, 150, 10))[1]).toBe(0);
				expect(color(seen(260, 150, 48))).toEqual(WHITE);
			});
		}

		it("narrows toward the top, to a point", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.pitch = 0.6;
			const extrusion = { ...tall, taper: 1 };
			const color = await scene(
				new Sprite(80, 60, { image: picture(40, 10), extrusion }),
			);
			// a side leans in: as wide as its picture at the bottom, half at half
			expect(color(seen(62, 60, 0))[1]).toBe(0);
			expect(color(seen(72, 60, 15))[1]).toBe(0);
			expect(color(seen(62, 60, 25))).toEqual(WHITE);
			expect(color(seen(98, 60, 25))).toEqual(WHITE);
		});

		for (const roll of [0, 2]) {
			it(`casts its shadow the same way, the view and itself turned by ${roll}`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				camera.moveTo(200, 100);
				camera.pitch = 0.6;
				camera.roll = -roll;
				const sprite = new Sprite(280, 160, {
					image: picture(12, 12),
					extrusion: {
						height: 10,
						elevation: 34,
						shadowOpacity: 0.5,
						shadowOffset: { x: 1, y: 0 },
					},
				});
				sprite.rotate(roll);
				const color = await scene(sprite);
				// it falls from the middle of the thing, 40 above the ground
				const [red, green, blue] = color(seen(320, 160));
				expect(red).toBeGreaterThan(120);
				expect(red).toBeLessThan(135);
				expect([green, blue]).toEqual([red, red]);
				// in the air: there is ground to see under it
				expect(color(seen(280, 160))).toEqual(WHITE);
				expect(color(seen(280, 160, 44))).toEqual(RED);
			});
		}

		it("is drawn while its top is in the view, its picture under it", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.moveTo(200, 100);
			camera.pitch = 0.9;
			await scene();
			const below = camera.localToWorld(80, HEIGHT).y + 12;
			const low = new Sprite(250, below, { image: picture(12, 12) });
			const high = new Sprite(280, below, {
				image: picture(12, 12),
				extrusion: { height: 40 },
			});
			const far = new Sprite(310, below + 200, {
				image: picture(12, 12),
				extrusion: { height: 40 },
			});
			const color = await scene(low, high, far);
			expect(color(seen(280, below, 40))).toEqual(RED);
			expect(camera.isVisible(low)).toBe(false);
			expect(camera.isVisible(high)).toBe(true);
			expect(camera.isVisible(far)).toBe(false);
		});

		it("keeps its tint and its opacity, and leaves the next sprite its own", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.pitch = 0.6;
			const tinted = new Sprite(50, 60, {
				image: picture(12, 12, "#ffffff"),
				tint: "#0000ff",
				extrusion: { height: 20 },
			});
			const plain = new Sprite(110, 60, { image: picture(12, 12) });
			const color = await scene(tinted, plain);
			expect(color(seen(50, 60, 20))).toEqual([0, 0, 255]);
			expect(color(seen(110, 60))).toEqual(RED);
		});

		it("draws a frame its atlas keeps turned the right way up", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.pitch = 0.6;
			const atlas = new TextureAtlas(
				{
					meta: {
						app: "https://www.codeandweb.com/texturepacker",
						size: { w: 32, h: 32 },
					},
					frames: [
						{
							filename: "bar",
							frame: { x: 0, y: 0, w: 28, h: 8 },
							rotated: true,
							trimmed: false,
							spriteSourceSize: { x: 0, y: 0, w: 28, h: 8 },
							sourceSize: { w: 28, h: 8 },
							pivot: { x: 0.5, y: 0.5 },
						},
					],
				},
				picture(32, 32),
			);
			const bar = atlas.createSpriteFromName("bar");
			bar.pos.set(80, 60, 1);
			bar.extrusion = tall;
			const color = await scene(bar);
			// wide, not high
			expect(color(seen(70, 60, 30))).toEqual(RED);
			expect(color(seen(90, 60, 30))).toEqual(RED);
			expect(color(seen(80, 60, 42))).toEqual(WHITE);
		});

		it("is flat on a floating sprite, and without one", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.pitch = 0.6;
			const hud = new Sprite(40, 60, {
				image: picture(12, 12),
				extrusion: tall,
			});
			hud.floating = true;
			const flat = new Sprite(100, 60, {
				image: picture(12, 12),
				extrusion: tall,
			});
			flat.extrusion = null;
			const color = await scene(hud, flat);
			expect(color({ x: 40, y: 60 })).toEqual(RED);
			expect(color({ x: 40, y: 45 })).toEqual(WHITE);
			expect(color(seen(100, 60))).toEqual(RED);
			expect(color(seen(100, 60, 20))).toEqual(WHITE);
			// and on one drawn by hand once the camera is done
			expect(camera._eye).toBe(null);
		});

		it("takes settings, and gives them all back to change one by one", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.pitch = 0.6;
			const sprite = new Sprite(80, 60, { image: picture(12, 12) });
			expect(sprite.extrusion).toBeNull();
			sprite.isDirty = false;
			sprite.extrusion = { height: 10, shadowOpacity: 0 };
			expect(sprite.isDirty).toBe(true);
			expect(sprite.extrusion).toMatchObject({
				height: 10,
				elevation: 0,
				taper: 0,
				layers: undefined,
			});
			sprite.extrusion.elevation = 20;
			const color = await scene(sprite);
			expect(color(seen(80, 60))).toEqual(WHITE);
			expect(color(seen(80, 60, 30))).toEqual(RED);
		});
	});
}
