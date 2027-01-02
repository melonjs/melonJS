/**
 * A clip is where what it clips is drawn, whatever camera it is seen through.
 *
 * With WebGL and WebGPU, `clipRect()` stopped at the transform: a clipping
 * container under a zoomed camera, on a minimap or in a 3D view was drawn
 * through the camera's projection, and clipped as if there was none. What it
 * holds was cut in the wrong place, or gone.
 *
 * The same container is drawn twice: filled to its edges with no clip, then
 * with a fill larger than it, clipped. Both give the same picture.
 */
import { describe, expect, it } from "vitest";
import {
	Camera2d,
	Camera3d,
	Container,
	Renderable,
	UIPanel,
	video,
} from "../src/index.js";
import { useGPUApp } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";
import { random as seeded } from "./helpers/random.js";

const SIZE = 128;

/** a white rectangle, from its parent's corner, or from around it */
class Fill extends Renderable {
	constructor(width, height, around) {
		super(0, 0, width, height);
		this.anchorPoint.set(0, 0);
		this.around = around;
	}
	draw(renderer) {
		const { around, width, height } = this;
		renderer.setColor("#ffffff");
		renderer.fillRect(
			-around,
			-around,
			width + 2 * around,
			height + 2 * around,
		);
	}
}

/** a container of a size, filled to its edges or past them and clipped */
const box = (x, y, width, height, clipped) => {
	const container = new Container(x, y, width, height);
	container.clipping = clipped;
	container.addChild(new Fill(width, height, clipped ? 300 : 0));
	return container;
};

/** the corners of what is white: left, top, right, bottom */
const whiteBox = ({ data, width }) => {
	const found = [Infinity, Infinity, -1, -1];
	for (let i = 0; i < data.length; i += 4) {
		if (data[i] > 127) {
			const x = (i / 4) % width;
			const y = Math.floor(i / 4 / width);
			found[0] = Math.min(found[0], x);
			found[1] = Math.min(found[1], y);
			found[2] = Math.max(found[2], x + 1);
			found[3] = Math.max(found[3], y + 1);
		}
	}
	return found;
};

