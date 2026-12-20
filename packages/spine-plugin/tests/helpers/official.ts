/**
 * The plugin against the Spine runtime's own WebGL renderer, on one
 * renderer: `canvas-official.spec.ts` and `webgl-official.spec.ts` each run
 * these. Characters of the examples are set up as the Spine example sets
 * them up, and drawn at the same poses by the plugin and by spine-webgl's
 * `SkeletonRenderer`, `PolygonBatcher` and two-color shader, on a canvas of
 * their own; the two pictures are then compared.
 *
 * Bug pinned here: `scale()` on WebGL and WebGPU left the parts on a bone
 * that does not inherit scale at their size (see inherit.ts): the raptor
 * and the cloud pot are scaled, and have such bones.
 *
 * WebGL draws through the same Spine renderer and is held to the same
 * picture. Canvas is not, for an atlas exported with premultiplied alpha:
 * the 2D context multiplies the colors of an image by its alpha itself, so
 * what is translucent in such a page comes out darker, as it does with the
 * Spine runtime's own canvas renderer. Canvas is compared on the one
 * character of the examples whose atlas is not premultiplied, the alien,
 * which is made of region attachments alone: it is allowed the small area
 * by which the smoothed edges of its images differ.
 */

import * as official from "@esotericsoftware/spine-webgl";
import { type Application, plugin, video } from "melonjs";
import { beforeAll, describe, expect, it } from "vitest";
import alienAtlas from "../../../examples/public/assets/spine/data/alien.atlas?url";
import alienSkeleton from "../../../examples/public/assets/spine/data/alien-ess.json?url";
import cloudPotSkeleton from "../../../examples/public/assets/spine/data/cloud-pot.json?url";
import cloudPotAtlas from "../../../examples/public/assets/spine/data/cloud-pot-pma.atlas?url";
import raptorAtlas from "../../../examples/public/assets/spine/data/raptor-pma.atlas?url";
import raptorSkeleton from "../../../examples/public/assets/spine/data/raptor-pro.json?url";
import spineboyAtlas from "../../../examples/public/assets/spine/data/spineboy-pma.atlas?url";
import spineboySkeleton from "../../../examples/public/assets/spine/data/spineboy-pro.skel?url";
import Spine, { SpinePlugin } from "../../src/index.js";
import { boot, isWebGL, type RendererChoice } from "./stage.js";

// the canvas of the Spine example, and where it puts each character
const WIDTH = 1462;
const HEIGHT = 1119;

// how far each pose is from the one before, in milliseconds, and how many
const STEP = 170;
const POSES = 3;

interface Character {
	name: string;
	atlas: string;
	skeleton: string;
	animation: string;
	x: number;
	y: number;
	scale: number;
	// whether its atlas is exported with premultiplied alpha, which Canvas
	// draws darker: it is then compared on WebGL only
	premultiplied: boolean;
	// the area Canvas may differ by, in pixels: the smoothed edges of its
	// images
	seams: number;
}

const CHARACTERS: Character[] = [
	{
		name: "the alien (regions only, not premultiplied)",
		atlas: alienAtlas,
		skeleton: alienSkeleton,
		animation: "run",
		x: 600,
		y: 1000,
		scale: 1,
		premultiplied: false,
		seams: 200,
	},
	{
		name: "the cloud pot (translucent, scaled)",
		atlas: cloudPotAtlas,
		skeleton: cloudPotSkeleton,
		animation: "playing-in-the-rain",
		x: 600,
		y: 950,
		scale: 0.6,
		premultiplied: true,
		seams: 0,
	},
	{
		name: "the raptor (meshes, scaled)",
		atlas: raptorAtlas,
		skeleton: raptorSkeleton,
		animation: "walk",
		x: 550,
		y: 1050,
		scale: 0.7,
		premultiplied: true,
		seams: 0,
	},
	{
		name: "Spineboy (a binary skeleton)",
		atlas: spineboyAtlas,
		skeleton: spineboySkeleton,
		animation: "walk",
		x: 600,
		y: 950,
		scale: 1,
		premultiplied: true,
		seams: 0,
	},
];

