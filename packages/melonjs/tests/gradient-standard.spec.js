/**
 * Gradients as the HTML standard describes them: each case is drawn by the
 * browser's own 2D context, then by each renderer, and compared.
 */
import { describe, expect, it } from "vitest";
import { video } from "../src/index.js";
import { useGPUApp } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

const SIZE = 64;

/** `g` makes the gradients, and `set` fills with one: the rest is the same API */
const CASES = {
	"goes on past its ends, in its first and last colors": (g, set) => {
		const ramp = g.createLinearGradient(20, 0, 44, 0);
		ramp.addColorStop(0, "#ff0000");
		ramp.addColorStop(1, "#0000ff");
		set(ramp);
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"has the same color across the line between its ends": (g, set) => {
		const ramp = g.createLinearGradient(10, 10, 54, 54);
		ramp.addColorStop(0, "#ff0000");
		ramp.addColorStop(1, "#00ff00");
		set(ramp);
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"has a hard edge between two stops at the same place": (g, set) => {
		const ramp = g.createLinearGradient(0, 0, SIZE, 0);
		ramp.addColorStop(0, "#ff0000");
		ramp.addColorStop(0.5, "#ff0000");
		// between the first and the last one there: ignored
		ramp.addColorStop(0.5, "#ffffff");
		ramp.addColorStop(0.5, "#0000ff");
		ramp.addColorStop(1, "#0000ff");
		set(ramp);
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"takes its stops in any order": (g, set) => {
		const ramp = g.createLinearGradient(0, 0, 0, SIZE);
		ramp.addColorStop(1, "#0000ff");
		ramp.addColorStop(0, "#ff0000");
		ramp.addColorStop(0.5, "#00ff00");
		set(ramp);
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"does not premultiply the alpha between two stops": (g, set) => {
		const ramp = g.createLinearGradient(0, 0, SIZE, 0);
		ramp.addColorStop(0, "rgba(255, 0, 0, 1)");
		ramp.addColorStop(1, "rgba(0, 0, 255, 0)");
		set(ramp);
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"paints nothing without any stop": (g, set) => {
		set(g.createLinearGradient(0, 0, SIZE, 0));
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"paints nothing between two points that are the same": (g, set) => {
		const ramp = g.createLinearGradient(9, 9, 9, 9);
		ramp.addColorStop(0, "#ff0000");
		ramp.addColorStop(1, "#0000ff");
		set(ramp);
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"paints nothing between two circles that are the same": (g, set) => {
		const ball = g.createRadialGradient(32, 32, 9, 32, 32, 9);
		ball.addColorStop(0, "#ff0000");
		ball.addColorStop(1, "#0000ff");
		set(ball);
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"goes on around the end circle, in its last color": (g, set) => {
		const ball = g.createRadialGradient(32, 32, 4, 32, 32, 20);
		ball.addColorStop(0, "#ffff00");
		ball.addColorStop(1, "#0000ff");
		set(ball);
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"paints only the cone of two circles side by side": (g, set) => {
		const cone = g.createRadialGradient(18, 32, 5, 42, 32, 12);
		cone.addColorStop(0, "#ff0000");
		cone.addColorStop(1, "#00ff00");
		set(cone);
		g.fillRect(0, 0, SIZE, SIZE);
	},
	"stays smooth when it is scaled up a lot": (g, set) => {
		const ball = g.createRadialGradient(0, 0, 0, 0, 0, 1);
		ball.addColorStop(0, "#ffffff");
		ball.addColorStop(1, "#0000ff");
		g.translate(32, 32);
		g.scale(32, 32);
		set(ball);
		g.fillRect(-1, -1, 2, 2);
	},
	"is moved, turned and scaled with the current transform": (g, set) => {
		const ramp = g.createLinearGradient(0, 0, 10, 0);
		ramp.addColorStop(0, "#ff0000");
		ramp.addColorStop(1, "#0000ff");
		g.translate(32, 8);
		g.rotate(Math.PI / 2);
		g.scale(4, 2);
		set(ramp);
		g.fillRect(0, -10, 10, 20);
	},
};

/** what the browser draws, on black */
const reference = (draw) => {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = SIZE;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	context.fillStyle = "#000000";
	context.fillRect(0, 0, SIZE, SIZE);
	draw(context, (gradient) => {
		context.fillStyle = gradient;
	});
	return context;
};

for (const [name, backend] of [
	["Canvas", video.CANVAS],
	["WebGL", video.WEBGL],
	["WebGPU", video.WEBGPU],
]) {
	describe(`Gradient, as in the HTML standard: ${name}`, () => {
		const getApp = useGPUApp(backend, SIZE, { antiAlias: false });

		for (const [what, draw] of Object.entries(CASES)) {
			it(what, async (ctx) => {
				const app = getApp(ctx);
				const { renderer } = app;
				renderer.clear();
				renderer.save();
				renderer.resetTransform();
				renderer.clearColor("#000000", true);
				renderer.setGlobalAlpha(1);
				draw(renderer, (gradient) => {
					renderer.setColor(gradient);
				});
				renderer.restore();
				renderer.flush();
				const { data } = await grabFrame(renderer);
				const expected = reference(draw).getImageData(0, 0, SIZE, SIZE).data;
				const colorAt = (pixels, x, y) => {
					const i = (y * SIZE + x) * 4;
					return [...pixels.slice(i, i + 3)];
				};
				const isNear = (color, other, by) => {
					return color.every((value, i) => {
						return Math.abs(value - other[i]) <= by;
					});
				};
				const wrong = [];
				let compared = 0;
				for (let y = 1; y < SIZE - 1; y += 3) {
					for (let x = 1; x < SIZE - 1; x += 3) {
						const want = colorAt(expected, x, y);
						// a browser softens the edge of a shape its own way
						const isOnEdge = [
							[x - 1, y],
							[x + 1, y],
							[x, y - 1],
							[x, y + 1],
						].some(([nx, ny]) => {
							return !isNear(want, colorAt(expected, nx, ny), 40);
						});
						if (!isOnEdge) {
							const got = colorAt(data, x, y);
							compared++;
							if (!isNear(want, got, 6)) {
								wrong.push({ x, y, want, got });
							}
						}
					}
				}
				expect(compared).toBeGreaterThan(300);
				expect(wrong).toEqual([]);
			});
		}
	});
}
