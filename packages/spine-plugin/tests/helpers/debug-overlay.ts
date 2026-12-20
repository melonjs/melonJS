/**
 * `debugRendering`, on one renderer: the outlines drawn over a skeleton with
 * the renderer's own lines (src/debug.js), the same on Canvas, WebGL and
 * WebGPU. The tests do not run on WebGPU: `canvas-debug.spec.ts` and
 * `webgl-debug.spec.ts` run these on the two renderers they have.
 *
 * Bug pinned here: on WebGL the outlines were Spine's debug renderer's,
 * drawn through a WebGL pipeline of its own. Once it had drawn a frame, no
 * Spine object was drawn again, with or without the outlines.
 *
 * The skeletons are those of the clipping tests: for an object at 100, 120,
 * `box` covers 150..190 by 80..120 on screen (its left half kept by the
 * clip) and `after` 200..240 by 80..120; the clip polygon runs from 70 to
 * 130 down the screen.
 */

import { type Application, video } from "melonjs";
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

type Pixel = number[];

const isRed = ([r, g, b]: Pixel): boolean => {
	return r > 120 && g < 70 && b < 70;
};
const isGreen = ([r, g, b]: Pixel): boolean => {
	return g > 50 && g > r + 40 && g > b + 40;
};
const isBlue = ([r, g, b]: Pixel): boolean => {
	return b > 120 && r < 70 && g < 70;
};
const isYellow = ([r, g, b]: Pixel): boolean => {
	return r > 120 && g > 120 && b < r - 60;
};

/**
 * Whether a pixel, or one next to it, is of a kind: a line one pixel wide
 * falls on one side or the other of the place it runs along.
 * @param at - the reader of a frame
 * @param x - the pixel's x
 * @param y - the pixel's y
 * @param is - what it should be
 * @returns true when one is
 */
const near = (
	at: (x: number, y: number) => Pixel,
	x: number,
	y: number,
	is: (pixel: Pixel) => boolean,
): boolean => {
	for (let dy = -1; dy <= 1; dy++) {
		for (let dx = -1; dx <= 1; dx++) {
			if (is(at(x + dx, y + dy))) {
				return true;
			}
		}
	}
	return false;
};

/**
 * The tests of the debug outlines, on the given renderer.
 * @param label - the renderer's name, for the test titles
 * @param renderer - a `video` renderer constant
 */
