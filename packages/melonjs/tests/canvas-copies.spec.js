import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	CanvasRenderTarget,
	Gradient,
	ShaderEffect,
	Text,
	video,
} from "../src/index.js";
import { CanvasCopies } from "../src/video/webgpu/texture/canvascopies.ts";
import { useGPUApp } from "./helpers/backends.js";

// as in Safari, the only one that needs the copies
vi.mock("../src/system/platform.ts", async (original) => {
	return { ...(await original()), appleVendor: true };
});

const paint = (canvas, color) => {
	const context = canvas.getContext("2d");
	context.clearRect(0, 0, canvas.width, canvas.height);
	context.fillStyle = color;
	context.fillRect(0, 0, canvas.width / 2, canvas.height);
};

const pixels = (canvas) => {
	const { width, height } = canvas;
	return canvas.getContext("2d").getImageData(0, 0, width, height).data.join();
};

const canvasOf = (width, height, color) => {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	paint(canvas, color);
	return canvas;
};

describe("copies of the canvases uploaded in a frame", () => {
	let copies;
	beforeEach(() => {
		copies = new CanvasCopies();
	});

	it("a copy keeps its pixels when the canvas is painted again", () => {
		const canvas = canvasOf(20, 10, "#ff0000");
		const red = pixels(canvas);
		const first = copies.copy(canvas, 1);
		paint(canvas, "#0000ff80");
		const second = copies.copy(canvas, 1);
		expect(second).not.toBe(first);
		expect(pixels(first) === red).toBe(true);
		expect(pixels(second) === pixels(canvas)).toBe(true);
	});

	it("a canvas is used again in the next frame, with nothing left on it", () => {
		const canvas = canvasOf(20, 10, "#ff0000");
		const first = copies.copy(canvas, 1);
		paint(canvas, "#00ff0040");
		expect(copies.copy(canvas, 2)).toBe(first);
		expect(pixels(first) === pixels(canvas)).toBe(true);
		expect(copies.length).toBe(1);
	});

	it("a copy has the size of the canvas", () => {
		const small = copies.copy(canvasOf(20, 10, "#ff0000"), 1);
		const large = copies.copy(canvasOf(40, 10, "#ff0000"), 2);
		expect([small.width, small.height]).toEqual([20, 10]);
		expect([large.width, large.height]).toEqual([40, 10]);
	});

	it("those not used for a while are let go", () => {
		const canvas = canvasOf(20, 10, "#ff0000");
		const old = [1, 2, 3].map(() => {
			return copies.copy(canvas, 1);
		});
		expect(copies.length).toBe(3);
		copies.copy(canvas, 50);
		copies.copy(canvas, 100);
		expect(copies.length).toBe(1);
		expect(
			old.filter((c) => {
				return c.width === 0;
			}),
		).toHaveLength(2);
	});
});

describe("uploads on a real WebGPU renderer, in Safari", () => {
	const getApp = useGPUApp(video.WEBGPU, 100);

	/** draw a frame, and what it uploaded: the canvas, and what was on it */
	const frame = (renderer, draw) => {
		const uploads = [];
		const { queue } = renderer.device;
		const upload = queue.copyExternalImageToTexture;
		queue.copyExternalImageToTexture = (from, ...rest) => {
			uploads.push({ canvas: from.source, content: pixels(from.source) });
			upload.call(queue, from, ...rest);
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

	// Safari may read a canvas as late as the end of the frame
	const expectKept = (uploads, count) => {
		expect(uploads).toHaveLength(count);
		expect(
			new Set(
				uploads.map((u) => {
					return u.content;
				}),
			).size,
		).toBe(count);
		for (const { canvas, content } of uploads) {
			expect(pixels(canvas) === content).toBe(true);
		}
	};

	it("a text set and drawn several times in a frame", (ctx) => {
		const { renderer } = getApp(ctx);
		const text = new Text(0, 0, { font: "Arial", size: 16, text: "" });
		for (let n = 0; n < 3; n++) {
			expectKept(
				frame(renderer, () => {
					for (const label of ["one", "two", "three"]) {
						text.setText(label + n);
						text.preDraw(renderer);
						text.draw(renderer);
						text.postDraw(renderer);
					}
				}),
				3,
			);
		}
		text.destroy();
	});

	it("a canvas painted and drawn several times in a frame", (ctx) => {
		const { renderer } = getApp(ctx);
		const target = new CanvasRenderTarget(16, 16);
		expectKept(
			frame(renderer, () => {
				for (const color of ["#ff0000", "#00ff00", "#0000ff"]) {
					paint(target.canvas, color);
					target.invalidate(renderer);
					renderer.drawImage(target.canvas, 0, 0);
				}
			}),
			3,
		);
		target.destroy(renderer);
	});

	it("the texture of an effect", (ctx) => {
		const { renderer } = getApp(ctx);
		const target = new CanvasRenderTarget(16, 16);
		const effect = new ShaderEffect(renderer, {
			glsl: "uniform sampler2D uOther; vec4 apply(vec4 color, vec2 uv) { return texture2D(uOther, uv); }",
			wgsl: "@group(3) @binding(1) var uOther : texture_2d<f32>;\n@group(3) @binding(2) var uOtherSampler : sampler;\nfn apply(color : vec4f, uv : vec2f) -> vec4f { return textureSample(uOther, uOtherSampler, uv); }",
		});
		expect(effect.enabled).toBe(true);
		const image = canvasOf(16, 16, "#ffffff");
		const uploads = frame(renderer, () => {
			for (const color of ["#ff0000", "#00ff00"]) {
				paint(target.canvas, color);
				target.invalidate(renderer);
				effect.setTexture("uOther", target.canvas);
				renderer.save();
				renderer.customShader = effect;
				renderer.drawImage(image, 0, 0);
				renderer.restore();
			}
		});
		expectKept(uploads, 3);
		effect.destroy();
		target.destroy(renderer);
	});

	it("a gradient, painted once a frame, is uploaded as it is", (ctx) => {
		const { renderer } = getApp(ctx);
		const gradient = new Gradient("linear", [0, 0, 40, 0]);
		gradient.addColorStop(0, "#ff0000");
		gradient.addColorStop(1, "#0000ff");
		const drawn = vi.spyOn(CanvasCopies.prototype, "copy");
		const uploads = frame(renderer, () => {
			renderer.setColor(gradient);
			renderer.fillRect(0, 0, 40, 40);
		});
		expect(uploads).toHaveLength(1);
		expect(drawn).not.toHaveBeenCalled();
		drawn.mockRestore();
	});
});
