/**
 * The renderer's internal pass into a render target of any size
 * (`renderer._targetPass`): where a shape lands, what is put back as the pass
 * ends, and how it nests with a post-effect pass.
 */
import "./helpers/webgpu-globals.js";
import { describe, expect, it } from "vitest";
import {
	CanvasRenderer,
	Color,
	Matrix3d,
	Mesh,
	Rect,
	ShaderEffect,
	WebGPURenderer,
} from "../src/index.js";
import { LOCAL_MODE } from "../src/video/effects/local_space.js";
import EffectSpace from "../src/video/gpu/effectspace.ts";
import PostEffects from "../src/video/gpu/posteffects.ts";
import TargetPass from "../src/video/gpu/targetpass.ts";
import RenderTargetPool from "../src/video/rendertarget/render_target_pool.js";
import WebGPURenderTarget from "../src/video/rendertarget/webgpurendertarget.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";
import { withScreen } from "./helpers/webgpu-screen.js";

const SIZE = 64;
const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const BLUE = [0, 0, 255, 255];
const NONE = [0, 0, 0, 0];
// depths in the view of `flat`, the first in front
const NEAR = 10;
const FAR = -10;

/** the pixel of an image, rows top-down */
function at(image, x, y) {
	const o = (y * image.width + x) * 4;
	return Array.from(image.data.subarray(o, o + 4));
}

function fill(renderer, color, x, y, w, h) {
	renderer.setColor(color);
	renderer.fillRect(x, y, w, h);
}

/**
 * A mark in three corners of a `w` x `h` rectangle at `x`, `y`, the fourth
 * left empty: mirrored or upside down, it reads differently.
 */
function corners(renderer, x, y, w, h, mw, mh) {
	fill(renderer, "#ff0000", x, y, mw, mh);
	fill(renderer, "#00ff00", x + w - mw, y, mw, mh);
	fill(renderer, "#0000ff", x, y + h - mh, mw, mh);
}

/** what {@link corners} leaves in an image of `w` x `h`, marks of `mw` x `mh` */
function expectCorners(image, w, h, mw, mh) {
	expect(at(image, 0, 0)).toEqual(RED);
	expect(at(image, mw - 1, mh - 1)).toEqual(RED);
	expect(at(image, mw, 0)).toEqual(NONE);
	expect(at(image, 0, mh)).toEqual(NONE);
	expect(at(image, w - 1, 0)).toEqual(GREEN);
	expect(at(image, w - mw, mh - 1)).toEqual(GREEN);
	expect(at(image, w - mw - 1, 0)).toEqual(NONE);
	expect(at(image, 0, h - 1)).toEqual(BLUE);
	expect(at(image, mw - 1, h - mh)).toEqual(BLUE);
	expect(at(image, 0, h - mh - 1)).toEqual(NONE);
	expect(at(image, w - 1, h - 1)).toEqual(NONE);
	expect(at(image, w >> 1, h >> 1)).toEqual(NONE);
}

/** a square mesh facing the view, `half` across, in the middle at depth `z` */
function square(half, z, css) {
	const h = half;
	const mesh = new Mesh(0, 0, {
		vertices: [-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0],
		uvs: [0, 0, 1, 0, 1, 1, 0, 1],
		indices: [0, 1, 2, 0, 2, 3],
		texture: solidCanvas(css),
		normalize: false,
		scale: 1,
		cullBackFaces: false,
		castGroundShadow: false,
	});
	// the world-space (Camera3d) path, without a live stage
	mesh._useWorldSpace = true;
	mesh.pos.set(SIZE / 2, SIZE / 2, 0);
	mesh.depth = z;
	return mesh;
}

function drawMesh(renderer, mesh) {
	renderer.save();
	mesh.preDraw(renderer);
	mesh.draw(renderer);
	mesh.postDraw(renderer);
	renderer.restore();
}

/** the view of the whole canvas a frame begins with */
function flat(renderer) {
	renderer.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
	renderer.setProjection(renderer.projectionMatrix);
	renderer.currentTransform.identity();
}

/** the projection, and the size of what is drawn into */
function drawnInto(renderer) {
	const viewport =
		renderer.type === "WebGPU"
			? [0, 0, ...renderer.getTargetSize()]
			: Array.from(renderer.gl.getParameter(renderer.gl.VIEWPORT));
	return {
		viewport,
		projection: Array.from(renderer.projectionMatrix.val),
	};
}

/** a target for a pass: made as the pass asks, with nothing waiting to be drawn */
function makeTarget(renderer, width, height) {
	renderer.drawPending();
	return renderer.createRenderTarget(width, height, { antiAlias: true });
}

/** a renderable with a chain of two effects that change nothing */
function effectPass(renderer) {
	const passThrough = () => {
		return new ShaderEffect(renderer, {
			glsl: "vec4 apply(vec4 color, vec2 uv) { return color; }",
			wgsl: "fn apply(color : vec4f, uv : vec2f) -> vec4f { return color; }",
		});
	};
	return {
		postEffects: [passThrough(), passThrough()],
		_postEffectManaged: false,
	};
}

function release(renderer, targets, pass) {
	for (const target of targets) {
		target.destroy();
	}
	for (const effect of pass?.postEffects ?? []) {
		effect.destroy();
	}
	renderer.flush();
}

