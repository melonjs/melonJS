/**
 * A clipping attachment, on one renderer: `canvas-clipping.spec.ts` and
 * `webgl-clipping.spec.ts` each run these, so that Canvas, which clips with a
 * path of its own, is held to what the Spine runtime's clipper draws on
 * WebGL.
 *
 * The fixture skeletons hold a clip polygon and two opaque white 40x40 boxes
 * on their own bones: `box`, 50 to the right of the root, is the clip's end
 * slot and the polygon keeps its left half; `after`, 100 to the right, comes
 * after the end slot and is drawn whole. `clip-region.json` draws them as
 * region attachments, `clip-mesh.json` as meshes (`after` from the left half
 * of the image).
 *
 * Bugs pinned here, all of the canvas skeleton renderer: it set the clip
 * polygon, which is in the skeleton's space, once the region's own bone and
 * atlas transform was on the renderer, so a clipped region on any bone away
 * from the root disappeared; a mesh was never clipped at all; and the
 * renderer's mask was cleared after every slot, which removed the mask of
 * the Spine object itself (`renderable.mask`) after its first slot. An
 * inverse clip kept the inside of its polygon, as a plain one does, and a
 * polygon marked convex was not held to its convex hull.
 *
 * Read on the pixels drawn, on a black background.
 */

import type { ClippingAttachment } from "@esotericsoftware/spine-core";
import { type Application, Container, Rect, video } from "melonjs";
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import Spine from "../../src/index.js";
import {
	BLACK,
	boot,
	frame,
	isWebGL,
	type RendererChoice,
	WHITE,
} from "./stage.js";

// the Spine object is at 100, 120 and spine's y axis points up: `box` covers
// 150..190 x 80..120 on screen and `after` 200..240 x 80..120
const KEPT = [160, 100]; // the left half of `box`, inside the clip polygon
const CUT = [180, 100]; // its right half, outside
const AFTER = [220, 100]; // `after`, past the clip's end slot

// with the notched polygon below: inside it, and in its notch
const BELOW = [170, 110];
const NOTCH = [170, 85];

// the fixture's clip polygon, the left half of `box`, in the space of the
// bone `box` is on: there it is the left half of `after`
const LEFT_HALF = [50, -10, 70, -10, 70, 50, 50, 50];

/**
 * The clipping attachment of a Spine object: its own, as each one reads the
 * skeleton data afresh, so a test may change it.
 * @param spine - a Spine object made from one of the clip fixtures
 * @returns its clipping attachment
 */
const clipOf = (spine: Spine): ClippingAttachment => {
	return spine.findSlot("clip").pose.attachment as ClippingAttachment;
};

/**
 * Give the clip a concave polygon: the whole of `box` but a notch cut down
 * from its top edge to its centre.
 * @param clip - the clipping attachment to change
 */
const notch = (clip: ClippingAttachment): void => {
	clip.vertices = [50, -10, 90, -10, 90, 50, 70, 20, 50, 50];
	clip.worldVerticesLength = 10;
};

/**
 * The tests of clipping attachments, on the given renderer.
 * @param label - the renderer's name, for the test titles
 * @param renderer - a `video` renderer constant
 */
