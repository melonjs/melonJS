/**
 * What a turned or leaning `Camera2d` draws: its `roll`, or a `rotate()` on
 * it, and its `pitch`. What has to hold, on every renderer, wherever the camera is, zoomed or not:
 *   - the view turns about its middle
 *   - `worldToLocal` says where a thing is drawn, `localToWorld` undoes it
 *   - what is in the corners of the turned view is drawn, tiles included
 *   - the HUD and a fade stay upright, and the darkness turns with the world
 *   - following a rotation, the target faces up, ahead of it is above it
 *   - a listener on it hears as it sees
 *   - leaning back, what is up the screen is smaller, and the middle stays
 *     where it is; what floats lies flat over it, in the order it is drawn
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
	audio,
	Camera2d,
	Container,
	Light2d,
	Renderable,
	state,
	video,
} from "../../src/index.js";
import {
	drawIn,
	drawn,
	fill,
	makeApp,
	makeMap,
	makeTileset,
	show,
} from "./tile-layer-compare.js";

const WIDTH = 160;
const HEIGHT = 120;
const QUARTER = Math.PI / 2;

/** a square, red unless told otherwise, `size` wide, its middle at (x, y) */
class Square extends Renderable {
	constructor(x, y, size, color = "#ff0000") {
		super(x - size / 2, y - size / 2, size, size);
		this.anchorPoint.set(0, 0);
		this.color = color;
	}
	draw(renderer) {
		renderer.setColor(this.color);
		renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
	}
}

/**
 * The checks, on one renderer: a file of its own for each, as a second
 * application in one page shares its camera with the first.
 * @param {number} backend - `video.CANVAS`, `video.WEBGL` or `video.WEBGPU`
 * @param {string} type - the `renderer.type` expected
 */
