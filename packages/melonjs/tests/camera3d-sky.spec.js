import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
	boot,
	Camera2d,
	Camera3d,
	Light3d,
	Texture2d,
	TextureAtlas,
	video,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { drawFrame, litQuad, rgbAt, solidAtlas } from "./helpers/lit-quad.js";

/**
 * `Camera3d#setSky`: one equirectangular panorama drawn behind everything,
 * and reflected by lit meshes as their `metallic` and `roughness` say, on
 * both GPU backends.
 *
 * The panorama's orientation is a convention nothing in the data states, so
 * it is pinned at the pixel: its middle column straight ahead (+z), the image
 * running to the right toward +x, its top row straight up (-y, the world is
 * Y-down), and `rotation` turning it toward +x.
 *
 * WebGPU needs an adapter: a headless browser has none, and those skip
 * (`webgpu_sky.spec.js` pins what WebGPU is handed there).
 */

/**
 * A 72 × 36 panorama in nine columns of 8 px, so the directions this file
 * looks along land mid-column: behind (u = 0) red, left (0.25) yellow, ahead
 * (0.5) blue, right (0.75) green, the rest grey. With `split`, the top half
 * is white and the bottom half black instead.
 */
function panorama(split = false) {
	const canvas = document.createElement("canvas");
	canvas.width = 72;
	canvas.height = 36;
	const c2d = canvas.getContext("2d");
	if (split) {
		c2d.fillStyle = "#ffffff";
		c2d.fillRect(0, 0, 72, 18);
		c2d.fillStyle = "#000000";
		c2d.fillRect(0, 18, 72, 18);
		return canvas;
	}
	const columns = {
		0: "#ff0000",
		2: "#ffff00",
		4: "#0000ff",
		6: "#00ff00",
		8: "#ff0000",
	};
	for (let i = 0; i < 9; i++) {
		c2d.fillStyle = columns[i] ?? "#808080";
		c2d.fillRect(i * 8, 0, 8, 36);
	}
	return canvas;
}

const SIZE = 128;
const MIDDLE = SIZE / 2;

const near = (rgb, target, tolerance = 40) => {
	return rgb.every((c, i) => {
		return Math.abs(c - target[i]) <= tolerance;
	});
};

