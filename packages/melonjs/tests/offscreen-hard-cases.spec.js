/**
 * What a clip, a viewport, a camera and its effects have to do in a pass into a
 * target of the caller's (`renderer._targetPass`), in the cases that are easy to
 * get wrong: of another size than the canvas, one inside another, behind a
 * camera, larger than a whole number holds.
 */
import { describe, expect, it } from "vitest";
import {
	Camera2d,
	ColorLayer,
	Container,
	Mesh,
	PixelateEffect,
	Renderable,
	ShaderEffect,
	video,
} from "../src/index.js";
import { useGPUApp } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";

const SIZE = 128;

function at(image, x, y) {
	const o = (y * image.width + x) * 4;
	return Array.from(image.data.subarray(o, o + 4));
}

/** how many pixels are white */
const countWhite = ({ data }) => {
	let n = 0;
	for (let i = 0; i < data.length; i += 4) {
		if (data[i] > 127) {
			n++;
		}
	}
	return n;
};

const passThrough = (renderer) => {
	return new ShaderEffect(renderer, {
		glsl: "vec4 apply(vec4 color, vec2 uv) { return color; }",
		wgsl: "fn apply(color : vec4f, uv : vec2f) -> vec4f { return color; }",
	});
};

class Fill extends Renderable {
	constructor(color, x = 0, y = 0, w = SIZE, h = SIZE) {
		super(x, y, w, h);
		this.anchorPoint.set(0, 0);
		this.color = color;
	}
	draw(renderer) {
		renderer.setColor(this.color);
		renderer.fillRect(0, 0, this.width, this.height);
	}
}