export function cameraRollChecks(backend, type) {
	describe(`a turned Camera2d (${type})`, () => {
		let app, camera, stage;

		beforeAll(async () => {
			app = await makeApp(backend, type, WIDTH, HEIGHT);
			stage = state.current();
			camera = stage?.cameras.get("default");
		});
		afterEach(() => {
			if (app !== null) {
				stage.ambientLight.setColor(0, 0, 0, 0);
				app.world.reset();
				camera.reset(0, 0);
				camera.zoom = 1;
			}
		});
		afterAll(() => {
			return app?.destroy();
		});

		/** draw these, then read pixels off the frame */
		const scene = async (...renderables) => {
			renderables.forEach((renderable, depth) => {
				app.world.addChild(renderable, depth);
			});
			app.world.sortNow(true);
			const { frame } = await drawIn(app, [], undefined);
			/** the red of the pixel at (x, y), 0 to 255 */
			return (x, y) => {
				return frame.data[(Math.floor(y) * WIDTH + Math.floor(x)) * 4];
			};
		};

		for (const [zoom, x, y] of [
			[1, 0, 0],
			[1, 640, 480],
			[2, 640, 480],
		]) {
			it(`turns about the middle of its view, at (${x}, ${y}), zoomed ${zoom}`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				camera.zoom = zoom;
				camera.moveTo(x, y);
				camera.roll = -QUARTER;
				// 40 pixels to the right of the middle, so below it once turned
				const at = {
					x: x + WIDTH / zoom / 2 + 40 / zoom,
					y: y + HEIGHT / zoom / 2,
				};
				const red = await scene(new Square(at.x, at.y, 12 / zoom));
				expect(red(80, 100)).toBe(255);
				expect(red(120, 60)).not.toBe(255);

				const drawnAt = camera.worldToLocal(at.x, at.y);
				expect(drawnAt.x).toBeCloseTo(80, 3);
				expect(drawnAt.y).toBeCloseTo(100, 3);
				const back = camera.localToWorld(80, 100);
				expect(back.x).toBeCloseTo(at.x, 3);
				expect(back.y).toBeCloseTo(at.y, 3);
			});
		}

		it("draws what only the turned view sees", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.moveTo(300, 200);
			camera.roll = -Math.PI / 4;
			// under the unturned view by 15 pixels, in its corner once turned
			const red = await scene(new Square(380, 340, 10));
			const at = camera.worldToLocal(380, 340);
			expect(at.x).toBeCloseTo(80 - 80 * Math.SQRT1_2, 3);
			expect(red(at.x, at.y)).toBe(255);
		});

		for (const mode of ["perTile", "shader", "prerender"]) {
			for (const ratio of [1, 0.5]) {
				it(`fills its corners with tiles (${mode}, ratio ${ratio})`, async (ctx) => {
					ctx.skip(app === null, "no such renderer here");
					ctx.skip(mode === "shader" && backend === video.CANVAS, "GPU only");
					const layers = show(
						app,
						makeMap({
							orientation: "orthogonal",
							cols: 60,
							rows: 60,
							tw: 16,
							th: 16,
							tilesets: [makeTileset({ tw: 16, th: 16 })],
							layers: [
								{
									data: fill(60, 60, (c, r) => {
										return 1 + ((c + r) % 8);
									}),
									parallaxx: ratio,
									parallaxy: ratio,
								},
							],
						}),
					);
					for (const zoom of [1, 0.8]) {
						camera.zoom = zoom;
						camera.moveTo(400, 400);
						camera.roll = -0.6;
						const { frame } = await drawIn(app, layers, mode);
						expect(drawn(frame)).toBe(WIDTH * HEIGHT);
					}
				});
			}
		}

		for (const angle of [0, QUARTER, Math.PI, -2]) {
			it(`turns with what it follows, turned by ${angle.toFixed(2)}, and looks ahead of it`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				camera.setBounds(0, 0, 4000, 4000);
				const car = new Renderable(2000, 1500, 10, 10);
				car.rotate(angle);
				camera.followRotation = true;
				camera.offset.set(0, -30);
				camera.follow(car);
				// 40 pixels in front of the car, and 40 to its right
				const place = (ahead, aside) => {
					return [
						2000 + Math.sin(angle) * ahead + Math.cos(angle) * aside,
						1500 - Math.cos(angle) * ahead + Math.sin(angle) * aside,
					];
				};
				const red = await scene(
					new Square(...place(40, 0), 6),
					new Square(...place(0, 40), 6),
				);
				const at = camera.worldToLocal(2000, 1500);
				// whole pixels, in the world's axes
				expect(Math.abs(at.x - 80)).toBeLessThan(1);
				expect(Math.abs(at.y - 90)).toBeLessThan(1);
				expect(red(80, 50)).toBe(255);
				expect(red(120, 90)).toBe(255);
				expect(red(80, 110)).not.toBe(255);
				expect(red(40, 90)).not.toBe(255);
			});
		}

		for (const roll of [0.7, -QUARTER, 2.6]) {
			it(`hears on the right what is on the right of the screen, rolled by ${roll.toFixed(2)}`, (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				camera.pos.set(1000, 500);
				camera.zoom = 2;
				camera.roll = -roll;
				audio.setListener(camera);
				const [x, y] = audio.listener();
				const [fx, fy, fz, ux, uy, uz] = audio.listenerOrientation();
				audio.setListener(null);
				// as Web Audio has it: `forward x up`, with Y up
				const right = [fz * uy - fy * uz, fx * uz - fz * ux];
				const beside = camera.localToWorld(WIDTH / 2 + 40, HEIGHT / 2);
				const along = (beside.x - x) * right[0] + (beside.y - y) * right[1];
				expect(along).toBeCloseTo(20, 3);
			});
		}

		it("hears from the middle of what it sees, leaning back", (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.moveTo(1000, 500);
			camera.zoom = 2;
			camera.pitch = 0.6;
			audio.setListener(camera);
			const [x, y] = audio.listener();
			audio.setListener(null);
			expect(x).toBeCloseTo(1000 + WIDTH / 4, 3);
			expect(y).toBeCloseTo(500 + HEIGHT / 4, 3);
		});

		for (const [zoom, roll] of [
			[1, 0],
			[2, 0],
			[0.8, QUARTER],
			[1, 0.5],
		]) {
			it(`leans back about its middle, zoomed ${zoom}, rolled by ${roll.toFixed(2)}`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				camera.zoom = zoom;
				camera.moveTo(640, 480);
				camera.roll = -roll;
				camera.pitch = 0.6;
				const middle = { x: 640 + 80 / zoom, y: 480 + 60 / zoom };
				/** a place so far up the screen, and to its right, unleaned */
				const place = (up, right) => {
					const [x, y] = [right / zoom, -up / zoom];
					return [
						middle.x + x * Math.cos(roll) + y * Math.sin(roll),
						middle.y - x * Math.sin(roll) + y * Math.cos(roll),
					];
				};
				const places = [
					place(0, 0),
					place(60, 40),
					place(60, -40),
					place(-35, 30),
				];
				const red = await scene(
					...places.map(([x, y]) => {
						return new Square(x, y, 14 / zoom);
					}),
				);
				const seen = places.map(([x, y]) => {
					const { x: atX, y: atY } = camera.worldToLocal(x, y);
					const back = camera.localToWorld(atX, atY);
					expect(back.x).toBeCloseTo(x, 2);
					expect(back.y).toBeCloseTo(y, 2);
					expect(red(atX, atY)).toBe(255);
					return [atX, atY];
				});
				expect(seen[0][0]).toBeCloseTo(80, 3);
				expect(seen[0][1]).toBeCloseTo(60, 3);
				// up the screen: nearer the middle on all sides
				const [, [x, y], [left], [nearX, nearY]] = seen;
				const away = Math.sin(0.6) / HEIGHT;
				expect(x - 80).toBeCloseTo(40 / (1 + 60 * away), 3);
				expect(80 - left).toBeCloseTo(40 / (1 + 60 * away), 3);
				expect(60 - y).toBeCloseTo((60 * Math.cos(0.6)) / (1 + 60 * away), 3);
				expect(nearX - 80).toBeCloseTo(30 / (1 - 35 * away), 3);
				expect(nearY - 60).toBeCloseTo(
					(35 * Math.cos(0.6)) / (1 - 35 * away),
					3,
				);
				// where they would be in a flat view, nothing is
				expect(red(120, 2)).not.toBe(255);
			});
		}

		for (const mode of ["perTile", "shader", "prerender"]) {
			it(`fills a leaning view with tiles, to its top corners (${mode})`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				ctx.skip(mode === "shader" && backend === video.CANVAS, "GPU only");
				const layers = show(
					app,
					makeMap({
						orientation: "orthogonal",
						cols: 60,
						rows: 60,
						tw: 16,
						th: 16,
						tilesets: [makeTileset({ tw: 16, th: 16 })],
						layers: [
							{
								data: fill(60, 60, (c, r) => {
									return 1 + ((c + r) % 8);
								}),
							},
						],
					}),
				);
				for (const [zoom, roll] of [
					[1, 0],
					[0.8, 0.6],
				]) {
					camera.zoom = zoom;
					camera.moveTo(400, 400);
					camera.roll = -roll;
					camera.pitch = 0.7;
					const { frame } = await drawIn(app, layers, mode);
					expect(drawn(frame)).toBe(WIDTH * HEIGHT);
				}
			});
		}

		it("still draws what is far up a leaning view, and says it is visible", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.moveTo(300, 400);
			camera.pitch = 0.6;
			// above the flat view, by 10 pixels
			const far = new Square(380, 390, 8);
			const red = await scene(far);
			const at = camera.worldToLocal(380, 390);
			expect(at.y).toBeGreaterThan(5);
			expect(red(at.x, at.y)).toBe(255);
			expect(camera.isVisible(far)).toBe(true);
			// and what is past its top is not
			expect(camera.isVisible(new Square(380, -300, 8))).toBe(false);
			camera.pitch = 0;
			expect(camera.isVisible(far)).toBe(false);
		});

		it("keeps the darkness over all of a leaning view, its hole on its light", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.moveTo(300, 400);
			camera.pitch = 0.6;
			const light = new Light2d(400, 410, 16, 16, "#ffffff", 1);
			light.illuminationOnly = true;
			stage.ambientLight.setColor(0, 0, 0, 1);
			const red = await scene(new Square(380, 400, 600), light);
			const { x, y } = camera.worldToLocal(400, 410);
			expect(red(x, y)).toBe(255);
			for (const [cornerX, cornerY] of [
				[0, 0],
				[159, 0],
				[0, 119],
				[159, 119],
			]) {
				expect(red(cornerX, cornerY)).toBe(0);
			}
		});

		it("leans as far as the horizon at most, and is flat again after a reset", (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.pitch = 9;
			expect(camera.pitch).toBe(1);
			// whatever is asked, a place stays a number
			for (const y of [-1e6, 1e6]) {
				const at = camera.worldToLocal(50, y);
				expect(Number.isFinite(at.x) && Number.isFinite(at.y)).toBe(true);
				const back = camera.localToWorld(50, y);
				expect(Number.isFinite(back.x) && Number.isFinite(back.y)).toBe(true);
			}
			camera.reset(0, 0);
			expect(camera.pitch).toBe(0);
			expect([...camera.projectionMatrix.val]).toEqual([
				...camera.screenProjection.val,
			]);
		});

		it("draws what floats in its order, over what is under it and under the rest", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.moveTo(300, 200);
			camera.pitch = 0.6;
			// half seen through, both of them, in a container that is
			const half = new Container(0, 0, 1000, 1000);
			half.anchorPoint.set(0, 0);
			half.setOpacity(0.5);
			const hud = new Square(80, 60, 60, "#0000ff");
			const badge = new Square(20, 20, 20, "#0000ff");
			hud.floating = badge.floating = true;
			half.addChild(badge);
			const red = await scene(
				new Square(380, 260, 1200),
				hud,
				new Square(380, 260, 20),
				half,
			);
			expect(red(140, 100)).toBe(255);
			expect(red(80, 40)).toBe(0);
			expect(red(80, 60)).toBe(255);
			expect(Math.abs(red(20, 20) - 128)).toBeLessThan(3);
			// and the next frame, flat, starts from nothing of that one
			camera.pitch = 0;
			app.world.reset();
			expect((await scene(new Square(320, 220, 10)))(20, 20)).toBe(255);
			expect((await scene())(80, 60)).toBeLessThan(50);
		});

		for (const [roll, pitch] of [
			[0, 0],
			[0.5, 0.6],
		]) {
			it(`keeps to its part of the screen, the darkness too (roll ${roll}, pitch ${pitch})`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				camera.moveTo(300, 200);
				// the right half, without the light
				const second = new Camera2d(0, 0, 80, HEIGHT);
				second.name = "second";
				second.screenX = 80;
				second.moveTo(340, 200);
				second.pitch = pitch;
				second.roll = -roll;
				second.cullMask = 1;
				const light = new Light2d(380, 260, 600, 600, "#ffffff", 1);
				light.illuminationOnly = true;
				light.visibilityLayer = 2;
				stage.cameras.set("second", second);
				try {
					let red = await scene(new Square(340, 260, 1200), light);
					expect([red(20, 60), red(100, 60)]).toEqual([255, 255]);
					stage.ambientLight.setColor(0, 0, 0, 1);
					red = await scene();
					for (const y of [1, 60, 118]) {
						expect([red(1, y), red(79, y)]).toEqual([255, 255]);
						expect([red(80, y), red(158, y)]).toEqual([0, 0]);
					}
				} finally {
					stage.cameras.delete("second");
					second.destroy();
				}
			});
		}

		it("leaves the HUD and a fade upright", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			camera.moveTo(300, 200);
			camera.roll = -QUARTER;
			camera.pitch = 0.6;
			const hud = new Square(20, 20, 12);
			hud.floating = true;
			expect((await scene(hud))(20, 20)).toBe(255);
			camera.fadeOut("#ff0000", 1000);
			const red = await scene();
			for (const [x, y] of [
				[2, 2],
				[157, 2],
				[2, 117],
				[157, 117],
			]) {
				expect(red(x, y)).toBeGreaterThan(200);
			}
		});

		for (const softness of [0, 0.5]) {
			it(`cuts the darkness where its lights are (softness ${softness})`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				camera.moveTo(300, 200);
				camera.roll = -QUARTER;
				const light = new Light2d(420, 260, 12, 12, "#ffffff", 1);
				light.illuminationOnly = true;
				light.softness = softness;
				stage.ambientLight.setColor(0, 0, 0, 1);
				const red = await scene(new Square(380, 260, 300), light);
				expect(red(80, 100)).toBe(255);
				expect(red(120, 60)).toBe(0);
				for (const [x, y] of [
					[0, 0],
					[159, 0],
					[0, 119],
					[159, 119],
				]) {
					expect(red(x, y)).toBe(0);
				}
			});
		}
	});
}