const ambient = () => {
	return new Light3d({ type: "ambient", intensity: 1 });
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`Camera3d sky on ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		const camera = (opts) => {
			const cam = new Camera3d(0, 0, SIZE, SIZE, opts);
			cam.setPosition(0, 0, 0);
			cam.update(0);
			return cam;
		};

		/** draw `meshes` through `cam`, and read the pixel at (x, y), y from the top */
		const pixel = async (
			renderer,
			cam,
			meshes,
			x = MIDDLE,
			y = MIDDLE,
			lights = [],
		) => {
			return rgbAt(await drawFrame(renderer, cam, meshes, lights), x, y);
		};

		describe("the backdrop", () => {
			it("shows the middle of the panorama straight ahead", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({ panorama: panorama() });
				expect(near(await pixel(r, cam, []), [0, 0, 255])).toBe(true);
			});

			it("turns the sky toward +x with rotation", async (ctx) => {
				const r = getRenderer(ctx);
				// a quarter turn to the right brings what was on the left ahead
				const cam = camera().setSky({
					panorama: panorama(),
					rotation: Math.PI / 2,
				});
				expect(near(await pixel(r, cam, []), [255, 255, 0])).toBe(true);
			});

			it("puts the top of the image overhead and the bottom underfoot", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({ panorama: panorama(true) });
				expect(near(await pixel(r, cam, [], MIDDLE, 8), [255, 255, 255])).toBe(
					true,
				);
				expect(near(await pixel(r, cam, [], MIDDLE, SIZE - 8), [0, 0, 0])).toBe(
					true,
				);
			});

			it("reads the top row at the zenith, not the bottom one wrapped over", async (ctx) => {
				const r = getRenderer(ctx);
				// a mirror leaning back 45 degrees: the centre ray, straight
				// ahead, comes off it straight up (normals are Y-up mesh data)
				const lean = Math.SQRT1_2;
				const mirror = litQuad({
					normals: new Float32Array([
						0,
						lean,
						-lean,
						0,
						lean,
						-lean,
						0,
						lean,
						-lean,
						0,
						lean,
						-lean,
					]),
					metallic: 1,
					roughness: 0,
				});
				const cam = camera().setSky({ panorama: panorama(true) });
				// the white top half, not grey from the black bottom row
				expect(near(await pixel(r, cam, [mirror]), [255, 255, 255])).toBe(true);
			});

			it("scales with intensity", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({ panorama: panorama(), intensity: 0.5 });
				expect(near(await pixel(r, cam, []), [0, 0, 128], 12)).toBe(true);
			});

			it("is drawn behind the meshes", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({ panorama: panorama() });
				// an unlit white quad in front hides the sky behind it
				expect(
					near(await pixel(r, cam, [litQuad({ lit: false })]), [255, 255, 255]),
				).toBe(true);
			});

			it("is not drawn with background: false", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({
					panorama: panorama(),
					background: false,
				});
				// the clear colour shows where the sky would be
				expect(await pixel(r, cam, [])).toEqual([0, 0, 0]);
				expect(cam.sky.background).toBe(false);
			});

			it("is gone once removed", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({ panorama: panorama() });
				await pixel(r, cam, []);
				cam.setSky(null);
				expect(await pixel(r, cam, [])).toEqual([0, 0, 0]);
			});

			it("covers an orthographic view wider than the far plane's perspective one", async (ctx) => {
				const r = getRenderer(ctx);
				// 4000 high, where a perspective view of the same camera spans
				// some 1040 at the backdrop's distance: sized as that one, the
				// quad would leave the corners to the clear colour
				const cam = camera({
					projection: "orthographic",
					orthoHeight: 4000,
				}).setSky({ panorama: panorama() });
				const frame = await drawFrame(r, cam, []);
				for (const [x, y] of [
					[2, 2],
					[SIZE - 3, 2],
					[2, SIZE - 3],
					[SIZE - 3, SIZE - 3],
					[MIDDLE, MIDDLE],
				]) {
					const [red, green, blue] = rgbAt(frame, x, y);
					// every column of the panorama is bright; black is no sky
					expect(red + green + blue, `at ${x}, ${y}`).toBeGreaterThan(100);
				}
			});
		});

		describe("the panorama", () => {
			const forms = {
				"a TextureAtlas": () => {
					const canvas = panorama();
					return new TextureAtlas(
						{ framewidth: 72, frameheight: 36, image: canvas },
						canvas,
					);
				},
				"a Texture2d of its own": () => {
					// Texture2d is subclassable: anything that hands back a
					// drawable source
					class Painted extends Texture2d {
						constructor() {
							super();
							this.canvas = panorama();
						}

						getTexture() {
							return this.canvas;
						}
					}
					return new Painted();
				},
				"an ImageBitmap": () => {
					return createImageBitmap(panorama());
				},
				"an OffscreenCanvas": () => {
					const source = panorama();
					const canvas = new OffscreenCanvas(source.width, source.height);
					canvas.getContext("2d").drawImage(source, 0, 0);
					return canvas;
				},
			};

			for (const [form, make] of Object.entries(forms)) {
				it(`can be ${form}`, async (ctx) => {
					const r = getRenderer(ctx);
					const cam = camera().setSky({ panorama: await make() });
					expect(near(await pixel(r, cam, []), [0, 0, 255])).toBe(true);
					// and is reflected as one
					const mirror = litQuad({ metallic: 1, roughness: 0 });
					expect(
						near(
							await pixel(r, cam, [mirror], MIDDLE, MIDDLE, [ambient()]),
							[255, 0, 0],
						),
					).toBe(true);
				});
			}
		});

		describe("reflections", () => {
			it("a mirror facing the camera shows what is behind the camera", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({ panorama: panorama() });
				const mirror = litQuad({ metallic: 1, roughness: 0 });
				// behind the camera is red; the panorama ahead (blue) is hidden
				// by the mirror itself
				expect(
					near(
						await pixel(r, cam, [mirror], MIDDLE, MIDDLE, [ambient()]),
						[255, 0, 0],
					),
				).toBe(true);
			});

			it("and still shows it with background: false", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({
					panorama: panorama(),
					background: false,
				});
				const mirror = litQuad({ metallic: 1, roughness: 0 });
				const lights = [ambient()];
				expect(
					near(
						await pixel(r, cam, [mirror], MIDDLE, MIDDLE, lights),
						[255, 0, 0],
					),
				).toBe(true);
				// and beside the mirror, no sky
				expect(await pixel(r, cam, [mirror], 2, 2, lights)).toEqual([0, 0, 0]);
			});

			it("roughness blurs the reflection toward the sky's average", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({ panorama: panorama() });
				const sharp = await pixel(
					r,
					cam,
					[litQuad({ metallic: 1, roughness: 0 })],
					MIDDLE,
					MIDDLE,
					[ambient()],
				);
				const rough = await pixel(
					r,
					cam,
					[litQuad({ metallic: 1, roughness: 1 })],
					MIDDLE,
					MIDDLE,
					[ambient()],
				);
				// the red behind the camera, against the panorama's mix of colours
				expect(sharp[1] + sharp[2]).toBeLessThan(40);
				expect(rough[1] + rough[2]).toBeGreaterThan(150);
			});

			it("a metallic-roughness map decides per texel: blue metal, green rough", async (ctx) => {
				const r = getRenderer(ctx);
				const cam = camera().setSky({ panorama: panorama() });
				// the mesh's own values say rough and metallic: the map scales them
				const mirror = await pixel(
					r,
					cam,
					[
						litQuad({
							metallic: 1,
							roughness: 1,
							metallicRoughnessMap: solidAtlas("rgb(0, 0, 255)"),
						}),
					],
					MIDDLE,
					MIDDLE,
					[ambient()],
				);
				// metal (blue 1) and smooth (green 0): a sharp mirror, red behind
				expect(near(mirror, [255, 0, 0])).toBe(true);
				const plain = await pixel(r, camera(), [litQuad()], MIDDLE, MIDDLE, [
					ambient(),
				]);
				const painted = await pixel(
					r,
					cam,
					[
						litQuad({
							metallic: 1,
							roughness: 1,
							metallicRoughnessMap: solidAtlas("rgb(0, 255, 0)"),
						}),
					],
					MIDDLE,
					MIDDLE,
					[ambient()],
				);
				// not metal (blue 0) and rough: the white diffuse, barely changed
				for (let i = 0; i < 3; i++) {
					expect(Math.abs(painted[i] - plain[i])).toBeLessThanOrEqual(12);
				}
			});

			it("a metal tints its reflection with its own colour", async (ctx) => {
				const r = getRenderer(ctx);
				// a white sky all round: what a gold mirror shows is its own gold
				const white = document.createElement("canvas");
				white.width = 8;
				white.height = 4;
				const c2d = white.getContext("2d");
				c2d.fillStyle = "#ffffff";
				c2d.fillRect(0, 0, 8, 4);
				const cam = camera().setSky({ panorama: white });
				const gold = litQuad({
					metallic: 1,
					roughness: 0,
					texture: solidAtlas("#ffcc00"),
				});
				expect(
					near(
						await pixel(r, cam, [gold], MIDDLE, MIDDLE, [ambient()]),
						[255, 204, 0],
						12,
					),
				).toBe(true);
			});

			it("a matte surface that is not a metal barely changes", async (ctx) => {
				const r = getRenderer(ctx);
				const plain = camera();
				const withSky = camera().setSky({ panorama: panorama() });
				const before = await pixel(r, plain, [litQuad()], MIDDLE, MIDDLE, [
					ambient(),
				]);
				const after = await pixel(r, withSky, [litQuad()], MIDDLE, MIDDLE, [
					ambient(),
				]);
				// the default (metallic 0, roughness 1) adds only a faint 4 %
				for (let i = 0; i < 3; i++) {
					expect(Math.abs(after[i] - before[i])).toBeLessThanOrEqual(12);
				}
			});

			it("metallic and roughness change nothing without a sky", async (ctx) => {
				const r = getRenderer(ctx);
				const plain = await pixel(r, camera(), [litQuad()], MIDDLE, MIDDLE, [
					ambient(),
				]);
				const metal = await pixel(
					r,
					camera(),
					[litQuad({ metallic: 1, roughness: 0 })],
					MIDDLE,
					MIDDLE,
					[ambient()],
				);
				expect(metal).toEqual(plain);
			});

			it("a fogged camera drawn after an unfogged one reflects the sky as well", async (ctx) => {
				const r = getRenderer(ctx);
				// the same sky on both, for reflections only, so the one draw of
				// each frame hands its program the same sky; at an intensity no
				// other test uses, so a program left with another test's sky
				// does not pass for this one, and one a Float32Array holds
				// exactly, as the batcher keeps what it last set
				const sky = {
					panorama: panorama(),
					intensity: 0.75,
					background: false,
				};
				const clear = camera().setSky(sky);
				const fogged = camera().setSky(sky);
				// fog far beyond the quads: a compiled variant, so it changes the
				// program, not the colour
				fogged.setFog({ near: 50000, far: 60000 });
				const lights = [ambient()];
				const mirror = () => {
					return litQuad({ metallic: 1, roughness: 0 });
				};
				// the red behind the camera, at 0.75, through either program
				const before = await pixel(
					r,
					clear,
					[mirror()],
					MIDDLE,
					MIDDLE,
					lights,
				);
				expect(near(before, [191, 0, 0], 16)).toBe(true);
				const after = await pixel(
					r,
					fogged,
					[mirror()],
					MIDDLE,
					MIDDLE,
					lights,
				);
				expect(near(after, [191, 0, 0], 16)).toBe(true);
			});

			it("a camera with no sky, drawn after one with, reflects none", async (ctx) => {
				const r = getRenderer(ctx);
				const lights = [ambient()];
				const withSky = camera().setSky({ panorama: panorama() });
				const mirror = () => {
					return litQuad({ metallic: 1, roughness: 0 });
				};
				expect(
					near(
						await pixel(r, withSky, [mirror()], MIDDLE, MIDDLE, lights),
						[255, 0, 0],
					),
				).toBe(true);
				// the second camera starts with none, as a frame would: the white
				// diffuse, not the first camera's red
				const after = await pixel(
					r,
					camera(),
					[mirror()],
					MIDDLE,
					MIDDLE,
					lights,
				);
				expect(Math.min(after[1], after[2])).toBeGreaterThan(200);
			});

			it("a 2D camera drawn after it leaves no sky installed", async (ctx) => {
				const r = getRenderer(ctx);
				await drawFrame(r, camera().setSky({ panorama: panorama() }), []);
				expect(r._sky3d).not.toBeNull();
				// a minimap, a HUD camera: what it draws reflects nothing
				await drawFrame(r, new Camera2d(0, 0, SIZE, SIZE), []);
				expect(r._sky3d).toBeNull();
			});
		});

		if (backend === video.WEBGL) {
			it("sends the sky and the surface once for meshes that share them", async (ctx) => {
				const r = getRenderer(ctx);
				// values a 32-bit float cannot hold exactly, as most are: kept
				// as floats and compared with the doubles, they never matched,
				// and were sent again for every mesh
				const cam = camera().setSky({
					panorama: panorama(),
					intensity: 0.8,
					rotation: Math.PI,
					background: false,
				});
				const quads = () => {
					return [0, 1, 2].map(() => {
						return litQuad({ metallic: 0.8, roughness: 0.15 });
					});
				};
				await drawFrame(r, cam, quads(), [ambient()]);
				const shader = r.batchers.get("litMesh").currentShader;
				const sent = vi.spyOn(shader, "setUniform");
				await drawFrame(r, cam, quads(), [ambient()]);
				const count = (uniform) => {
					return sent.mock.calls.filter(([name]) => {
						return name === uniform;
					}).length;
				};
				expect(count("uSky")).toBeLessThanOrEqual(1);
				expect(count("uMetalRough")).toBeLessThanOrEqual(1);
				sent.mockRestore();
			});

			it("samples the panorama through its mips, round across but not over the top", async (ctx) => {
				const r = getRenderer(ctx);
				const gl = r.gl;
				const cam = camera().setSky({ panorama: panorama() });
				await drawFrame(
					r,
					cam,
					[litQuad({ metallic: 1, roughness: 0.5 })],
					[ambient()],
				);
				const batcher = r.batchers.get("litMesh");
				const unit = batcher.currentSkyUnit;
				const active = gl.getParameter(gl.ACTIVE_TEXTURE);
				gl.activeTexture(gl.TEXTURE0 + unit);
				const sampler = gl.getParameter(gl.SAMPLER_BINDING);
				gl.activeTexture(active);
				expect(sampler).not.toBeNull();
				// roughness reads a smaller level
				expect(gl.getSamplerParameter(sampler, gl.TEXTURE_MIN_FILTER)).toBe(
					gl.LINEAR_MIPMAP_LINEAR,
				);
				// the longitude meets itself across; the zenith would blur into
				// the ground at the bottom were it to wrap up and down too
				expect(gl.getSamplerParameter(sampler, gl.TEXTURE_WRAP_S)).toBe(
					gl.REPEAT,
				);
				expect(gl.getSamplerParameter(sampler, gl.TEXTURE_WRAP_T)).toBe(
					gl.CLAMP_TO_EDGE,
				);
			});
		}
	});
}

describe("Camera3d sky settings", () => {
	beforeAll(async () => {
		await boot();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("fills in the defaults, and hands back a copy", () => {
		const cam = new Camera3d(0, 0, 10, 10);
		expect(cam.sky).toBeNull();
		const image = panorama();
		cam.setSky({ panorama: image });
		expect(cam.sky).toEqual({
			panorama: image,
			intensity: 1,
			rotation: 0,
			background: true,
		});
		cam.sky.intensity = 5;
		expect(cam.sky.intensity).toBe(1);
		cam.setSky(null);
		expect(cam.sky).toBeNull();
	});

	it("refuses a missing panorama, a bad intensity or rotation", () => {
		const cam = new Camera3d(0, 0, 10, 10);
		expect(() => {
			return cam.setSky({});
		}).toThrow("panorama");
		for (const intensity of [-1, Number.NaN, Infinity]) {
			expect(() => {
				return cam.setSky({ panorama: "x", intensity });
			}).toThrow("intensity");
		}
		expect(() => {
			return cam.setSky({ panorama: "x", rotation: Number.NaN });
		}).toThrow("rotation");
	});

	it("draws no sky, and says so once, when the panorama is not loaded", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		// a renderer with a depth buffer: one the sky can be drawn with
		const renderer = { supportsDepthBuffer: true };
		const cam = new Camera3d(0, 0, 10, 10).setSky({
			panorama: "__no_such_image__",
		});
		expect(cam._sky3dState(renderer)).toBeNull();
		expect(cam._sky3dState(renderer)).toBeNull();
		const said = warn.mock.calls.filter(([m]) => {
			return String(m).includes("__no_such_image__");
		});
		expect(said.length).toBe(1);
	});

	it("is not drawn without a depth buffer (the Canvas renderer)", () => {
		const cam = new Camera3d(0, 0, 10, 10).setSky({ panorama: panorama() });
		expect(cam._sky3dState({ supportsDepthBuffer: false })).toBeNull();
	});

	it("a 2D camera has none", () => {
		expect(
			new Camera2d(0, 0, 10, 10)._sky3dState({ supportsDepthBuffer: true }),
		).toBeNull();
	});
});
