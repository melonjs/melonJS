import { describe, expect, it, vi } from "vitest";
import {
	Camera2d,
	Ellipse,
	Gradient,
	InvertEffect,
	video,
} from "../src/index.js";
import GradientBakes from "../src/video/gradientbakes.ts";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

const gradient = (color = "#ff0000") => {
	const g = new Gradient("linear", [0, 0, 100, 0]);
	g.addColorStop(0, color);
	g.addColorStop(1, color);
	return g;
};

/** bakes for a renderer whose frame is `clock.frame` */
const perFrame = (max = Infinity) => {
	const clock = { frame: 1 };
	const freed = [];
	const renderer = {
		type: "WebGPU",
		cache: {
			has: () => {
				return true;
			},
			get: (canvas) => {
				return canvas;
			},
			delete() {},
		},
		textureStore: {
			destroyTexture(canvas) {
				freed.push(canvas);
			},
		},
	};
	const bakes = new GradientBakes(renderer, max, () => {
		return clock.frame;
	});
	return { bakes, clock, freed };
};

describe("the canvases gradients are painted on", () => {
	it("one is enough for a renderer that copies it at once", () => {
		const bakes = new GradientBakes({}, 0);
		const [a, b] = [gradient(), gradient()];
		const first = bakes.get(a, 0, 0, 10, 10);
		expect(first.painted).toBe(false);
		expect(bakes.get(a, 0, 0, 10, 10).painted).toBe(true);
		const { target, painted } = bakes.get(b, 0, 0, 10, 10);
		expect(painted).toBe(false);
		expect(target).toBe(first.target);
		expect(bakes.length).toBe(1);
	});

	it("none is painted twice in a frame for one that may copy it later", () => {
		const { bakes, clock } = perFrame();
		const [a, b] = [gradient(), gradient()];
		for (; clock.frame < 20; clock.frame++) {
			const targets = new Set();
			for (let i = 0; i < 3; i++) {
				// two gradients, each over areas that change
				for (const g of [a, b]) {
					const bake = bakes.get(g, i, 0, clock.frame, 10);
					expect(bake.painted).toBe(false);
					targets.add(bake.target);
				}
			}
			expect(targets.size).toBe(6);
		}
		// used again from one frame to the next
		expect(bakes.length).toBe(6);
	});

	it("a gradient that does not change is painted once, whatever moves by it", () => {
		const { bakes, clock } = perFrame();
		const [still, moving] = [gradient(), gradient()];
		let painted = 0;
		// on the first canvas, and drawn after the others from then on
		bakes.get(still, 0, 0, 50, 50);
		clock.frame++;
		for (; clock.frame < 30; clock.frame++) {
			bakes.get(moving, 0, 0, clock.frame, 10);
			painted += bakes.get(still, 0, 0, 50, 50).painted ? 0 : 1;
		}
		expect(painted).toBe(0);
		expect(bakes.length).toBe(2);
	});

	it("is painted again with a new stop, or over another area", () => {
		const { bakes, clock } = perFrame();
		const g = gradient();
		bakes.get(g, 0, 0, 10, 10);
		clock.frame++;
		expect(bakes.get(g, 0, 0, 10, 10).painted).toBe(true);
		for (const area of [
			[1, 0, 10, 10],
			[0, 1, 10, 10],
			[0, 0, 11, 10],
			[0, 0, 10, 11],
		]) {
			clock.frame++;
			bakes.get(g, 0, 0, 10, 10);
			clock.frame++;
			expect(bakes.get(g, ...area).painted).toBe(false);
			clock.frame++;
			expect(bakes.get(g, ...area).painted).toBe(true);
		}
		clock.frame++;
		g.addColorStop(0.5, "#00ff00");
		expect(bakes.get(g, 0, 0, 10, 11).painted).toBe(false);
	});

	it("a new gradient every frame does not add canvases for ever", () => {
		const { bakes, clock } = perFrame();
		for (; clock.frame < 100; clock.frame++) {
			bakes.get(gradient(), 0, 0, 10, 10);
		}
		expect(bakes.length).toBeLessThanOrEqual(3);
	});

	it("a gradient drawn over a fixed area and a moving one is kept for the first", () => {
		const { bakes, clock } = perFrame();
		const g = gradient();
		let painted = 0;
		bakes.get(g, 0, 0, 50, 50);
		clock.frame++;
		bakes.get(g, 0, 0, 50, 50);
		clock.frame++;
		for (; clock.frame < 20; clock.frame++) {
			bakes.get(g, clock.frame, 0, 10, 10);
			bakes.get(g, 0, clock.frame, 10, 10);
			painted += bakes.get(g, 0, 0, 50, 50).painted ? 0 : 1;
		}
		expect(painted).toBe(0);
	});

	describe("where a canvas is copied at once", () => {
		it("those that change share one canvas", () => {
			const { bakes, clock } = perFrame(4);
			const gradients = [gradient(), gradient(), gradient()];
			for (; clock.frame < 20; clock.frame++) {
				for (const g of gradients) {
					expect(bakes.get(g, 0, 0, clock.frame, 10).painted).toBe(false);
				}
			}
			expect(bakes.length).toBe(1);
		});

		it("one animated in a loop is not taken for one that does not change", () => {
			const { bakes, clock } = perFrame(4);
			const [a, b] = [gradient(), gradient()];
			for (; clock.frame < 40; clock.frame++) {
				expect(bakes.get(a, 0, 0, 10 + (clock.frame % 5), 10).painted).toBe(
					false,
				);
				bakes.get(b, 0, 0, 10 + (clock.frame % 2), 10);
			}
			expect(bakes.length).toBe(1);
		});

		it("one that does not is kept from the second time on", () => {
			const { bakes, clock } = perFrame(4);
			const [still, moving] = [gradient(), gradient()];
			const painted = [];
			for (; clock.frame < 6; clock.frame++) {
				bakes.get(moving, 0, 0, clock.frame, 10);
				painted.push(bakes.get(still, 0, 0, 50, 50).painted);
			}
			expect(painted).toEqual([false, false, true, true, true]);
			expect(bakes.length).toBe(2);
		});

		it("one drawn over several areas is kept for each", () => {
			const { bakes, clock } = perFrame(4);
			const g = gradient();
			let painted;
			for (; clock.frame < 5; clock.frame++) {
				painted = [0, 20, 40].map((x) => {
					return bakes.get(g, x, 0, 10, 10).painted;
				});
			}
			expect(painted).toEqual([true, true, true]);
		});

		it("one alone stays on the shared canvas, painted once", () => {
			const { bakes, clock } = perFrame(4);
			const still = gradient();
			const painted = [];
			for (; clock.frame < 5; clock.frame++) {
				painted.push(bakes.get(still, 0, 0, 50, 50).painted);
			}
			expect(painted).toEqual([false, true, true, true]);
			expect(bakes.length).toBe(1);
		});

		it("past the most that are kept, the others share as before", () => {
			const { bakes, clock } = perFrame(4);
			const gradients = Array.from({ length: 6 }, () => {
				return gradient();
			});
			let painted;
			for (; clock.frame < 10; clock.frame++) {
				painted = gradients.map((g) => {
					return bakes.get(g, 0, 0, 10, 10).painted;
				});
			}
			expect(painted).toEqual([true, true, true, true, false, false]);
			expect(bakes.length).toBe(5);
		});

		it("those not drawn anymore leave their place", () => {
			const { bakes, clock } = perFrame(2);
			for (let level = 0; level < 3; level++) {
				const gradients = [gradient(), gradient(), gradient()];
				let painted;
				for (let n = 0; n < 5; n++, clock.frame++) {
					painted = gradients.map((g) => {
						return bakes.get(g, 0, 0, 10, 10).painted;
					});
				}
				expect(painted).toEqual([true, true, true]);
			}
			expect(bakes.length).toBe(3);
		});
	});

	it("lets go of those not drawn for a while", () => {
		const { bakes, clock, freed } = perFrame();
		for (let i = 0; i < 20; i++) {
			bakes.get(gradient(), 0, 0, 10, 10);
		}
		expect(bakes.length).toBe(20);
		clock.frame += 1000;
		bakes.get(gradient(), 0, 0, 10, 10);
		expect(bakes.length).toBe(1);
		expect(freed).toHaveLength(20);
	});

	it("toCanvasGradient() does not pass for painting it", () => {
		const g = gradient();
		const renderer = { _gradientBakes: new GradientBakes({}, 0), cache: {} };
		renderer.cache.sizeChanged = () => {};
		const context = document.createElement("canvas").getContext("2d");
		const pixel = () => {
			const { canvas } = g.toCanvas(renderer, 0, 0, 10, 10);
			return [...canvas.getContext("2d").getImageData(5, 5, 1, 1).data];
		};
		expect(pixel()).toEqual([255, 0, 0, 255]);
		g.colorStops.length = 0;
		g.addColorStop(0, "#0000ff");
		g.toCanvasGradient(context);
		expect(pixel()).toEqual([0, 0, 255, 255]);
	});
});

