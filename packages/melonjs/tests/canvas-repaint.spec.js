import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
	Application,
	boot,
	Camera3d,
	CanvasRenderTarget,
	Color,
	InstancedMesh,
	Light2d,
	Light3d,
	Matrix3d,
	NoiseTexture2d,
	ShaderEffect,
	Text,
	video,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { drawFrame, litQuad, rgbAt } from "./helpers/lit-quad.js";
import { grabFrame } from "./helpers/pixels.js";

/**
 * A canvas painted again after it was drawn, and announced with
 * `CanvasRenderTarget#invalidate`, shows its new pixels wherever it is drawn.
 *
 * On WebGL the announcement used to reach the plain 2D batcher alone: a mesh,
 * a sky or a lit sprite kept the first pixels for good. So each consumer is
 * checked at the pixel, on both GPU backends, and each first checks that the
 * canvas is NOT sent again on its own: without that, a renderer sending every
 * canvas on every draw would pass as well.
 *
 * WebGPU needs an adapter: a headless browser has none, and those skip
 * (`webgpu_texture_store.spec.js` pins the store's side of it there).
 */

const SIZE = 128;
const RED = [255, 0, 0];
const GREEN = [0, 255, 0];

const paint = (target, css) => {
	target.context.fillStyle = css;
	target.context.fillRect(0, 0, target.width, target.height);
};