export const debugOverlayTests = (
	label: string,
	renderer: RendererChoice,
): void => {
	describe(`Spine on ${label}: debug outlines drawn with the renderer's lines`, () => {
		let app: Application;
		let spines: Spine[] = [];

		/**
		 * Add a Spine object with the outlines drawn over it.
		 * @param jsonFile - its skeleton
		 * @param outlined - whether to draw the outlines
		 * @returns the object
		 */
		const add = (jsonFile: string, outlined = true): Spine => {
			const spine = new Spine(100, 120, { atlasFile: "box.atlas", jsonFile });
			// a bone to see: from `box` to the right, past its right edge
			spine.findBone("clipped").data.length = 60;
			spine.debugRendering = outlined;
			spines.push(spine);
			app.world.addChild(spine);
			return spine;
		};

		beforeAll(async () => {
			app = await boot(renderer, 320, 240, [
				"box.json",
				"clip-region.json",
				"clip-mesh.json",
			]);
		});

		beforeEach((context) => {
			if (renderer !== video.CANVAS && !isWebGL(app)) {
				context.skip();
			}
		});

		afterEach(() => {
			for (const spine of spines) {
				app.world.removeChildNow(spine);
			}
			spines = [];
		});

		it("is off until it is turned on, and reads back", () => {
			const spine = add("clip-region.json", false);
			expect(spine.debugRendering).toBe(false);
			spine.debugRendering = true;
			expect(spine.debugRendering).toBe(true);
		});

		it("the skeleton is still drawn on the frames that follow, and so is the next object", () => {
			add("clip-region.json");
			const next = new Spine(20, 220, {
				atlasFile: "box.atlas",
				jsonFile: "box.json",
			});
			spines.push(next);
			app.world.addChild(next);
			for (let i = 0; i < 3; i++) {
				const at = frame(app);
				expect(at(160, 100), `frame ${i}`).toEqual(WHITE);
				expect(at(230, 110), `frame ${i}`).toEqual(WHITE);
				expect(at(40, 200), `frame ${i}`).toEqual(WHITE);
			}
		});

		it("the outlines follow the camera", () => {
			add("clip-region.json");
			app.viewport.setBounds(0, 0, 2000, 2000);
			app.viewport.moveTo(30, 20);
			try {
				const at = frame(app);
				expect(near(at, 130, 50, isBlue)).toBe(true);
				expect(near(at, 210, 80, isGreen)).toBe(true);
				expect(at(130, 80)).toEqual(WHITE);
			} finally {
				app.viewport.moveTo(0, 0);
			}
		});

		for (const [kind, jsonFile] of [
			["regions", "clip-region.json"],
			["meshes", "clip-mesh.json"],
		] as const) {
			it(`${kind}: a bone, each attachment and the clip polygon are outlined`, () => {
				add(jsonFile);
				const at = frame(app);
				// the bone, between the two boxes along their bottom
				expect(near(at, 195, 120, isRed)).toBe(true);
				// the clip polygon, each of its four edges above the boxes
				// or below them
				expect(near(at, 160, 70, isBlue)).toBe(true);
				expect(near(at, 160, 130, isBlue)).toBe(true);
				expect(near(at, 150, 75, isBlue)).toBe(true);
				expect(near(at, 170, 75, isBlue)).toBe(true);
				if (kind === "regions") {
					// the outline of `after`, along each of its four edges
					expect(near(at, 240, 100, isGreen)).toBe(true);
					expect(near(at, 220, 80, isGreen)).toBe(true);
					expect(near(at, 200, 100, isGreen)).toBe(true);
					expect(near(at, 225, 120, isGreen)).toBe(true);
					// and of `box`, over the half the clip cuts
					expect(near(at, 190, 100, isGreen)).toBe(true);
				} else {
					// the triangles of `after`: its right edge, and the edge
					// its two share
					expect(near(at, 240, 100, isYellow)).toBe(true);
					expect(near(at, 220, 100, isYellow)).toBe(true);
				}
				// and the skeleton is drawn under them as it was
				expect(at(160, 100)).toEqual(WHITE);
				expect(at(180, 100)).toEqual(BLACK);
				expect(at(230, 110)).toEqual(WHITE);
			});

			it(`${kind}: nothing is outlined without it`, () => {
				add(jsonFile, false);
				const at = frame(app);
				expect(near(at, 195, 120, isRed)).toBe(false);
				expect(near(at, 160, 70, isBlue)).toBe(false);
				expect(near(at, 240, 100, isGreen)).toBe(false);
				expect(near(at, 220, 100, isYellow)).toBe(false);
			});

			it(`${kind}: they are drawn in full, whatever the object's opacity and blend modes`, () => {
				const spine = add(jsonFile);
				// its last slot additive: a yellow line over white would
				// not show
				spine.findSlot("after").data.blendMode = 1;
				let at = frame(app);
				if (kind === "meshes") {
					expect(near(at, 220, 100, isYellow)).toBe(true);
				}
				// and faded
				spine.setOpacity(0.3);
				at = frame(app);
				expect(near(at, 160, 70, isBlue)).toBe(true);
				expect(near(at, 195, 120, isRed)).toBe(true);
			});

			it(`${kind}: what is drawn next is not changed by them`, () => {
				add(jsonFile);
				// a second object, drawn after the first and its outlines
				const next = new Spine(20, 220, {
					atlasFile: "box.atlas",
					jsonFile: "box.json",
				});
				spines.push(next);
				app.world.addChild(next);
				const at = frame(app);
				expect(near(at, 160, 70, isBlue)).toBe(true);
				expect(at(40, 200)).toEqual(WHITE);
			});
		}
	});
};
