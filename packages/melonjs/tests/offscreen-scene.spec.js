/**
 * What works on the screen works off the screen: a scene with a bit of
 * everything, drawn into a render target of any size (`renderer._targetPass`),
 * is the scene on the screen; and a pass opened anywhere in the middle of a
 * scene leaves that scene as it would be without it.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
	BlurEffect,
	Camera2d,
	Camera3d,
	Container,
	DesaturateEffect,
	Ellipse,
	Light2d,
	Mesh,
	OutlineEffect,
	Polygon,
	Rect,
	Renderable,
	RoundRect,
	Sprite,
	VignetteEffect,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";

const SIZE = 128;

/** an object of a size that draws what it is told */
class Drawn extends Renderable {
	constructor(x, y, width, height, paint) {
		super(x, y, width, height);
		this.anchorPoint.set(0, 0);
		this.paint = paint;
	}
	draw(renderer) {
		renderer.translate(this.pos.x, this.pos.y);
		this.paint(renderer);
	}
}

const rect = (color, x, y, width, height) => {
	return (renderer) => {
		renderer.setColor(color);
		renderer.fillRect(x, y, width, height);
	};
};

const container = (x, y, width, height, children, settings = {}) => {
	const made = Object.assign(new Container(x, y, width, height), settings);
	for (const child of children) {
		made.addChild(child);
	}
	return made;
};

/** the scenes, each by what is in it: the objects of one, made anew */
const SCENES = {
	"masks inside one another": () => {
		const inner = new Drawn(8, 8, 40, 40, rect("#ffff00", -20, -20, 90, 90));
		inner.mask = new Ellipse(20, 20, 30, 30);
		const middle = container(6, 6, 52, 52, [
			new Drawn(0, 0, 52, 52, rect("#3366cc", -9, -9, 90, 90)),
			inner,
		]);
		middle.mask = new RoundRect(2, 2, 44, 44, 10);
		const outer = container(10, 30, 60, 60, [middle]);
		outer.mask = new Polygon(0, 0, [
			{ x: 0, y: 0 },
			{ x: 56, y: 8 },
			{ x: 40, y: 60 },
			{ x: 4, y: 50 },
		]);
		return [outer];
	},
	"a mask that cuts holes": () => {
		return [
			new Drawn(20, 20, 80, 80, (renderer) => {
				renderer.save();
				renderer.setMask(new Ellipse(30, 30, 30, 20), true);
				renderer.setMask(new Rect(50, 50, 20, 20), true);
				rect("#cc4400", 0, 0, 80, 80)(renderer);
				renderer.clearMask();
				renderer.restore();
				rect("#00ccff", 70, 70, 10, 10)(renderer);
			}),
		];
	},
	"a clip, in a mask, in a clip": () => {
		const text = container(
			6,
			20,
			30,
			12,
			[new Drawn(-10, -4, 60, 20, rect("#22ff88", 0, 0, 60, 20))],
			{ clipping: true },
		);
		const dial = container(20, 20, 60, 60, [
			new Drawn(0, 0, 60, 60, rect("#113322", -20, -20, 99, 99)),
			text,
		]);
		dial.mask = new Ellipse(30, 30, 50, 50);
		return [container(8, 8, 60, 50, [dial], { clipping: true })];
	},
	"blend modes, over what is behind": () => {
		return ["multiply", "overlay", "screen", "difference", "soft-light"].map(
			(mode, i) => {
				const one = new Drawn(
					10 + i * 20,
					20 + i * 8,
					36,
					36,
					rect("#cc8844", 0, 0, 36, 36),
				);
				one.blendMode = mode;
				return one;
			},
		);
	},
	"gradients, strokes and see-through shapes": () => {
		return [
			new Drawn(10, 10, 100, 100, (renderer) => {
				const gradient = renderer.createLinearGradient(0, 0, 100, 0);
				gradient.addColorStop(0, "#ff0000");
				gradient.addColorStop(1, "#0000ff");
				renderer.setColor(gradient);
				renderer.fill(new Ellipse(40, 40, 60, 40));
				renderer.setColor("#ffffff");
				renderer.lineWidth = 4;
				renderer.stroke(new RoundRect(10, 10, 70, 60, 12));
				renderer.lineWidth = 1;
				renderer.setGlobalAlpha(0.5);
				rect("#00ff00", 50, 50, 40, 40)(renderer);
				renderer.setGlobalAlpha(1);
			}),
		];
	},
	"one effect, and two, inside a clip and a mask": (renderer) => {
		const sprite = (x, y, effects) => {
			const made = new Sprite(x, y, {
				image: solidCanvas("#ff8800", 32),
				anchorPoint: { x: 0, y: 0 },
			});
			made.postEffects = effects;
			return made;
		};
		const masked = container(64, 20, 50, 80, [
			sprite(-6, 10, [
				new DesaturateEffect(renderer),
				new OutlineEffect(renderer, { width: 2 }),
			]),
		]);
		masked.mask = new Ellipse(20, 26, 36, 36);
		return [
			container(
				10,
				10,
				40,
				60,
				[
					sprite(4, 4, [new DesaturateEffect(renderer)]),
					sprite(20, 30, [
						new DesaturateEffect(renderer),
						new BlurEffect(renderer),
					]),
				],
				{ clipping: true },
			),
			masked,
		];
	},
	"lights, and what is turned, scaled and mirrored": () => {
		const turned = container(70, 60, 40, 40, [
			new Drawn(0, 0, 40, 40, rect("#ffffff", 0, 0, 40, 40)),
		]);
		turned.rotate(0.6);
		turned.scale(-0.8, 1.3);
		return [turned, new Light2d(60, 60, 40, 40, "#ffcc66", 0.8)];
	},
};

