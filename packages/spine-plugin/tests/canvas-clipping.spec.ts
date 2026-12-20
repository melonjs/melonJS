/**
 * A clipping attachment on the Canvas renderer.
 *
 * The fixture skeletons hold a clip polygon and two opaque white 40x40 boxes
 * on their own bones: `box`, 50 to the right of the root, is the clip's end
 * slot and the polygon keeps its left half; `after`, 100 to the right, comes
 * after the end slot and is drawn whole. `clip-region.json` draws them as
 * region attachments, `clip-mesh.json` as meshes (`after` from the left half
 * of the image).
 *
 * Bugs pinned here: the canvas skeleton renderer set the clip polygon, which
 * is in the skeleton's space, once the region's own bone and atlas transform
 * was on the renderer, so a clipped region on any bone away from the root
 * disappeared; a mesh was never clipped at all; and the renderer's mask was
 * cleared after every slot, which removed the mask of the Spine object
 * itself (`renderable.mask`) after its first slot. An inverse clip kept
 * the inside of its polygon, as a plain one does, and a polygon marked
 * convex was not held to its convex hull. An attachment whose sequence frame
 * is missing from the atlas threw.
 *
 * Read on the pixels drawn, on a black background.
 */

import type { ClippingAttachment } from "@esotericsoftware/spine-core";
import { Application, Container, plugin, Rect, video } from "melonjs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import Spine, { SpinePlugin } from "../src/index.js";

let app: Application;
let spines: Spine[] = [];
let parent: Container | undefined;

/**
 * Draw one frame.
 * @returns a reader of its pixels: [r, g, b] at x, y
 */
const frame = (): ((x: number, y: number) => number[]) => {
	app.world.update(16);
	app.isDirty = true;
	app.draw();
	const canvas = app.renderer.getCanvas();
	const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
	const { data, width } = ctx.getImageData(0, 0, canvas.width, canvas.height);
	return (x, y) => {
		const i = (y * width + x) * 4;
		return [data[i], data[i + 1], data[i + 2]];
	};
};

/**
 * Count the context's save() and restore() calls from here on.
 * @returns a function giving how many saves were left without their restore
 */
const unrestored = (): (() => number) => {
	const ctx = app.renderer
		.getCanvas()
		.getContext("2d") as CanvasRenderingContext2D;
	const save = vi.spyOn(ctx, "save");
	const restore = vi.spyOn(ctx, "restore");
	return () => {
		const left = save.mock.calls.length - restore.mock.calls.length;
		save.mockRestore();
		restore.mockRestore();
		return left;
	};
};

const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];

// the Spine object is at 100, 120 and spine's y axis points up: `box` covers
// 150..190 x 80..120 on screen and `after` 200..240 x 80..120
const KEPT = [160, 100]; // the left half of `box`, inside the clip polygon
const CUT = [180, 100]; // its right half, outside
const AFTER = [220, 100]; // `after`, past the clip's end slot

// with the notched polygon below: inside it, and in its notch
const BELOW = [170, 110];
const NOTCH = [170, 85];

/**
 * The clipping attachment, which every skeleton of a file shares.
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
 * @returns a function that puts the polygon back
 */
const notch = (clip: ClippingAttachment): (() => void) => {
	const { vertices, worldVerticesLength } = clip;
	clip.vertices = [50, -10, 90, -10, 90, 50, 70, 20, 50, 50];
	clip.worldVerticesLength = 10;
	return () => {
		clip.vertices = vertices;
		clip.worldVerticesLength = worldVerticesLength;
	};
};

const add = (jsonFile: string, x = 100, y = 120): Spine => {
	const spine = new Spine(x, y, { atlasFile: "box.atlas", jsonFile });
	spines.push(spine);
	app.world.addChild(spine);
	return spine;
};