/**
 * The file name at the end of an address.
 * @param url - the address
 * @returns the file name
 */
const fileOf = (url: string): string => {
	return url.substring(url.lastIndexOf("/") + 1);
};

/**
 * The folder an address is in.
 * @param url - the address
 * @returns the folder, with its last slash
 */
const folderOf = (url: string): string => {
	return url.substring(0, url.lastIndexOf("/") + 1);
};

/**
 * The tests against the official renderer, on the given renderer.
 * @param label - the renderer's name, for the test titles
 * @param renderer - a `video` renderer constant
 */
export const officialTests = (
	label: string,
	renderer: RendererChoice,
): void => {
	describe(`Spine on ${label}: against the Spine runtime's WebGL renderer`, () => {
		let app: Application;
		let ready = false;
		const characters = CHARACTERS.filter((character) => {
			return renderer !== video.CANVAS || !character.premultiplied;
		});

		// the official renderer, on a canvas and a WebGL context of its own
		let gl: WebGLRenderingContext;
		let assets: official.AssetManager;
		let skeletonRenderer: official.SkeletonRenderer;
		let batcher: official.PolygonBatcher;
		let shader: official.Shader;

		// where both pictures are read back from
		const copy = document.createElement("canvas");
		copy.width = WIDTH;
		copy.height = HEIGHT;
		const reader = copy.getContext("2d", {
			willReadFrequently: true,
		}) as CanvasRenderingContext2D;

		/**
		 * The pixels of a canvas just drawn to.
		 * @param canvas - the canvas
		 * @returns its pixels, as red, green, blue and alpha
		 */
		const pixelsOf = (canvas: HTMLCanvasElement): Uint8ClampedArray => {
			reader.clearRect(0, 0, WIDTH, HEIGHT);
			reader.drawImage(canvas, 0, 0);
			return reader.getImageData(0, 0, WIDTH, HEIGHT).data;
		};

		beforeAll(async () => {
			app = await boot(renderer, WIDTH, HEIGHT);
			if (renderer !== video.CANVAS && !isWebGL(app)) {
				return;
			}
			app.world.backgroundColor.setColor(32, 32, 32);

			const canvas = document.createElement("canvas");
			canvas.width = WIDTH;
			canvas.height = HEIGHT;
			const context = new official.ManagedWebGLRenderingContext(canvas, {
				alpha: false,
				antialias: false,
				preserveDrawingBuffer: true,
			});
			gl = context.gl;
			assets = new official.AssetManager(context);
			skeletonRenderer = new official.SkeletonRenderer(context, true);
			batcher = new official.PolygonBatcher(context, true);
			shader = official.Shader.newTwoColoredTextured(context);

			const ours = (plugin.get(SpinePlugin) as SpinePlugin).assetManager;
			for (const character of characters) {
				ours.setPrefix(folderOf(character.atlas));
				ours.loadAsset(fileOf(character.atlas), fileOf(character.skeleton));
				assets.loadTextureAtlas(character.atlas);
				if (character.skeleton.endsWith(".skel")) {
					assets.loadBinary(character.skeleton);
				} else {
					assets.loadText(character.skeleton);
				}
			}
			await ours.loadAll();
			await assets.loadAll();
			ready = true;
		}, 120000);

		for (const character of characters) {
			it(`${character.name} is drawn as the Spine runtime draws it`, (context) => {
				if (!ready) {
					context.skip();
				}
				const { x, y, scale } = character;

				// ours, as the example makes it. Advanced here and not by the
				// world, which only updates an object once it is in view.
				const spine = new Spine(x, y, {
					atlasFile: fileOf(character.atlas),
					jsonFile: fileOf(character.skeleton),
				});
				spine.scale(scale);
				spine.setAnimation(0, character.animation, true);
				const advance = spine.update.bind(spine);
				spine.update = () => {
					return true;
				};
				app.world.addChild(spine);
				app.world.update(0);

				// the official one, set up and advanced by the same calls
				const loader = new official.AtlasAttachmentLoader(
					assets.require(character.atlas) as official.TextureAtlas,
				);
				const data = character.skeleton.endsWith(".skel")
					? new official.SkeletonBinary(loader).readSkeletonData(
							assets.require(character.skeleton) as Uint8Array,
						)
					: new official.SkeletonJson(loader).readSkeletonData(
							assets.require(character.skeleton),
						);
				const skeleton = new official.Skeleton(data);
				skeleton.setupPose();
				skeleton.updateWorldTransform(official.Physics.reset);
				const stateData = new official.AnimationStateData(data);
				stateData.defaultMix = 0.2;
				const state = new official.AnimationState(stateData);
				state.setAnimation(0, character.animation, true);
				// scaled around its position by the projection, as a camera
				// would, onto a screen whose y axis points down
				const projection = new Float32Array([
					(2 * scale) / WIDTH,
					0,
					0,
					0,
					0,
					(-2 * scale) / HEIGHT,
					0,
					0,
					0,
					0,
					1,
					0,
					(2 * (x - scale * x)) / WIDTH - 1,
					1 - (2 * (y - scale * y)) / HEIGHT,
					0,
					1,
				]);

				try {
					for (let pose = 0; pose < POSES; pose++) {
						advance(STEP);
						app.world.update(0);
						app.isDirty = true;
						app.draw();
						const ours = pixelsOf(app.renderer.getCanvas());

						skeleton.update(STEP / 1000);
						state.update(STEP / 1000);
						state.apply(skeleton);
						skeleton.x = x;
						skeleton.y = y;
						skeleton.updateWorldTransform(official.Physics.update);
						gl.viewport(0, 0, WIDTH, HEIGHT);
						gl.clearColor(32 / 255, 32 / 255, 32 / 255, 1);
						gl.clear(gl.COLOR_BUFFER_BIT);
						shader.bind();
						shader.setUniformi(official.Shader.SAMPLER, 0);
						shader.setUniform4x4f(official.Shader.MVP_MATRIX, projection);
						batcher.begin(shader);
						skeletonRenderer.draw(batcher, skeleton);
						batcher.end();
						shader.unbind();
						const theirs = pixelsOf(gl.canvas as HTMLCanvasElement);

						// the pixels that differ clearly along with their four
						// neighbours: an area, and not an edge smoothed another
						// way
						const differs = new Uint8Array(WIDTH * HEIGHT);
						let drawn = 0;
						for (let i = 0; i < WIDTH * HEIGHT; i++) {
							const o = i * 4;
							if (
								Math.abs(ours[o] - theirs[o]) > 40 ||
								Math.abs(ours[o + 1] - theirs[o + 1]) > 40 ||
								Math.abs(ours[o + 2] - theirs[o + 2]) > 40
							) {
								differs[i] = 1;
							}
							if (theirs[o] !== 32 || theirs[o + 1] !== 32) {
								drawn++;
							}
						}
						let area = 0;
						for (let py = 1; py < HEIGHT - 1; py++) {
							for (let px = 1; px < WIDTH - 1; px++) {
								const i = py * WIDTH + px;
								if (
									differs[i] &&
									differs[i - 1] &&
									differs[i + 1] &&
									differs[i - WIDTH] &&
									differs[i + WIDTH]
								) {
									area++;
								}
							}
						}
						// the reference drew something to compare with
						expect(drawn, `pose ${pose}`).toBeGreaterThan(20000);
						expect(area, `pose ${pose}`).toBeLessThanOrEqual(
							renderer === video.CANVAS ? character.seams : 0,
						);
					}
				} finally {
					app.world.removeChildNow(spine);
				}
			});
		}
	});
};
