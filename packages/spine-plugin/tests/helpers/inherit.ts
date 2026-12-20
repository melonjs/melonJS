/**
 * Scaling, turning and flipping a Spine object whose skeleton has a bone
 * that does not inherit that from its parents, on one renderer:
 * `canvas-inherit.spec.ts` and `webgl-inherit.spec.ts` each run these.
 *
 * Bugs pinned here: `scale()` on WebGL and WebGPU, and `rotate()` and the
 * flips on every renderer, went through the root bone. A bone set not to
 * inherit scale, rotation or reflection ignores its parents', so what hung
 * from one was left as it was while the rest of the skeleton changed:
 * scaled down, the rider of the example's raptor had a head too big for him.
 *
 * `noscale.json` is two opaque white 40x40 boxes: one on the root, and one
 * 60 to its right, on a bone that does not inherit scale. `noturn.json` is
 * two 40x20 ones, the second on a bone that inherits neither rotation nor
 * reflection.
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
 * The tests of `scale()`, `rotate()` and the flips, on the given renderer.
 * @param label - the renderer's name, for the test titles
 * @param renderer - a `video` renderer constant
 */
export const inheritTests = (label: string, renderer: RendererChoice): void => {
	let app: Application;

	beforeAll(async () => {
		app = await boot(renderer, 320, 240, ["noscale.json", "noturn.json"]);
	});

	describe(`Spine on ${label}: scale() and a bone that does not inherit scale`, () => {
		let spine: Spine;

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

	describe(`Spine on ${label}: rotate(), flips and a bone that inherits neither`, () => {
		let spine: Spine;

		beforeEach((context) => {
			if (renderer !== video.CANVAS && !isWebGL(app)) {
				context.skip();
			}
			// the first box covers 120..160 by 100..120 on screen, the
			// second 180..220
			spine = new Spine(120, 120, {
				atlasFile: "box.atlas",
				jsonFile: "noturn.json",
			});
			app.world.addChild(spine);
		});

		afterEach(() => {
			app.world.removeChildNow(spine);
		});

		it("as it is, both boxes lie flat", () => {
			const at = frame(app);
			expect(at(150, 115)).toEqual(WHITE);
			expect(at(170, 115)).toEqual(BLACK);
			expect(at(210, 115)).toEqual(WHITE);
			expect(at(150, 130)).toEqual(BLACK);
		});

		it("turned a quarter, the box on that bone turns with the other", () => {
			spine.rotate(Math.PI / 2);
			const at = frame(app);
			// the first now stands at 120..140 by 120..160, the second
			// under it, at 180..220
			expect(at(125, 150)).toEqual(WHITE);
			expect(at(125, 170)).toEqual(BLACK);
			expect(at(125, 210)).toEqual(WHITE);
			expect(at(150, 170)).toEqual(BLACK);
			expect(at(150, 200)).toEqual(BLACK);
		});

		it("turned twice, it has turned twice", () => {
			spine.rotate(Math.PI / 2);
			spine.rotate(Math.PI / 2);
			const at = frame(app);
			// upside down, to the left: 80..120 by 120..140, and 20..60
			expect(at(90, 125)).toEqual(WHITE);
			expect(at(30, 125)).toEqual(WHITE);
			expect(at(70, 125)).toEqual(BLACK);
			expect(at(150, 115)).toEqual(BLACK);
		});

		it("flipped across, the box on that bone is mirrored with the other", () => {
			spine.flipX(true);
			const at = frame(app);
			// to the left of the object: 80..120 by 100..120, and 20..60
			expect(at(90, 115)).toEqual(WHITE);
			expect(at(70, 115)).toEqual(BLACK);
			expect(at(30, 115)).toEqual(WHITE);
			expect(at(150, 115)).toEqual(BLACK);
			spine.flipX(false);
			expect(frame(app)(210, 115)).toEqual(WHITE);
		});

		it("flipped over, it is mirrored with the other", () => {
			spine.flipY(true);
			const at = frame(app);
			// under the object: 120..160 by 120..140, and 180..220
			expect(at(150, 125)).toEqual(WHITE);
			expect(at(210, 125)).toEqual(WHITE);
			expect(at(210, 115)).toEqual(BLACK);
			expect(at(150, 115)).toEqual(BLACK);
			spine.flipY(false);
			expect(frame(app)(210, 115)).toEqual(WHITE);
		});

		it("back in its setup pose, it is not flipped any more", () => {
			spine.flipX(true);
			spine.flipY(true);
			spine.setToSetupPose();
			const at = frame(app);
			expect(at(150, 115)).toEqual(WHITE);
			expect(at(210, 115)).toEqual(WHITE);
			expect(at(90, 125)).toEqual(BLACK);
			// and can be flipped again
			spine.flipX(true);
			expect(frame(app)(90, 115)).toEqual(WHITE);
		});

		it("its bounds are those of what is drawn, turned", () => {
			spine.rotate(Math.PI / 2);
			frame(app);
			const bounds = spine.getBounds();
			expect(Math.abs(bounds.left - 120)).toBeLessThanOrEqual(1);
			expect(Math.abs(bounds.right - 140)).toBeLessThanOrEqual(1);
			expect(Math.abs(bounds.top - 120)).toBeLessThanOrEqual(1);
			expect(Math.abs(bounds.bottom - 220)).toBeLessThanOrEqual(1);
		});
	});
};