describe("Spine on Canvas: clipping attachments", () => {
	beforeAll(async () => {
		app = new Application(320, 240, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
		app.world.backgroundColor.setColor(0, 0, 0);
		plugin.register(SpinePlugin, "SpinePlugin");
		const assets = (plugin.get(SpinePlugin) as SpinePlugin).assetManager;
		assets.setPrefix("/tests/fixtures/");
		assets.loadAsset("box.atlas", "box.json");
		assets.loadAsset("box.atlas", "clip-region.json");
		assets.loadAsset("box.atlas", "clip-mesh.json");
		await assets.loadAll();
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
	});

	for (const [kind, jsonFile] of [
		["region", "clip-region.json"],
		["mesh", "clip-mesh.json"],
	] as const) {
		describe(`a ${kind} attachment`, () => {
			it("is cut to the clip polygon", () => {
				add(jsonFile);
				const at = frame();
				expect(at(KEPT[0], KEPT[1])).toEqual(WHITE);
				expect(at(CUT[0], CUT[1])).toEqual(BLACK);
			});

			it("is drawn whole after the clip's end slot", () => {
				add(jsonFile);
				const at = frame();
				expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
				expect(at(AFTER[0] + 15, AFTER[1])).toEqual(WHITE);
			});

			it("is cut where the object is, once scaled and moved", () => {
				const spine = add(jsonFile, 20, 200);
				spine.scale(2);
				const at = frame();
				// `box` is now 120..200 x 120..200, its left half kept
				expect(at(140, 160)).toEqual(WHITE);
				expect(at(180, 160)).toEqual(BLACK);
			});

			it("keeps the slot's color under the clip", () => {
				const spine = add(jsonFile);
				spine.findSlot("box").pose.color.set(1, 0, 0, 1);
				const at = frame();
				expect(at(KEPT[0], KEPT[1])).toEqual([255, 0, 0]);
				expect(at(CUT[0], CUT[1])).toEqual(BLACK);
				expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
			});

			it("a clip with no end slot stops at the end of the skeleton", () => {
				const spine = add(jsonFile);
				const clip = clipOf(spine);
				const endSlot = clip.endSlot;
				// the attachment is shared by every skeleton of this file
				clip.endSlot = null;
				try {
					// a second object, drawn after the first
					add("box.json", 20, 220);
					// twice: a clip left open would not start again
					for (let i = 0; i < 2; i++) {
						const left = unrestored();
						const at = frame();
						expect(left()).toEqual(0);
						expect(at(KEPT[0], KEPT[1])).toEqual(WHITE);
						expect(at(CUT[0], CUT[1])).toEqual(BLACK);
						// `after` is now inside the clip range, and outside
						// the polygon
						expect(at(AFTER[0], AFTER[1])).toEqual(BLACK);
						// the next object is not clipped by this one
						expect(at(40, 200)).toEqual(WHITE);
					}
				} finally {
					clip.endSlot = endSlot;
				}
			});

			it("an inverse clip keeps what is outside the polygon", () => {
				const spine = add(jsonFile);
				const clip = clipOf(spine);
				clip.inverse = true;
				try {
					const at = frame();
					expect(at(KEPT[0], KEPT[1])).toEqual(BLACK);
					expect(at(CUT[0], CUT[1])).toEqual(WHITE);
					expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
				} finally {
					clip.inverse = false;
				}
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
				try {
					const at = frame();
					expect(at(200, 100)).toEqual(BLACK);
					expect(at(225, 100)).toEqual(WHITE);
				} finally {
					clip.inverse = false;
				}
			});

			it("a concave polygon clips to its own shape", () => {
				const spine = add(jsonFile);
				const restore = notch(clipOf(spine));
				try {
					const at = frame();
					expect(at(BELOW[0], BELOW[1])).toEqual(WHITE);
					expect(at(NOTCH[0], NOTCH[1])).toEqual(BLACK);
				} finally {
					restore();
				}
			});

			it("a polygon marked convex clips to its convex hull", () => {
				const spine = add(jsonFile);
				const clip = clipOf(spine);
				const restore = notch(clip);
				clip.convex = true;
				try {
					const at = frame();
					expect(at(BELOW[0], BELOW[1])).toEqual(WHITE);
					expect(at(NOTCH[0], NOTCH[1])).toEqual(WHITE);
				} finally {
					clip.convex = false;
					restore();
				}
			});

			it("an inverse clip cuts out the convex hull of its polygon", () => {
				const spine = add(jsonFile);
				const clip = clipOf(spine);
				const restore = notch(clip);
				clip.inverse = true;
				try {
					const at = frame();
					expect(at(BELOW[0], BELOW[1])).toEqual(BLACK);
					expect(at(NOTCH[0], NOTCH[1])).toEqual(BLACK);
					expect(at(AFTER[0], AFTER[1])).toEqual(WHITE);
				} finally {
					clip.inverse = false;
					restore();
				}
			});

			it("a clip inside another is ignored, as the Spine runtimes do", () => {
				const spine = add(jsonFile);
				const clip = clipOf(spine);
				const endSlot = clip.endSlot;
				const box = spine.findSlot("box");
				const attachment = box.pose.attachment;
				// the first clip now runs over both slots, and the first of
				// them holds a second clip: the left half of `after`
				const inner = clip.copy() as ClippingAttachment;
				inner.vertices = [100, -10, 120, -10, 120, 50, 100, 50];
				inner.endSlot = null;
				clip.endSlot = spine.findSlot("after").data;
				box.pose.attachment = inner;
				try {
					add("box.json", 20, 220);
					const left = unrestored();
					const at = frame();
					expect(left()).toEqual(0);
					// `after` is outside the first polygon, and stays cut
					expect(at(210, 100)).toEqual(BLACK);
					expect(at(AFTER[0] + 10, AFTER[1])).toEqual(BLACK);
					// and the next object is not clipped
					expect(at(40, 200)).toEqual(WHITE);
				} finally {
					clip.endSlot = endSlot;
					box.pose.attachment = attachment;
				}
			});

			it("is cut the same with the debug outlines on", () => {
				const spine = add(jsonFile);
				spine.debugRendering = true;
				add("box.json", 20, 220);
				const at = frame();
				expect(at(KEPT[0] + 3, KEPT[1] + 7)).toEqual(WHITE);
				expect(at(CUT[0] + 3, CUT[1] + 7)).toEqual(BLACK);
				expect(at(40, 200)).toEqual(WHITE);
			});

			it("the object's own mask holds for every slot", () => {
				const spine = add(jsonFile);
				// the top half of both boxes, local to the object
				spine.mask = new Rect(0, -40, 200, 20);
				const at = frame();
				expect(at(KEPT[0], 90)).toEqual(WHITE);
				expect(at(KEPT[0], 110)).toEqual(BLACK);
				expect(at(CUT[0], 90)).toEqual(BLACK);
				expect(at(AFTER[0], 90)).toEqual(WHITE);
				expect(at(AFTER[0], 110)).toEqual(BLACK);
			});
		});
	}

	it("a mesh draws its triangles, and nothing of the image around them", () => {
		// `after` maps the left half of the image only
		add("clip-mesh.json");
		const at = frame();
		expect(at(AFTER[0] + 15, AFTER[1])).toEqual(WHITE);
		expect(at(260, 100)).toEqual(BLACK);
	});

	it("a slot faded to nothing costs no draw call", () => {
		const spine = add("clip-region.json");
		const drawImage = vi.spyOn(app.renderer, "drawImage");
		try {
			frame();
			expect(drawImage).toHaveBeenCalledTimes(2);
			drawImage.mockClear();
			spine.findSlot("after").pose.color.a = 0;
			const at = frame();
			expect(drawImage).toHaveBeenCalledTimes(1);
			expect(at(KEPT[0], KEPT[1])).toEqual(WHITE);
			expect(at(AFTER[0], AFTER[1])).toEqual(BLACK);
		} finally {
			drawImage.mockRestore();
		}
	});

	it("an attachment whose region the atlas does not hold is skipped", () => {
		const spine = add("clip-region.json");
		const regions = (
			spine.findSlot("after").pose.attachment as {
				sequence: { regions: unknown[] };
			}
		).sequence.regions;
		const region = regions[0];
		// the attachment is shared by every skeleton of this file
		regions[0] = undefined;
		try {
			const at = frame();
			expect(at(KEPT[0], KEPT[1])).toEqual(WHITE);
			expect(at(AFTER[0], AFTER[1])).toEqual(BLACK);
		} finally {
			regions[0] = region;
		}
	});
});