for (const [name, backend] of GPU_BACKENDS) {
	for (const antiAlias of [false, true]) {
		describe(`a pass into a render target (${name}${antiAlias ? ", antialiased" : ""})`, () => {
			const getRenderer = useGPUBackend(backend, SIZE, {
				antiAlias,
				// on a software device too
				failIfMajorPerformanceCaveat: false,
			});

			it("a shape lands in place and upright in a target smaller than the canvas", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				const before = drawnInto(renderer);
				renderer._targetPass.begin(target, 100, 200, 32, 16);
				expect(drawnInto(renderer).viewport).toEqual([0, 0, 32, 16]);
				corners(renderer, 100, 200, 32, 16, 8, 4);
				renderer._targetPass.end();
				expect(drawnInto(renderer)).toEqual(before);
				expectCorners(await target.toImageData(), 32, 16, 8, 4);
				release(renderer, [target]);
			});

			it("a shape lands in place and upright in a target larger than the canvas", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 128, 96);
				renderer.clear();
				const before = drawnInto(renderer);
				renderer._targetPass.begin(target, -10, -20, 128, 96);
				expect(drawnInto(renderer).viewport).toEqual([0, 0, 128, 96]);
				corners(renderer, -10, -20, 128, 96, 8, 4);
				renderer._targetPass.end();
				expect(drawnInto(renderer)).toEqual(before);
				expectCorners(await target.toImageData(), 128, 96, 8, 4);
				release(renderer, [target]);
			});

			it("shows the rectangle over the whole target, whatever their sizes", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				// twice the target across, four times down
				renderer._targetPass.begin(target, 0, 0, 64, 64);
				corners(renderer, 0, 0, 64, 64, 16, 16);
				// what measures in the target's pixels does so in this one's
				const placed = { width: 64, height: 64, pos: { x: 0, y: 0 } };
				const scale = renderer._effectSpace.scaleOf(placed);
				expect(scale[0]).toBeCloseTo(0.5);
				expect(scale[1]).toBeCloseTo(0.25);
				const { toUV } = renderer._effectSpace.spaceOf(
					placed,
					LOCAL_MODE.chain,
				);
				expect(toUV[0]).toBeCloseTo(1);
				expect(Math.abs(toUV[3])).toBeCloseTo(1);
				expect(renderer._getPixelScale()).toBeCloseTo(0.5);
				renderer._targetPass.end();
				expectCorners(await target.toImageData(), 32, 16, 8, 4);
				release(renderer, [target]);
			});

			it("starts from an empty target, under no transform or opacity of the caller", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				// the second pass leaves nothing of the first
				for (const [color, x, y] of [
					["#ff0000", 20, 10],
					["#0000ff", 0, 0],
				]) {
					renderer.save();
					renderer.translate(20, 20);
					renderer.setGlobalAlpha(0.25);
					renderer._targetPass.begin(target, 0, 0, 32, 16);
					fill(renderer, color, x, y, 8, 4);
					renderer._targetPass.end();
					expect(renderer.globalAlpha()).toBe(0.25);
					expect(renderer.currentTransform.tx).toBe(20);
					renderer.restore();
				}
				const image = await target.toImageData();
				expect(at(image, 4, 2)).toEqual(BLUE);
				expect(at(image, 24, 12)).toEqual(NONE);
				release(renderer, [target]);
			});

			it("is drawn back upright by a blit, as a post-effect target is", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				const pass = effectPass(renderer);
				renderer.clear();
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				corners(renderer, 0, 0, 32, 16, 8, 4);
				renderer._targetPass.end();
				// over the whole canvas: twice as wide, four times as high
				renderer.blitEffect(
					target,
					0,
					0,
					SIZE,
					SIZE,
					pass.postEffects[0],
					true,
				);
				const frame = await grabFrame(renderer);
				expect(at(frame, 8, 8)).toEqual(RED);
				expect(at(frame, 56, 8)).toEqual(GREEN);
				expect(at(frame, 8, 56)).toEqual(BLUE);
				expect(at(frame, 56, 56)).not.toEqual(RED);
				expect(at(frame, 56, 56)).not.toEqual(GREEN);
				expect(at(frame, 56, 56)).not.toEqual(BLUE);
				release(renderer, [target], pass);
			});

			it("inside a post-effect pass, puts back its viewport and projection", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				const pass = effectPass(renderer);
				renderer.clear();
				expect(renderer.beginPostEffect(pass)).toBe(true);
				fill(renderer, "#ff0000", 0, 0, 8, 8);
				const before = drawnInto(renderer);
				expect(before.viewport).toEqual([0, 0, SIZE, SIZE]);
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				corners(renderer, 0, 0, 32, 16, 8, 4);
				renderer._targetPass.end();
				expect(drawnInto(renderer)).toEqual(before);
				// into the effect's target again, where the canvas has it
				fill(renderer, "#0000ff", 56, 56, 8, 8);
				renderer.endPostEffect(pass);
				const frame = await grabFrame(renderer);
				expect(at(frame, 4, 4)).toEqual(RED);
				expect(at(frame, 60, 60)).toEqual(BLUE);
				expect(at(frame, 60, 4)).not.toEqual(GREEN);
				expectCorners(await target.toImageData(), 32, 16, 8, 4);
				release(renderer, [target], pass);
			});

			it("around a post-effect pass, has its viewport and projection put back", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				const pass = effectPass(renderer);
				renderer.clear();
				const outside = drawnInto(renderer);
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				const before = drawnInto(renderer);
				expect(renderer.beginPostEffect(pass)).toBe(true);
				// the effect's targets are as large as the one it lands in
				expect(drawnInto(renderer).viewport).toEqual([0, 0, 32, 16]);
				fill(renderer, "#ff0000", 0, 0, 8, 4);
				fill(renderer, "#00ff00", 24, 0, 8, 4);
				renderer.endPostEffect(pass);
				expect(drawnInto(renderer)).toEqual(before);
				fill(renderer, "#0000ff", 0, 12, 8, 4);
				renderer._targetPass.end();
				expect(drawnInto(renderer)).toEqual(outside);
				expectCorners(await target.toImageData(), 32, 16, 8, 4);
				release(renderer, [target], pass);
			});

			it("nests in another one of a different size", async (ctx) => {
				const renderer = getRenderer(ctx);
				const outer = makeTarget(renderer, 32, 16);
				const inner = makeTarget(renderer, 16, 48);
				renderer.clear();
				renderer._targetPass.begin(outer, 0, 0, 32, 16);
				fill(renderer, "#ff0000", 0, 0, 8, 4);
				const before = drawnInto(renderer);
				renderer._targetPass.begin(inner, 0, 0, 16, 48);
				corners(renderer, 0, 0, 16, 48, 4, 12);
				renderer._targetPass.end();
				expect(drawnInto(renderer)).toEqual(before);
				fill(renderer, "#00ff00", 24, 0, 8, 4);
				fill(renderer, "#0000ff", 0, 12, 8, 4);
				renderer._targetPass.end();
				expectCorners(await outer.toImageData(), 32, 16, 8, 4);
				expectCorners(await inner.toImageData(), 16, 48, 4, 12);
				release(renderer, [outer, inner]);
			});

			it("a clip set inside a small target clips there, and the one outside is put back", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				renderer.save();
				// the left half of the canvas
				renderer.clipRect(0, 0, 32, SIZE);
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				// not clipped as it begins
				fill(renderer, "#0000ff", 24, 0, 8, 2);
				renderer.save();
				// its lower rows, which are not the canvas's
				renderer.clipRect(0, 10, 32, 6);
				renderer.save();
				renderer.clipRect(0, 12, 4, 2);
				// back to the lower rows
				renderer.restore();
				fill(renderer, "#ff0000", 0, 0, 32, 16);
				renderer.restore();
				fill(renderer, "#00ff00", 0, 0, 4, 2);
				renderer._targetPass.end();
				fill(renderer, "#0000ff", 0, 0, SIZE, SIZE);
				renderer.restore();
				const frame = await grabFrame(renderer);
				expect(at(frame, 16, 60)).toEqual(BLUE);
				expect(at(frame, 16, 4)).toEqual(BLUE);
				expect(at(frame, 48, 32)).not.toEqual(BLUE);
				const image = await target.toImageData();
				expect(at(image, 28, 1)).toEqual(BLUE);
				expect(at(image, 2, 1)).toEqual(GREEN);
				expect(at(image, 16, 5)).toEqual(NONE);
				expect(at(image, 16, 9)).toEqual(NONE);
				expect(at(image, 16, 10)).toEqual(RED);
				expect(at(image, 31, 15)).toEqual(RED);
				release(renderer, [target]);
			});

			it("a scissor set inside a small target clips there", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				renderer.enableScissor(8, 2, 16, 6);
				fill(renderer, "#ff0000", 0, 0, 32, 16);
				// left on: the pass ends it
				renderer._targetPass.end();
				fill(renderer, "#0000ff", 0, 0, SIZE, SIZE);
				const frame = await grabFrame(renderer);
				expect(at(frame, 2, 2)).toEqual(BLUE);
				expect(at(frame, 60, 60)).toEqual(BLUE);
				const image = await target.toImageData();
				expect(at(image, 8, 2)).toEqual(RED);
				expect(at(image, 23, 7)).toEqual(RED);
				expect(at(image, 7, 4)).toEqual(NONE);
				expect(at(image, 24, 4)).toEqual(NONE);
				expect(at(image, 16, 1)).toEqual(NONE);
				expect(at(image, 16, 8)).toEqual(NONE);
				expect(at(image, 16, 12)).toEqual(NONE);
				release(renderer, [target]);
			});

			it("a clip left on inside, the same as the one outside, leaves that one where it was", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				renderer.save();
				// the 8 rows at the top of the canvas
				renderer.clipRect(0, 0, 32, 8);
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				// and of the target, which is not as high
				renderer.clipRect(0, 0, 32, 8);
				fill(renderer, "#ff0000", 0, 0, 32, 16);
				renderer._targetPass.end();
				fill(renderer, "#0000ff", 0, 0, SIZE, SIZE);
				renderer.restore();
				const frame = await grabFrame(renderer);
				expect(at(frame, 16, 4)).toEqual(BLUE);
				expect(at(frame, 16, 12)).not.toEqual(BLUE);
				expect(at(frame, 16, 52)).not.toEqual(BLUE);
				const image = await target.toImageData();
				expect(at(image, 16, 4)).toEqual(RED);
				expect(at(image, 16, 12)).toEqual(NONE);
				release(renderer, [target]);
			});

			it("a clip and a scissor set inside a large target reach past the canvas's edges", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 128, 96);
				renderer.clear();
				renderer._targetPass.begin(target, 0, 0, 128, 96);
				renderer.save();
				// as large as the canvas, which is not the whole target
				renderer.clipRect(0, 0, SIZE, SIZE);
				fill(renderer, "#00ff00", 0, 0, 128, 96);
				renderer.restore();
				renderer.enableScissor(80, 70, 32, 20);
				fill(renderer, "#ff0000", 0, 0, 128, 96);
				renderer.disableScissor();
				renderer._targetPass.end();
				const image = await target.toImageData();
				expect(at(image, 32, 32)).toEqual(GREEN);
				expect(at(image, 63, 63)).toEqual(GREEN);
				expect(at(image, 64, 32)).toEqual(NONE);
				expect(at(image, 32, 64)).toEqual(NONE);
				expect(at(image, 80, 70)).toEqual(RED);
				expect(at(image, 111, 89)).toEqual(RED);
				expect(at(image, 79, 80)).toEqual(NONE);
				expect(at(image, 112, 80)).toEqual(NONE);
				expect(at(image, 96, 69)).toEqual(NONE);
				expect(at(image, 96, 90)).toEqual(NONE);
				release(renderer, [target]);
			});

			it("puts back a viewport smaller than the canvas", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				// the lower left quarter of the canvas
				renderer.setViewport(0, 0, 32, 32);
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				fill(renderer, "#ff0000", 0, 0, 32, 16);
				renderer._targetPass.end();
				fill(renderer, "#0000ff", 0, 0, SIZE, SIZE);
				const frame = await grabFrame(renderer);
				renderer.setViewport(0, 0, SIZE, SIZE);
				expect(at(frame, 16, 48)).toEqual(BLUE);
				expect(at(frame, 48, 48)).not.toEqual(BLUE);
				expect(at(frame, 16, 16)).not.toEqual(BLUE);
				expect(at(await target.toImageData(), 31, 0)).toEqual(RED);
				release(renderer, [target]);
			});

			it("a mask in use outside does not apply inside, and does again after", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				// the 8 columns on the left
				renderer.setMask(new Rect(0, 0, 8, SIZE));
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				fill(renderer, "#ff0000", 0, 0, 32, 16);
				// one of its own, left on: the pass ends it
				renderer.setMask(new Rect(0, 0, 32, 8));
				fill(renderer, "#00ff00", 0, 0, 32, 16);
				renderer._targetPass.end();
				fill(renderer, "#0000ff", 0, 0, SIZE, SIZE);
				renderer.clearMask();
				const frame = await grabFrame(renderer);
				expect(at(frame, 4, 32)).toEqual(BLUE);
				expect(at(frame, 40, 32)).not.toEqual(BLUE);
				const image = await target.toImageData();
				expect(at(image, 20, 4)).toEqual(GREEN);
				expect(at(image, 20, 12)).toEqual(RED);
				release(renderer, [target]);
			});

			it("masks inside one another are all there again after", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				// the left half, less its upper half
				renderer.setMask(new Rect(0, 0, 32, SIZE));
				renderer.setMask(new Rect(0, 0, SIZE, 32), true);
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				renderer.setMask(new Rect(0, 0, 16, 16));
				renderer.setMask(new Rect(0, 0, 32, 8));
				fill(renderer, "#ff0000", 0, 0, 32, 16);
				renderer._targetPass.end();
				fill(renderer, "#0000ff", 0, 0, SIZE, SIZE);
				renderer.clearMask();
				const frame = await grabFrame(renderer);
				expect(at(frame, 16, 48)).toEqual(BLUE);
				expect(at(frame, 16, 16)).not.toEqual(BLUE);
				expect(at(frame, 48, 48)).not.toEqual(BLUE);
				const image = await target.toImageData();
				expect(at(image, 8, 4)).toEqual(RED);
				expect(at(image, 24, 4)).toEqual(NONE);
				expect(at(image, 8, 12)).toEqual(NONE);
				release(renderer, [target]);
			});

			it("a mask set inside it goes on after an object with effects, and a mask of its own", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				const pass = effectPass(renderer);
				renderer.clear();
				// around the pass, for both stencils to be in use
				renderer.setMask(new Rect(0, 0, 8, SIZE));
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				// the left half of the target
				renderer.setMask(new Rect(0, 0, 16, 16));
				renderer.beginPostEffect(pass);
				// its upper half
				renderer.setMask(new Rect(0, 0, 32, 8));
				fill(renderer, "#ff0000", 0, 0, 32, 16);
				renderer.clearMask();
				renderer.endPostEffect(pass);
				// the last row, under the mask of the target alone
				fill(renderer, "#00ff00", 0, 12, 32, 4);
				renderer._targetPass.end();
				fill(renderer, "#0000ff", 0, 0, SIZE, SIZE);
				renderer.clearMask();
				const frame = await grabFrame(renderer);
				expect(at(frame, 4, 32)).toEqual(BLUE);
				expect(at(frame, 40, 32)).not.toEqual(BLUE);
				const image = await target.toImageData();
				expect(at(image, 8, 4)).toEqual(RED);
				expect(at(image, 24, 4)).toEqual(NONE);
				expect(at(image, 8, 10)).toEqual(NONE);
				expect(at(image, 8, 14)).toEqual(GREEN);
				expect(at(image, 24, 14)).toEqual(NONE);
				release(renderer, [target], pass);
			});

			it("keeps its transparent draws apart from those around it", (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				const pass = effectPass(renderer);
				renderer.clear();
				const outside = renderer.transparentTarget();
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				const inside = renderer.transparentTarget();
				expect(inside).not.toBe(outside);
				renderer.beginPostEffect(pass);
				expect(renderer.transparentTarget()).not.toBe(inside);
				expect(renderer.transparentTarget()).not.toBe(outside);
				renderer.endPostEffect(pass);
				expect(renderer.transparentTarget()).toBe(inside);
				renderer._targetPass.end();
				expect(renderer.transparentTarget()).toBe(outside);
				release(renderer, [target], pass);
			});

			it("leaves the meshes drawn before it hiding what is drawn behind them after, and not its own", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				const front = square(8, NEAR, "#ff0000");
				const back = square(24, FAR, "#0000ff");
				// behind `front` too, were they drawn into the same target
				const inside = square(24, FAR, "#00ff00");
				flat(renderer);
				renderer.clear();
				drawMesh(renderer, front);
				renderer._targetPass.begin(target, 0, 0, SIZE, SIZE);
				drawMesh(renderer, inside);
				renderer._targetPass.end();
				drawMesh(renderer, back);
				const frame = await grabFrame(renderer);
				expect(at(frame, 32, 32)).toEqual(RED);
				expect(at(frame, 12, 32)).toEqual(BLUE);
				expect(at(await target.toImageData(), 16, 8)).toEqual(GREEN);
				release(renderer, [target]);
			});

			it.for([
				["smaller", 32, 16],
				["larger", 128, 96],
			])(
				"a blend mode drawn by a shader lands in place in a target %s than the canvas",
				async ([, w, h], ctx) => {
					const renderer = getRenderer(ctx);
					const target = makeTarget(renderer, w, h);
					renderer.clear();
					renderer._targetPass.begin(target, 0, 0, w, h);
					fill(renderer, "#ff0000", 0, 0, w, h);
					renderer.setBlendMode("difference");
					fill(renderer, "#ffffff", w / 2, h / 2, w / 2, h / 2);
					renderer.setBlendMode("normal");
					renderer._targetPass.end();
					const image = await target.toImageData();
					// white less red, in the lower right quarter alone
					expect(at(image, w / 2, h / 2)).toEqual([0, 255, 255, 255]);
					expect(at(image, w - 1, h - 1)).toEqual([0, 255, 255, 255]);
					expect(at(image, w / 2 - 1, h - 2)).toEqual(RED);
					expect(at(image, w - 2, h / 2 - 1)).toEqual(RED);
					release(renderer, [target]);
				},
			);

			// the last one: it leaves the renderer as a frame that failed does
			it("a pass that did not end is left as the next frame starts, back on the canvas", async (ctx) => {
				const renderer = getRenderer(ctx);
				const target = makeTarget(renderer, 32, 16);
				renderer.clear();
				renderer._targetPass.begin(target, 0, 0, 32, 16);
				renderer.clear();
				expect(renderer._renderTargetPool.depth).toBe(0);
				// WebGPU: nor is its depth-stencil the one drawn with
				expect(renderer._depthOwner ?? null).toBeNull();
				flat(renderer);
				expect(drawnInto(renderer).viewport).toEqual([0, 0, SIZE, SIZE]);
				fill(renderer, "#0000ff", 0, 0, SIZE, SIZE);
				const frame = await grabFrame(renderer);
				expect(at(frame, 4, 4)).toEqual(BLUE);
				expect(at(frame, 60, 60)).toEqual(BLUE);
				release(renderer, [target]);
			});
		});
	}
}