describe("gradients on a real WebGPU renderer", () => {
	const getApp = useGPUApp(video.WEBGPU, 100);

	const pixels = (canvas) => {
		const { data } = canvas.getContext("2d").getImageData(0, 0, 40, 40);
		return data.join();
	};

	/** draw a frame, and what it uploaded */
	const frame = (renderer, draw) => {
		const uploads = [];
		const { queue } = renderer.device;
		const copy = queue.copyExternalImageToTexture;
		queue.copyExternalImageToTexture = (from, ...rest) => {
			uploads.push({ canvas: from.source, content: pixels(from.source) });
			copy.call(queue, from, ...rest);
		};
		try {
			renderer.clear();
			draw();
			renderer.flush();
		} finally {
			delete queue.copyExternalImageToTexture;
		}
		return uploads;
	};

	it("what was uploaded is still on its canvas at the end of the frame", (ctx) => {
		const { renderer } = getApp(ctx);
		const colors = ["#ff0000", "#00ff00", "#0000ff", "#ffff00"];
		const gradients = colors.map(gradient);
		for (let n = 0; n < 5; n++) {
			const done = frame(renderer, () => {
				gradients.forEach((g, i) => {
					renderer.setColor(g);
					renderer.fillRect(0, 0, 30 + n, 30);
					renderer.fillEllipse(50, 50, 10 + n + i, 10);
					renderer.fill(new Ellipse(50, 50, 30 + n, 10 + i));
				});
			});
			expect(done).toHaveLength(12);
			for (const { canvas, content } of done) {
				expect(pixels(canvas) === content).toBe(true);
			}
		}
	});

	it("nothing is uploaded again for gradients that do not change", (ctx) => {
		const { renderer } = getApp(ctx);
		const [a, b] = [gradient("#ff00ff"), gradient("#00ffff")];
		const draw = () => {
			renderer.setColor(a);
			renderer.fillRect(0, 0, 20, 20);
			renderer.setColor(b);
			renderer.fillEllipse(50, 50, 20, 20);
		};
		expect(frame(renderer, draw)).toHaveLength(2);
		expect(frame(renderer, draw)).toHaveLength(0);
		expect(frame(renderer, draw)).toHaveLength(0);
	});
});

