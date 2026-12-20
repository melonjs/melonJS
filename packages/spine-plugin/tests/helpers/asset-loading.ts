/**
 * Loading Spine assets, on one renderer: the canvas and the WebGL asset
 * managers are two classes of the Spine runtime, so `canvas-assets.spec.ts`
 * and `webgl-assets.spec.ts` each run these.
 *
 * Bugs pinned here: an asset was looked up, and the page images of an atlas
 * were fetched, in the folder of whichever Spine asset was preloaded last,
 * so skeletons preloaded from two folders did not load, or were not found
 * (`Asset not found`). An asset given as a data URI was refused, for an
 * extension read off the URI itself. And a failed load rejected the preload
 * with the asset's path for a reason.
 *
 * The fixtures are one opaque 40x40 box each: `box` in `fixtures/` is white,
 * `crate` in `fixtures/elsewhere/` is red, and `twin` is in both, white in
 * the one and red in the other. Read on the pixels drawn.
 */

import { type Application, loader, plugin, video } from "melonjs";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
// a binary skeleton: the examples' Spineboy, the plugin's fixtures having none
import spineboyAtlas from "../../../examples/public/assets/spine/data/spineboy-pma.atlas?url";
import spineboyImage from "../../../examples/public/assets/spine/data/spineboy-pma.png?url";
import spineboySkeleton from "../../../examples/public/assets/spine/data/spineboy-pro.skel?url";
import Spine, { SpinePlugin } from "../../src/index.js";
import {
	BLACK,
	boot,
	FIXTURES,
	frame,
	isWebGL,
	RED,
	type RendererChoice,
	WHITE,
} from "./stage.js";

const HERE = FIXTURES;
const ELSEWHERE = `${FIXTURES}elsewhere/`;

/**
 * A file as a base64 data URI.
 * @param url - where the file is
 * @param type - its media type
 * @param edit - a change to make to its text first
 * @returns the data URI
 */
const dataURI = async (
	url: string,
	type: string,
	edit?: (text: string) => string,
): Promise<string> => {
	let bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
	if (edit) {
		bytes = new TextEncoder().encode(edit(new TextDecoder().decode(bytes)));
	}
	let binary = "";
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return `data:${type};base64,${btoa(binary)}`;
};

/**
 * A preload entry for a Spine asset.
 * @param name - its name
 * @param src - its address, or its data URI
 * @returns the entry
 */
const asset = (
	name: string,
	src: string,
): { name: string; type: string; src: string } => {
	return { name, type: "spine", src };
};

/**
 * The tests of Spine asset loading, on the given renderer.
 * @param label - the renderer's name, for the test titles
 * @param renderer - a `video` renderer constant
 */