describe("a render target of the caller's, on the Canvas renderer", () => {
	it("is not given: null", () => {
		expect(CanvasRenderer.prototype.createRenderTarget(32, 16)).toBeNull();
	});
});

describe("RenderTargetPool, around a target of the caller's", () => {
	const make = () => {
		const made = [];
		const pool = new RenderTargetPool((width, height) => {
			const target = {
				width,
				height,
				destroyed: 0,
				resize(w, h) {
					this.width = w;
					this.height = h;
				},
				destroy() {
					this.destroyed++;
				},
			};
			made.push(target);
			return target;
		});
		const mine = { width: 48, height: 24, resize() {}, destroy() {} };
		return { pool, made, mine };
	};

	it("is the capture target while entered, and makes none of its own", () => {
		const { pool, made, mine } = make();
		pool.enter(mine);
		expect(pool.getCaptureTarget()).toBe(mine);
		expect(pool.activeBase).toBe(1000);
		expect(made).toHaveLength(0);
		expect(pool.end()).toBeNull();
		expect(pool.activeBase).toBe(-1);
		expect(pool.getCaptureTarget()).toBeUndefined();
	});

	it("is what a pass begun inside it returns to", () => {
		const { pool, mine } = make();
		pool.enter(mine);
		const capture = pool.begin(false, 2, 48, 24);
		expect(pool.activeBase).toBe(1002);
		expect(capture).not.toBe(mine);
		expect(pool.getCaptureTarget()).toBe(capture);
		expect(pool.getParentTarget()).toBe(mine);
		expect(pool.end()).toBe(mine);
		expect(pool.end()).toBeNull();
	});

	it("is left for the pass it was entered in", () => {
		const { pool, mine } = make();
		const camera = pool.begin(true, 1, 320, 200);
		pool.enter(mine);
		expect(pool.activeBase).toBe(1000);
		expect(pool.end()).toBe(camera);
		// a sprite pass at the same depth is not taken for it
		const sprite = pool.begin(false, 1, 320, 200);
		expect(pool.getCaptureTarget()).toBe(sprite);
		expect(pool.end()).toBe(camera);
	});

	it("is neither resized nor destroyed by the pool", () => {
		const { pool } = make();
		const mine = {
			width: 48,
			height: 24,
			resize() {
				throw new Error("resized");
			},
			destroy() {
				throw new Error("destroyed");
			},
		};
		pool.enter(mine);
		pool.resizeAll(100, 100);
		pool.destroy();
		expect(pool.activeBase).toBe(-1);
		expect(mine.width).toBe(48);
	});

	it("has targets of its own for what is drawn into it, cameras too", () => {
		const { pool, made, mine } = make();
		const camera = pool.begin(true, 2, 320, 200);
		const sprite = pool.begin(false, 2, 320, 200);
		pool.enter(mine);
		expect(pool.isOffScreen).toBe(true);
		const inner = pool.begin(true, 2, 48, 24);
		const innerSprite = pool.begin(false, 2, 48, 24);
		const deeper = { ...mine };
		pool.enter(deeper);
		const innermost = pool.begin(true, 1, 16, 16);
		expect(new Set([camera, sprite, inner, innerSprite, innermost]).size).toBe(
			5,
		);
		expect([camera.width, sprite.width, inner.width]).toEqual([320, 320, 48]);
		// and each is found again on the way out
		expect(pool.end()).toBe(deeper);
		expect(pool.end()).toBe(innerSprite);
		expect(pool.getCaptureTarget()).toBe(innerSprite);
		expect(pool.end()).toBe(inner);
		expect(pool.end()).toBe(mine);
		expect(pool.getCaptureTarget()).toBe(mine);
		expect(pool.isOffScreen).toBe(true);
		expect(pool.end()).toBe(sprite);
		expect(pool.isOffScreen).toBe(false);
		expect(pool.getCaptureTarget()).toBe(sprite);
		expect(pool.end()).toBe(camera);
		expect(pool.end()).toBeNull();

		// the same again makes none, and the canvas resizes its own alone
		const count = made.length;
		pool.begin(true, 2, 320, 200);
		pool.enter(mine);
		expect(pool.begin(true, 2, 48, 24)).toBe(inner);
		pool.resizeAll(640, 400);
		expect(made).toHaveLength(count);
		expect([camera.width, inner.width]).toEqual([640, 48]);
		pool.destroy();
		expect(
			made.every((target) => {
				return target.destroyed === 1;
			}),
		).toBe(true);
	});

	it("reset() leaves it with every other pass", () => {
		const { pool, made, mine } = make();
		pool.begin(true, 2, 320, 200);
		pool.enter(mine);
		pool.reset();
		expect(pool.depth).toBe(0);
		expect(made[0].destroyed).toBe(0);
		// and a later pass does not find the target left behind
		expect(pool.begin(false, 1, 320, 200)).toBe(pool.getCaptureTarget());
		expect(pool.getCaptureTarget()).not.toBe(mine);
	});
});

