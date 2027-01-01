import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	Color,
	Ellipse,
	Polygon,
	Rect,
	RoundRect,
	video,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

describe("CanvasRenderer.setMask — invert mode", () => {
	let renderer;

	let app;
	beforeAll(async () => {
		boot();
		app = new Application(100, 100, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
		renderer = app.renderer;
	});

	afterAll(() => {
		// release the WebGL context this describe owns — browsers cap
		// live contexts, and a leak surfaces as UNRELATED specs failing
		app?.destroy();
	});

	afterAll(() => {
		// reset to a clean state
		const ctx = renderer.getContext();
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(
			0,
			0,
			renderer.getCanvas().width,
			renderer.getCanvas().height,
		);
	});

	function paintWithMasks(masks) {
		const ctx = renderer.getContext();
		const canvas = renderer.getCanvas();
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);

		renderer.save();
		for (const m of masks) {
			renderer.setMask(m, true);
		}
		renderer.setColor(new Color(255, 0, 0, 1));
		renderer.fillRect(0, 0, canvas.width, canvas.height);
		renderer.clearMask();
		renderer.restore();

		return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
	}

	function alphaAt(pixels, x, y, width = 100) {
		return pixels[(y * width + x) * 4 + 3];
	}

	it("a single inverted ellipse mask cuts a hole — baseline", () => {
		const e = new Ellipse(25, 25, 30, 30);
		const px = paintWithMasks([e]);
		// inside the ellipse (center): hole → alpha 0
		expect(alphaAt(px, 25, 25)).toBe(0);
		// outside the ellipse: filled → alpha 255
		expect(alphaAt(px, 90, 90)).toBe(255);
	});

	it("two inverted ellipse masks cut two independent holes", () => {
		// two non-overlapping circles in a 100x100 canvas
		const a = new Ellipse(25, 25, 30, 30);
		const b = new Ellipse(75, 75, 30, 30);

		const px = paintWithMasks([a, b]);

		// inside circle A: hole
		expect(alphaAt(px, 25, 25)).toBe(0);
		// inside circle B: hole
		expect(alphaAt(px, 75, 75)).toBe(0);
		// outside both circles (corner): filled
		expect(alphaAt(px, 90, 10)).toBe(255);
		// in the gap between circles (~middle): filled
		expect(alphaAt(px, 50, 50)).toBe(255);
	});

	it("a rotated ellipse mask cuts the ellipse as it is drawn", () => {
		// 80 wide and 20 high, then the other way round
		const e = new Ellipse(50, 50, 80, 20).rotate(Math.PI / 2);
		const px = paintWithMasks([e]);

		expect(alphaAt(px, 50, 50)).toBe(0);
		expect(alphaAt(px, 50, 15)).toBe(0);
		expect(alphaAt(px, 50, 85)).toBe(0);
		// where it was before
		expect(alphaAt(px, 15, 50)).toBe(255);
		expect(alphaAt(px, 85, 50)).toBe(255);
	});

	it("rotated ellipse masks cut independent holes", () => {
		const a = new Ellipse(20, 20, 30, 10).rotate(Math.PI / 4);
		const b = new Ellipse(80, 20, 30, 10).rotate(-Math.PI / 4);
		const c = new Ellipse(50, 80, 30, 10).rotate(Math.PI / 2);
		const px = paintWithMasks([a, b, c]);

		expect(alphaAt(px, 28, 28)).toBe(0);
		expect(alphaAt(px, 72, 28)).toBe(0);
		expect(alphaAt(px, 50, 92)).toBe(0);
		// between the three of them
		expect(alphaAt(px, 50, 45)).toBe(255);
	});

	it("a Rect mask is clipped at its actual position (not swapped axes)", () => {
		// Use a non-square rect at an off-origin position so the bug is
		// observable: a square or origin-positioned rect would mask the swap.
		const r = new Rect(60, 10, 30, 20);
		const px = paintWithMasks([r]);

		// inside the rect (x=70, y=20): hole
		expect(alphaAt(px, 70, 20)).toBe(0);
		// at the WRONG (swapped) location (x=10, y=60): filled, not hole
		expect(alphaAt(px, 10, 60)).toBe(255);
	});

	it("three inverted masks accumulate cutouts correctly", () => {
		const a = new Ellipse(20, 20, 20, 20);
		const b = new Ellipse(50, 50, 20, 20);
		const c = new Ellipse(80, 80, 20, 20);

		const px = paintWithMasks([a, b, c]);

		expect(alphaAt(px, 20, 20)).toBe(0);
		expect(alphaAt(px, 50, 50)).toBe(0);
		expect(alphaAt(px, 80, 80)).toBe(0);
		// region outside all three
		expect(alphaAt(px, 90, 10)).toBe(255);
	});
});

