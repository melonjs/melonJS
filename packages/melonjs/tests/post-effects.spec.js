/**
 * What post effects put on the screen, the same with WebGL and WebGPU: the
 * order a chain runs in, one inside another, what the screen is left as for
 * the next draw, and a frame that fails in the middle of an effect.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Container,
	event,
	Matrix3d,
	Polygon,
	Rect,
	Renderable,
	ShaderEffect,
	Sprite,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { expectPixelClose, grabFrame, solidCanvas } from "./helpers/pixels.js";

const SIZE = 64;
const RED = [255, 0, 0];
const GREEN = [0, 255, 0];
const BLUE = [0, 0, 255];
const WHITE = [255, 255, 255];

const effectOf = (renderer, glsl, wgsl) => {
	return new ShaderEffect(renderer, {
		glsl: `vec4 apply(vec4 color, vec2 uv) { ${glsl} }`,
		wgsl: `fn apply(color : vec4f, uv : vec2f) -> vec4f { ${wgsl} }`,
	});
};

/** draws the color as it is */
const same = (renderer) => {
	return effectOf(renderer, "return color;", "return color;");
};

/** half as bright: not the same before `lighter` as after it */
const darker = (renderer) => {
	return effectOf(
		renderer,
		"return vec4(color.rgb * 0.5, color.a);",
		"return vec4f(color.rgb * 0.5, color.a);",
	);
};

/** a quarter of white added */
const lighter = (renderer) => {
	return effectOf(
		renderer,
		"return vec4(color.rgb + 0.25 * color.a, color.a);",
		"return vec4f(color.rgb + 0.25 * color.a, color.a);",
	);
};

/** red, green and blue each one place on */
const turned = (renderer) => {
	return effectOf(
		renderer,
		"return vec4(color.brg, color.a);",
		"return vec4f(color.brg, color.a);",
	);
};

/** what is on the screen there, its colors turned as `turned` does */
const seen = (renderer) => {
	return new ShaderEffect(renderer, {
		glsl: `uniform sampler2D screenTex : screen_texture;
			vec4 apply(vec4 color, vec2 uv) {
				return vec4(texture2D(screenTex, screen_uv).brg, 1.0) * color.a;
			}`,
		wgsl: `fn apply(color : vec4f, uv : vec2f) -> vec4f {
				return vec4f(textureSample(screen_texture, screen_sampler, screen_uv).brg, 1.0) * color.a;
			}`,
	});
};

/** draws what the test gives it, over the whole canvas */
class Custom extends Renderable {
	constructor(paint) {
		super(0, 0, SIZE, SIZE);
		this.anchorPoint.set(0, 0);
		this.paint = paint;
	}
	draw(renderer) {
		this.paint(renderer);
	}
}

