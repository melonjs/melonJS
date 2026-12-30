/**
 * Curves are drawn as lines, short enough not to be seen: also when they are
 * scaled up, or seen by a camera that zooms in. Each shape is drawn by the
 * browser's own 2D context, then by each renderer, and compared.
 */
import { describe, expect, it } from "vitest";
import Path2D from "../src/geometries/path2d.ts";
import { Matrix3d, video } from "../src/index.js";
import { useGPUApp } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

const SIZE = 128;
const TAU = Math.PI * 2;

/**
 * Each draws around (0, 0), within 4 units: with a renderer, and natively. Their
 * edges are on whole pixels, where the renderers would place them otherwise.
 */
const SHAPES = {
	fillEllipse: [
		(r) => {
			r.fillEllipse(0, 0, 3.5, 2.5);
		},
		(c) => {
			c.ellipse(0, 0, 3.5, 2.5, 0, 0, TAU);
		},
	],
	"fillArc, a whole circle": [
		(r) => {
			r.fillArc(0, 0, 3.5, 0, TAU);
		},
		(c) => {
			c.arc(0, 0, 3.5, 0, TAU);
		},
	],
	fillRoundRect: [
		(r) => {
			r.fillRoundRect(-3.5, -3, 7, 6, 2.8);
		},
		(c) => {
			c.roundRect(-3.5, -3, 7, 6, 2.8);
		},
	],
	"an arc of a path": [
		(r) => {
			r.path2D.beginPath();
			r.path2D.arc(0, 0, 3.5, 0, TAU);
			r.fill();
		},
		(c) => {
			c.arc(0, 0, 3.5, 0, TAU);
		},
	],
	"the curves of a path": [
		(r) => {
			r.path2D.beginPath();
			r.path2D.moveTo(-3.5, 0);
			r.path2D.quadraticCurveTo(-3.5, -3.5, 0, -3.5);
			r.path2D.bezierCurveTo(5, -3.5, 5, 3.5, 0, 3.5);
			r.path2D.arcTo(-3.5, 3.5, -3.5, 0, 3.5);
			r.path2D.closePath();
			r.fill();
		},
		(c) => {
			c.moveTo(-3.5, 0);
			c.quadraticCurveTo(-3.5, -3.5, 0, -3.5);
			c.bezierCurveTo(5, -3.5, 5, 3.5, 0, 3.5);
			c.arcTo(-3.5, 3.5, -3.5, 0, 3.5);
			c.closePath();
		},
	],
	"an arc of an SVG path": [
		(r) => {
			r.path2D.beginPath();
			r.path2D.parseSVGPath("M -3.5 0 A 3.5 2.5 0 0 1 3.5 0 L 0 3 Z");
			r.fill();
		},
		(c) => {
			c.moveTo(-3.5, 0);
			c.ellipse(0, 0, 3.5, 2.5, 0, Math.PI, TAU);
			c.lineTo(0, 3);
			c.closePath();
		},
	],
};

const reference = (draw) => {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = SIZE;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	context.fillStyle = "#000000";
	context.fillRect(0, 0, SIZE, SIZE);
	context.translate(SIZE / 2, SIZE / 2);
	context.scale(16, 16);
	context.fillStyle = "#ffffff";
	context.beginPath();
	draw(context);
	context.fill();
	return context.getImageData(0, 0, SIZE, SIZE).data;
};

/** how many points are on a curve of that path */
const pointsOf = (path) => {
	path.beginPath();
	path.arc(0, 0, 10, 0, TAU);
	return path.points.length;
};

