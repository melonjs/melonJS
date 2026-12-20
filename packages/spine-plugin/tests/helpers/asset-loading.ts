/**
 * Loading Spine assets, on one renderer: the canvas and the WebGL asset
 * managers are two classes of the Spine runtime, so `canvas-assets.spec.ts`
 * and `webgl-assets.spec.ts` each run these.
 *
 * Bugs pinned here: an asset was looked up, and the page images of an atlas
 * were fetched, in the folder of whichever Spine asset was preloaded last,
 * so skeletons preloaded from two folders did not load, or were not found
 * (`Asset not found`). And an asset given as a data URI was refused, for an
 * extension read off the URI itself.
 *
 * The fixtures are one opaque 40x40 box each: `box` in `fixtures/` is white,
 * `crate` in `fixtures/elsewhere/` is red. Read on the pixels drawn.
 */

import { Application, loader, plugin } from "melonjs";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import Spine, { SpinePlugin } from "../../src/index.js";

const WHITE = [255, 255, 255];
const RED = [255, 0, 0];
const BLACK = [0, 0, 0];

const HERE = "/tests/fixtures/";
const ELSEWHERE = "/tests/fixtures/elsewhere/";

/**
 * A file of the fixtures as a base64 data URI.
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
 * The tests of Spine asset loading, on the given renderer.
 * @param label - the renderer's name, for the test titles
 * @param renderer - a `video` renderer constant
 */
export const assetLoadingTests = (label: string, renderer: number): void => {
	describe(`Spine assets on ${label}`, () => {
		let app: Application;
		let spines: Spine[] = [];

		/**
		 * Draw one frame.
		 * @returns a reader of its pixels: [r, g, b] at x, y
		 */
		const frame = (): ((x: number, y: number) => number[]) => {
			app.world.update(16);
			app.isDirty = true;
			app.draw();
			const canvas = app.renderer.getCanvas();
			const gl = (app.renderer as { gl?: WebGL2RenderingContext }).gl;
			if (gl) {
				// read now: the drawing buffer is not kept past this task
				const pixels = new Uint8Array(canvas.width * canvas.height * 4);
				gl.readPixels(
					0,
					0,
					canvas.width,
					canvas.height,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					pixels,
				);
				return (x, y) => {
					// rows run from the bottom up
					const i = ((canvas.height - 1 - y) * canvas.width + x) * 4;
					return [pixels[i], pixels[i + 1], pixels[i + 2]];
				};
			}
			const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
			const { data, width } = ctx.getImageData(
				0,
				0,
				canvas.width,
				canvas.height,
			);
			return (x, y) => {
				const i = (y * width + x) * 4;
				return [data[i], data[i + 1], data[i + 2]];
			};
		};

		// a box at x, 120 covers x..x+40 by 80..120: its centre is x + 20, 100
		const add = (x: number, atlasFile: string, jsonFile: string): Spine => {
			const spine = new Spine(x, 120, { atlasFile, jsonFile });
			spines.push(spine);
			app.world.addChild(spine);
			return spine;
		};

		beforeAll(async () => {
			app = new Application(320, 240, { parent: "screen", renderer });
			await app.init();
			app.world.backgroundColor.setColor(0, 0, 0);
			plugin.register(SpinePlugin, "SpinePlugin");
		});

		afterEach(() => {
			for (const spine of spines) {
				app.world.removeChildNow(spine);
			}
			spines = [];
		});

		it("skeletons preloaded together from two folders each load", async () => {
			await loader.preload(
				[
					{ name: "box.atlas", type: "spine", src: `${HERE}box.atlas` },
					{ name: "box.json", type: "spine", src: `${HERE}box.json` },
					{
						name: "crate.atlas",
						type: "spine",
						src: `${ELSEWHERE}crate.atlas`,
					},
					{
						name: "crate.json",
						type: "spine",
						src: `${ELSEWHERE}crate.json`,
					},
				],
				undefined,
				false,
			);
			add(20, "box.atlas", "box.json");
			add(120, "crate.atlas", "crate.json");
			const at = frame();
			expect(at(40, 100)).toEqual(WHITE);
			expect(at(140, 100)).toEqual(RED);
		});

		it("an asset loaded by hand does not hide the preloaded ones", async () => {
			const assets = (plugin.get(SpinePlugin) as SpinePlugin).assetManager;
			assets.setPrefix(HERE);
			assets.loadAsset("box.atlas", "clip-region.json");
			await assets.loadAll();
			add(20, "crate.atlas", "crate.json");
			add(60, "box.atlas", "clip-region.json");
			const at = frame();
			expect(at(40, 100)).toEqual(RED);
			// the left half of `box`, 50 to the right of the object
			expect(at(115, 100)).toEqual(WHITE);
			expect(assets.require("crate.json")).toBeTruthy();
			expect(assets.require("clip-region.json")).toBeTruthy();
		});

		it("a skeleton given as data URIs loads, its atlas listed first", async () => {
			await loader.preload(
				[
					{
						name: "inline.atlas",
						type: "spine",
						// a page no file of the fixtures has
						src: await dataURI(`${HERE}box.atlas`, "text/plain", (text) => {
							return text.replace("box.png", "inline.png");
						}),
					},
					{
						name: "inline.json",
						type: "spine",
						// a bone named outside ASCII: the text is UTF-8
						src: await dataURI(
							`${HERE}box.json`,
							"application/json",
							(text) => {
								return text.replaceAll('"root"', '"ルート"');
							},
						),
					},
					{
						name: "inline.png",
						type: "spine",
						src: await dataURI(`${ELSEWHERE}crate.png`, "image/png"),
					},
				],
				undefined,
				false,
			);
			const spine = add(20, "inline.atlas", "inline.json");
			const at = frame();
			expect(at(40, 100)).toEqual(RED);
			expect(at(140, 100)).toEqual(BLACK);
			expect(spine.findBone("ルート")).toBeTruthy();
		});

		it("a data URI under a name with no Spine extension is refused", async () => {
			const loading = loader.preload(
				[
					{
						name: "hero",
						type: "spine",
						src: await dataURI(`${HERE}box.json`, "application/json"),
					},
				],
				undefined,
				false,
			);
			await expect(loading).rejects.toMatchObject({
				cause: expect.stringContaining('"hero"'),
			});
		});
	});
};