export const clippingTests = (
	label: string,
	renderer: RendererChoice,
): void => {
	const onCanvas = renderer === video.CANVAS;

	describe(`Spine on ${label}: clipping attachments`, () => {
		let app: Application;
		let spines: Spine[] = [];
		let parent: Container | undefined;

		const add = (jsonFile: string, x = 100, y = 120): Spine => {
			const spine = new Spine(x, y, { atlasFile: "box.atlas", jsonFile });
			spines.push(spine);
			app.world.addChild(spine);
			return spine;
		};

		/**
		 * Count the 2D context's save() and restore() calls from here on.
		 * @returns a function giving how many saves were left without their restore (none on WebGL, which has no such stack)
		 */
		const unrestored = (): (() => number) => {
			if (!onCanvas) {
				return () => {
					return 0;
				};
			}
			const context = app.renderer
				.getCanvas()
				.getContext("2d") as CanvasRenderingContext2D;
			const save = vi.spyOn(context, "save");
			const restore = vi.spyOn(context, "restore");
			return () => {
				const left = save.mock.calls.length - restore.mock.calls.length;
				save.mockRestore();
				restore.mockRestore();
				return left;
			};
		};

		beforeAll(async () => {
			app = await boot(renderer, 320, 240, [
				"box.json",
				"clip-region.json",
				"clip-mesh.json",
			]);
		});

		beforeEach((context) => {
			if (!onCanvas && !isWebGL(app)) {
				context.skip();
			}
		});

		afterEach(() => {
			if (parent) {
				app.world.removeChildNow(parent);
				parent = undefined;
			} else {
				for (const spine of spines) {
					app.world.removeChildNow(spine);
				}
			}
			spines = [];
			app.world.backgroundColor.setColor(0, 0, 0);
		});

		for (const [kind, jsonFile] of [
			["region", "clip-region.json"],
			["mesh", "clip-mesh.json"],
		] as const) {
			describe(`a ${kind} attachment`, () => {
				it("is cut to the clip polygon", () => {
					add(jsonFile);
					const at = frame(app);
					expect(at(KEPT[0], KEPT[1])).toEqual(WHITE);
					expect(at(CUT[0], CUT[1])).toEqual(BLACK);
				});

				it("is drawn whole after the clip's end slot", () => {
					add(jsonFile);
					const at = frame(app);
					expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
					expect(at(AFTER[0] + 15, AFTER[1])).toEqual(WHITE);
				});

				it("is cut where the object is, once scaled and moved", () => {
					const spine = add(jsonFile, 20, 200);
					spine.scale(2);
					const at = frame(app);
					// `box` is now 120..200 x 120..200, its left half kept
					expect(at(140, 160)).toEqual(WHITE);
					expect(at(180, 160)).toEqual(BLACK);
				});

				it("keeps the slot's color under the clip", () => {
					const spine = add(jsonFile);
					spine.findSlot("box").pose.color.set(1, 0, 0, 1);
					const at = frame(app);
					expect(at(KEPT[0], KEPT[1])).toEqual([255, 0, 0]);
					expect(at(CUT[0], CUT[1])).toEqual(BLACK);
					expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
				});

				for (const [mode, name, blended] of [
					[1, "additive", [255, 0, 255]],
					[2, "multiply", [0, 0, 0]],
				] as const) {
					it(`draws a slot with its blend mode (${name})`, () => {
						// `after` in blue, on red
						app.world.backgroundColor.setColor(255, 0, 0);
						const spine = add(jsonFile);
						const after = spine.findSlot("after");
						after.pose.color.set(0, 0, 1, 1);
						let at = frame(app);
						expect(at(AFTER[0], AFTER[1])).toEqual([0, 0, 255]);
						after.data.blendMode = mode;
						at = frame(app);
						expect(at(AFTER[0], AFTER[1])).toEqual(blended);
						// and the mode is not left on for what follows
						expect(at(KEPT[0], KEPT[1])).toEqual(WHITE);
					});
				}

				it("a clip with no end slot stops at the end of the skeleton", () => {
					const spine = add(jsonFile);
					const clip = clipOf(spine);
					clip.endSlot = null;
					// a second object, drawn after the first
					add("box.json", 20, 220);
					// twice: a clip left open would not start again
					for (let i = 0; i < 2; i++) {
						const left = unrestored();
						const at = frame(app);
						expect(left()).toEqual(0);
						expect(at(KEPT[0], KEPT[1])).toEqual(WHITE);
						expect(at(CUT[0], CUT[1])).toEqual(BLACK);
						// `after` is now inside the clip range, and outside
						// the polygon
						expect(at(AFTER[0], AFTER[1])).toEqual(BLACK);
						// the next object is not clipped by this one
						expect(at(40, 200)).toEqual(WHITE);
					}
				});

				for (const [what, hide] of [
					[
						"holds nothing",
						(spine: Spine) => {
							spine.findSlot("box").pose.attachment = null;
						},
					],
					[
						"is faded to nothing",
						(spine: Spine) => {
							spine.findSlot("box").pose.color.a = 0;
						},
					],
					[
						"is on an inactive bone",
						(spine: Spine) => {
							spine.findSlot("box").bone.active = false;
						},
					],
				] as const) {
					it(`a clip ends at its end slot when that slot ${what}`, () => {
						const spine = add(jsonFile);
						frame(app);
						hide(spine);
						const left = unrestored();
						const at = frame(app);
						expect(left()).toEqual(0);
						expect(at(KEPT[0], KEPT[1])).toEqual(BLACK);
						expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
						expect(at(AFTER[0] + 15, AFTER[1])).toEqual(WHITE);
					});
				}

				it("an inverse clip keeps what is outside the polygon", () => {
					const spine = add(jsonFile);
					const clip = clipOf(spine);
					clip.inverse = true;
					const at = frame(app);
					expect(at(KEPT[0], KEPT[1])).toEqual(BLACK);
					expect(at(CUT[0], CUT[1])).toEqual(WHITE);
					expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
				});

				it("an inverse clip covers the canvas under a moved parent", () => {
					// the parent's offset is on the renderer when the clip is
					// set: `box` is at 190..230 on screen
					parent = new Container(-100, 0, 400, 400);
					const spine = new Spine(240, 120, {
						atlasFile: "box.atlas",
						jsonFile,
					});
					spines.push(spine);
					parent.addChild(spine);
					app.world.addChild(parent);
					const clip = clipOf(spine);
					clip.inverse = true;
					const at = frame(app);
					expect(at(200, 100)).toEqual(BLACK);
					expect(at(225, 100)).toEqual(WHITE);
				});

				it("a concave polygon clips to its own shape", () => {
					const spine = add(jsonFile);
					notch(clipOf(spine));
					const at = frame(app);
					expect(at(BELOW[0], BELOW[1])).toEqual(WHITE);
					expect(at(NOTCH[0], NOTCH[1])).toEqual(BLACK);
				});

				it("a polygon marked convex clips to its convex hull", () => {
					const spine = add(jsonFile);
					const clip = clipOf(spine);
					notch(clip);
					clip.convex = true;
					const at = frame(app);
					expect(at(BELOW[0], BELOW[1])).toEqual(WHITE);
					expect(at(NOTCH[0], NOTCH[1])).toEqual(WHITE);
				});

				it("an inverse clip cuts out the convex hull of its polygon", () => {
					const spine = add(jsonFile);
					const clip = clipOf(spine);
					notch(clip);
					clip.inverse = true;
					const at = frame(app);
					expect(at(BELOW[0], BELOW[1])).toEqual(BLACK);
					expect(at(NOTCH[0], NOTCH[1])).toEqual(BLACK);
					expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
				});

				it("a clip inside another is ignored, as the Spine runtimes do", () => {
					const spine = add(jsonFile);
					const clip = clipOf(spine);
					const box = spine.findSlot("box");
					// the first clip now runs over both slots, and the first
					// of them holds a second clip: the left half of `after`
					const inner = clip.copy() as ClippingAttachment;
					inner.vertices = LEFT_HALF;
					inner.endSlot = null;
					clip.endSlot = spine.findSlot("after").data;
					box.pose.attachment = inner;
					add("box.json", 20, 220);
					const left = unrestored();
					const at = frame(app);
					expect(left()).toEqual(0);
					// `after` is outside the first polygon, and stays cut:
					// the second clip would keep its left half
					expect(at(210, 100)).toEqual(BLACK);
					expect(at(230, 100)).toEqual(BLACK);
					// and the next object is not clipped
					expect(at(40, 200)).toEqual(WHITE);
				});

				it("a clip ends at the slot that holds the next one", () => {
					const spine = add(jsonFile);
					const clip = clipOf(spine);
					const box = spine.findSlot("box");
					// the first clip ends at `box`, which holds a second
					// clip, with no end slot: the left half of `after`
					const next = clip.copy() as ClippingAttachment;
					next.vertices = LEFT_HALF;
					next.endSlot = null;
					clip.endSlot = box.data;
					box.pose.attachment = next;
					add("box.json", 20, 220);
					const left = unrestored();
					const at = frame(app);
					expect(left()).toEqual(0);
					expect(at(210, 100)).toEqual(WHITE);
					expect(at(230, 100)).toEqual(BLACK);
					expect(at(40, 200)).toEqual(WHITE);
				});

				it("a clip polygon of two vertices keeps nothing", () => {
					const spine = add(jsonFile);
					const clip = clipOf(spine);
					clip.vertices = [50, -10, 70, 50];
					clip.worldVerticesLength = 4;
					const at = frame(app);
					expect(at(KEPT[0], KEPT[1])).toEqual(BLACK);
					expect(at(CUT[0], CUT[1])).toEqual(BLACK);
					expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
				});

				it("the object's own mask holds for every slot", () => {
					const spine = add(jsonFile);
					// the top half of both boxes, local to the object
					spine.mask = new Rect(0, -40, 200, 20);
					const at = frame(app);
					expect(at(KEPT[0], 90)).toEqual(WHITE);
					expect(at(KEPT[0], 110)).toEqual(BLACK);
					expect(at(CUT[0], 90)).toEqual(BLACK);
					expect(at(AFTER[0], 90)).toEqual(WHITE);
					expect(at(AFTER[0], 110)).toEqual(BLACK);
				});

				// the outlines are the canvas skeleton renderer's own: WebGL
				// draws Spine's
				it.runIf(onCanvas)(
					"draws the debug outlines, and is cut the same",
					() => {
						const spine = add(jsonFile);
						spine.debugRendering = true;
						add("box.json", 20, 220);
						const at = frame(app);
						expect(at(KEPT[0] + 3, KEPT[1] + 7)).toEqual(WHITE);
						expect(at(CUT[0] + 3, CUT[1] + 7)).toEqual(BLACK);
						expect(at(40, 200)).toEqual(WHITE);
						// the clip polygon in blue: its top edge is above the boxes
						const [clipR, , clipB] = at(160, 70);
						expect(clipB).toBeGreaterThan(60);
						expect(clipR).toBeLessThan(30);
						if (kind === "region") {
							// the outline of a region in green, along its left edge
							const [r, g, b] = at(201, 100);
							expect(g).toBeGreaterThan(r + 60);
							expect(g).toBeGreaterThan(b + 60);
						} else {
							// the triangles of a mesh in yellow: the edge its two
							// share runs through the centre
							const [r, g, b] = at(219, 100);
							expect(r).toBeGreaterThan(b + 40);
							expect(g).toBeGreaterThan(b + 40);
						}
					},
				);
			});
		}

		it("a mesh draws its triangles, and nothing of the image around them", () => {
			// `after` maps the left half of the image only
			add("clip-mesh.json");
			const at = frame(app);
			expect(at(AFTER[0] + 15, AFTER[1])).toEqual(WHITE);
			expect(at(260, 100)).toEqual(BLACK);
		});

		it.runIf(onCanvas)("a slot faded to nothing costs no draw call", () => {
			const spine = add("clip-region.json");
			const drawImage = vi.spyOn(app.renderer, "drawImage");
			try {
				frame(app);
				expect(drawImage).toHaveBeenCalledTimes(2);
				drawImage.mockClear();
				spine.findSlot("after").pose.color.a = 0;
				const at = frame(app);
				expect(drawImage).toHaveBeenCalledTimes(1);
				expect(at(KEPT[0], KEPT[1])).toEqual(WHITE);
				expect(at(AFTER[0], AFTER[1])).toEqual(BLACK);
			} finally {
				drawImage.mockRestore();
			}
		});
	});
};