for (const [name, backend] of [
	["Canvas", video.CANVAS],
	["WebGL", video.WEBGL],
	["WebGPU", video.WEBGPU],
]) {
	describe(`a clip follows the camera: ${name}`, () => {
		const getApp = useGPUApp(backend, SIZE, {
			antiAlias: false,
			subPixel: false,
		});

		/** draw the world with only this in it, through these cameras */
		const draw = async (app, one, cameras) => {
			const { renderer, world } = app;
			world.addChild(one);
			try {
				renderer.backgroundColor.parseCSS("#000000");
				renderer.clear();
				for (const camera of cameras) {
					world.update(16);
					camera.draw(renderer, world);
				}
				return whiteBox(await grabFrame(renderer));
			} finally {
				world.removeChildNow(one);
			}
		};

		const camera = (settings = {}, Kind = Camera2d, size = SIZE) => {
			return Object.assign(new Kind(0, 0, size, size), settings);
		};

		it("with no zoom, it is where it was", async (ctx) => {
			const app = getApp(ctx);
			expect(await draw(app, box(24, 16, 16, 24, true), [camera()])).toEqual([
				24, 16, 40, 40,
			]);
		});

		it("zoomed out", async (ctx) => {
			const app = getApp(ctx);
			const view = camera({ zoom: 0.5 });
			expect(await draw(app, box(24, 16, 16, 24, false), [view])).toEqual([
				12, 8, 20, 20,
			]);
			expect(await draw(app, box(24, 16, 16, 24, true), [view])).toEqual([
				12, 8, 20, 20,
			]);
		});

		it("zoomed in, and by a fraction", async (ctx) => {
			const app = getApp(ctx);
			for (const zoom of [2, 1.5, 0.7]) {
				const view = camera({ zoom });
				const filled = await draw(app, box(20, 10, 30, 20, false), [view]);
				const clipped = await draw(app, box(20, 10, 30, 20, true), [view]);
				expect(clipped, `zoom ${zoom}`).toEqual(filled);
			}
		});

		it("on a minimap, after the main camera", async (ctx) => {
			const app = getApp(ctx);
			// past the right of what the main camera shows
			const main = camera({ zoom: 2 });
			const map = camera(
				{ zoom: 0.25, screenX: 64, screenY: 64 },
				Camera2d,
				64,
			);
			expect(await draw(app, box(80, 80, 32, 16, true), [main, map])).toEqual([
				84, 84, 92, 88,
			]);
		});

		it("a clip inside a clip is the overlap of both", async (ctx) => {
			const app = getApp(ctx);
			const outer = new Container(16, 16, 32, 32);
			outer.clipping = true;
			outer.addChild(box(16, 16, 64, 64, true));
			expect(await draw(app, outer, [camera({ zoom: 0.5 })])).toEqual([
				16, 16, 24, 24,
			]);
		});

		it("what floats over a zoomed world is clipped on the screen", async (ctx) => {
			const app = getApp(ctx);
			const hud = box(24, 16, 16, 24, true);
			hud.floating = true;
			hud.visibleInAllCameras = true;
			expect(await draw(app, hud, [camera({ zoom: 0.5 })])).toEqual([
				24, 16, 40, 40,
			]);
		});

		it("the content of a panel that scrolls", async (ctx) => {
			const app = getApp(ctx);
			const panel = new UIPanel(20, 20, {
				width: 40,
				height: 40,
				scroll: "vertical",
				fillColor: "#000000",
				scrollbarColor: "#000000",
			});
			panel.floating = false;
			panel.addChild(new Fill(40, 200, 0));
			const found = await draw(app, panel, [camera({ zoom: 0.5 })]);
			expect(found[0]).toBeGreaterThanOrEqual(10);
			expect(found[1]).toBeGreaterThanOrEqual(10);
			expect(found[2]).toBeLessThanOrEqual(30);
			expect(found[3]).toBeLessThanOrEqual(30);
			// and it shows
			expect(found[2] - found[0]).toBeGreaterThan(8);
			expect(found[3] - found[1]).toBeGreaterThan(8);
		});

		it("through any camera and any transform", async (ctx) => {
			const app = getApp(ctx);
			const { renderer } = app;
			const random = seeded(20280);
			const between = (low, high) => {
				return low + (high - low) * random();
			};
			try {
				for (let i = 0; i < 150; i++) {
					// a draw lands on whole pixels, or where it falls
					renderer.settings.subPixel = i % 2 === 1;
					const settings = {
						zoom: [1, 0.5, 2, between(0.3, 3)][i % 4],
						screenX: i % 3 === 0 ? 0 : Math.floor(between(-20, 60)),
						screenY: i % 3 === 0 ? 0 : Math.floor(between(-20, 60)),
					};
					const at = [between(0, 50), between(0, 50)];
					const size = [between(4, 60), between(4, 60)];
					const scale = [between(0.4, 2), between(0.4, 2)].map((value) => {
						return random() < 0.25 ? -value : value;
					});
					const turn = i % 5 === 0 ? between(0, Math.PI * 2) : 0;
					const scroll = [between(-30, 30), between(-30, 30)];
					const seen = [];
					for (const clipped of [false, true]) {
						const view = camera(settings);
						view.pos.set(scroll[0], scroll[1]);
						const outer = new Container(at[0], at[1], SIZE, SIZE);
						outer.clipping = false;
						outer.scale(scale[0], scale[1]);
						if (turn !== 0) {
							outer.rotate(turn);
						}
						outer.addChild(box(3.3, 2.6, size[0], size[1], clipped));
						seen.push(await draw(app, outer, [view]));
					}
					const [filled, clip] = seen;
					// on fractions of pixels, it covers every pixel it touches. Turned,
					// it is the box around it on a GPU (see the next test), also
					// around what of it is out of view: it only has to cut nothing
					const subPixel = renderer.settings.subPixel ? 1 : 0;
					const room = turn === 0 ? subPixel : SIZE;
					const say = `case ${i}: ${JSON.stringify({ settings, at, size, scale, turn, scroll, filled, clip })}`;
					if (filled[2] === -1) {
						const area = (clip[2] - clip[0]) * (clip[3] - clip[1]);
						expect(clip[2] === -1 || (room > 0 && area < 2 * SIZE), say).toBe(
							true,
						);
						continue;
					}
					for (let edge = 0; edge < 4; edge++) {
						// how far the clip goes past what is filled
						const past =
							edge < 2 ? filled[edge] - clip[edge] : clip[edge] - filled[edge];
						expect(past, say).toBeGreaterThanOrEqual(0);
						expect(past, say).toBeLessThanOrEqual(room);
					}
				}
			} finally {
				renderer.settings.subPixel = false;
			}
		});

		it("turned, it is around what it clips", async (ctx) => {
			const app = getApp(ctx);
			for (const turn of [0.3, Math.PI / 4, 2, 4, 5.9]) {
				const seen = [];
				for (const clipped of [false, true]) {
					const outer = new Container(64, 64, SIZE, SIZE);
					outer.rotate(turn);
					outer.addChild(box(-20, -12, 40, 24, clipped));
					seen.push(
						await draw(app, outer, [
							camera({ zoom: 1.5, screenX: -32, screenY: -32 }),
						]),
					);
				}
				for (let edge = 0; edge < 4; edge++) {
					// the last pixel a corner fills can be just inside the box
					expect(
						Math.abs(seen[1][edge] - seen[0][edge]),
						`turned ${turn}: ${seen.join(" and ")}`,
					).toBeLessThanOrEqual(2);
				}
			}
		});

		it("with no size, or a size that is not a number, it breaks nothing", async (ctx) => {
			const app = getApp(ctx);
			const view = () => {
				return camera({ zoom: 0.5 });
			};
			expect((await draw(app, box(10, 10, 0, 20, true), [view()]))[2]).toBe(-1);
			const { renderer } = app;
			for (const bad of [NaN, Infinity]) {
				renderer.save();
				renderer.clipRect(0, 0, bad, 10);
				renderer.restore();
			}
			expect(await draw(app, box(24, 16, 16, 24, true), [view()])).toEqual([
				12, 8, 20, 20,
			]);
		});

		if (backend !== video.CANVAS) {
			it("in a 3D view", async (ctx) => {
				const app = getApp(ctx);
				const view = camera({}, Camera3d);
				const place = (clipped) => {
					const one = box(-20, -12, 30, 20, clipped);
					one.pos.z = 200;
					return one;
				};
				const filled = await draw(app, place(false), [view]);
				expect(filled[2] - filled[0]).toBeGreaterThan(8);
				const clipped = await draw(app, place(true), [view]);
				for (let i = 0; i < 4; i++) {
					// the clip covers every pixel it touches
					expect(Math.abs(clipped[i] - filled[i])).toBeLessThanOrEqual(1);
				}
			});

			it("off screen, at any size, as on the screen", async (ctx) => {
				const app = getApp(ctx);
				const { renderer, world } = app;
				const one = box(24, 16, 16, 24, true);
				world.addChild(one);
				// a view next to another, in 2D and in 3D
				const views = [
					[[24, 16, 40, 40], camera()],
					[
						[70, 68, 74, 74],
						camera({ zoom: 0.25, screenX: 64, screenY: 64 }, Camera2d, 64),
					],
				];
				try {
					world.update(16);
					for (const [expected, view] of views) {
						for (const scale of [1, 0.5, 2]) {
							const target = renderer.createRenderTarget(
								SIZE * scale,
								SIZE * scale,
							);
							renderer.clear();
							renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
							view.draw(renderer, world);
							renderer._targetPass.end();
							renderer.flush();
							const found = whiteBox(await target.toImageData());
							target.destroy();
							expect(found, `at ${scale}`).toEqual(
								expected.map((edge) => {
									return edge * scale;
								}),
							);
						}
					}
				} finally {
					world.removeChildNow(one);
				}
			});

			it("a 3D view next to another, off screen at half the size", async (ctx) => {
				const app = getApp(ctx);
				const { renderer, world } = app;
				const make = () => {
					const made = box(-20, -12, 30, 20, true);
					made.pos.z = 200;
					return made;
				};
				const view = camera({ screenX: 64, screenY: 32 }, Camera3d, 64);
				const shown = await draw(app, make(), [view]);
				const one = make();
				expect(shown[0]).toBeGreaterThanOrEqual(64);
				expect(shown[2] - shown[0]).toBeGreaterThan(4);
				const target = renderer.createRenderTarget(SIZE / 2, SIZE / 2);
				world.addChild(one);
				try {
					renderer.clear();
					world.update(16);
					renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
					view.draw(renderer, world);
					renderer._targetPass.end();
					renderer.flush();
					const found = whiteBox(await target.toImageData());
					for (let i = 0; i < 4; i++) {
						expect(Math.abs(found[i] - shown[i] / 2)).toBeLessThanOrEqual(1);
					}
				} finally {
					target.destroy();
					world.removeChildNow(one);
				}
			});

			it("a scissor too, and the one around it is found again", async (ctx) => {
				const app = getApp(ctx);
				const { renderer } = app;
				const view = camera({ zoom: 0.5 });
				renderer.clear();
				renderer.save();
				renderer.resetTransform();
				view._setupNonDefaultProjection(renderer);
				renderer.enableScissor(0, 0, 64, 64);
				expect([...renderer.currentScissor]).toEqual([0, 0, 32, 32]);
				renderer.save();
				renderer.clipRect(32, 32, 64, 64);
				expect([...renderer.currentScissor]).toEqual([16, 16, 16, 16]);
				renderer.restore();
				expect([...renderer.currentScissor]).toEqual([0, 0, 32, 32]);
				renderer.restore();
				renderer.disableScissor();
				renderer.setProjection(camera().projectionMatrix);
				renderer.flush();
			});
		}
	});
}
