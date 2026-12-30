/**
 * A `BitmapText` filled with a gradient. Its font is one white block of 8 by 8
 * pixels for each letter, so what is drawn is the gradient itself.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { BitmapText, Color, Gradient, video } from "../src/index.js";
import CanvasRenderTarget from "../src/video/rendertarget/canvasrendertarget.js";
import { useGPUApp } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

const SIZE = 64;
const chars = " ABCDEFGHIJ0123456789";
const data = `info face="gradient-test" size=8 padding=0,0,0,0 spacing=0,0
common lineHeight=12 base=8 scaleW=8 scaleH=8 pages=1 packed=0
page id=0 file="gradient-test.png"
chars count=${chars.length}
${[...chars]
	.map((c) => {
		const size = c === " " ? 0 : 8;
		return `char id=${c.charCodeAt(0)} x=0 y=0 width=${size} height=${size} xoffset=0 yoffset=0 xadvance=10 page=0 chnl=15`;
	})
	.join("\n")}`;

const page = (color) => {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 8;
	const context = canvas.getContext("2d");
	context.fillStyle = color;
	context.fillRect(0, 0, 8, 8);
	return canvas;
};

const ramp = (coords, from = "#ff0000", to = "#0000ff") => {
	return new Gradient(coords.length === 4 ? "linear" : "radial", coords)
		.addColorStop(0, from)
		.addColorStop(1, to);
};

for (const [name, backend] of [
	["Canvas", video.CANVAS],
	["WebGL", video.WEBGL],
	["WebGPU", video.WEBGPU],
]) {
	describe(`BitmapText with a gradient: ${name}`, () => {
		const getApp = useGPUApp(backend, SIZE, { antiAlias: false });
		const labels = [];

		const label = (text, settings) => {
			const made = new BitmapText(0, 0, {
				font: page("#ffffff"),
				fontData: data,
				text,
				// 12 pixels from a line to the next
				lineHeight: 1.5,
				...settings,
			});
			labels.push(made);
			return made;
		};

		afterEach(() => {
			vi.restoreAllMocks();
			for (const made of labels.splice(0)) {
				made.destroy();
			}
		});

		/** draws labels at a place, and gives the color at a pixel */
		const draw = async (renderer, made, x = 4, y = 4) => {
			renderer.clear();
			renderer.save();
			renderer.resetTransform();
			renderer.clearColor("#000000", true);
			renderer.setGlobalAlpha(1);
			for (const one of [made].flat()) {
				one.pos.set(x, y, 0);
				renderer.setTint(one.tint, 1);
				one.draw(renderer);
			}
			renderer.restore();
			const { data: pixels } = await grabFrame(renderer);
			return (px, py) => {
				return [
					...pixels.slice((py * SIZE + px) * 4, (py * SIZE + px) * 4 + 3),
				];
			};
		};
		const isNear = (color, expected, by = 12) => {
			color.forEach((value, i) => {
				expect(Math.abs(value - expected[i])).toBeLessThanOrEqual(by);
			});
		};
		/** what the ramp from red to blue is, from 0 to 1 */
		const at = (t) => {
			return [255 * (1 - t), 0, 255 * t];
		};

		it("goes down the letters, and starts again with each line", async (ctx) => {
			const { renderer } = getApp(ctx);
			const pixel = await draw(
				renderer,
				label("AB\nC", { fillStyle: ramp([0, 0, 0, 8]) }),
			);
			for (const [x, top] of [
				[8, 4],
				[18, 4],
				[8, 16],
			]) {
				isNear(pixel(x, top), at(0.5 / 8));
				isNear(pixel(x, top + 4), at(4.5 / 8));
				isNear(pixel(x, top + 7), at(7.5 / 8));
			}
			// nothing around the letters
			expect(pixel(12, 8)).toEqual([0, 0, 0]);
			expect(pixel(8, 13)).toEqual([0, 0, 0]);
		});

		it("goes over all the lines with gradientPerLine: false", async (ctx) => {
			const { renderer } = getApp(ctx);
			const pixel = await draw(
				renderer,
				label("A\nA", {
					fillStyle: ramp([0, 0, 0, 20]),
					gradientPerLine: false,
				}),
			);
			isNear(pixel(8, 4), at(0.5 / 20));
			isNear(pixel(8, 23), at(19.5 / 20));
		});

		it.for(["left", "center", "right"])(
			"goes across the letters from their left edge, aligned %s",
			async (textAlign, ctx) => {
				const { renderer } = getApp(ctx);
				const text = label("AAA", {
					fillStyle: ramp([0, 0, 30, 0]),
					textAlign,
				});
				const { width } = text.metrics;
				const x = { left: 4, center: 4 + width / 2, right: 4 + width }[
					textAlign
				];
				const pixel = await draw(renderer, text, x);
				for (const px of [0, 7, 14, 27]) {
					isNear(pixel(4 + px, 8), at((px + 0.5) / 30));
				}
			},
		);

		it("starts at the top of the letters, wherever the font has them", async (ctx) => {
			const { renderer } = getApp(ctx);
			const pixel = await draw(
				renderer,
				label("A", {
					fontData: data.replaceAll("yoffset=0", "yoffset=5"),
					fillStyle: ramp([0, 0, 0, 8]),
				}),
			);
			isNear(pixel(8, 9), at(0.5 / 8));
			isNear(pixel(8, 16), at(7.5 / 8));
		});

		it("one that leans is not the same on each letter", async (ctx) => {
			const { renderer } = getApp(ctx);
			const pixel = await draw(
				renderer,
				label("AAAAA", { fillStyle: ramp([0, 0, 4, 40]) }),
			);
			const t = (x, y) => {
				return (4 * x + 40 * y) / (4 * 4 + 40 * 40);
			};
			isNear(pixel(5, 8), at(t(1.5, 4.5)), 4);
			isNear(pixel(50, 8), at(t(46.5, 4.5)), 4);
		});

		it("a radial one, at twice the size", async (ctx) => {
			const { renderer } = getApp(ctx);
			const pixel = await draw(
				renderer,
				label("A", { fillStyle: ramp([8, 8, 0, 8, 8, 8]), size: 2 }),
			);
			isNear(pixel(12, 12), at(0.1), 30);
			isNear(pixel(5, 12), at(0.9), 30);
			isNear(pixel(12, 18), at(0.8), 30);
		});

		it("multiplies the colors of the font and the tint", async (ctx) => {
			const { renderer } = getApp(ctx);
			const text = label("A", {
				font: page("#808080"),
				fillStyle: ramp([0, 0, 0, 8], "#ffffff", "#ffffff"),
			});
			isNear((await draw(renderer, text))(8, 8), [128, 128, 128], 2);
			text.tint = "#ff0000";
			isNear((await draw(renderer, text))(8, 8), [128, 0, 0], 2);
		});

		it("keeps its transparency", async (ctx) => {
			const { renderer } = getApp(ctx);
			const red = "rgba(255, 0, 0, 0.5)";
			const gradient = ramp([0, 0, 0, 8], red, red);
			const text = label("A", { fillStyle: gradient });
			isNear((await draw(renderer, text))(8, 8), [128, 0, 0], 3);
			gradient.colorStops.length = 0;
			gradient.addColorStop(0, "rgba(0, 255, 0, 0.5)");
			isNear((await draw(renderer, text))(8, 8), [0, 128, 0], 3);
		});

		it("shows a stop added later, then a color again", async (ctx) => {
			const { renderer } = getApp(ctx);
			const gradient = ramp([0, 0, 0, 8], "#ff0000", "#ff0000");
			const text = label("A", { fillStyle: gradient });
			isNear((await draw(renderer, text))(8, 8), [255, 0, 0], 2);
			gradient.colorStops.length = 0;
			gradient.addColorStop(0, "#00ff00");
			isNear((await draw(renderer, text))(8, 8), [0, 255, 0], 2);
			text.fillStyle = "#ff0000";
			expect(text.fillGradient).toBe(undefined);
			isNear((await draw(renderer, text))(8, 8), [255, 0, 0], 2);
			text.fillStyle = gradient;
			expect(text.fillGradient).toBe(gradient);
			isNear((await draw(renderer, text))(8, 8), [0, 255, 0], 2);
		});

		it("with a glyph effect, moves and tints the letters it painted", async (ctx) => {
			const { renderer } = getApp(ctx);
			const text = label("AB", { fillStyle: ramp([0, 0, 20, 0]) });
			text.glyphEffect = (out, { index }) => {
				out.offsetY = index * 20;
				out.tint.setColor(255, 255, index === 0 ? 255 : 0);
			};
			const pixel = await draw(renderer, text);
			isNear(pixel(5, 8), at(1.5 / 20));
			expect(pixel(18, 8)).toEqual([0, 0, 0]);
			const [r, g, b] = at(14.5 / 20);
			isNear(pixel(18, 28), [r, g, b * 0]);
		});

		it("shows some of the letters only, painted all at once", async (ctx) => {
			const { renderer } = getApp(ctx);
			const text = label("ABC", { fillStyle: ramp([0, 0, 0, 8]) });
			text.visibleCharacters = 1;
			const pixel = await draw(renderer, text);
			isNear(pixel(8, 8), at(4.5 / 8));
			expect(pixel(18, 8)).toEqual([0, 0, 0]);
			const painted = vi.spyOn(CanvasRenderTarget.prototype, "invalidate");
			text.visibleCharacters = -1;
			isNear((await draw(renderer, text))(28, 8), at(4.5 / 8));
			expect(painted).not.toHaveBeenCalled();
		});

		it("is painted once a frame at most, and only for what changed", async (ctx) => {
			const { renderer } = getApp(ctx);
			const painted = vi.spyOn(CanvasRenderTarget.prototype, "invalidate");
			const paints = async (text) => {
				painted.mockClear();
				await draw(renderer, text);
				return painted.mock.calls.length;
			};
			const score = label("0123456789", { fillStyle: ramp([0, 0, 0, 8]) });
			expect(await paints(score)).toBe(1);
			score.setText("99\n10");
			expect(await paints(score)).toBe(0);
			score.setText("A9\nBC");
			expect(await paints(score)).toBe(1);
			expect(await paints(score)).toBe(0);
			// a single line has nothing to go over
			score.setText("0");
			score.gradientPerLine = false;
			expect(await paints(score)).toBe(0);
			// where the colors depend on the place of a letter
			const across = label("01", { fillStyle: ramp([0, 0, 20, 0]) });
			expect(await paints(across)).toBe(1);
			expect(await paints(across)).toBe(0);
			across.setText("10");
			expect(await paints(across)).toBe(1);
			across.setText("1 0");
			expect(await paints(across)).toBe(1);
			across.setText("0\n000");
			await draw(renderer, across);
			across.textAlign = "right";
			expect(await paints(across)).toBe(1);
			across.resize(2);
			expect(await paints(across)).toBe(1);
		});

		it("many more letters than there was room for", async (ctx) => {
			const { renderer } = getApp(ctx);
			const text = label("A", { fillStyle: ramp([0, 0, 50, 0]), size: 0.5 });
			await draw(renderer, text);
			text.setText(
				"ABCDEFGHIJ\n0123456789\nABCDEFGHIJ\n0123456789\nABCDEFGHIJ",
			);
			const pixel = await draw(renderer, text);
			for (let line = 0; line < 5; line++) {
				for (let i = 0; i < 10; i++) {
					isNear(
						pixel(4 + i * 5 + 1, 5 + line * 6),
						at((i * 5 + 1.5) / 50),
						16,
					);
				}
			}
		});

		it("an empty text, and one with a letter the font does not have", async (ctx) => {
			const { renderer } = getApp(ctx);
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
			const text = label("", { fillStyle: ramp([0, 0, 0, 8]) });
			await draw(renderer, text);
			text.setText(" ");
			await draw(renderer, text);
			expect(warn).not.toHaveBeenCalled();
			text.setText("A?A");
			isNear((await draw(renderer, text))(8, 8), at(4.5 / 8));
			expect(warn).toHaveBeenCalledTimes(1);
		});

		it("frees its canvas with the label, or with a color", async (ctx) => {
			const { renderer } = getApp(ctx);
			const freed = vi.spyOn(CanvasRenderTarget.prototype, "destroy");
			const text = label("A", { fillStyle: ramp([0, 0, 0, 8]) });
			await draw(renderer, text);
			const { canvas } = text._gradientGlyphs;
			// (Canvas draws from it, and keeps no copy)
			expect(renderer.cache.has(canvas)).toBe(name !== "Canvas");
			text.fillStyle = new Color(255, 0, 0);
			expect(freed).toHaveBeenCalledTimes(1);
			expect(renderer.cache.has(canvas)).toBe(false);
			const other = label("A", { fillStyle: ramp([0, 0, 0, 8]) });
			await draw(renderer, other);
			labels.length = 1;
			other.destroy();
			expect(freed).toHaveBeenCalledTimes(2);
		});
	});
}