for (const antiAlias of [false, true]) {
	for (const [name, backend] of GPU_BACKENDS) {
		describe(`post effects: ${name}, antiAlias ${antiAlias}`, () => {
			const getRenderer = useGPUBackend(backend, SIZE, { antiAlias });
			const made = [];

			afterEach(() => {
				for (const one of made.splice(0)) {
					one.destroy();
				}
			});

			const keep = (one, effects = []) => {
				made.push(one);
				for (const effect of effects) {
					one.addPostEffect(effect);
				}
				return one;
			};

			/** a square of one color, from its top-left corner */
			const square = (color, x, y, size, effects) => {
				const image = solidCanvas(color, size);
				const sprite = new Sprite(x, y, { image });
				sprite.anchorPoint.set(0, 0);
				return keep(sprite, effects);
			};

			const show = (renderer, ...all) => {
				for (const one of all) {
					one.preDraw(renderer);
					one.draw(renderer);
					one.postDraw(renderer);
				}
			};

			/** what a camera gives the renderer: only what the effects read */
			const cameraWith = (effects, settings = {}) => {
				return {
					postEffects: effects,
					_postEffectManaged: true,
					isDefault: true,
					screenX: 0,
					screenY: 0,
					width: SIZE,
					height: SIZE,
					...settings,
				};
			};

			const start = (renderer, background = "#000000") => {
				renderer.backgroundColor.parseCSS(background);
				renderer.clear();
				renderer.save();
				renderer.resetTransform();
			};

			/** ends the frame, and gives the color at a pixel */
			const finish = async (renderer) => {
				renderer.restore();
				const { data } = await grabFrame(renderer);
				return (x, y) => {
					const at = (y * SIZE + x) * 4;
					return [...data.slice(at, at + 3)];
				};
			};

			describe("a chain", () => {
				// (0 + 64) / 2 one way, 0 / 2 + 64 the other; red stops at 255
				// in between
				for (const [order, count, expected] of [
					["lighter, darker", 2, [128, 32, 32]],
					["darker, lighter", 2, [191, 64, 64]],
					["lighter, darker, lighter", 3, [191, 96, 96]],
					["lighter, darker, lighter, darker", 4, [96, 48, 48]],
				]) {
					it(`runs in order: ${order}`, async (ctx) => {
						const renderer = getRenderer(ctx);
						const kinds = { lighter, darker };
						const effects = order.split(", ").map((kind) => {
							return kinds[kind](renderer);
						});
						expect(effects).toHaveLength(count);
						const one = square("#ff0000", 16, 16, 32, effects);
						// drawn again, its targets are used again
						for (let frame = 0; frame < 3; frame++) {
							start(renderer, "#0000ff");
							show(renderer, one);
							const pixel = await finish(renderer);
							expectPixelClose(pixel(32, 32), expected);
							expectPixelClose(pixel(8, 8), BLUE);
						}
					});
				}

				it("skips the effects that are disabled", async (ctx) => {
					const renderer = getRenderer(ctx);
					const off = darker(renderer);
					off.enabled = false;
					const one = square("#ff0000", 16, 16, 32, [
						turned(renderer),
						off,
						turned(renderer),
					]);
					start(renderer);
					show(renderer, one);
					expectPixelClose((await finish(renderer))(32, 32), BLUE);
				});

				it("leaves what is drawn before and after as it is", async (ctx) => {
					const renderer = getRenderer(ctx);
					const before = square("#ff0000", 0, 0, 16);
					const chain = square("#ff0000", 24, 0, 16, [
						turned(renderer),
						same(renderer),
					]);
					const after = square("#ff0000", 48, 0, 16);
					start(renderer, "#ffffff");
					// all three waiting in the same batch, if it let them
					show(renderer, before, chain, after);
					const pixel = await finish(renderer);
					expectPixelClose(pixel(8, 8), RED);
					expectPixelClose(pixel(32, 8), GREEN);
					expectPixelClose(pixel(56, 8), RED);
					expectPixelClose(pixel(32, 40), WHITE);
				});

				it("gives back the projection, the tint, the opacity, the blend mode and the clip", async (ctx) => {
					const renderer = getRenderer(ctx);
					const one = square("#ff0000", 0, 0, 16, [
						same(renderer),
						same(renderer),
					]);
					one.setOpacity(0.5);
					one.blendMode = "additive";
					start(renderer);
					renderer.clipRect(0, 0, 40, SIZE);
					renderer.setGlobalAlpha(0.75);
					const projection = new Matrix3d().copy(renderer.projectionMatrix);
					show(renderer, one);
					expect([...renderer.projectionMatrix.val]).toEqual([
						...projection.val,
					]);
					expect(renderer.getGlobalAlpha()).toBeCloseTo(0.75, 5);
					expect(renderer.getBlendMode()).toBe("normal");
					expect(renderer.customShader).toBeUndefined();
					renderer.setGlobalAlpha(1);
					renderer.drawImage(solidCanvas("#00ff00", 4), 0, 32, SIZE, 16);
					const pixel = await finish(renderer);
					expectPixelClose(pixel(32, 40), GREEN);
					expectPixelClose(pixel(48, 40), [0, 0, 0]);
				});

				it("draws whole whatever blend mode was left set", async (ctx) => {
					const renderer = getRenderer(ctx);
					const camera = cameraWith([same(renderer), same(renderer)]);
					start(renderer);
					renderer.setBlendMode("multiply");
					renderer.beginPostEffect(camera);
					renderer.setColor("#00ff00");
					renderer.fillRect(16, 16, 32, 32);
					renderer.endPostEffect(camera);
					expectPixelClose((await finish(renderer))(32, 32), GREEN);
					for (const effect of camera.postEffects) {
						effect.destroy();
					}
				});

				it("has edges as smooth as the canvas has", async (ctx) => {
					const renderer = getRenderer(ctx);
					const slope = new Polygon(0, 0, [
						{ x: 8, y: 8 },
						{ x: 56, y: 24 },
						{ x: 8, y: 56 },
					]);
					const shape = () => {
						const one = new Custom((r) => {
							r.setColor("#ffffff");
							r.fill(slope);
						});
						return keep(one);
					};
					const between = async (...all) => {
						start(renderer);
						show(renderer, ...all);
						const pixel = await finish(renderer);
						let count = 0;
						for (let y = 0; y < SIZE; y++) {
							for (let x = 0; x < SIZE; x++) {
								const [red] = pixel(x, y);
								if (red > 8 && red < 247) {
									count++;
								}
							}
						}
						return count;
					};
					const plain = await between(shape());
					const chained = shape();
					chained.addPostEffect(same(renderer));
					chained.addPostEffect(same(renderer));
					expect(plain > 0).toBe(antiAlias);
					expect(await between(chained)).toBe(plain);
				});

				it("follows the canvas when it is resized", async (ctx) => {
					const renderer = getRenderer(ctx);
					const one = square("#ff0000", 0, 0, 16, [
						turned(renderer),
						same(renderer),
					]);
					start(renderer);
					show(renderer, one);
					expectPixelClose((await finish(renderer))(8, 8), GREEN);
					const projection = new Matrix3d().copy(renderer.projectionMatrix);
					renderer.resize(SIZE / 2, SIZE / 2);
					renderer.setProjection(
						new Matrix3d().ortho(0, SIZE / 2, SIZE / 2, 0, -1000, 1000),
					);
					start(renderer);
					show(renderer, one);
					renderer.restore();
					const { data, width } = await grabFrame(renderer);
					expect(width).toBe(SIZE / 2);
					expectPixelClose(data.slice((8 * width + 8) * 4), GREEN);
					expectPixelClose(data.slice((24 * width + 24) * 4), [0, 0, 0]);
					renderer.resize(SIZE, SIZE);
					renderer.setProjection(projection);
				});
			});

			describe("one inside another", () => {
				it("a chain in a container's chain, in a camera's: each once", async (ctx) => {
					const renderer = getRenderer(ctx);
					const chain = () => {
						return [turned(renderer), same(renderer)];
					};
					const inner = square("#ff0000", 0, 0, 16, chain());
					const plain = square("#ff0000", 24, 0, 16);
					const outer = keep(
						new Custom((r) => {
							show(r, inner, plain);
						}),
						chain(),
					);
					const alone = square("#ff0000", 48, 0, 16);
					const camera = cameraWith(chain());
					// red, turned once, twice or three times
					const seen = [RED, BLUE, GREEN];
					for (let frame = 0; frame < 2; frame++) {
						start(renderer, "#ff0000");
						expect(renderer.beginPostEffect(camera)).toBe(true);
						show(renderer, outer, alone);
						renderer.endPostEffect(camera);
						const pixel = await finish(renderer);
						expectPixelClose(pixel(8, 8), seen[0]);
						expectPixelClose(pixel(32, 8), seen[1]);
						expectPixelClose(pixel(56, 8), seen[2]);
						expectPixelClose(pixel(32, 40), GREEN);
					}
					for (const effect of camera.postEffects) {
						effect.destroy();
					}
				});

				it("keeps what the outer one was drawing, as the inner one's targets are made", async (ctx) => {
					const renderer = getRenderer(ctx);
					// none is made yet
					renderer._renderTargetPool.destroy();
					const box = new Container(0, 0, SIZE, SIZE);
					box.anchorPoint.set(0, 0);
					keep(box, [turned(renderer), same(renderer)]);
					start(renderer);
					box.preDraw(renderer);
					show(
						renderer,
						// still waiting in its batch as the next one begins
						square("#ff0000", 0, 0, 16),
						square("#ff0000", 32, 32, 16, [turned(renderer), same(renderer)]),
					);
					box.postDraw(renderer);
					const pixel = await finish(renderer);
					expectPixelClose(pixel(8, 8), GREEN);
					expectPixelClose(pixel(40, 40), BLUE);
				});

				it("lands at both opacities", async (ctx) => {
					const renderer = getRenderer(ctx);
					const parent = new Container(0, 0, SIZE, SIZE);
					keep(parent, [same(renderer), same(renderer)]);
					parent.setOpacity(0.5);
					const child = new Sprite(32, 32, {
						image: solidCanvas("#ffffff", 32),
					});
					child.addPostEffect(same(renderer));
					child.addPostEffect(same(renderer));
					child.setOpacity(0.5);
					parent.addChild(child);
					child.inViewport = true;
					start(renderer);
					show(renderer, parent);
					expectPixelClose((await finish(renderer))(32, 32), [64, 64, 64]);
				});
			});

			describe("where it lands", () => {
				it("inside the clip it is drawn in", async (ctx) => {
					const renderer = getRenderer(ctx);
					const one = square("#ff0000", 0, 0, 64, [
						turned(renderer),
						same(renderer),
					]);
					start(renderer);
					renderer.clipRect(16, 8, 32, 32);
					show(renderer, one);
					const pixel = await finish(renderer);
					expectPixelClose(pixel(32, 12), GREEN);
					expectPixelClose(pixel(32, 4), [0, 0, 0]);
					expectPixelClose(pixel(32, 48), [0, 0, 0]);
					expectPixelClose(pixel(8, 24), [0, 0, 0]);
				});

				it("inside its mask", async (ctx) => {
					const renderer = getRenderer(ctx);
					const one = square("#ff0000", 0, 0, 64);
					one.mask = new Rect(0, 0, 32, 64);
					one.addPostEffect(turned(renderer));
					start(renderer);
					show(renderer, one);
					const pixel = await finish(renderer);
					expectPixelClose(pixel(16, 32), GREEN);
					expectPixelClose(pixel(48, 32), [0, 0, 0]);
				});

				it("a camera's on its own part of the screen", async (ctx) => {
					const renderer = getRenderer(ctx);
					const camera = cameraWith([turned(renderer), same(renderer)], {
						isDefault: false,
						_postEffectOver: true,
						screenX: 40,
						screenY: 8,
						width: 16,
						height: 16,
					});
					const red = square("#ff0000", 0, 0, 64);
					start(renderer, "#0000ff");
					expect(renderer.beginPostEffect(camera)).toBe(true);
					show(renderer, red);
					renderer.endPostEffect(camera);
					// and the next draw is not cut to it
					show(renderer, square("#ffffff", 0, 48, 16));
					const pixel = await finish(renderer);
					expectPixelClose(pixel(48, 16), GREEN);
					expectPixelClose(pixel(48, 4), BLUE);
					expectPixelClose(pixel(48, 28), BLUE);
					expectPixelClose(pixel(32, 16), BLUE);
					expectPixelClose(pixel(8, 56), WHITE);
					for (const effect of camera.postEffects) {
						effect.destroy();
					}
				});

				it("a camera's that sets a viewport of its own, as a split screen in 3D does", async (ctx) => {
					const renderer = getRenderer(ctx);
					for (const count of [1, 2]) {
						const camera = cameraWith(
							[turned(renderer), same(renderer)].slice(0, count),
							{
								isDefault: false,
								_postEffectOver: true,
								screenX: 32,
								screenY: 0,
								width: 32,
								height: 32,
							},
						);
						start(renderer, "#0000ff");
						renderer.beginPostEffect(camera);
						// the top right quarter, counted from the bottom left
						renderer.setViewport(32, 32, 32, 32);
						show(
							renderer,
							square("#ff0000", 0, 0, 32),
							square("#ffffff", 32, 32, 32),
						);
						renderer.endPostEffect(camera);
						renderer.setViewport(0, 0, SIZE, SIZE);
						show(renderer, square("#ffffff", 0, 48, 16));
						const pixel = await finish(renderer);
						expectPixelClose(pixel(40, 8), GREEN);
						expectPixelClose(pixel(56, 24), WHITE);
						expectPixelClose(pixel(56, 8), BLUE);
						expectPixelClose(pixel(16, 16), BLUE);
						expectPixelClose(pixel(48, 48), BLUE);
						expectPixelClose(pixel(8, 56), WHITE);
						for (const effect of camera.postEffects) {
							effect.destroy();
						}
					}
				});

				it("inside a view that sets a viewport, along with what is drawn after it", async (ctx) => {
					const renderer = getRenderer(ctx);
					start(renderer, "#0000ff");
					renderer.setViewport(32, 32, 32, 32);
					show(
						renderer,
						square("#ff0000", 0, 0, 32, [turned(renderer), same(renderer)]),
						square("#ffffff", 32, 32, 32),
					);
					renderer.setViewport();
					const pixel = await finish(renderer);
					// at half the size, in the top right quarter
					expectPixelClose(pixel(40, 8), GREEN);
					expectPixelClose(pixel(56, 24), WHITE);
					expectPixelClose(pixel(56, 8), BLUE);
					expectPixelClose(pixel(16, 16), BLUE);
					expectPixelClose(pixel(48, 48), BLUE);
				});

				it("inside such a view, in a blend mode that reads what is behind", async (ctx) => {
					const renderer = getRenderer(ctx);
					start(renderer, "#0000ff");
					renderer.setViewport(32, 32, 32, 32);
					const mixed = square("#ffffff", 0, 0, 32);
					mixed.blendMode = "difference";
					show(renderer, mixed, square("#ff0000", 32, 32, 32));
					renderer.setViewport();
					const pixel = await finish(renderer);
					expectPixelClose(pixel(40, 8), [255, 255, 0]);
					expectPixelClose(pixel(56, 24), RED);
					expectPixelClose(pixel(16, 16), BLUE);
				});

				it("a viewport a game sets lasts from one frame to the next", async (ctx) => {
					const renderer = getRenderer(ctx);
					renderer.setViewport(0, 0, 32, 32);
					for (let frame = 0; frame < 2; frame++) {
						start(renderer, "#0000ff");
						show(renderer, square("#ffffff", 0, 0, SIZE));
						const pixel = await finish(renderer);
						expectPixelClose(pixel(8, 56), WHITE);
						expectPixelClose(pixel(48, 16), BLUE);
					}
					renderer.setViewport();
				});

				it("over what another camera drew, or in place of it", async (ctx) => {
					const renderer = getRenderer(ctx);
					for (const over of [true, false]) {
						const camera = cameraWith([same(renderer)], {
							_postEffectOver: over,
						});
						start(renderer, "#0000ff");
						show(renderer, square("#ff0000", 0, 0, 32));
						renderer.beginPostEffect(camera);
						show(renderer, square("#00ff00", 32, 32, 32));
						renderer.endPostEffect(camera);
						const pixel = await finish(renderer);
						expectPixelClose(pixel(48, 48), GREEN);
						expectPixelClose(pixel(16, 16), over ? RED : BLUE);
						camera.postEffects[0].destroy();
					}
				});
			});

			describe("with what is around it", () => {
				it("a draw waiting to be blended goes where it was headed", async (ctx) => {
					const renderer = getRenderer(ctx);
					const one = square("#ff0000", 32, 0, 16, [
						turned(renderer),
						same(renderer),
					]);
					start(renderer, "#ffffff");
					renderer.setBlendMode("difference");
					renderer.drawImage(solidCanvas("#ff0000", 4), 0, 0, 16, 16);
					// straight on to the chain, the mode still set
					renderer.save();
					expect(renderer.beginPostEffect(one)).toBe(true);
					renderer.setBlendMode("normal");
					renderer.drawImage(solidCanvas("#ff0000", 4), 32, 0, 16, 16);
					renderer.setBlendMode("normal");
					renderer.endPostEffect(one);
					renderer.restore();
					renderer.setBlendMode("normal");
					const pixel = await finish(renderer);
					expectPixelClose(pixel(8, 8), [0, 255, 255]);
					expectPixelClose(pixel(40, 8), GREEN);
					expectPixelClose(pixel(48, 48), WHITE);
				});
			});

			describe("an effect that reads the screen", () => {
				for (const others of [0, 1, 2]) {
					it(`sees what is behind a renderable, with ${others} other effects`, async (ctx) => {
						const renderer = getRenderer(ctx);
						// alone, it would be drawn with it: captured all the same
						const lens = square("#ffffff", 16, 16, 32, [
							seen(renderer),
							...[same(renderer), same(renderer)].slice(0, others),
						]);
						// above and below the middle: not upside down
						const back = square("#ff0000", 0, 0, 32);
						start(renderer, "#0000ff");
						show(renderer, back, lens);
						const pixel = await finish(renderer);
						expectPixelClose(pixel(24, 24), GREEN);
						expectPixelClose(pixel(24, 40), RED);
						expectPixelClose(pixel(4, 4), RED);
						expectPixelClose(pixel(4, 60), BLUE);
					});
				}

				it("inside another chain, sees what that one has drawn so far", async (ctx) => {
					const renderer = getRenderer(ctx);
					const box = new Container(0, 0, SIZE, SIZE);
					box.anchorPoint.set(0, 0);
					keep(box, [turned(renderer), same(renderer)]);
					const lens = square("#ffffff", 16, 16, 32, [
						seen(renderer),
						same(renderer),
					]);
					start(renderer, "#0000ff");
					box.preDraw(renderer);
					show(renderer, square("#ff0000", 0, 0, 32), lens);
					box.postDraw(renderer);
					const pixel = await finish(renderer);
					// red, turned by the lens, then by the box
					expectPixelClose(pixel(24, 24), BLUE);
					expectPixelClose(pixel(4, 4), GREEN);
				});

				it("sees what its camera has drawn", async (ctx) => {
					const renderer = getRenderer(ctx);
					for (const others of [0, 1]) {
						const camera = cameraWith([
							seen(renderer),
							...[same(renderer)].slice(0, others),
						]);
						start(renderer, "#0000ff");
						renderer.beginPostEffect(camera);
						show(renderer, square("#ff0000", 0, 0, 32));
						renderer.endPostEffect(camera);
						const pixel = await finish(renderer);
						expectPixelClose(pixel(8, 8), GREEN);
						expectPixelClose(pixel(48, 48), RED);
						for (const effect of camera.postEffects) {
							effect.destroy();
						}
					}
				});
			});

			describe("a frame that fails in the middle of an effect", () => {
				const failing = () => {
					return new Custom(() => {
						throw new Error("in the middle of a frame");
					});
				};
				const next = async (renderer, camera) => {
					const seen = [];
					for (let frame = 0; frame < 3; frame++) {
						start(renderer, "#0000ff");
						renderer.resetFrameState();
						if (camera) {
							renderer.beginPostEffect(camera);
						}
						show(
							renderer,
							square("#ff0000", 0, 0, 16),
							square("#ff0000", 32, 0, 16, [turned(renderer), same(renderer)]),
						);
						if (camera) {
							renderer.endPostEffect(camera);
						}
						seen.push(await finish(renderer));
					}
					for (const pixel of seen) {
						expectPixelClose(pixel(8, 8), RED);
						expectPixelClose(pixel(40, 8), GREEN);
						expectPixelClose(pixel(32, 48), BLUE);
					}
				};

				for (const kind of ["none", "a renderable's", "a camera's", "both"]) {
					it(`${kind}: the next frames are whole`, async (ctx) => {
						const renderer = getRenderer(ctx);
						const projection = new Matrix3d().copy(renderer.projectionMatrix);
						const camera =
							kind === "none" || kind === "a renderable's"
								? undefined
								: cameraWith([same(renderer), same(renderer)]);
						const broken = keep(
							failing(),
							kind === "none" || kind === "a camera's"
								? []
								: [same(renderer), same(renderer)],
						);
						expect(() => {
							start(renderer, "#0000ff");
							if (camera) {
								renderer.beginPostEffect(camera);
								// a view in a corner, as a split screen in 3D sets
								renderer.setViewport(32, 32, 32, 32);
							}
							show(renderer, broken);
						}).toThrow("in the middle of a frame");
						// a game's camera sets its own each frame
						renderer.setProjection(projection);
						await next(renderer, camera);
						for (const effect of camera?.postEffects ?? []) {
							effect.destroy();
						}
					});
				}

				it("or as the effect itself is drawn", async (ctx) => {
					const renderer = getRenderer(ctx);
					const projection = new Matrix3d().copy(renderer.projectionMatrix);
					const broken = square("#ff0000", 0, 0, 16, [
						turned(renderer),
						same(renderer),
					]);
					const blit = vi
						.spyOn(renderer, "_blit")
						.mockImplementationOnce(() => {
							throw new Error("in the middle of a frame");
						});
					expect(() => {
						start(renderer, "#0000ff");
						show(renderer, broken);
					}).toThrow("in the middle of a frame");
					blit.mockRestore();
					renderer.setProjection(projection);
					renderer.clear();
					expect(renderer._effectSpace.space).toBe(null);
					expect(renderer._effectSpace.scale).toBe(null);
					await next(renderer);
					// a blend mode that takes a shader still works
					start(renderer, "#0000ff");
					const mixed = square("#ffffff", 0, 0, 32);
					mixed.blendMode = "difference";
					show(renderer, mixed);
					expectPixelClose((await finish(renderer))(8, 8), [255, 255, 0]);
				});
			});

			describe("a frame that fails around a draw in a mode that takes a shader", () => {
				for (const inside of [false, true]) {
					for (const when of [
						"waiting",
						"as the screen is copied",
						"as it is mixed",
					]) {
						it(`${when}${inside ? ", in a chain" : ""}: the next frames are whole`, async (ctx) => {
							const renderer = getRenderer(ctx);
							const projection = new Matrix3d().copy(renderer.projectionMatrix);
							const mixed = (x) => {
								const one = square("#ffffff", x, 0, 16);
								one.blendMode = "difference";
								return one;
							};
							const fail = () => {
								throw new Error("in the middle of a frame");
							};
							const camera = cameraWith([same(renderer), same(renderer)]);
							start(renderer, "#0000ff");
							const spy =
								when === "waiting"
									? undefined
									: vi
											.spyOn(
												renderer,
												when === "as it is mixed" ? "_blit" : "toFrameTexture",
											)
											.mockImplementationOnce(fail);
							expect(() => {
								if (inside) {
									renderer.beginPostEffect(camera);
								}
								show(renderer, mixed(0));
								show(renderer, new Custom(fail));
							}).toThrow("in the middle of a frame");
							spy?.mockRestore();
							renderer.setProjection(projection);
							for (let frame = 0; frame < 2; frame++) {
								start(renderer, "#0000ff");
								renderer.resetFrameState();
								show(renderer, square("#ff0000", 48, 0, 16), mixed(32));
								const pixel = await finish(renderer);
								expectPixelClose(pixel(56, 8), RED);
								expectPixelClose(pixel(40, 8), [255, 255, 0]);
								expectPixelClose(pixel(8, 8), BLUE);
								expectPixelClose(pixel(32, 48), BLUE);
							}
							for (const effect of camera.postEffects) {
								effect.destroy();
							}
						});
					}
				}
			});

			it("a camera's effects leave the width of the lines alone, and so does a new frame", (ctx) => {
				const renderer = getRenderer(ctx);
				const camera = cameraWith([same(renderer), same(renderer)]);
				start(renderer);
				renderer.lineWidth = 5;
				renderer.beginPostEffect(camera);
				expect(renderer.lineWidth).toBe(5);
				renderer.endPostEffect(camera);
				expect(renderer.lineWidth).toBe(5);
				renderer.restore();
				renderer.lineWidth = 5;
				renderer.flush();
				renderer.clear();
				expect(renderer.lineWidth).toBe(5);
				renderer.lineWidth = 1;
				renderer.flush();
				for (const effect of camera.postEffects) {
					effect.destroy();
				}
			});

			it("what is waiting is drawn where it was headed when the target changes", async (ctx) => {
				const renderer = getRenderer(ctx);
				const other = renderer.createRenderTarget(SIZE, SIZE);
				start(renderer, "#0000ff");
				show(renderer, square("#ff0000", 0, 0, 16));
				renderer.setRenderTarget(other);
				renderer.clearRenderTarget();
				// were it still waiting, this would draw it here
				renderer.currentBatcher.flush();
				renderer.setRenderTarget(null);
				const pixel = await finish(renderer);
				other.destroy();
				expectPixelClose(pixel(8, 8), RED);
				expectPixelClose(pixel(40, 40), BLUE);
			});

			it("a clear to the background takes the marks of masks away, and one to transparent does not", (ctx) => {
				const renderer = getRenderer(ctx);
				const { gl } = renderer;
				const clears = gl && vi.spyOn(gl, "clear");
				const takesMarks = (clear) => {
					clears?.mockClear();
					renderer.pendingStencilClear = false;
					clear();
					return gl
						? (clears.mock.calls[0][0] & gl.STENCIL_BUFFER_BIT) !== 0
						: renderer.pendingStencilClear;
				};
				start(renderer);
				const taken = [
					takesMarks(() => {
						renderer.clearToBackground();
					}),
					takesMarks(() => {
						renderer.clearRenderTarget();
					}),
				];
				clears?.mockRestore();
				renderer.restore();
				renderer.flush();
				expect(taken).toEqual([true, false]);
			});

			it("says so each time what is drawn into changes, or is cleared", (ctx) => {
				const renderer = getRenderer(ctx);
				const other = renderer.createRenderTarget(16, 16);
				let count = 0;
				const said = (emitter) => {
					count += emitter === renderer ? 1 : 0;
				};
				event.on(event.RENDER_TARGET_CHANGED, said);
				const counts = [
					() => {
						renderer.clear();
					},
					() => {
						renderer.setRenderTarget(other);
					},
					() => {
						renderer.clearRenderTarget();
					},
					() => {
						renderer.setRenderTarget(null);
					},
				].map((change) => {
					count = 0;
					change();
					return count;
				});
				event.off(event.RENDER_TARGET_CHANGED, said);
				renderer.flush();
				other.destroy();
				expect(counts).toEqual([1, 1, 1, 1]);
			});

			it("its targets: as smooth as the canvas for what is drawn, in HDR for a camera only", (ctx) => {
				const renderer = getRenderer(ctx);
				const create = vi.spyOn(renderer, "createRenderTarget");
				renderer._renderTargetPool.destroy();
				renderer._advancedBlend.destroy();
				start(renderer);
				const mixed = square("#ffffff", 0, 0, 32, [
					same(renderer),
					same(renderer),
				]);
				const camera = cameraWith([same(renderer), same(renderer)]);
				renderer.beginPostEffect(camera);
				show(renderer, mixed);
				renderer.endPostEffect(camera);
				renderer.setBlendMode("difference");
				renderer.setBatcher("quad");
				renderer.setBlendMode("normal");
				renderer.restore();
				const options = create.mock.calls.map((call) => {
					return call[2];
				});
				create.mockRestore();
				expect(options).toEqual([
					{ antiAlias: true, hdr: true },
					{ antiAlias: false, hdr: true },
					{ antiAlias: true, hdr: false },
					{ antiAlias: false, hdr: false },
					// the blend modes': 8 bits, with no smooth edges of its own
					undefined,
				]);
				for (const effect of camera.postEffects) {
					effect.destroy();
				}
			});

			it("resolves and switches targets no more than it has to", (ctx) => {
				const renderer = getRenderer(ctx);
				const { gl } = renderer;
				if (gl === undefined) {
					ctx.skip();
					return;
				}
				const inner = square("#ff0000", 0, 0, 16, [
					same(renderer),
					same(renderer),
				]);
				const box = new Container(0, 0, SIZE, SIZE);
				box.anchorPoint.set(0, 0);
				keep(box, [same(renderer), same(renderer)]);
				const draw = () => {
					start(renderer);
					box.preDraw(renderer);
					show(renderer, inner);
					box.postDraw(renderer);
					renderer.restore();
					renderer.flush();
				};
				// its targets made
				draw();
				const resolves = vi.spyOn(gl, "blitFramebuffer");
				const clears = vi.spyOn(gl, "clear");
				const draws = vi.spyOn(gl, "drawElements");
				draw();
				const counts = [resolves, clears, draws].map((spy) => {
					const count = spy.mock.calls.length;
					spy.mockRestore();
					return count;
				});
				// one for each capture; the frame and two for each chain; the
				// square, then two effects for each chain
				expect(counts).toEqual([antiAlias ? 2 : 0, 5, 5]);
			});
		});
	}
}