export const assetLoadingTests = (
	label: string,
	renderer: RendererChoice,
): void => {
	describe(`Spine assets on ${label}`, () => {
		let app: Application;
		let spines: Spine[] = [];

		// a box at x, 120 covers x..x+40 by 80..120: its centre is x + 20, 100
		const add = (x: number, atlasFile: string, jsonFile: string): Spine => {
			const spine = new Spine(x, 120, { atlasFile, jsonFile });
			spines.push(spine);
			app.world.addChild(spine);
			return spine;
		};

		const assets = (): SpinePlugin["assetManager"] => {
			return (plugin.get(SpinePlugin) as SpinePlugin).assetManager;
		};

		beforeAll(async () => {
			app = await boot(renderer);
			if (renderer !== video.CANVAS && !isWebGL(app)) {
				return;
			}
			// two folders, in one preload
			await loader.preload(
				[
					asset("box.atlas", `${HERE}box.atlas`),
					asset("box.json", `${HERE}box.json`),
					asset("crate.atlas", `${ELSEWHERE}crate.atlas`),
					asset("crate.json", `${ELSEWHERE}crate.json`),
				],
				undefined,
				false,
			);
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

		it("skeletons preloaded together from two folders each load", () => {
			add(20, "box.atlas", "box.json");
			add(120, "crate.atlas", "crate.json");
			const at = frame(app);
			expect(at(40, 100)).toEqual(WHITE);
			expect(at(140, 100)).toEqual(RED);
		});

		it("an asset loaded by hand does not hide the preloaded ones", async () => {
			assets().setPrefix(HERE);
			assets().loadAsset("box.atlas", "clip-region.json");
			await assets().loadAll();
			add(20, "crate.atlas", "crate.json");
			add(60, "box.atlas", "clip-region.json");
			const at = frame(app);
			expect(at(40, 100)).toEqual(RED);
			// the left half of `box`, 50 to the right of the object
			expect(at(115, 100)).toEqual(WHITE);
			expect(assets().require("crate.json")).toBeTruthy();
			expect(assets().require("clip-region.json")).toBeTruthy();
			// and one never loaded is looked for under the prefix
			expect(() => {
				assets().require("nope.atlas");
			}).toThrow(`Asset not found: ${HERE}nope.atlas`);
		});

		it("of two assets with one file name, the path prefix chooses, or the last loaded", async () => {
			await loader.preload(
				[
					asset("twin.atlas", `${HERE}twin.atlas`),
					asset("twin.json", `${HERE}twin.json`),
					asset("twin.atlas", `${ELSEWHERE}twin.atlas`),
					asset("twin.json", `${ELSEWHERE}twin.json`),
				],
				undefined,
				false,
			);
			for (const [prefix, color] of [
				[HERE, WHITE],
				[ELSEWHERE, RED],
				// neither folder: the one loaded last
				["/nowhere/", RED],
			] as const) {
				assets().setPrefix(prefix);
				const spine = add(20, "twin.atlas", "twin.json");
				expect(frame(app)(40, 100), prefix).toEqual(color);
				app.world.removeChildNow(spine);
				spines = [];
			}
		});

		it("a binary skeleton loads from a file", async () => {
			await loader.preload(
				[
					asset("spineboy-pma.atlas", spineboyAtlas),
					asset("spineboy-pro.skel", spineboySkeleton),
				],
				undefined,
				false,
			);
			// found by its name, wherever the prefix points by now
			assets().setPrefix(HERE);
			const spine = add(160, "spineboy-pma.atlas", "spineboy-pro.skel");
			expect(spine.getAnimationNames()).toContain("walk");
			spine.scale(0.25);
			// somewhere in its body, which is not the background's black
			expect(frame(app)(160, 60)).not.toEqual(BLACK);
		});

		// not on Canvas: the 2D context multiplies the colors of an image by
		// its alpha itself, and draws such a page darker, as the Spine
		// runtime's own canvas renderer does
		it.runIf(renderer !== video.CANVAS)(
			"a premultiplied atlas page is drawn at its own strength",
			async () => {
				// `pma.png` is white at half strength, stored as the atlas
				// says: its colors already multiplied by its alpha
				await loader.preload(
					[asset("pma.atlas", `${HERE}pma.atlas`)],
					undefined,
					false,
				);
				add(20, "pma.atlas", "box.json");
				// over black, half of white
				const [grey] = frame(app)(40, 100);
				expect(grey).toBeGreaterThan(122);
				expect(grey).toBeLessThan(134);
			},
		);

		describe("as data URIs", () => {
			it("a skeleton loads, its atlas listed first", async () => {
				await loader.preload(
					[
						asset(
							"inline.atlas",
							// a page no file of the fixtures has
							await dataURI(`${HERE}box.atlas`, "text/plain", (text) => {
								return text.replace("box.png", "inline.png");
							}),
						),
						asset(
							"inline.json",
							// a bone named outside ASCII: the text is UTF-8
							await dataURI(`${HERE}box.json`, "application/json", (text) => {
								return text.replaceAll('"root"', '"ルート"');
							}),
						),
						asset(
							"inline.png",
							await dataURI(`${ELSEWHERE}crate.png`, "image/png"),
						),
					],
					undefined,
					false,
				);
				const spine = add(20, "inline.atlas", "inline.json");
				const at = frame(app);
				expect(at(40, 100)).toEqual(RED);
				expect(at(140, 100)).toEqual(BLACK);
				expect(spine.findBone("ルート")).toBeTruthy();
			});

			it("an atlas of two pages loads", async () => {
				// `box` on the first page, `crate` on the second
				const atlas = (text: string): string => {
					return `${text.replace("box.png", "one.png")}\n${text
						.replace("box.png", "two.png")
						.replace("\nbox\n", "\ncrate\n")}`;
				};
				// a second slot, 60 to the right, drawing `crate`
				const skeleton = (text: string): string => {
					const data = JSON.parse(text);
					data.bones.push({ name: "right", parent: "root", x: 60 });
					data.slots.push({
						name: "crate",
						bone: "right",
						attachment: "crate",
					});
					data.skins[0].attachments.crate = {
						crate: { x: 20, y: 20, width: 40, height: 40 },
					};
					return JSON.stringify(data);
				};
				await loader.preload(
					[
						asset(
							"pages.atlas",
							await dataURI(`${HERE}box.atlas`, "text/plain", atlas),
						),
						asset(
							"pages.json",
							await dataURI(`${HERE}box.json`, "application/json", skeleton),
						),
						asset("one.png", await dataURI(`${HERE}box.png`, "image/png")),
						asset(
							"two.png",
							await dataURI(`${ELSEWHERE}crate.png`, "image/png"),
						),
					],
					undefined,
					false,
				);
				add(20, "pages.atlas", "pages.json");
				const at = frame(app);
				expect(at(40, 100)).toEqual(WHITE);
				expect(at(100, 100)).toEqual(RED);
			});

			it("a binary skeleton loads", async () => {
				await loader.preload(
					[
						asset(
							"inline-boy.atlas",
							await dataURI(spineboyAtlas, "text/plain"),
						),
						asset(
							"inline-boy.skel",
							await dataURI(spineboySkeleton, "application/octet-stream"),
						),
						asset(
							"spineboy-pma.png",
							await dataURI(spineboyImage, "image/png"),
						),
					],
					undefined,
					false,
				);
				const spine = add(160, "inline-boy.atlas", "inline-boy.skel");
				expect(spine.getAnimationNames()).toContain("walk");
				spine.scale(0.25);
				expect(frame(app)(160, 60)).not.toEqual(BLACK);
			});

			it("a name with no Spine extension is refused, and says so", async () => {
				const loading = loader.preload(
					[asset("hero", await dataURI(`${HERE}box.json`, "application/json"))],
					undefined,
					false,
				);
				await expect(loading).rejects.toMatchObject({
					cause: expect.stringContaining('"hero"'),
				});
			});

			it("an atlas without its page image fails, and says which", async () => {
				const loading = loader.preload(
					[
						asset(
							"orphan.atlas",
							await dataURI(`${HERE}box.atlas`, "text/plain", (text) => {
								return text.replace("box.png", "orphan.png");
							}),
						),
					],
					undefined,
					false,
				);
				await expect(loading).rejects.toMatchObject({
					cause: expect.stringContaining("orphan.png"),
				});
			});
		});

		// last: it empties the asset manager
		it("disposed, the assets are gone, and load again", async () => {
			assets().setPrefix(HERE);
			assets().dispose();
			expect(() => {
				assets().require("box.atlas");
			}).toThrow("Asset not found");
			expect(() => {
				assets().require("crate.atlas");
			}).toThrow("Asset not found");
			await loader.preload(
				[
					asset("crate.atlas", `${ELSEWHERE}crate.atlas`),
					asset("crate.json", `${ELSEWHERE}crate.json`),
				],
				undefined,
				false,
			);
			add(20, "crate.atlas", "crate.json");
			expect(frame(app)(40, 100)).toEqual(RED);
		});
	});
};
