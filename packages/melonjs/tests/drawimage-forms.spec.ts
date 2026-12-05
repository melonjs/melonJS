import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	type CanvasRenderer,
	Renderable,
	type Renderer,
	video,
	type WebGLRenderer,
} from "../src/index.js";

/**
 * `drawImage` has three forms, as on a canvas: the image at a place, the
 * image stretched into a rectangle, and a part of the image into a rectangle.
 *
 * This is a `.ts` file on purpose: the type check reads it, so the two short
 * forms have to be declared on the renderer a `draw()` is handed, and on the
 * Canvas and WebGL renderers themselves.
 */

const W = 64;
const H = 64;

/** a 4 x 4 picture: red, green, blue and white quarters */
const quarters = () => {
	const canvas = document.createElement("canvas");
	canvas.width = 4;
	canvas.height = 4;
	const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
	ctx.fillStyle = "#ff0000";
	ctx.fillRect(0, 0, 2, 2);
	ctx.fillStyle = "#00ff00";
	ctx.fillRect(2, 0, 2, 2);
	ctx.fillStyle = "#0000ff";
	ctx.fillRect(0, 2, 2, 2);
	ctx.fillStyle = "#ffffff";
	ctx.fillRect(2, 2, 2, 2);
	return canvas;
};

/** a renderable whose `draw()` is whatever the test gives it */
class Painter extends Renderable {
	paint: (renderer: Renderer) => void = () => {};

	constructor() {
		super(0, 0, W, H);
		this.anchorPoint.set(0, 0);
	}

	override draw(renderer: Renderer) {
		this.paint(renderer);
	}
}

const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const BLUE = [0, 0, 255, 255];
const WHITE = [255, 255, 255, 255];

for (const backend of [video.CANVAS, video.WEBGL] as const) {
	describe(`the three forms of drawImage (${backend})`, () => {
		let app: Application;
		let painter: Painter;
		const image = quarters();

		beforeAll(async () => {
			boot();
			app = new Application(W, H, {
				parent: "screen",
				renderer: backend,
				scale: 1,
				antiAlias: false,
				failIfMajorPerformanceCaveat: false,
				transparent: true,
			});
			await app.init();
			painter = new Painter();
			app.world.addChild(painter);
		});

		afterAll(() => {
			app.destroy();
		});

		/** draw the world over a transparent screen, and read one pixel back */
		const render = () => {
			const renderer = app.renderer as CanvasRenderer | WebGLRenderer;
			renderer.backgroundColor.setFloat(0, 0, 0, 0);
			renderer.clearRect(0, 0, W, H);
			app.world.update(0);
			app.repaint();
			app.draw();
			let bytes: Uint8Array | Uint8ClampedArray;
			if (backend === video.CANVAS) {
				const ctx = renderer.getContext() as CanvasRenderingContext2D;
				bytes = ctx.getImageData(0, 0, W, H).data;
			} else {
				const gl = (renderer as WebGLRenderer).gl;
				bytes = new Uint8Array(W * H * 4);
				gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
			}
			return (x: number, y: number) => {
				// (WebGL reads from the bottom row up)
				const row = backend === video.CANVAS ? y : H - 1 - y;
				const at = (row * W + x) * 4;
				return [bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]];
			};
		};

		it("(image, dx, dy) draws the whole image at its own size", () => {
			painter.paint = (renderer) => {
				renderer.drawImage(image, 10, 20);
			};
			const at = render();
			expect(at(10, 20)).toEqual(RED);
			expect(at(13, 20)).toEqual(GREEN);
			expect(at(10, 23)).toEqual(BLUE);
			expect(at(13, 23)).toEqual(WHITE);
			// 4 x 4 and no more
			expect(at(14, 20)[3]).toBe(0);
			expect(at(10, 24)[3]).toBe(0);
			expect(at(9, 20)[3]).toBe(0);
		});

		it("(image, dx, dy, dw, dh) stretches the whole image", () => {
			painter.paint = (renderer) => {
				renderer.drawImage(image, 8, 8, 40, 20);
			};
			const at = render();
			// the four quarters, each 20 x 10 now
			expect(at(12, 11)).toEqual(RED);
			expect(at(40, 11)).toEqual(GREEN);
			expect(at(12, 24)).toEqual(BLUE);
			expect(at(40, 24)).toEqual(WHITE);
			expect(at(50, 11)[3]).toBe(0);
			expect(at(12, 30)[3]).toBe(0);
		});

		it("(image, sx, sy, sw, sh, dx, dy, dw, dh) draws a part of it", () => {
			painter.paint = (renderer) => {
				// the green quarter alone, 12 x 12
				renderer.drawImage(image, 2, 0, 2, 2, 30, 30, 12, 12);
			};
			const at = render();
			expect(at(31, 31)).toEqual(GREEN);
			expect(at(40, 40)).toEqual(GREEN);
			expect(at(29, 31)[3]).toBe(0);
			expect(at(43, 31)[3]).toBe(0);
		});

		it("the renderer of the application takes the short forms too", () => {
			const renderer = app.renderer as CanvasRenderer | WebGLRenderer;
			painter.paint = () => {
				renderer.drawImage(image, 2, 2);
				renderer.drawImage(image, 20, 2, 8, 8);
			};
			const at = render();
			expect(at(2, 2)).toEqual(RED);
			expect(at(26, 8)).toEqual(WHITE);
		});
	});
}
