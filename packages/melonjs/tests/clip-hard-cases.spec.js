/**
 * Where a clip lands in the cases that are easy to get wrong: larger than a
 * whole number holds, endless, turned, or behind a camera in perspective.
 */
import { describe, expect, it } from "vitest";
import { Matrix3d, Vector3d, video } from "../src/index.js";
import { useGPUApp } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

const SIZE = 128;

function at(image, x, y) {
	const o = (y * image.width + x) * 4;
	return Array.from(image.data.subarray(o, o + 4));
}

/** how many pixels are white */
const countWhite = ({ data }) => {
	let n = 0;
	for (let i = 0; i < data.length; i += 4) {
		if (data[i] > 127) {
			n++;
		}
	}
	return n;
};

for (const [name, backend] of [
	["Canvas", video.CANVAS],
	["WebGL", video.WEBGL],
	["WebGPU", video.WEBGPU],
]) {
	describe(`a clip, in hard cases: ${name}`, () => {
		const getApp = useGPUApp(backend, SIZE, {
			antiAlias: false,
			subPixel: false,
		});

		const reset = (renderer) => {
			renderer.backgroundColor.parseCSS("#000000");
			renderer.clear();
			renderer.resetTransform();
			renderer.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
			renderer.setProjection(renderer.projectionMatrix);
		};

		it.for([
			["endless", [0, 0, Infinity, Infinity]],
			["endless from inside", [10, 10, Infinity, Infinity]],
			["very large", [-1e10, -1e10, 2e10, 2e10]],
			["larger than 2^31", [0, 0, 3e9, 3e9]],
		])(
			"a clip that is %s clips nothing away inside it",
			async ([, rect], ctx) => {
				const { renderer } = getApp(ctx);
				reset(renderer);
				renderer.save();
				renderer.clipRect(...rect);
				renderer.setColor("#ffffff");
				renderer.fillRect(0, 0, SIZE, SIZE);
				renderer.restore();
				renderer.flush();
				const image = await grabFrame(renderer);
				expect(at(image, 64, 64)[0]).toBe(255);
			},
		);

		if (backend === video.CANVAS) {
			return;
		}

		it("a clip that reaches behind a camera in perspective still clips what is in front", async (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.save();
			renderer.setProjection(
				new Matrix3d().perspective(Math.PI / 3, 1, 0.1, 5000),
			);
			// a floor under the camera, from far in front of it to behind it
			renderer.currentTransform
				.identity()
				.translate(0, -5, 0)
				.rotate(Math.PI / 2, new Vector3d(1, 0, 0));
			// a strip of it far to the left: none of it is in the middle
			renderer.clipRect(-1000, -2000, 500, 2100);
			const clipped = renderer.renderState._scissorActive;
			renderer.setColor("#ffffff");
			renderer.fillRect(-3000, -3000, 6000, 3100);
			renderer.restore();
			renderer.flush();
			const image = await grabFrame(renderer);
			reset(renderer);
			// the floor is seen, in one half of the screen or the other
			const floor = Math.max(at(image, 64, 120)[0], at(image, 64, 8)[0]);
			expect({ clipped, floor }).toEqual({ clipped: true, floor: 0 });
		});

		it("a clip that reaches behind a camera covers all that is seen of it", async (ctx) => {
			const { renderer } = getApp(ctx);
			const shot = async (clipped) => {
				reset(renderer);
				renderer.save();
				renderer.setProjection(
					new Matrix3d().perspective(Math.PI / 3, 1, 0.1, 5000),
				);
				// a floor, seen from just in front of the camera to the far
				renderer.currentTransform
					.identity()
					.translate(0, -5, 0)
					.rotate(Math.PI / 2, new Vector3d(1, 0, 0));
				renderer.setColor("#ffffff");
				if (clipped) {
					renderer.clipRect(2, -400, 300, 800);
				}
				renderer.fillRect(2, -400, 300, 800);
				renderer.restore();
				renderer.flush();
				return countWhite(await grabFrame(renderer));
			};
			const seen = await shot(false);
			expect(seen).toBeGreaterThan(500);
			expect(await shot(true)).toBe(seen);
			reset(renderer);
		});

		it("a clip wholly behind a camera in perspective shows nothing", async (ctx) => {
			const { renderer } = getApp(ctx);
			reset(renderer);
			renderer.save();
			renderer.setProjection(
				new Matrix3d().perspective(Math.PI / 3, 1, 0.1, 5000),
			);
			renderer.currentTransform.identity().translate(0, 0, 50);
			renderer.clipRect(-10, -10, 20, 20);
			renderer.currentTransform.identity().translate(0, 0, -50);
			renderer.setColor("#ffffff");
			renderer.fillRect(-500, -500, 1000, 1000);
			renderer.restore();
			renderer.flush();
			expect(countWhite(await grabFrame(renderer))).toBe(0);
			reset(renderer);
		});

		it("a turned or mirrored clip under a zoomed camera is the box around the fill", async (ctx) => {
			const { renderer } = getApp(ctx);
			const box = (image) => {
				const found = [Infinity, Infinity, -1, -1];
				for (let i = 0; i < image.data.length; i += 4) {
					if (image.data[i] > 127) {
						const x = (i / 4) % image.width;
						const y = Math.floor(i / 4 / image.width);
						found[0] = Math.min(found[0], x);
						found[1] = Math.min(found[1], y);
						found[2] = Math.max(found[2], x + 1);
						found[3] = Math.max(found[3], y + 1);
					}
				}
				return found;
			};
			const zoomed = new Matrix3d().ortho(0, SIZE / 1.5, SIZE / 1.5, 0, -1, 1);
			for (const [what, place] of [
				[
					"mirrored",
					(r) => {
						return r.scale(-1, 1);
					},
				],
				[
					"turned",
					(r) => {
						return r.rotate(0.5);
					},
				],
				[
					"sheared",
					(r) => {
						return r.transform(1, 0.3, 0.2, 1, 0, 0);
					},
				],
			]) {
				const shot = async (clip) => {
					reset(renderer);
					renderer.save();
					renderer.setProjection(zoomed);
					renderer.translate(40.3, 30.6);
					place(renderer);
					renderer.setColor("#ffffff");
					if (clip) {
						renderer.clipRect(-10, -6, 21, 13);
						renderer.fillRect(-300, -300, 600, 600);
					} else {
						renderer.fillRect(-10, -6, 21, 13);
					}
					renderer.restore();
					renderer.flush();
					return box(await grabFrame(renderer));
				};
				const filled = await shot(false);
				const clipped = await shot(true);
				for (let i = 0; i < 4; i++) {
					expect(
						Math.abs(clipped[i] - filled[i]),
						`${what}: ${clipped} against ${filled}`,
					).toBeLessThanOrEqual(1);
				}
			}
			reset(renderer);
		});
	});
}
