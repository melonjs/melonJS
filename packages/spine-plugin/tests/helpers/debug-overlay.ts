/**
 * `debugRendering`, on one renderer. WebGL shows the debug renderer of the
 * Spine runtime; Canvas and WebGPU show the same outlines drawn with the
 * renderer's own lines (src/debug.js). The tests do not run on WebGPU:
 * `canvas-debug.spec.ts` and `webgl-debug.spec.ts` run these on the two
 * renderers they have, and on WebGL the plugin's outlines are also drawn
 * next to Spine's and compared with them.
 *
 * Bug pinned here: Spine's debug renderer draws through a WebGL pipeline of
 * its own, which was run on the engine's state and left it changed. Once it
 * had drawn a frame, no Spine object was drawn again, with or without the
 * outlines.
 *
 * The skeletons are those of the clipping tests: for an object at 100, 120,
 * `box` covers 150..190 by 80..120 on screen (its left half kept by the
 * clip) and `after` 200..240 by 80..120; the clip polygon runs from 70 to
 * 130 down the screen. `debug.json` adds a bounding box and a path to them,
 * and a bone that is not along an axis.
 */

import { BlendMode } from "@esotericsoftware/spine-core";
import { type Application, Renderable, video } from "melonjs";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drawDebug } from "../../src/debug.js";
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
type Reader = (x: number, y: number) => Pixel;