describe("gradients on a real WebGL renderer", () => {
	const getApp = useGPUApp(video.WEBGL, 100);
	const colors = ["#ff0000", "#00ff00", "#0000ff", "#ffff00"];

	/** draw a frame, how many uploads it took, and its pixels */
	const frame = async (renderer, draw) => {
		const { gl } = renderer;
		let uploads = 0;
		for (const name of ["texImage2D", "texSubImage2D"]) {
			gl[name] = (...args) => {
				uploads++;
				WebGL2RenderingContext.prototype[name].apply(gl, args);
			};
		}
		renderer.clear();
		draw();
		renderer.flush();
		delete gl.texImage2D;
		delete gl.texSubImage2D;
		return { uploads, data: (await grabFrame(renderer)).data };
	};
	const at = (data, x, y) => {
		return [...data.slice((y * 100 + x) * 4, (y * 100 + x) * 4 + 3)];
	};

	it("those that do not change are not uploaded again, and are drawn right", async (ctx) => {
		const { renderer } = getApp(ctx);
		const gradients = colors.map(gradient);
		for (let n = 0; n < 4; n++) {
			const { uploads, data } = await frame(renderer, () => {
				gradients.forEach((g, i) => {
					renderer.setColor(g);
					renderer.fillRect(i * 25, 0, 20, 20);
				});
			});
			if (n > 1) {
				expect(uploads).toBe(0);
			}
			colors.forEach((_, i) => {
				expect(at(data, i * 25 + 10, 10)).toEqual(
					[
						[255, 0, 0],
						[0, 255, 0],
						[0, 0, 255],
						[255, 255, 0],
					][i],
				);
			});
		}
	});

	it("those of a level take the place of those of the last one", async (ctx) => {
		const { renderer } = getApp(ctx);
		for (let level = 0; level < 3; level++) {
			const gradients = Array.from({ length: 40 }, () => {
				return gradient();
			});
			let last;
			for (let n = 0; n < 5; n++) {
				last = await frame(renderer, () => {
					gradients.forEach((g, i) => {
						renderer.setColor(g);
						renderer.fillRect(i, 0, 1, 1);
					});
				});
			}
			expect(last.uploads).toBe(0);
		}
	});

	it("more of them than are kept, all changing, are drawn right", async (ctx) => {
		const { renderer } = getApp(ctx);
		const gradients = Array.from({ length: 100 }, (_, i) => {
			return gradient(`rgb(${i * 2}, ${255 - i * 2}, 128)`);
		});
		const canvases = renderer._gradientBakes.length;
		for (let n = 0; n < 3; n++) {
			const { data } = await frame(renderer, () => {
				gradients.forEach((g, i) => {
					renderer.setColor(g);
					renderer.fillRect((i % 10) * 10, Math.floor(i / 10) * 10, 9, 9 - n);
				});
			});
			// no more canvases than before
			expect(renderer._gradientBakes.length).toBe(canvases);
			for (let i = 0; i < 100; i++) {
				const [r, g, b] = at(
					data,
					(i % 10) * 10 + 4,
					Math.floor(i / 10) * 10 + 3,
				);
				expect(Math.abs(r - i * 2)).toBeLessThan(3);
				expect(Math.abs(g - 255 + i * 2)).toBeLessThan(3);
				expect(Math.abs(b - 128)).toBeLessThan(3);
			}
		}
	});
});