/** how many pixels are not the same, by more than a hair */
const different = (one, other, hair = 2) => {
	let count = 0;
	for (let i = 0; i < one.data.length; i += 4) {
		for (let c = 0; c < 3; c++) {
			if (Math.abs(one.data[i + c] - other.data[i + c]) > hair) {
				count++;
				break;
			}
		}
	}
	return count;
};

/** an image shrunk by a whole number, each pixel the mean of those it covers */
const shrink = (image, by) => {
	const width = image.width / by;
	const height = image.height / by;
	const data = new Float32Array(width * height * 4);
	for (let i = 0; i < image.data.length; i++) {
		const x = Math.floor(((i >> 2) % image.width) / by);
		const y = Math.floor((i >> 2) / image.width / by);
		data[(y * width + x) * 4 + (i & 3)] += image.data[i] / (by * by);
	}
	return { data, width, height };
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`off the screen as on it: ${name}`, () => {
		const getApp = useGPUApp(backend, SIZE, {
			antiAlias: false,
			failIfMajorPerformanceCaveat: false,
		});
		let cleanUp = [];

		afterEach(() => {
			for (const undo of cleanUp.splice(0)) {
				undo();
			}
			cleanUp = [];
		});

		/** put a scene over a background of two colors, for blends to show */
		const setUp = async (app, scene) => {
			const objects = [
				new Drawn(0, 0, SIZE, SIZE, (renderer) => {
					rect("#204060", 0, 0, SIZE, SIZE)(renderer);
					rect("#a0b0c0", 0, 0, SIZE / 2, SIZE)(renderer);
				}),
				...scene(app.renderer),
			];
			objects.forEach((one, i) => {
				app.world.addChild(one, i);
			});
			cleanUp.push(() => {
				for (const one of objects) {
					app.world.removeChildNow(one);
				}
			});
			// the world sorts what was added once the caller is done
			await new Promise((resolve) => {
				setTimeout(resolve, 20);
			});
			app.world.update(16);
			return objects;
		};

		const onScreen = (app, cameras) => {
			const { renderer, world } = app;
			renderer.clear();
			for (const view of cameras) {
				view.draw(renderer, world);
			}
			return grabFrame(renderer);
		};

		/** the same, off the screen, `scale` times as large */
		const offScreen = async (app, cameras, scale) => {
			const { renderer, world } = app;
			renderer.clear();
			renderer.drawPending();
			const target = renderer.createRenderTarget(SIZE * scale, SIZE * scale);
			renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
			for (const view of cameras) {
				view.draw(renderer, world);
			}
			renderer._targetPass.end();
			renderer.flush();
			const image = await target.toImageData();
			target.destroy();
			return image;
		};

		const main = (settings = {}) => {
			return Object.assign(new Camera2d(0, 0, SIZE, SIZE), settings);
		};
		const minimap = () => {
			return Object.assign(new Camera2d(0, 0, 48, 48), {
				screenX: 76,
				screenY: 4,
				zoom: 0.375,
			});
		};

		/** the ways the cameras look at a scene */
		const views = (renderer) => {
			return {
				"the whole view": [main()],
				"zoomed in, and a minimap": [main({ zoom: 2 }), minimap()],
				"with an effect on the camera": [
					main({
						postEffects: [
							new DesaturateEffect(renderer),
							new VignetteEffect(renderer),
						],
					}),
					minimap(),
				],
			};
		};

		for (const [title, scene] of Object.entries(SCENES)) {
			it(`${title}: the same picture`, async (ctx) => {
				const app = getApp(ctx);
				await setUp(app, scene);
				for (const [view, cameras] of Object.entries(views(app.renderer))) {
					const screen = await onScreen(app, cameras);
					const same = await offScreen(app, cameras, 1);
					expect(different(screen, same), `${view}, as large`).toBe(0);
					// larger, a curve has finer steps and an effect finer pixels:
					// only the edges change
					const large = await offScreen(app, cameras, 2);
					expect(
						different(screen, shrink(large, 2), 90),
						`${view}, twice as large`,
					).toBeLessThan(SIZE * SIZE * 0.03);
				}
				// and none of it has changed the screen
				const again = await onScreen(app, [main()]);
				const first = await onScreen(app, [main()]);
				expect(different(again, first)).toBe(0);
			});

			it(`${title}: a pass opened anywhere in it changes nothing`, async (ctx) => {
				const app = getApp(ctx);
				const { renderer } = app;
				const objects = await setUp(app, scene);
				const expected = await onScreen(app, [main(), minimap()]);

				// before and after each object, whatever is set there: a clip, a
				// mask, an effect, a blend mode
				const sizes = [
					[40, 30],
					[200, 150],
					[SIZE, SIZE],
				];
				const targets = [];
				let passes = 0;
				const pass = () => {
					const [width, height] = sizes[passes % sizes.length];
					passes++;
					renderer.drawPending();
					const target = renderer.createRenderTarget(width, height);
					targets.push(target);
					renderer._targetPass.begin(target, 0, 0, width, height);
					rect("#ff00ff", 0, 0, width, height)(renderer);
					renderer.save();
					renderer.clipRect(4, 4, 10, 10);
					renderer.setMask(new Ellipse(8, 8, 10, 10));
					renderer.setBlendMode(passes % 2 === 0 ? "multiply" : "additive");
					renderer.setGlobalAlpha(0.3);
					renderer.setTint("#00ff00");
					rect("#ffffff", 0, 0, 30, 30)(renderer);
					renderer.clearMask();
					renderer.restore();
					// left on, as what a game draws may
					renderer.translate(9, 9);
					renderer.clipRect(0, 0, 3, 3);
					renderer.lineWidth = 7;
					renderer.setMask(new Rect(0, 0, 2, 2));
					renderer._targetPass.end();
				};
				const wrap = (one) => {
					const { draw } = one;
					one.draw = function (...args) {
						pass();
						draw.apply(this, args);
						pass();
					};
					cleanUp.unshift(() => {
						delete one.draw;
					});
					one.getChildren?.().forEach(wrap);
				};
				objects.forEach(wrap);
				const found = await onScreen(app, [main(), minimap()]);
				expect(passes).toBeGreaterThan(3);
				for (const target of targets) {
					target.destroy();
				}
				expect(different(expected, found)).toBe(0);
			});
		}

		it("a 3D scene next to a 2D one: the same picture", async (ctx) => {
			const app = getApp(ctx);
			await setUp(app, () => {
				const h = 30;
				return ["#ff3300", "#33ff00"].map((tint, i) => {
					const mesh = new Mesh(0, 0, {
						vertices: [-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0],
						uvs: [0, 0, 1, 0, 1, 1, 0, 1],
						indices: [0, 1, 2, 0, 2, 3],
						texture: solidCanvas("#ffffff", 4),
						cullBackFaces: false,
						width: 2 * h,
						height: 2 * h,
					});
					mesh.pos.set(i * 20 - 10, i * 10, 200 + i * 40);
					mesh.tint.parseCSS(tint);
					return mesh;
				});
			});
			const cameras = [
				new Camera3d(0, 0, SIZE, SIZE),
				Object.assign(new Camera3d(0, 0, 48, 64), {
					screenX: 72,
					screenY: 40,
				}),
			];
			const screen = await onScreen(app, cameras);
			// the meshes are there
			expect(different(screen, await onScreen(app, [main()]))).toBeGreaterThan(
				200,
			);
			expect(different(screen, await offScreen(app, cameras, 1))).toBe(0);
			expect(
				different(screen, shrink(await offScreen(app, cameras, 2), 2), 90),
			).toBeLessThan(SIZE * SIZE * 0.03);
		});
	});
}
