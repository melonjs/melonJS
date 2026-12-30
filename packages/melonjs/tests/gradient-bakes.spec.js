import { describe, expect, it } from "vitest";
import { Ellipse, Gradient, video } from "../src/index.js";
import GradientBakes from "../src/video/gradientbakes.ts";
import { useGPUApp } from "./helpers/backends.js";

const gradient = (color = "#ff0000") => {
	const g = new Gradient("linear", [0, 0, 100, 0]);
	g.addColorStop(0, color);
	g.addColorStop(1, color);
	return g;
};

/** bakes for a renderer whose frame is `clock.frame` */
const perFrame = () => {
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
	const bakes = new GradientBakes(renderer, () => {
		return clock.frame;
	});
	return { bakes, clock, freed };
};

describe("the canvases gradients are painted on", () => {
	it("one is enough for a renderer that copies it at once", () => {
		const bakes = new GradientBakes({});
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
		for (; clock.frame < 30; clock.frame++) {
			bakes.get(moving, 0, 0, clock.frame, 10);
			painted += bakes.get(still, 0, 0, 50, 50).painted ? 0 : 1;
		}
		expect(painted).toBe(1);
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
		const renderer = { _gradientBakes: new GradientBakes({}), cache: {} };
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