/** [name, a mask from 50 to 90 across and from 30 to 70 down] */
const INNER_MASKS = [
	[
		"a Rect",
		() => {
			return new Rect(50, 30, 40, 40);
		},
	],
	[
		"a RoundRect",
		() => {
			return new RoundRect(50, 30, 40, 40, 5);
		},
	],
	[
		"a mirrored RoundRect",
		() => {
			return new RoundRect(90, 30, 40, 40, 5).scale(-1, 1);
		},
	],
	[
		"an Ellipse",
		() => {
			return new Ellipse(70, 50, 40, 40);
		},
	],
	[
		"a clockwise Polygon",
		() => {
			return new Polygon(50, 30, [0, 0, 40, 0, 40, 40, 0, 40]);
		},
	],
	[
		"a counter-clockwise Polygon",
		() => {
			return new Polygon(50, 30, [0, 40, 40, 40, 40, 0, 0, 0]);
		},
	],
];

describe.for([["Canvas", video.CANVAS], ...GPU_BACKENDS])(
	"setMask() inside another mask: %s",
	([, backend]) => {
		const getRenderer = useGPUBackend(backend, 100, {
			antiAlias: false,
			failIfMajorPerformanceCaveat: false,
		});

		/** whether each of the points is painted, under the masks `mask` sets */
		const litUnder = async (renderer, mask, points) => {
			renderer.clear();
			renderer.save();
			renderer.resetTransform();
			renderer.clearColor("#000000", true);
			renderer.setGlobalAlpha(1);
			renderer.setColor("#ffffff");
			mask(renderer);
			renderer.fillRect(0, 0, 100, 100);
			renderer.clearMask();
			renderer.restore();
			const { data, width } = await grabFrame(renderer);
			return points.map(([x, y]) => {
				return data[(y * width + x) * 4] > 127;
			});
		};

		// in the outer one only, in both, in the inner one only, in neither
		const POINTS = [
			[30, 50],
			[57, 50],
			[75, 50],
			[95, 5],
		];
		const outer = () => {
			return new RoundRect(10, 10, 55, 80, 5);
		};

		it.for(INNER_MASKS)("%s leaves what is in both", async ([, inner], ctx) => {
			const lit = await litUnder(
				getRenderer(ctx),
				(renderer) => {
					renderer.setMask(outer());
					renderer.setMask(inner());
				},
				POINTS,
			);
			expect(lit).toEqual([false, true, false, false]);
		});

		it.for(INNER_MASKS)(
			"%s, inverted, leaves what is in neither",
			async ([, inner], ctx) => {
				const lit = await litUnder(
					getRenderer(ctx),
					(renderer) => {
						renderer.setMask(outer(), true);
						renderer.setMask(inner(), true);
					},
					POINTS,
				);
				expect(lit).toEqual([false, false, false, true]);
			},
		);

		it("three leave what is in all of them", async (ctx) => {
			const lit = await litUnder(
				getRenderer(ctx),
				(renderer) => {
					renderer.setMask(new Rect(10, 10, 60, 80));
					renderer.setMask(new Rect(30, 10, 60, 80));
					renderer.setMask(new Rect(10, 40, 80, 20));
				},
				[
					[50, 50],
					[20, 50],
					[80, 50],
					[50, 20],
				],
			);
			expect(lit).toEqual([true, false, false, false]);
		});

		// the current path, when no shape is given
		const rect = (renderer, x, y, w, h) => {
			renderer.moveTo(x, y);
			renderer.lineTo(x + w, y);
			renderer.lineTo(x + w, y + h);
			renderer.lineTo(x, y + h);
			renderer.closePath();
		};

		it.for([
			["a path inside a path", false, true],
			["a path inside a path, inverted", true, true],
			// the GPU renderers read it as one path, with a hole where its
			// two parts overlap
			...(backend === video.CANVAS
				? [["a path that goes on, inverted", true, false]]
				: []),
		])("%s", async ([, invert, begin], ctx) => {
			const lit = await litUnder(
				getRenderer(ctx),
				(renderer) => {
					renderer.beginPath();
					rect(renderer, 10, 10, 55, 80);
					renderer.setMask(undefined, invert);
					if (begin) {
						renderer.beginPath();
					}
					rect(renderer, 50, 30, 40, 40);
					renderer.setMask(undefined, invert);
				},
				POINTS,
			);
			expect(lit).toEqual(
				invert ? [false, false, false, true] : [false, true, false, false],
			);
		});
	},
);