// Spine's debug renderer blends some of its lines in at half strength:
// over white, its blue is a light blue and its orange a light yellow
const isRed = ([r, g, b]: Pixel): boolean => {
	return r > 120 && g < 70 && b < 70;
};
const isGreen = ([r, g, b]: Pixel): boolean => {
	return g > 120 && g > r + 60 && g > b + 60;
};
const isBlue = ([r, g, b]: Pixel): boolean => {
	return b > 120 && b > r + 60 && b > g + 60;
};
const isWarm = ([r, g, b]: Pixel): boolean => {
	return r > 200 && g > 100 && b < r - 60;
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
	at: Reader,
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
 * The tests of debug rendering, on the given renderer.
 * @param label - the renderer's name, for the test titles
 * @param renderer - a `video` renderer constant
 */
export const debugOverlayTests = (
	label: string,
	renderer: RendererChoice,
): void => {
	describe(`Spine on ${label}: debug rendering`, () => {
		let app: Application;
		let spines: Spine[] = [];

		/**
		 * Add a Spine object.
		 * @param jsonFile - its skeleton
		 * @param outlined - whether it has `debugRendering` on
		 * @param y - where it is, down the screen
		 * @returns the object
		 */
		const add = (jsonFile: string, outlined = true, y = 120): Spine => {
			const spine = new Spine(100, y, { atlasFile: "box.atlas", jsonFile });
			// a bone to see: from `box` to the right, past its right edge
			spine.findBone("clipped").data.length = 60;
			spine.debugRendering = outlined;
			spines.push(spine);
			app.world.addChild(spine);
			return spine;
		};

		beforeAll(async () => {
			app = await boot(renderer, 320, 440, [
				"box.json",
				"clip-region.json",
				"clip-mesh.json",
				"debug.json",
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

		it("the skeleton is still drawn on the frames that follow, and so is what comes next", () => {
			add("clip-region.json");
			// after it: a Spine object and a plain rectangle, each at half
			// strength
			const next = new Spine(20, 220, {
				atlasFile: "box.atlas",
				jsonFile: "box.json",
			});
			next.setOpacity(0.5);
			spines.push(next);
			app.world.addChild(next);
			const rectangle = new (class extends Renderable {
				override draw(target: Parameters<Renderable["draw"]>[0]): void {
					target.setColor("rgba(255, 255, 255, 0.5)");
					target.fillRect(this.pos.x, this.pos.y, 20, 20);
				}
			})(20, 20, 20, 20);
			rectangle.anchorPoint.set(0, 0);
			app.world.addChild(rectangle);
			try {
				// an object is drawn from the update after the one that
				// finds it in view
				frame(app);
				for (let i = 0; i < 3; i++) {
					const at = frame(app);
					expect(at(160, 100), `frame ${i}`).toEqual(WHITE);
					expect(at(230, 110), `frame ${i}`).toEqual(WHITE);
					// half of white over black, as it is without the outlines
					const [grey] = at(40, 200);
					expect(grey, `frame ${i}`).toBeGreaterThan(120);
					expect(grey, `frame ${i}`).toBeLessThan(136);
					const [rect] = at(30, 30);
					expect(rect, `frame ${i}`).toBeGreaterThan(120);
					expect(rect, `frame ${i}`).toBeLessThan(136);
				}
			} finally {
				app.world.removeChildNow(rectangle);
			}
		});

		it("the outlines follow the camera", () => {
			add("clip-region.json");
			app.viewport.setBounds(0, 0, 2000, 2000);
			app.viewport.moveTo(30, 20);
			try {
				const at = frame(app);
				expect(near(at, 130, 50, isRed)).toBe(true);
				expect(near(at, 190, 60, isBlue)).toBe(true);
				expect(at(130, 80)).toEqual(WHITE);
			} finally {
				app.viewport.moveTo(0, 0);
			}
		});

		for (const [kind, jsonFile] of [
			["regions", "clip-region.json"],
			["meshes", "clip-mesh.json"],
		] as const) {
			it(`${kind}: the bones, each attachment and the clip polygon are outlined`, () => {
				add(jsonFile);
				const at = frame(app);
				// a bone, between the two boxes along their bottom, and the
				// dot at the origin of another
				expect(near(at, 195, 120, isRed)).toBe(true);
				expect(near(at, 200, 120, isGreen)).toBe(true);
				// the clip polygon, each of its four edges above the boxes
				// or below them
				expect(near(at, 160, 70, isRed)).toBe(true);
				expect(near(at, 160, 130, isRed)).toBe(true);
				expect(near(at, 150, 75, isRed)).toBe(true);
				expect(near(at, 170, 75, isRed)).toBe(true);
				// the outline of `after`, or its hull, along each of its
				// edges that nothing else runs along
				expect(near(at, 240, 100, isBlue)).toBe(true);
				expect(near(at, 220, 80, isBlue)).toBe(true);
				expect(near(at, 200, 100, isBlue)).toBe(true);
				expect(near(at, 225, 120, isBlue)).toBe(true);
				// and of `box`, over the half the clip cuts
				expect(near(at, 190, 100, isBlue)).toBe(true);
				if (kind === "meshes") {
					// the edge the two triangles of `after` share
					expect(near(at, 220, 100, isWarm)).toBe(true);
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
				expect(near(at, 200, 120, isGreen)).toBe(false);
				expect(near(at, 160, 70, isRed)).toBe(false);
				expect(near(at, 240, 100, isBlue)).toBe(false);
				expect(near(at, 220, 100, isWarm)).toBe(false);
			});

			it(`${kind}: they are drawn in full, whatever the object's opacity and blend modes`, () => {
				const spine = add(jsonFile);
				// its last slot additive: a line over white would not show
				spine.findSlot("after").data.blendMode = BlendMode.Additive;
				let at = frame(app);
				if (kind === "meshes") {
					expect(near(at, 220, 100, isWarm)).toBe(true);
				}
				// and faded
				spine.setOpacity(0.3);
				at = frame(app);
				expect(near(at, 160, 70, isRed)).toBe(true);
				expect(near(at, 195, 120, isRed)).toBe(true);
			});
		}

		// The plugin's outlines against Spine's debug renderer, which WebGL
		// shows: the same skeleton twice, `debugRendering` on for the one,
		// and for the other the plugin's outlines drawn by hand.
		it.runIf(renderer !== video.CANVAS)(
			"the plugin's outlines are where Spine's debug renderer draws its own, in its colors",
			() => {
				const BELOW = 200;
				const theirs = add("debug.json", false);
				const ours = add("debug.json", false, 120 + BELOW);
				// before any outline: what a pixel is without one
				const plain = frame(app);
				theirs.debugRendering = true;
				const draw = ours.draw.bind(ours);
				ours.draw = (target) => {
					draw(target);
					drawDebug(target, ours.skeleton);
				};
				const at = frame(app);

				// every pixel an outline changes, in the part of the screen the
				// skeleton reaches
				const LEFT = 90;
				const TOP = 20;
				const WIDTH = 220;
				const HEIGHT = 120;
				const outlined = (dy: number): (Pixel | null)[] => {
					const out: (Pixel | null)[] = [];
					for (let y = 0; y < HEIGHT; y++) {
						for (let x = 0; x < WIDTH; x++) {
							const now = at(LEFT + x, TOP + y + dy);
							const was = plain(LEFT + x, TOP + y + dy);
							const changed =
								Math.abs(now[0] - was[0]) +
									Math.abs(now[1] - was[1]) +
									Math.abs(now[2] - was[2]) >
								90;
							out.push(changed ? now : null);
						}
					}
					return out;
				};
				const a = outlined(0);
				const b = outlined(BELOW);
				const count = (pixels: (Pixel | null)[]): number => {
					return pixels.filter((pixel) => {
						return pixel !== null;
					}).length;
				};
				// there is something to compare
				expect(count(a)).toBeGreaterThan(600);

				/**
				 * The outlined pixels of one picture with none within two pixels
				 * in the other, or none of its color where both are on black.
				 * @param from - the picture to go through
				 * @param to - the one to look in
				 * @param dy - how far below "theirs" `from` is
				 * @returns how many
				 */
				const unmatched = (
					from: (Pixel | null)[],
					to: (Pixel | null)[],
					dy: number,
				): number => {
					let missing = 0;
					for (let y = 2; y < HEIGHT - 2; y++) {
						for (let x = 2; x < WIDTH - 2; x++) {
							const pixel = from[y * WIDTH + x];
							if (pixel === null) {
								continue;
							}
							const was = plain(LEFT + x, TOP + y + dy);
							const onBlack = was[0] + was[1] + was[2] === 0;
							let found = false;
							for (let ny = -2; ny <= 2 && !found; ny++) {
								for (let nx = -2; nx <= 2 && !found; nx++) {
									const other = to[(y + ny) * WIDTH + x + nx];
									if (other === null) {
										continue;
									}
									// over the skeleton Spine's lines are blended
									// in at half strength: their place alone
									found =
										!onBlack ||
										Math.abs(other[0] - pixel[0]) +
											Math.abs(other[1] - pixel[1]) +
											Math.abs(other[2] - pixel[2]) <
											120;
								}
							}
							if (!found) {
								missing++;
							}
						}
					}
					return missing;
				};
				// The two are drawn by different pipelines: where two outlines
				// touch, which of them a pixel goes to may differ. A few
				// pixels, of the fifteen hundred or so.
				expect(
					unmatched(a, b, 0),
					"of Spine's, not in the plugin's",
				).toBeLessThanOrEqual(4);
				expect(
					unmatched(b, a, BELOW),
					"of the plugin's, not in Spine's",
				).toBeLessThanOrEqual(4);

				// and over the skeleton, a line Spine blends in at half
				// strength is the same light tint in both: the top edge of
				// `after`
				const tint = (y: number): Pixel | undefined => {
					for (let dy = -1; dy <= 1; dy++) {
						const pixel = at(220, y + dy);
						if (isBlue(pixel)) {
							return pixel;
						}
					}
					return undefined;
				};
				const spineTint = tint(80);
				const pluginTint = tint(80 + BELOW);
				if (spineTint === undefined || pluginTint === undefined) {
					throw new Error("no blue line over the skeleton");
				}
				// half strength is between two whole numbers: one step apart is
				// the same tint
				for (let channel = 0; channel < 3; channel++) {
					expect(
						Math.abs(pluginTint[channel] - spineTint[channel]),
					).toBeLessThanOrEqual(1);
				}
			},
		);
	});
};
