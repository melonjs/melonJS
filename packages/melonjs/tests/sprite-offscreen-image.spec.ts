import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	type CanvasRenderer,
	Renderer,
	Sprite,
	Sprite3d,
	video,
	type WebGLRenderer,
} from "../src/index.js";

/**
 * A `Sprite` or a `Sprite3d` takes an `OffscreenCanvas` as its image, which
 * is what `Renderer.getWhitePixel()` hands back: the carrier for a flat
 * colour, or for a shader that paints a quad from scratch.
 *
 * This is a `.ts` file on purpose: the type check reads it, so the `image`
 * of both has to accept that canvas without a cast.
 */

const W = 64;
const H = 64;

for (const backend of [video.CANVAS, video.WEBGL] as const) {
	describe(`a sprite from an offscreen canvas (${backend})`, () => {
		let app: Application;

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
		});

		afterAll(() => {
			// the shared pixel is still a white pixel
			const pixel = Renderer.getWhitePixel().getContext("2d") as
				| CanvasRenderingContext2D
				| OffscreenCanvasRenderingContext2D;
			expect(Array.from(pixel.getImageData(0, 0, 1, 1).data)).toEqual([
				255, 255, 255, 255,
			]);
			app?.destroy();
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

		it("the white pixel, tinted and stretched, fills its rectangle", () => {
			const bar = new Sprite(8, 12, { image: Renderer.getWhitePixel() });
			bar.anchorPoint.set(0, 0);
			bar.tint.setColor(255, 0, 0);
			// a 1x1 texture, so the scale is the size in pixels
			bar.scale(40, 20);
			app.world.addChild(bar);
			const at = render();
			expect(at(10, 14)).toEqual([255, 0, 0, 255]);
			expect(at(45, 30)).toEqual([255, 0, 0, 255]);
			// and nothing past its edges
			expect(at(50, 20)[3]).toBe(0);
			expect(at(20, 34)[3]).toBe(0);
			expect(at(4, 20)[3]).toBe(0);
			app.world.removeChildNow(bar);
		});

		it("an offscreen canvas painted by the game is drawn as it is", () => {
			const canvas = new OffscreenCanvas(16, 16);
			const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
			ctx.fillStyle = "#00ff00";
			ctx.fillRect(0, 0, 16, 16);
			ctx.fillStyle = "#0000ff";
			ctx.fillRect(8, 0, 8, 16);
			const sprite = new Sprite(20, 20, { image: canvas });
			sprite.anchorPoint.set(0, 0);
			expect(sprite.width).toBe(16);
			expect(sprite.height).toBe(16);
			app.world.addChild(sprite);
			const at = render();
			expect(at(23, 28)).toEqual([0, 255, 0, 255]);
			expect(at(32, 28)).toEqual([0, 0, 255, 255]);
			expect(at(40, 28)[3]).toBe(0);
			app.world.removeChildNow(sprite);
		});

		it("a `Sprite3d` takes the white pixel, and the size it is given", () => {
			const card = new Sprite3d(0, 0, {
				image: Renderer.getWhitePixel(),
				width: 30,
				height: 20,
			});
			expect(card.texture.getTexture()).toBe(Renderer.getWhitePixel());
			// the quad itself, 30 across and 20 tall round its middle
			const corners = Array.from(card.originalVertices);
			const xs = corners.filter((_v, i) => {
				return i % 3 === 0;
			});
			const ys = corners.filter((_v, i) => {
				return i % 3 === 1;
			});
			expect([Math.min(...xs), Math.max(...xs)]).toEqual([-15, 15]);
			expect([Math.min(...ys), Math.max(...ys)]).toEqual([-10, 10]);
		});
	});
}
