/**
 * `scale()` on a skeleton with a bone that does not inherit scale, on one
 * renderer: `canvas-scale.spec.ts` and `webgl-scale.spec.ts` each run these.
 *
 * Bug pinned here: on WebGL and WebGPU `scale()` scaled the root bone, which
 * a bone set to `inherit: noScale` ignores. Whatever hung from such a bone
 * kept its size while the rest of the skeleton changed: scaled down, the
 * rider of the example's raptor had a head too big for him. Canvas scaled
 * through the object's transform, and kept the proportions.
 *
 * `noscale.json` is two opaque white 40x40 boxes: one on the root, and one
 * 60 to its right, on a bone that does not inherit scale.
 */

import type { Application } from "melonjs";
import { video } from "melonjs";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Spine from "../../src/index.js";
import {
	BLACK,
	boot,
	frame,
	isWebGL,
	type RendererChoice,
	WHITE,
} from "./stage.js";

/**
 * The tests of `scale()`, on the given renderer.
 * @param label - the renderer's name, for the test titles
 * @param renderer - a `video` renderer constant
 */
export const scalingTests = (label: string, renderer: RendererChoice): void => {
	describe(`Spine on ${label}: scale() and a bone that does not inherit scale`, () => {
		let app: Application;
		let spine: Spine;

		beforeAll(async () => {
			app = await boot(renderer, 320, 240, ["noscale.json"]);
		});

		beforeEach((context) => {
			if (renderer !== video.CANVAS && !isWebGL(app)) {
				context.skip();
			}
			// the first box covers 20..60 by 160..200 on screen, the second
			// 80..120
			spine = new Spine(20, 200, {
				atlasFile: "box.atlas",
				jsonFile: "noscale.json",
			});
			app.world.addChild(spine);
		});

		afterEach(() => {
			app.world.removeChildNow(spine);
		});

		it("unscaled, both boxes are their own size", () => {
			const at = frame(app);
			expect(at(40, 180)).toEqual(WHITE);
			expect(at(70, 180)).toEqual(BLACK);
			expect(at(100, 180)).toEqual(WHITE);
			expect(at(130, 180)).toEqual(BLACK);
		});

		it("scaled up, the box on that bone grows with the other", () => {
			spine.scale(2);
			const at = frame(app);
			// the first is now 20..100 by 120..200, the second 140..220
			expect(at(90, 130)).toEqual(WHITE);
			expect(at(120, 130)).toEqual(BLACK);
			expect(at(150, 130)).toEqual(WHITE);
			expect(at(210, 130)).toEqual(WHITE);
			expect(at(230, 130)).toEqual(BLACK);
		});

		it("scaled down, it shrinks with the other", () => {
			spine.scale(0.5);
			const at = frame(app);
			// the first is now 20..40 by 180..200, the second 50..70
			expect(at(30, 190)).toEqual(WHITE);
			expect(at(45, 190)).toEqual(BLACK);
			expect(at(60, 190)).toEqual(WHITE);
			expect(at(60, 170)).toEqual(BLACK);
			expect(at(80, 190)).toEqual(BLACK);
		});

		it("its bounds are those of what is drawn", () => {
			spine.scale(2);
			frame(app);
			const bounds = spine.getBounds();
			expect(Math.abs(bounds.left - 20)).toBeLessThanOrEqual(1);
			expect(Math.abs(bounds.right - 220)).toBeLessThanOrEqual(1);
			expect(Math.abs(bounds.top - 120)).toBeLessThanOrEqual(1);
			expect(Math.abs(bounds.bottom - 200)).toBeLessThanOrEqual(1);
		});
	});
};