for (const [name, backend] of [
	["Canvas", video.CANVAS],
	["WebGL", video.WEBGL],
	["WebGPU", video.WEBGPU],
]) {
	const isGPU = backend !== video.CANVAS;
	describe(`a clip and a pass, in hard cases: ${name}`, () => {
		const getApp = useGPUApp(backend, SIZE, {
			antiAlias: false,
			subPixel: false,
		});

		const reset = (renderer) => {
			renderer.backgroundColor.parseCSS("#000000");
			renderer.clear();
			renderer.resetTransform();
			renderer.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
			renderer.setProjection(renderer.projectionMatrix);
		};

		it.for([0.5, 2, 1.5])(
			"a ColorLayer fills the whole view of a camera zoomed by %s",
			async (zoom, ctx) => {
				const app = getApp(ctx);
				const { renderer, world } = app;
				const layer = new ColorLayer("white", "#ffffff");
				world.addChild(layer);
				try {
					reset(renderer);
					// the stage's main camera, which draws what floats
					const view = Object.assign(new Camera2d(0, 0, SIZE, SIZE), { zoom });
					Object.defineProperty(view, "drawsFloating", { value: true });
					world.update(16);
					view.draw(renderer, world);
					renderer.flush();
					expect(countWhite(await grabFrame(renderer))).toBe(SIZE * SIZE);
				} finally {
					world.removeChildNow(layer);
				}
			},
		);

		if (!isGPU) {
			return;
		}

		it.for([0.5, 2])(
			"a viewport is the same after an effect is drawn, in a target %s times the canvas",
			(scale, ctx) => {
				const { renderer } = getApp(ctx);
				reset(renderer);
				renderer.drawPending();
				const target = renderer.createRenderTarget(SIZE * scale, SIZE * scale);
				const fx = {
					postEffects: [passThrough(renderer), passThrough(renderer)],
					_postEffectManaged: false,
				};
				renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
				// as a Camera3d next to another does
				renderer.setViewport(0, 0, 32, 32);
				const before = { ...renderer.viewportRect };
				renderer.beginPostEffect(fx);
				renderer.setColor("#ffffff");
				renderer.fillRect(0, 0, 8, 8);
				renderer.endPostEffect(fx);
				const after = renderer.viewportRect && { ...renderer.viewportRect };
				renderer.setViewport();
				renderer._targetPass.end();
				renderer.flush();
				target.destroy();
				expect(after).toEqual(before);
			},
		);

		it("a camera with effects drawn into a target from inside a camera with effects leaves that one's picture", async (ctx) => {
			const app = getApp(ctx);
			const { renderer, world } = app;
			reset(renderer);
			renderer.drawPending();
			const target = renderer.createRenderTarget(SIZE, SIZE);
			const inner = new Camera2d(0, 0, SIZE, SIZE);
			inner.postEffects.push(passThrough(renderer), passThrough(renderer));
			const innerWorld = new Container(0, 0, SIZE, SIZE);
			innerWorld.addChild(new Fill("#0000ff"));

			class Screen extends Renderable {
				constructor() {
					super(0, 0, SIZE, SIZE);
					this.anchorPoint.set(0, 0);
				}
				draw(r) {
					drawn.push(r.getGlobalAlpha() > 0 ? "screen" : "");
					r._targetPass.begin(target, 0, 0, SIZE, SIZE);
					inner.draw(r, innerWorld);
					r._targetPass.end();
				}
			}
			const drawn = [];
			const red = new Fill("#ff0000");
			const drawRed = red.draw.bind(red);
			red.draw = (r) => {
				drawn.push("red");
				drawRed(r);
			};
			const screen = new Screen();
			// drawn from the last to the first: the red, then the screen
			world.addChild(screen, 2);
			world.addChild(red, 1);
			const outer = new Camera2d(0, 0, SIZE, SIZE);
			outer.postEffects.push(passThrough(renderer), passThrough(renderer));
			try {
				world.update(16);
				outer.draw(renderer, world);
				renderer.flush();
				expect(drawn).toEqual(["red", "screen"]);
				const image = await grabFrame(renderer);
				expect(at(image, 64, 64)).toEqual([255, 0, 0, 255]);
			} finally {
				world.removeChildNow(red);
				world.removeChildNow(screen);
				target.destroy();
			}
		});

		it("the targets of effects are not made again each frame when one frame draws on and off screen", (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.drawPending();
			const target = renderer.createRenderTarget(SIZE / 2, SIZE / 2);
			const fx = {
				postEffects: [passThrough(renderer), passThrough(renderer)],
				_postEffectManaged: true,
				isDefault: true,
			};
			const frame = () => {
				renderer.beginPostEffect(fx);
				renderer.fillRect(0, 0, 8, 8);
				renderer.endPostEffect(fx);
				renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
				renderer.beginPostEffect(fx);
				renderer.fillRect(0, 0, 8, 8);
				renderer.endPostEffect(fx);
				renderer._targetPass.end();
				renderer.flush();
			};
			frame();
			const pool = renderer._renderTargetPool;
			const sizes = [];
			for (const one of pool._pool) {
				if (one) {
					const resize = one.resize.bind(one);
					one.resize = (w, h) => {
						if (w !== one.width || h !== one.height) {
							sizes.push([w, h]);
						}
						return resize(w, h);
					};
				}
			}
			frame();
			frame();
			target.destroy();
			expect(sizes).toEqual([]);
		});

		it("a clip in a pass that shows a rectangle away from 0, 0 lands where the fill does", async (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.drawPending();
			const target = renderer.createRenderTarget(64, 64);
			renderer._targetPass.begin(target, 100, 50, 128, 128);
			renderer.save();
			renderer.clipRect(120, 70, 20, 20);
			renderer.setColor("#ffffff");
			renderer.fillRect(0, 0, 1000, 1000);
			renderer.restore();
			renderer._targetPass.end();
			renderer.flush();
			const image = await target.toImageData();
			target.destroy();
			expect(countWhite(image)).toBe(100);
			expect(at(image, 10, 10)[0]).toBe(255);
			expect(at(image, 19, 19)[0]).toBe(255);
			expect(at(image, 20, 20)[0]).toBe(0);
		});

		it("the shader set around a pass is found again after it", (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.drawPending();
			const target = renderer.createRenderTarget(64, 64);
			const effect = passThrough(renderer);
			renderer.customShader = effect;
			renderer.setViewport(0, 0, 32, 32);
			const viewport = renderer.viewportRect;
			renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
			expect(renderer.customShader).toBeUndefined();
			expect(renderer.viewportRect).toBeNull();
			renderer._targetPass.end();
			expect(renderer.customShader).toBe(effect);
			expect(renderer.viewportRect).toBe(viewport);
			renderer.customShader = undefined;
			renderer.setViewport();
			renderer.flush();
			target.destroy();
		});
		it("a mesh drawn in a pass is not fogged by the fog of the camera around the pass", async (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.drawPending();
			const target = renderer.createRenderTarget(SIZE, SIZE);
			const h = 40;
			const mesh = new Mesh(0, 0, {
				vertices: [-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0],
				uvs: [0, 0, 1, 0, 1, 1, 0, 1],
				indices: [0, 1, 2, 0, 2, 3],
				texture: solidCanvas("#ff0000"),
				normalize: false,
				scale: 1,
				cullBackFaces: false,
				castGroundShadow: false,
			});
			mesh._useWorldSpace = true;
			mesh.pos.set(SIZE / 2, SIZE / 2, 0);
			const shot = async (fog) => {
				renderer.setFog(fog);
				renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
				renderer.save();
				mesh.preDraw(renderer);
				mesh.draw(renderer);
				mesh.postDraw(renderer);
				renderer.restore();
				renderer._targetPass.end();
				renderer.setFog(null);
				renderer.flush();
				return at(await target.toImageData(), 64, 64);
			};
			const clear = await shot(null);
			expect(clear).toEqual([255, 0, 0, 255]);
			const fogged = await shot({
				mode: 1,
				near: 0,
				invRange: 1 / 50,
				density: 0,
				color: new Float32Array([1, 1, 1]),
				heightAxis: new Float32Array([0, 0, 0]),
				heightBase: 1,
			});
			target.destroy();
			expect(fogged).toEqual(clear);
		});

		it("a camera's effect measured in pixels looks the same in a target half the size", async (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.drawPending();
			const effect = new PixelateEffect(renderer, { size: 16 });
			const view = {
				postEffects: [effect, passThrough(renderer)],
				_postEffectManaged: true,
				isDefault: true,
			};
			// a white bar 4 wide in the middle of each block of 16: a block
			// shows the color at its middle, white
			const scene = () => {
				renderer.beginPostEffect(view);
				renderer.setColor("#ffffff");
				for (let x = 6; x < SIZE; x += 16) {
					renderer.fillRect(x, 0, 4, SIZE);
				}
				renderer.endPostEffect(view);
			};
			scene();
			renderer.flush();
			const shotOn = await grabFrame(renderer);
			const onScreen = countWhite(shotOn) / (SIZE * SIZE);
			const target = renderer.createRenderTarget(SIZE / 2, SIZE / 2);
			renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
			scene();
			renderer._targetPass.end();
			renderer.flush();
			const image = await target.toImageData();
			target.destroy();
			const offScreen = countWhite(image) / ((SIZE * SIZE) / 4);
			expect(onScreen).toBe(1);
			expect(offScreen).toBe(onScreen);
		});

		it("the world of the camera drawing is the same after another camera drew in a pass", async (ctx) => {
			const app = getApp(ctx);
			const { renderer } = app;
			reset(renderer);
			renderer.drawPending();
			const target = renderer.createRenderTarget(SIZE, SIZE);
			const color = { r: 255, g: 255, b: 255 };
			const light = (x) => {
				return {
					getBounds() {
						return { centerX: x, centerY: 64, width: 120, height: 120 };
					},
					intensity: 1,
					color,
					lightHeight: 30,
				};
			};
			// a surface that faces the viewer: lit where its light is
			const lit = () => {
				renderer.currentNormalMap = solidCanvas("#8080ff", SIZE);
				renderer.drawImage(
					solidCanvas("#ffffff", SIZE),
					0,
					0,
					SIZE,
					SIZE,
					0,
					0,
					SIZE,
					SIZE,
				);
				renderer.currentNormalMap = null;
			};
			const fog = { mode: 1 };
			const sky = { mode: 1 };
			const inner = new Camera2d(0, 0, SIZE, SIZE);
			const innerWorld = new Container(0, 0, SIZE, SIZE);
			innerWorld.addChild(new Fill("#0000ff"));
			const shot = async (around) => {
				reset(renderer);
				renderer.setLightUniforms([light(20)], { r: 20, g: 20, b: 20 });
				around();
				lit();
				renderer.flush();
				return grabFrame(renderer);
			};
			const expected = await shot(() => {});
			// lit on the left, and dark on the right
			expect(at(expected, 20, 64)[0]).toBeGreaterThan(
				at(expected, 120, 64)[0] + 60,
			);
			const found = await shot(() => {
				renderer.setFog(fog);
				renderer.setSky(sky);
				renderer._orthographic3d = true;
				renderer.beginScreenSpace();
				renderer._setLightSpace(true);
				const space = Array.from(renderer._lightSpace.val);
				renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
				expect(renderer.activeLightCount).toBe(0);
				expect(renderer._fog3d).toBeNull();
				expect(renderer._sky3d).toBeNull();
				expect(renderer._orthographic3d).toBe(false);
				expect(renderer._screenSpaceDepth).toBe(0);
				expect(renderer._lightSpaceInverse()).toBeNull();
				inner.draw(renderer, innerWorld);
				renderer.setLightUniforms([light(110), light(90)], color);
				lit();
				renderer.translate(5, 5);
				renderer._setLightSpace(true);
				renderer._targetPass.end();
				expect(renderer.activeLightCount).toBe(1);
				expect(renderer._fog3d).toBe(fog);
				expect(renderer._sky3d).toBe(sky);
				expect(renderer._orthographic3d).toBe(true);
				expect(renderer._screenSpaceDepth).toBe(1);
				expect(Array.from(renderer._lightSpace.val)).toEqual(space);
				renderer.endScreenSpace();
				renderer._orthographic3d = false;
				renderer.setFog(null);
				renderer.setSky(null);
			});
			renderer.setLightUniforms();
			target.destroy();
			expect(Array.from(found.data)).toEqual(Array.from(expected.data));
		});

		it("blend modes with a shader do not make their targets again when a frame draws on and off screen", (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.drawPending();
			const target = renderer.createRenderTarget(SIZE / 2, SIZE / 2);
			const blend = renderer._advancedBlend;
			const draw = () => {
				renderer.setBlendMode("overlay");
				renderer.fillRect(0, 0, 8, 8);
				renderer.setBlendMode("normal");
				return [blend.capture, blend.target];
			};
			const frame = () => {
				const on = draw();
				renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
				const off = draw();
				renderer._targetPass.end();
				const back = draw();
				renderer.flush();
				return [on, off, back];
			};
			const [on, off, back] = frame();
			expect(back).toEqual(on);
			expect(off[1]).not.toBe(on[1]);
			expect([on[1].width, off[1].width]).toEqual([SIZE, SIZE / 2]);
			const again = frame();
			expect(again[0][1]).toBe(on[1]);
			expect(again[1][1]).toBe(off[1]);
			target.destroy();
		});

		it("a viewport of the screen is kept as it is given", (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.setViewport(10.5, 3.25, 20.5, 30.75);
			expect(renderer.viewportRect).toEqual({
				x: 10.5,
				y: 3.25,
				width: 20.5,
				height: 30.75,
			});
			renderer.setViewport();
			expect(renderer.viewportRect).toBeNull();
		});

		it("a part of a camera next to another is on whole pixels in a target of any size", (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.drawPending();
			for (const size of [38, 51, 30, 158]) {
				const target = renderer.createRenderTarget(size, size);
				renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
				// two side by side leave no gap, and do not overlap
				renderer.setViewport(0, 0, 45, SIZE);
				const left = { ...renderer.viewportRect };
				renderer.setViewport(45, 0, 37, SIZE);
				const middle = { ...renderer.viewportRect };
				renderer.setViewport(82, 0, SIZE - 82, SIZE);
				const right = { ...renderer.viewportRect };
				renderer._targetPass.end();
				target.destroy();
				expect(Object.values(left).every(Number.isInteger)).toBe(true);
				expect(middle.x).toBe(left.width);
				expect(right.x).toBe(middle.x + middle.width);
				expect(right.x + right.width).toBe(size);
				expect(right.height).toBe(size);
			}
		});
	});
}
