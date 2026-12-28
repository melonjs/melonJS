import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Sprite, TextureAtlas } from "../../src/index.js";
import { drawIn, makeApp } from "./tile-layer-compare.js";

const WIDTH = 160;
const HEIGHT = 120;
// the art of the frame: red on the left, green over blue on the right
const W = 32;
const H = 20;
const AT_X = 48;
const AT_Y = 24;
const PAGE_W = 128;
const PAGE_H = 64;
const RED = [255, 0, 0];
const GREEN = [0, 255, 0];
const BLUE = [0, 0, 255];
const BACKGROUND = [16, 24, 48];

/**
 * an atlas whose image is `scale` times the size its file gives, magenta
 * around the frame
 */
const atlasAt = (scale, { turned = false, trimmed = false } = {}) => {
	const canvas = document.createElement("canvas");
	canvas.width = PAGE_W * scale;
	canvas.height = PAGE_H * scale;
	const context = canvas.getContext("2d");
	context.scale(scale, scale);
	context.fillStyle = "#ff00ff";
	context.fillRect(0, 0, PAGE_W, PAGE_H);
	context.translate(AT_X, AT_Y);
	if (turned) {
		context.translate(H, 0);
		context.rotate(Math.PI / 2);
	}
	context.fillStyle = "#ff0000";
	context.fillRect(0, 0, W / 2, H);
	context.fillStyle = "#00ff00";
	context.fillRect(W / 2, 0, W / 2, H / 2);
	context.fillStyle = "#0000ff";
	context.fillRect(W / 2, H / 2, W / 2, H / 2);
	const pad = trimmed ? 4 : 0;
	return new TextureAtlas(
		{
			meta: {
				app: "texturepacker",
				image: "page.png",
				size: { w: PAGE_W, h: PAGE_H },
			},
			frames: [
				{
					filename: "frame",
					frame: { x: AT_X, y: AT_Y, w: W, h: H },
					rotated: turned,
					trimmed,
					spriteSourceSize: { x: pad, y: pad, w: W, h: H },
					sourceSize: { w: W + pad * 2, h: H + pad * 2 },
				},
			],
		},
		canvas,
	);
};

/**
 * The checks, on one renderer: see `atlas-image-size-canvas.spec.js` and the
 * two beside it.
 * @param {number} backend - `video.CANVAS`, `video.WEBGL` or `video.WEBGPU`
 * @param {string} type - the `renderer.type` expected
 */
export function atlasImageSizeChecks(backend, type) {
	describe(`a frame of an atlas image of another size (${type})`, () => {
		let app;
		beforeAll(async () => {
			app = await makeApp(backend, type, WIDTH, HEIGHT);
		});
		afterEach(() => {
			app?.world.reset();
		});
		afterAll(() => {
			return app?.destroy();
		});

		/** draw one sprite in the middle, then read pixels from its center */
		const draw = async (atlas, settings = {}, tint = undefined) => {
			const sprite = new Sprite(80, 60, {
				image: atlas,
				region: "frame",
				...settings,
			});
			if (tint !== undefined) {
				sprite.tint.parseCSS(tint);
			}
			app.world.addChild(sprite);
			const { frame } = await drawIn(app, [], undefined);
			return (dx, dy) => {
				const o = ((60 + dy) * WIDTH + 80 + dx) * 4;
				return Array.from(frame.data.subarray(o, o + 3));
			};
		};
		const close = (pixel, color) => {
			for (let i = 0; i < 3; i++) {
				expect(
					Math.abs(pixel[i] - color[i]),
					`${pixel} for ${color}`,
				).toBeLessThan(8);
			}
		};
		const check = (at) => {
			close(at(-8, -5), RED);
			close(at(-8, 5), RED);
			close(at(8, -5), GREEN);
			close(at(8, 5), BLUE);
			// as large as the frame, and no larger
			close(at(-13, 0), RED);
			close(at(-20, 0), BACKGROUND);
			close(at(20, 0), BACKGROUND);
			close(at(0, -14), BACKGROUND);
			close(at(0, 14), BACKGROUND);
		};

		for (const scale of [1, 0.5, 2]) {
			for (const options of [{}, { turned: true }, { trimmed: true }]) {
				const kind = Object.keys(options)[0] ?? "upright";
				it(`x${scale}: draws the frame, ${kind}`, async (ctx) => {
					ctx.skip(app === null, "no such renderer here");
					check(await draw(atlasAt(scale, options)));
				});
			}

			it(`x${scale}: tints it`, async (ctx) => {
				ctx.skip(app === null, "no such renderer here");
				const at = await draw(atlasAt(scale), {}, "#ff00ff");
				close(at(-8, 0), RED);
				close(at(8, -5), [0, 0, 0]);
				close(at(8, 5), BLUE);
			});
		}

		it("draws any part of an image that is not an atlas as it is", async (ctx) => {
			ctx.skip(app === null, "no such renderer here");
			const image = document.createElement("canvas");
			image.width = image.height = 64;
			const context = image.getContext("2d");
			context.fillStyle = "#ff0000";
			context.fillRect(0, 0, 64, 64);
			context.fillStyle = "#0000ff";
			context.fillRect(32, 0, 32, 64);
			const at = await draw(image, {
				region: undefined,
				framewidth: 32,
				frameheight: 64,
			});
			close(at(0, 0), RED);
			close(at(12, 20), RED);
		});
	});
}