const painted = (css, width = 64, height = 64) => {
	const target = new CanvasRenderTarget(width, height);
	paint(target, css);
	return target;
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`a repainted canvas on ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		/** draw in 2D over black, and read the pixel at (20, 20) */
		const flat = async (r, draw) => {
			r.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
			r.setProjection(r.projectionMatrix);
			r.currentTransform.identity();
			r.backgroundColor.setColor(0, 0, 0, 255);
			r.clear();
			draw();
			r.flush();
			return rgbAt(await grabFrame(r), 20, 20);
		};

		const camera = () => {
			const cam = new Camera3d(0, 0, SIZE, SIZE);
			cam.setPosition(0, 0, 0);
			cam.update(0);
			return cam;
		};

		/** draw through a Camera3d, and read the middle pixel */
		const middle = async (r, cam, meshes = []) => {
			const lights = [new Light3d({ type: "ambient", intensity: 1 })];
			return rgbAt(await drawFrame(r, cam, meshes, lights), SIZE / 2, SIZE / 2);
		};

		/** red, then painted green: green only once announced */
		const check = async (r, target, draw) => {
			expect(await draw()).toEqual(RED);
			paint(target, "#00ff00");
			expect(await draw()).toEqual(RED);
			target.invalidate(r);
			expect(await draw()).toEqual(GREEN);
		};

		it("as a 2D image", async (ctx) => {
			const r = getRenderer(ctx);
			const target = painted("#ff0000");
			await check(r, target, () => {
				return flat(r, () => {
					r.drawImage(target.canvas, 0, 0);
				});
			});
		});

		it("as an image drawn right after the texture units are handed out again", async (ctx) => {
			const r = getRenderer(ctx);
			const target = painted("#ff0000");
			const draw = () => {
				return flat(r, () => {
					r.drawImage(target.canvas, 0, 0);
				});
			};
			expect(await draw()).toEqual(RED);
			paint(target, "#00ff00");
			target.invalidate(r);
			r.cache.resetUnitAssignments();
			expect(await draw()).toEqual(GREEN);
		});

		it("twice in one frame, each draw with the pixels of its time", async (ctx) => {
			const r = getRenderer(ctx);
			const target = painted("#ff0000", 32, 32);
			r.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
			r.setProjection(r.projectionMatrix);
			r.currentTransform.identity();
			r.clear();
			r.drawImage(target.canvas, 0, 0);
			paint(target, "#00ff00");
			target.invalidate(r);
			r.drawImage(target.canvas, 64, 0);
			r.flush();
			const frame = await grabFrame(r);
			expect(rgbAt(frame, 16, 16)).toEqual(RED);
			expect(rgbAt(frame, 80, 16)).toEqual(GREEN);
		});

		it("as a normal-mapped sprite's image, and as its normal map", async (ctx) => {
			const r = getRenderer(ctx);
			const image = painted("#ff0000");
			// facing the screen
			const normals = painted("rgb(128, 128, 255)");
			const light = new Light2d(20, 20, 200, 200, "#ffffff", 1);
			light.centerOn(20, 20);
			const draw = () => {
				return flat(r, () => {
					r.setLightUniforms([light], new Color(0, 0, 0), 0, 0);
					r.currentNormalMap = normals.canvas;
					r.drawImage(image.canvas, 0, 0);
					r.currentNormalMap = null;
				});
			};
			const first = await draw();
			expect(first[0]).toBeGreaterThan(100);
			expect(first[1]).toBe(0);
			paint(image, "#00ff00");
			image.invalidate(r);
			const green = await draw();
			expect(green[0]).toBe(0);
			expect(green[1]).toBeGreaterThan(100);
			// facing away: the light no longer reaches the surface
			paint(normals, "rgb(128, 128, 0)");
			expect(await draw()).toEqual(green);
			normals.invalidate(r);
			expect((await draw())[1]).toBeLessThan(green[1] / 2);
		});

		for (const lit of [false, true]) {
			it(`as ${lit ? "a lit" : "an unlit"} mesh's texture`, async (ctx) => {
				const r = getRenderer(ctx);
				const target = painted("#ff0000");
				const cam = camera();
				const quad = litQuad({ texture: target.canvas, lit });
				quad.depth = 150;
				await check(r, target, () => {
					return middle(r, cam, [quad]);
				});
			});
		}

		it("as the texture of meshes grouped into one draw", async (ctx) => {
			const r = getRenderer(ctx);
			const target = painted("#ff0000");
			const cam = camera();
			const meshes = [150, 151, 152].map((depth) => {
				const quad = litQuad({ texture: target.canvas });
				quad.depth = depth;
				return quad;
			});
			await check(r, target, () => {
				return middle(r, cam, meshes);
			});
		});

		it("as an InstancedMesh's texture", async (ctx) => {
			const r = getRenderer(ctx);
			const target = painted("#ff0000");
			const cam = camera();
			const quad = litQuad();
			const mesh = new InstancedMesh(0, 0, {
				vertices: quad.originalVertices,
				uvs: quad.uvs,
				indices: quad.indices,
				texture: target.canvas,
				width: 200,
				height: 200,
				scale: 1,
				normalize: false,
				cullBackFaces: false,
				castGroundShadow: false,
			});
			mesh.depth = 150;
			mesh.addInstance(new Matrix3d());
			await check(r, target, () => {
				return middle(r, cam, [mesh]);
			});
		});

		it("as a mesh's opacity map", async (ctx) => {
			const r = getRenderer(ctx);
			const target = painted("#ffffff");
			const cam = camera();
			const quad = litQuad({ alphaMap: target.canvas, alphaCutoff: 0.5 });
			quad.depth = 150;
			expect(await middle(r, cam, [quad])).toEqual([255, 255, 255]);
			paint(target, "#000000");
			target.invalidate(r);
			// cut out, all of it
			expect(await middle(r, cam, [quad])).toEqual([0, 0, 0]);
		});

		it("as an effect's texture, and when set again", async (ctx) => {
			const r = getRenderer(ctx);
			const image = painted("#ffffff");
			const target = painted("#ff0000");
			const effect = new ShaderEffect(r, {
				glsl: `
uniform sampler2D uExtra;
vec4 apply(vec4 color, vec2 uv) {
	return vec4(texture2D(uExtra, uv).rgb, 1.0);
}`,
				wgsl: `
@group(3) @binding(1) var uExtra : texture_2d<f32>;
@group(3) @binding(2) var uExtraSampler : sampler;
fn apply(color : vec4f, uv : vec2f) -> vec4f {
	return vec4f(textureSample(uExtra, uExtraSampler, uv).rgb, 1.0);
}`,
			});
			effect.setTexture("uExtra", target.canvas);
			const draw = async () => {
				const once = () => {
					return flat(r, () => {
						r.customShader = effect;
						r.drawImage(image.canvas, 0, 0);
						r.customShader = undefined;
					});
				};
				// on WebGPU the first draw can be held while its pipeline builds
				await once();
				return once();
			};
			await vi.waitFor(async () => {
				expect(await draw()).toEqual(RED);
			});
			await check(r, target, draw);
			paint(target, "#0000ff");
			expect(await draw()).toEqual(GREEN);
			effect.setTexture("uExtra", target.canvas);
			expect(await draw()).toEqual([0, 0, 255]);
			effect.destroy();
		});

		it("as an effect's texture, twice in one frame", async (ctx) => {
			const r = getRenderer(ctx);
			const target = painted("#ff0000");
			const image = painted("#ffffff");
			const effect = new ShaderEffect(r, {
				glsl: `uniform sampler2D uPic;
					vec4 apply(vec4 color, vec2 uv) { return texture2D(uPic, uv); }`,
				wgsl: `@group(3) @binding(1) var uPic : texture_2d<f32>;
					@group(3) @binding(2) var uPicSampler : sampler;
					fn apply(color : vec4f, uv : vec2f) -> vec4f { return textureSample(uPic, uPicSampler, uv); }`,
			});
			effect.setTexture("uPic", target.canvas);
			const draw = (x) => {
				r.save();
				r.customShader = effect;
				r.drawImage(image.canvas, x, 0);
				r.restore();
			};
			for (const [first, second] of [
				[RED, GREEN],
				[GREEN, RED],
			]) {
				r.clear();
				paint(target, `rgb(${first})`);
				target.invalidate(r);
				draw(0);
				paint(target, `rgb(${second})`);
				target.invalidate(r);
				draw(64);
				r.flush();
				const drawn = await grabFrame(r);
				expect(rgbAt(drawn, 20, 20)).toEqual(first);
				expect(rgbAt(drawn, 84, 20)).toEqual(second);
			}
			effect.destroy();
		});

		it("as a sky", async (ctx) => {
			const r = getRenderer(ctx);
			const target = painted("#ff0000", 64, 32);
			const cam = camera().setSky({ panorama: target.canvas });
			await check(r, target, () => {
				return middle(r, cam);
			});
		});

		it("as a sky set again, with nothing else to call", async (ctx) => {
			const r = getRenderer(ctx);
			const target = painted("#ff0000", 64, 32);
			const cam = camera().setSky({ panorama: target.canvas });
			expect(await middle(r, cam)).toEqual(RED);
			paint(target, "#00ff00");
			expect(await middle(r, cam)).toEqual(RED);
			cam.setSky({ panorama: target.canvas });
			expect(await middle(r, cam)).toEqual(GREEN);
		});

		it("an animated NoiseTexture2d moves as an image, not only as a normal map", async (ctx) => {
			const r = getRenderer(ctx);
			const noise = new NoiseTexture2d({
				width: 64,
				height: 64,
				animated: true,
			});
			const draw = () => {
				return flat(r, () => {
					r.drawImage(noise.getTexture(), 0, 0);
				});
			};
			const texel = () => {
				return rgbAt(
					noise.getTexture().getContext("2d").getImageData(0, 0, 64, 64),
					20,
					20,
				);
			};
			const before = texel();
			expect(await draw()).toEqual(before);
			// until that texel is one a stale copy could not pass for
			for (let i = 0; i < 100 && Math.abs(texel()[0] - before[0]) < 20; i++) {
				noise.update(500);
			}
			expect(texel()).not.toEqual(before);
			expect(await draw()).toEqual(texel());
		});
	});
}