/**
 * The same pass on WebGPU through the renderer's real methods, over a stand-in
 * that notes what they do: a headless browser has no WebGPU adapter, and the
 * pixels above are then skipped.
 */
describe("a pass into a render target on WebGPU (recorded)", () => {
	const make = () => {
		const log = [];
		let made = 0;
		const fakeTarget = (name, width, height) => {
			return {
				name,
				width,
				height,
				pendingClear: null,
				depthTexture: null,
				msaaDepthTexture: null,
				_stencils: [],
				_stencilIndex: 0,
				resize(w, h) {
					this.width = w;
					this.height = h;
				},
				clear() {
					log.push(`clear:${name}`);
				},
				destroy() {},
			};
		};
		const renderer = Object.create(WebGPURenderer.prototype);
		Object.assign(renderer, {
			_targetPass: new TargetPass(renderer),
			_postEffects: new PostEffects(renderer),
			_effectSpace: new EffectSpace(renderer),
			viewportRect: null,
			_depthOwner: null,
			maskLevel: 0,
			_maskBase: 0,
			_maskBases: [],
			_maskInverted: false,
			_suspendedMasks: [],
			_stencils: [],
			_stencilIndex: 0,
			stencilMode: "none",
			meshDepthActive: false,
			pendingDepthClear: false,
			renderPass: null,
			uniformRing: null,
			projectionMatrix: new Matrix3d(),
			_lightSpace: new Matrix3d(),
			_lights: null,
			batchers: new Map(),
			backgroundColor: new Color(0, 0, 0),
			currentBatcher: null,
			device: {},
			_renderTargetPool: new RenderTargetPool((w, h) => {
				return fakeTarget(`rt${made++}`, w, h);
			}),
			renderState: {
				_scissorActive: false,
				currentShader: undefined,
				peekScissor() {
					return null;
				},
			},
			currentScissor: new Int32Array(4),
			getCanvas() {
				return { width: 320, height: 200 };
			},
			globalAlpha() {
				return 1;
			},
			save() {
				log.push("save");
			},
			restore() {
				log.push("restore");
			},
			setRenderTarget(target) {
				this._bindRenderTarget(target);
				log.push(`target:${target?.name ?? "canvas"}`);
			},
			settleRenderTarget() {},
			blitEffect(source, x, y, w, h) {
				log.push(`blit:${source.name}:${w}x${h}`);
			},
			_applyScissor() {
				log.push(
					this.renderState._scissorActive
						? `scissor:${this.currentScissor.join(",")}`
						: "descissor",
				);
			},
			resetTransform() {
				log.push("identity");
			},
			clearTint() {},
			setGlobalAlpha() {},
			setBlendMode() {},
			flushTransparentPass() {
				log.push("transparent");
			},
		});
		withScreen(renderer);
		return { renderer, log, mine: fakeTarget("mine", 48, 24) };
	};

	/** a renderable with two effects, drawn into a target of its own */
	const effectPass = () => {
		return {
			postEffects: [
				{ enabled: true, name: "a", _screenTextureUniforms: [] },
				{ enabled: true, name: "b", _screenTextureUniforms: [] },
			],
			_postEffectManaged: false,
			isDefault: false,
			screenX: 0,
			screenY: 0,
			width: 48,
			height: 24,
		};
	};

	it("binds the target cleared, shows the rectangle, and puts back what it found", () => {
		const { renderer, log, mine } = make();
		renderer.projectionMatrix.ortho(0, 320, 200, 0, -1000, 1000);
		const before = Array.from(renderer.projectionMatrix.val);
		const viewport = { x: 0, y: 0, width: 160, height: 100 };
		renderer.viewportRect = viewport;

		renderer._targetPass.begin(mine, 5, 6, 48, 24);
		expect(log).toEqual(["save", "target:mine", "identity", "clear:mine"]);
		expect(renderer.viewportRect).toBeNull();
		expect(renderer._renderTargetPool.getCaptureTarget()).toBe(mine);
		expect(Array.from(renderer.projectionMatrix.val)).toEqual(
			Array.from(new Matrix3d().ortho(5, 53, 30, 6, -1e6, 1e6).val),
		);

		log.length = 0;
		renderer._targetPass.end();
		expect(log).toEqual(["transparent", "target:canvas", "restore"]);
		expect(renderer._renderTargetPool.depth).toBe(0);
		expect(renderer.viewportRect).toBe(viewport);
		expect(Array.from(renderer.projectionMatrix.val)).toEqual(before);
	});

	it("draws under no mask of the caller's, with a depth-stencil of the target's own", () => {
		const { renderer, mine } = make();
		Object.assign(renderer, {
			maskLevel: 2,
			_maskBase: 1,
			_maskBases: [0],
			_maskInverted: true,
			stencilMode: "test",
		});
		renderer._targetPass.begin(mine, 0, 0, 48, 24);
		expect(renderer.maskLevel).toBe(0);
		expect(renderer._maskBase).toBe(0);
		expect(renderer._maskInverted).toBe(false);
		expect(renderer.stencilMode).toBe("none");
		expect(renderer._depthOwner).toBe(mine);
		// a mask of its own, left on: the pass ends it
		renderer.maskLevel = 1;
		renderer.stencilMode = "test";
		renderer._targetPass.end();
		expect(renderer.maskLevel).toBe(2);
		expect(renderer._maskBase).toBe(1);
		expect(renderer._maskBases).toEqual([0]);
		expect(renderer._maskInverted).toBe(true);
		expect(renderer.stencilMode).toBe("test");
		expect(renderer._depthOwner).toBeNull();
		// the stencil those masks are in was not exchanged for another
		expect(renderer._stencilIndex).toBe(0);
	});

	it("a frame that failed inside it leaves the next one the shared depth-stencil", () => {
		const { renderer, mine } = make();
		renderer._targetPass.begin(mine, 0, 0, 48, 24);
		renderer.drawPending = () => {};
		renderer._forgetMasks();
		expect(renderer._depthOwner).toBeNull();
		expect(renderer._suspendedMasks).toEqual([]);
	});

	it("keeps the depth of the meshes drawn before it, when there is one to keep", () => {
		// [meshes drawn, a clear waiting] before, and the clear waiting after
		for (const [active, pending, after] of [
			[true, false, false],
			[true, true, true],
			// no depth is stored before the first mesh
			[false, false, true],
		]) {
			const { renderer, mine } = make();
			renderer.meshDepthActive = active;
			renderer.pendingDepthClear = pending;
			renderer._targetPass.begin(mine, 0, 0, 48, 24);
			// its own depth starts cleared
			expect(renderer.pendingDepthClear).toBe(true);
			renderer.meshDepthActive = true;
			renderer._targetPass.end();
			expect(renderer.pendingDepthClear).toBe(after);
		}
	});

	it("measures a scissor and a clip set inside it against its size", () => {
		const { renderer, log, mine } = make();
		Object.assign(renderer, {
			currentTransform: new Matrix3d(),
			_snapsToPixels() {
				return true;
			},
		});
		// smaller than the 320 x 200 canvas
		renderer._targetPass.begin(mine, 0, 0, 48, 24);
		log.length = 0;
		// the whole of it is no clip, though less than the canvas
		renderer.clipRect(0, 0, 48, 24);
		expect(renderer.renderState._scissorActive).toBe(false);
		expect(log).toEqual([]);
		renderer.clipRect(8, 4, 100, 100);
		expect(log.pop()).toBe("scissor:8,4,40,20");
		renderer.enableScissor(40, 20, 100, 100);
		expect(log.pop()).toBe("scissor:40,20,8,4");
		// left on: the pass ends it, for the one around it to be applied anew
		renderer._targetPass.end();
		expect(renderer.renderState._scissorActive).toBe(false);
	});

	it("makes that depth-stencil on the target, at its size, and leaves the shared one", () => {
		const { renderer, mine } = make();
		const created = [];
		Object.assign(renderer, {
			depthTexture: null,
			msaaDepthTexture: null,
			retireTexture() {},
			device: {
				createTexture({ size, sampleCount }) {
					const texture = { width: size[0], height: size[1], sampleCount };
					created.push(texture);
					return texture;
				},
			},
		});
		renderer.createDepthTexture(320, 200, 1);
		const shared = renderer.depthTexture;
		renderer._targetPass.begin(mine, 0, 0, 48, 24);
		renderer.createDepthTexture(48, 24, 1);
		renderer.createDepthTexture(48, 24, 4);
		expect(renderer.depthTexture).toBe(shared);
		expect(renderer.msaaDepthTexture).toBeNull();
		expect(mine.depthTexture).toEqual({
			width: 48,
			height: 24,
			sampleCount: 1,
		});
		expect(mine.msaaDepthTexture.sampleCount).toBe(4);
		// the same size again makes nothing
		renderer.createDepthTexture(48, 24, 1);
		expect(created).toHaveLength(3);
		renderer._targetPass.end();
		// nor does the canvas's, found again
		renderer.createDepthTexture(320, 200, 1);
		expect(renderer.depthTexture).toBe(shared);
		expect(created).toHaveLength(3);
	});

	it("a post-effect pass inside it takes its size, and returns to it", () => {
		const { renderer, log, mine } = make();
		const pass = effectPass();
		renderer._targetPass.begin(mine, 0, 0, 48, 24);
		log.length = 0;
		expect(renderer.beginPostEffect(pass)).toBe(true);
		const capture = renderer.currentRenderTarget;
		expect([capture.width, capture.height]).toEqual([48, 24]);
		expect(renderer._depthOwner).toBe(mine);
		renderer.endPostEffect(pass);
		expect(log).toContain("target:mine");
		expect(log).toContain(`blit:${capture.name}:48x24`);
		expect(renderer.currentRenderTarget).toBe(mine);
		expect(renderer._renderTargetPool.depth).toBe(1);
		renderer._targetPass.end();
		expect(renderer.currentRenderTarget).toBe(renderer.screenTarget);
	});

	it("inside a post-effect pass, returns to that pass's target", () => {
		const { renderer, mine } = make();
		const pass = effectPass();
		renderer.beginPostEffect(pass);
		const capture = renderer.currentRenderTarget;
		expect([capture.width, capture.height]).toEqual([320, 200]);
		renderer._targetPass.begin(mine, 0, 0, 48, 24);
		expect(renderer._renderTargetPool.depth).toBe(2);
		renderer._targetPass.end();
		expect(renderer.currentRenderTarget).toBe(capture);
		expect(renderer._depthOwner).toBeNull();
		renderer.endPostEffect(pass);
		expect(renderer._renderTargetPool.depth).toBe(0);
	});

	it("a target lets go of its depth-stencil with the rest", () => {
		const destroyed = [];
		const texture = (label) => {
			return {
				label,
				destroy() {
					destroyed.push(label);
				},
				createView() {
					return {};
				},
			};
		};
		const target = new WebGPURenderTarget(
			{
				preferredFormat: "bgra8unorm",
				device: {
					createTexture() {
						return texture("color");
					},
				},
				retireTexture(t) {
					t.destroy();
				},
			},
			48,
			24,
		);
		target.depthTexture = texture("depth");
		target.msaaDepthTexture = texture("msaa depth");
		target.destroy();
		expect(destroyed).toEqual(["color", "depth", "msaa depth"]);
		expect(target.depthTexture).toBeNull();
		expect(target.msaaDepthTexture).toBeNull();
	});
});