for (const [name, backend] of [
	["Canvas", video.CANVAS],
	["WebGL", video.WEBGL],
	["WebGPU", video.WEBGPU],
]) {
	describe(`curves scaled up: ${name}`, () => {
		const getApp = useGPUApp(backend, SIZE, { antiAlias: false });

		/** runs with nothing but black, and a transform to be set */
		const start = (renderer) => {
			renderer.clear();
			renderer.save();
			renderer.resetTransform();
			renderer.clearColor("#000000", true);
			renderer.setGlobalAlpha(1);
			renderer.setColor("#ffffff");
		};

		const compare = async (renderer, native) => {
			renderer.flush();
			const { data } = await grabFrame(renderer);
			const expected = reference(native);
			let wrong = 0;
			let inside = 0;
			for (let i = 0; i < data.length; i += 4) {
				inside += expected[i] > 127 ? 1 : 0;
				wrong += Math.abs(data[i] - expected[i]) > 160 ? 1 : 0;
			}
			expect(inside).toBeGreaterThan(2000);
			// the pixels a rounding may turn on or off
			expect(wrong).toBeLessThan(20);
		};

		for (const [what, [draw, native]] of Object.entries(SHAPES)) {
			it(`${what} stays round`, async (ctx) => {
				const { renderer } = getApp(ctx);
				start(renderer);
				renderer.translate(SIZE / 2, SIZE / 2);
				renderer.scale(16, 16);
				draw(renderer);
				renderer.restore();
				await compare(renderer, native);
			});
		}

		it("a circle stays round under a camera that zooms in", async (ctx) => {
			const { renderer } = getApp(ctx);
			const before = renderer.projectionMatrix.clone();
			start(renderer);
			// 16 pixels for each unit, (0, 0) in the middle
			renderer.setProjection(new Matrix3d().ortho(-4, 4, 4, -4, -1, 1));
			renderer.fillArc(0, 0, 3, 0, TAU);
			renderer.flush();
			renderer.setProjection(before);
			renderer.restore();
			await compare(renderer, (c) => {
				c.arc(0, 0, 3, 0, TAU);
			});
		});

		it("a curve has as many points as before unless it is scaled up", (ctx) => {
			const { renderer } = getApp(ctx);
			const plain = pointsOf(new Path2D());
			start(renderer);
			expect(pointsOf(renderer.path2D)).toBe(plain);
			renderer.rotate(0.7);
			expect(pointsOf(renderer.path2D)).toBe(plain);
			renderer.scale(0.2, 0.2);
			expect(pointsOf(renderer.path2D)).toBe(plain);
			renderer.scale(10, 10);
			// twice the size
			expect(pointsOf(renderer.path2D)).toBeGreaterThan(plain * 1.8);
			expect(pointsOf(renderer.path2D)).toBeLessThan(plain * 2.2);
			renderer.restore();
		});

		it("the axis that is the most zoomed counts", (ctx) => {
			const { renderer } = getApp(ctx);
			const plain = pointsOf(new Path2D());
			const before = renderer.projectionMatrix.clone();
			start(renderer);
			for (const [w, h] of [
				[SIZE / 4, SIZE],
				[SIZE, SIZE / 4],
			]) {
				renderer.setProjection(new Matrix3d().ortho(0, w, h, 0, -1, 1));
				expect(pointsOf(renderer.path2D)).toBeGreaterThan(plain * 3.6);
				expect(pointsOf(renderer.path2D)).toBeLessThan(plain * 4.4);
			}
			renderer.setProjection(before);
			renderer.restore();
		});

		if (backend !== video.CANVAS) {
			it("in perspective, a curve has more points when it is near", (ctx) => {
				const { renderer } = getApp(ctx);
				const before = renderer.projectionMatrix.clone();
				start(renderer);
				renderer.setProjection(
					new Matrix3d().perspective(Math.PI / 2, 1, 0.1, 1000),
				);
				const at = (depth) => {
					renderer.save();
					renderer.transform(new Matrix3d().translate(0, 0, -depth));
					const points = pointsOf(renderer.path2D);
					renderer.restore();
					return points;
				};
				// a unit covers 64 pixels at a depth of 1
				const plain = pointsOf(new Path2D());
				expect(at(64)).toBe(plain);
				expect(at(1000)).toBe(plain);
				expect(at(16)).toBeGreaterThan(plain * 3.6);
				expect(at(16)).toBeLessThan(plain * 4.4);
				renderer.setProjection(before);
				renderer.restore();
			});
		}

		it("a curve scaled up without end has a limited number of points", (ctx) => {
			const { renderer } = getApp(ctx);
			start(renderer);
			renderer.scale(1e6, 1e6);
			expect(pointsOf(renderer.path2D)).toBeLessThan(1100);
			renderer.scale(0, 0);
			expect(pointsOf(renderer.path2D)).toBeLessThan(1100);
			renderer.restore();
		});
	});
}