describe("what a sky set again sends", () => {
	const camera = () => {
		return new Camera3d(0, 0, SIZE, SIZE);
	};

	it("a canvas is marked as changed, offscreen ones too", () => {
		for (const canvas of [
			document.createElement("canvas"),
			new OffscreenCanvas(8, 4),
		]) {
			const cam = camera().setSky({ panorama: canvas });
			const before = canvas.version;
			cam.setSky({ panorama: canvas, intensity: 0.5 });
			expect(canvas.version).toBeGreaterThan(before);
		}
	});

	it("an image is not, and is sent once however often it is set", () => {
		const image = new Image();
		camera().setSky({ panorama: image }).setSky({ panorama: image });
		expect(image.version).toBeUndefined();
	});

	it("a loader key is left to the loader", () => {
		expect(() => {
			camera().setSky({ panorama: "meadow" });
		}).not.toThrow();
	});
});

describe("a repainted canvas on Canvas", () => {
	let app;
	let renderer;

	beforeAll(async () => {
		boot();
		app = new Application(SIZE, SIZE, {
			parent: "screen",
			renderer: video.CANVAS,
			consoleHeader: false,
		});
		await app.init();
		renderer = app.renderer;
	});

	afterAll(() => {
		app?.destroy();
	});

	/** draw over nothing, and read the frame */
	const frame = (draw) => {
		renderer.clear();
		renderer.save();
		draw();
		renderer.restore();
		return renderer.getContext().getImageData(0, 0, SIZE, SIZE);
	};

	it("as a tinted image, whose tinted copy is made again", () => {
		const target = painted("#ffffff");
		const draw = () => {
			const drawn = frame(() => {
				renderer.currentTint.setColor(255, 0, 0);
				renderer.drawImage(target.canvas, 0, 0);
				renderer.currentTint.setColor(255, 255, 255);
			});
			return rgbAt(drawn, 20, 20);
		};
		expect(draw()).toEqual(RED);
		paint(target, "#000000");
		target.invalidate(renderer);
		expect(draw()).toEqual([0, 0, 0]);
		// and is kept from then on
		const copies = renderer.cache.tinted.get(target.canvas);
		draw();
		expect(renderer.cache.tinted.get(target.canvas)).toBe(copies);
		expect(copies.size).toBe(1);
	});

	it("as a tinted Text, whose words change", () => {
		const text = new Text(0, 0, {
			font: "Arial",
			size: 40,
			fillStyle: "#ffffff",
			text: "MMMM",
		});
		text.tint.setColor(255, 0, 0);
		const ink = () => {
			const { data } = frame(() => {
				text.preDraw(renderer);
				text.draw(renderer);
				text.postDraw(renderer);
			});
			let count = 0;
			for (let i = 0; i < data.length; i += 4) {
				count += data[i] > 128 ? 1 : 0;
			}
			return count;
		};
		const words = ink();
		expect(words).toBeGreaterThan(500);
		text.setText(".");
		expect(ink()).toBeLessThan(words / 10);
		text.destroy();
	});
});
