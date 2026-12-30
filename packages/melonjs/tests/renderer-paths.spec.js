/**
 * The two ways to draw a shape with a renderer: at once (`strokeArc`,
 * `fillArc`), or added to a path that is then filled or stroked (`arc`). The
 * path methods are those of the browser's own 2D context: each path is drawn by
 * one, then by each renderer, and compared.
 */
import { describe, expect, it } from "vitest";
import {
	CanvasRenderer,
	Renderer,
	video,
	WebGLRenderer,
	WebGPURenderer,
} from "../src/index.js";
import { useGPUApp } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

const SIZE = 128;
const TAU = Math.PI * 2;

const RENDERERS = [CanvasRenderer, WebGLRenderer, WebGPURenderer];

/** `g` is a renderer or a 2D context: they take the same calls */
const PATHS = {
	"a pie, from its center": (g) => {
		g.moveTo(64, 64);
		g.arc(64, 64, 40, 0.6, TAU - 0.6);
		g.closePath();
	},
	"an arc after a line, connected to it": (g) => {
		g.moveTo(10, 20);
		g.lineTo(60, 20);
		g.arc(64, 74, 36, 0, Math.PI);
	},
	"an arc drawn the other way round": (g) => {
		g.arc(64, 64, 40, 0, 1.5, true);
		g.closePath();
	},
	"an arc of more than a turn": (g) => {
		g.arc(64, 64, 40, 1, 9);
	},
	"a disc with a hole": (g) => {
		g.arc(64, 64, 50, 0, TAU);
		g.moveTo(84, 64);
		g.arc(64, 64, 20, 0, TAU, true);
	},
	"an ellipse turned round its center": (g) => {
		g.ellipse(64, 64, 50, 22, 0.7, 0, TAU);
		g.closePath();
	},
	"a part of an ellipse": (g) => {
		g.moveTo(64, 64);
		g.ellipse(64, 64, 50, 30, 0.3, 0.5, 4);
		g.closePath();
	},
	"a part of an ellipse, the other way round": (g) => {
		g.ellipse(64, 64, 50, 30, 0, 0.5, 4, true);
		g.closePath();
	},
	"a rectangle": (g) => {
		g.rect(10, 30, 80, 60);
	},
	"a rounded rectangle": (g) => {
		g.roundRect(24, 30, 80, 60, 14);
	},
	"curves, joined by an arc": (g) => {
		g.moveTo(20, 64);
		g.quadraticCurveTo(20, 20, 64, 20);
		g.bezierCurveTo(120, 20, 120, 60, 100, 70);
		g.arcTo(100, 110, 50, 110, 20);
		g.closePath();
	},
};

/** the same shape drawn at once, and as a path */
const PAIRS = {
	Rect: [
		[20, 30, 80, 60],
		(r) => {
			r.rect(20, 30, 80, 60);
		},
	],
	RoundRect: [
		[20, 30, 80, 60, 16],
		(r) => {
			r.roundRect(20, 30, 80, 60, 16);
		},
	],
	Arc: [
		[64, 64, 40, 0.5, 0.5 + TAU, false],
		(r) => {
			r.arc(64, 64, 40, 0.5, 0.5 + TAU, false);
		},
	],
	Ellipse: [
		[64, 64, 50, 30],
		(r) => {
			r.ellipse(64, 64, 50, 30, 0, 0, TAU);
			r.closePath();
		},
	],
};

const native = (paint, draw) => {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = SIZE;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	context.fillStyle = "#000000";
	context.fillRect(0, 0, SIZE, SIZE);
	context.fillStyle = context.strokeStyle = "#ffffff";
	context.lineWidth = 6;
	context.beginPath();
	draw(context);
	context[paint]();
	return context.getImageData(0, 0, SIZE, SIZE).data;
};

/** how many pixels are lit in one and not in the other */
const compare = (data, expected) => {
	let lit = 0;
	let wrong = 0;
	for (let i = 0; i < data.length; i += 4) {
		lit += expected[i] > 127 ? 1 : 0;
		wrong += Math.abs(data[i] - expected[i]) > 160 ? 1 : 0;
	}
	return { lit, wrong };
};

describe("the shape and path methods of a renderer", () => {
	it.for([
		...["fillRect", "strokeRect", "rect"],
		...["fillRoundRect", "strokeRoundRect", "roundRect"],
		...["fillArc", "strokeArc", "arc"],
		...["fillEllipse", "strokeEllipse", "ellipse"],
		...["fillPolygon", "strokePolygon"],
		...["fillLine", "strokeLine", "fillPoint", "strokePoint"],
		...["beginPath", "moveTo", "lineTo", "arcTo", "closePath"],
		...["quadraticCurveTo", "bezierCurveTo", "fill", "stroke"],
	])("%s is on the base class and on each renderer", (name) => {
		expect(Object.hasOwn(Renderer.prototype, name)).toBe(true);
		for (const { prototype } of RENDERERS) {
			expect(typeof prototype[name]).toBe("function");
		}
	});

	it.for([...["fill", "fillLine", "fillPoint", "strokePoint"]])(
		"%s is written once for the three",
		(name) => {
			for (const { prototype } of RENDERERS) {
				expect(prototype[name]).toBe(Renderer.prototype[name]);
			}
		},
	);

	it("the color and the alpha are kept in one place for both GPU renderers", () => {
		for (const name of ["setColor", "setGlobalAlpha", "getGlobalAlpha"]) {
			expect(WebGLRenderer.prototype[name]).toBe(Renderer.prototype[name]);
			expect(WebGPURenderer.prototype[name]).toBe(Renderer.prototype[name]);
		}
	});
});

for (const [name, backend] of [
	["Canvas", video.CANVAS],
	["WebGL", video.WEBGL],
	["WebGPU", video.WEBGPU],
]) {
	describe(`paths, as in the HTML standard: ${name}`, () => {
		const getApp = useGPUApp(backend, SIZE, { antiAlias: false });

		const render = async (renderer, draw) => {
			renderer.clear();
			renderer.save();
			renderer.resetTransform();
			renderer.clearColor("#000000", true);
			renderer.setGlobalAlpha(1);
			renderer.setColor("#ffffff");
			renderer.lineWidth = 6;
			draw(renderer);
			renderer.restore();
			renderer.flush();
			const { data } = await grabFrame(renderer);
			return data;
		};

		for (const [what, draw] of Object.entries(PATHS)) {
			it.for(["fill", "stroke"])(`${what}: %s`, async (paint, ctx) => {
				const { renderer } = getApp(ctx);
				const data = await render(renderer, (r) => {
					r.beginPath();
					draw(r);
					r[paint]();
				});
				const { lit, wrong } = compare(data, native(paint, draw));
				expect(lit).toBeGreaterThan(700);
				// the pixels a rounding may turn on or off, along the edges
				expect(wrong).toBeLessThan(30);
			});
		}

		for (const [shape, [args, addToPath]] of Object.entries(PAIRS)) {
			it.for(["fill", "stroke"])(
				`%s${shape}() draws what the path does`,
				async (paint, ctx) => {
					const { renderer } = getApp(ctx);
					const atOnce = await render(renderer, (r) => {
						r[paint + shape](...args);
					});
					const asPath = await render(renderer, (r) => {
						r.beginPath();
						addToPath(r);
						r[paint]();
					});
					const { lit, wrong } = compare(asPath, atOnce);
					expect(lit).toBeGreaterThan(1000);
					expect(wrong).toBeLessThan(30);
				},
			);
		}
	});
}
