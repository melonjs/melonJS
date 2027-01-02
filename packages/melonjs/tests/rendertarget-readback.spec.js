/**
 * Reading a render target back gives the picture it holds, as the same read
 * of a 2D canvas does: colors that are not multiplied by their opacity, and a
 * part of it measured from its top-left corner.
 */
import { afterEach, describe, expect, it } from "vitest";
import { video } from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";

const SIZE = 16;

// the targets are plain ones, then anti-aliased and in half floats
const SETTINGS = [
	["", { antiAlias: false }],
	[", smooth and in HDR", { antiAlias: true, hdr: true }],
];

for (const [name, backend, title, settings] of GPU_BACKENDS.flatMap((one) => {
	return SETTINGS.map((setting) => {
		return [...one, ...setting];
	});
})) {
	describe(`reading a render target back: ${name}${title}`, () => {
		const getRenderer = useGPUBackend(backend, 64, {
			...settings,
			failIfMajorPerformanceCaveat: false,
		});
		let target;

		afterEach(() => {
			target?.destroy();
			target = undefined;
		});

		/** a target with what is drawn in it */
		const drawn = (renderer, paint, options) => {
			renderer.clear();
			renderer.drawPending();
			target = renderer.createRenderTarget(SIZE, SIZE, options);
			renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
			paint();
			renderer._targetPass.end();
			renderer.flush();
			return target;
		};

		const near = (found, expected, room = 2) => {
			for (let c = 0; c < 4; c++) {
				expect(
					Math.abs(found[c] - expected[c]),
					`${[...found]} for ${expected}`,
				).toBeLessThanOrEqual(room);
			}
		};

		for (const hdr of [false, true]) {
			it(`a see-through color is the color it was drawn with${hdr ? ", in HDR" : ""}`, async (ctx) => {
				const renderer = getRenderer(ctx);
				const { data } = await drawn(
					renderer,
					() => {
						renderer.setColor("rgba(200, 100, 40, 0.5)");
						renderer.fillRect(0, 0, SIZE, SIZE / 2);
					},
					{ hdr },
				).toImageData();
				near(data.subarray(0, 4), [200, 100, 40, 128]);
				// and where nothing was drawn, there is nothing
				expect([...data.subarray(-4)]).toEqual([0, 0, 0, 0]);
			});
		}

		it("saved as a picture, it is as see-through, and no darker", async (ctx) => {
			const renderer = getRenderer(ctx);
			const made = drawn(renderer, () => {
				renderer.setColor("rgba(200, 100, 40, 0.25)");
				renderer.fillRect(0, 0, SIZE, SIZE);
			});
			const bitmap = await made.toImageBitmap();
			const canvas = new OffscreenCanvas(SIZE, SIZE);
			const context = canvas.getContext("2d");
			context.fillStyle = "#000000";
			context.fillRect(0, 0, SIZE, SIZE);
			context.drawImage(bitmap, 0, 0);
			near(context.getImageData(3, 3, 1, 1).data, [50, 25, 10, 255], 3);
		});

		for (const antiAlias of [false, true]) {
			it(`read in the middle of being drawn, it goes on${antiAlias ? ", anti-aliased" : ""}`, async (ctx) => {
				const renderer = getRenderer(ctx);
				let early;
				const late = await drawn(
					renderer,
					() => {
						renderer.setColor("#ff0000");
						renderer.fillRect(0, 0, SIZE, SIZE);
						// what is read is all of it, whatever is clipped
						renderer.clipRect(0, 0, 4, 4);
						renderer.drawPending();
						early = target.toImageData();
						renderer.setColor("#00ff00");
						renderer.fillRect(0, 0, SIZE, SIZE);
					},
					{ antiAlias },
				).toImageData();
				const at = (image, x, y) => {
					return [...image.data.subarray((y * SIZE + x) * 4).slice(0, 4)];
				};
				expect(at(await early, 1, 1)).toEqual([255, 0, 0, 255]);
				expect(at(await early, 12, 12)).toEqual([255, 0, 0, 255]);
				expect(at(late, 1, 1)).toEqual([0, 255, 0, 255]);
				expect(at(late, 12, 12)).toEqual([255, 0, 0, 255]);
			});
		}

		it("lights added up past white are white, and no darker", async (ctx) => {
			const renderer = getRenderer(ctx);
			// without half floats, they stop at white as they are drawn
			const { data } = await drawn(
				renderer,
				() => {
					renderer.setBlendMode("additive");
					renderer.setColor("#c86428");
					for (let i = 0; i < 3; i++) {
						renderer.fillRect(0, 0, SIZE, SIZE);
					}
					renderer.setBlendMode("normal");
				},
				{ hdr: true },
			).toImageData();
			near(data.subarray(0, 4), [255, 255, 120, 255]);
			if (settings.hdr === true) {
				// what was asked for is what was tested
				expect(target.format).toBe(
					backend === video.WEBGPU ? "rgba16float" : renderer.gl.RGBA16F,
				);
			}
		});

		it("a part of it is measured from the top", async (ctx) => {
			const renderer = getRenderer(ctx);
			const made = drawn(renderer, () => {
				renderer.setColor("#ff0000");
				renderer.fillRect(0, 0, SIZE, 4);
				renderer.setColor("#0000ff");
				renderer.fillRect(4, 4, 6, 3);
			});
			const part = await made.toImageData(4, 2, 6, 5);
			expect([part.width, part.height]).toEqual([6, 5]);
			const row = (y) => {
				return [...part.data.subarray(y * 6 * 4, y * 6 * 4 + 4)];
			};
			expect([0, 1, 2, 3, 4].map(row)).toEqual([
				[255, 0, 0, 255],
				[255, 0, 0, 255],
				[0, 0, 255, 255],
				[0, 0, 255, 255],
				[0, 0, 255, 255],
			]);
		});
	});
}