for (const [name, backend] of GPU_BACKENDS) {
	describe(`gradients under a camera with an effect: ${name}`, () => {
		const getApp = useGPUApp(backend, 64);

		it("the frame is counted once, and they are painted once", (ctx) => {
			const { renderer } = getApp(ctx);
			const camera = new Camera2d(0, 0, 64, 64);
			// what `Camera2d#draw` begins and ends around the world
			camera.addPostEffect(new InvertEffect(renderer));
			const gradients = [gradient("#00ff00"), gradient("#0000ff")];
			const uploads = [];
			for (let i = 0; i < 5; i++) {
				const { frameId } = renderer;
				renderer.clear();
				renderer.beginPostEffect(camera);
				let painted = 0;
				for (const g of gradients) {
					const fillRect = vi.spyOn(
						CanvasRenderingContext2D.prototype,
						"fillRect",
					);
					renderer.setColor(g);
					renderer.fillRect(0, 0, 64, 64);
					painted += fillRect.mock.calls.length;
					fillRect.mockRestore();
				}
				renderer.endPostEffect(camera);
				renderer.flush();
				uploads.push(painted);
				expect(renderer.frameId).toBe(frameId + 1);
			}
			// kept from the second frame on, at the latest
			expect(uploads.slice(2)).toEqual([0, 0, 0]);
			camera.destroy();
		});
	});
}
