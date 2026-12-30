import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import Path2D from "../src/geometries/path2d.ts";
import {
	Application,
	Ellipse,
	Gradient,
	Polygon,
	Rect,
	RoundRect,
	video,
	WebGLRenderer,
	WebGPURenderer,
} from "../src/index.js";
import GPURenderer from "../src/video/gpu/gpurenderer.ts";
import Shapes from "../src/video/gpu/shapes.ts";
import { generateRoundRect } from "../src/video/utils/tessellation.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

/** the shape and path methods, which the GPU renderers have in common */
const METHODS = [
	...["stroke", "fill", "beginPath", "closePath", "moveTo", "lineTo"],
	...["quadraticCurveTo", "bezierCurveTo", "arcTo", "rect", "roundRect"],
	...["strokeLine", "fillLine", "strokeRect", "fillRect"],
	...["strokeRoundRect", "fillRoundRect", "strokeArc", "fillArc"],
	...["strokeEllipse", "fillEllipse", "strokePolygon", "fillPolygon"],
	...["strokePoint", "fillPoint"],
];

const SQUARE = [
	{ x: 0, y: 0 },
	{ x: 10, y: 0 },
	{ x: 10, y: 10 },
	{ x: 0, y: 10 },
];

// concave: a "U", open at the top
const CUP = [
	{ x: 0, y: 0 },
	{ x: 10, y: 0 },
	{ x: 10, y: 30 },
	{ x: 30, y: 30 },
	{ x: 30, y: 0 },
	{ x: 40, y: 0 },
	{ x: 40, y: 40 },
	{ x: 0, y: 40 },
];

/** the area of a list of triangles, which counts an overlap twice */
function areaOf(verts) {
	let area = 0;
	for (let i = 0; i < verts.length; i += 3) {
		const [a, b, c] = [verts[i], verts[i + 1], verts[i + 2]];
		area += Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y));
	}
	return area / 2;
}

function boxOf(verts) {
	const xs = verts.map((v) => {
		return v.x;
	});
	const ys = verts.map((v) => {
		return v.y;
	});
	return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * What `Shapes` needs of a renderer, writing down in order what it is asked:
 * the shapes are tested without a GPU, whichever renderer is behind.
 */
function recorder({ lineWidth = 1, lineDash = [], gradient = null } = {}) {
	const log = [];
	const draws = [];
	const renderer = {
		path2D: new Path2D(),
		renderState: { lineDash },
		lineWidth,
		currentGradient: gradient,
		setBatcher(name) {
			log.push(`batcher:${name}`);
			return {
				drawVertices(topology, verts, count = verts.length, closed = []) {
					log.push(`draw:${topology}`);
					draws.push({
						topology,
						closed: [...closed],
						verts: verts.slice(0, count).map(({ x, y }) => {
							return { x, y };
						}),
					});
				},
			};
		},
		_pixelSnapBegin(...box) {
			log.push(`snap:${box.join()}`);
			return "snapped";
		},
		_pixelSnapEnd(snapped) {
			log.push(`end:${snapped}`);
		},
		translate(x, y) {
			log.push(`translate:${x + 0},${y + 0}`);
		},
		gradientMask(drawShape, ...box) {
			log.push(`mask:${box.join()}`);
			this.currentGradient = null;
			drawShape();
			this.currentGradient = gradient;
			log.push("masked");
		},
		drawImage(...args) {
			log.push(`image:${args.slice(1).join()}`);
		},
	};
	const shapes = new Shapes(renderer);
	for (const name of ["fillArc", "fillEllipse", "fillRoundRect"]) {
		renderer[name] = (...args) => {
			shapes[name](...args);
		};
	}
	return { shapes, renderer, log, draws };
}

describe("The shapes of the GPU renderers are written once", () => {
	it.for(METHODS)("%s", (name) => {
		expect(Object.hasOwn(GPURenderer.prototype, name)).toBe(true);
		expect(WebGLRenderer.prototype[name]).toBe(GPURenderer.prototype[name]);
		expect(WebGPURenderer.prototype[name]).toBe(GPURenderer.prototype[name]);
	});
});

describe("Shapes", () => {
	// each selection of a batcher is another draw to a blend mode that needs a
	// shader: selected twice, a thick outline would be mixed twice
	describe("select their batcher once", () => {
		const calls = {
			strokeLine: [0, 0, 5, 5],
			strokeRect: [0, 0, 5, 5],
			fillRect: [0, 0, 5, 5],
			strokeRoundRect: [0, 0, 5, 5, 2],
			fillRoundRect: [0, 0, 5, 5, 2],
			strokeArc: [0, 0, 5, 0, 1, false],
			fillArc: [0, 0, 5, 0, 1, false],
			strokeEllipse: [0, 0, 5, 5],
			fillEllipse: [0, 0, 5, 5],
			strokePolygon: [new Polygon(1, 2, SQUARE)],
			fillPolygon: [new Polygon(1, 2, SQUARE)],
			strokePath: [],
			fillPath: [],
		};
		it.for(Object.keys(calls))("%s", (name) => {
			const { shapes, renderer, log, draws } = recorder({ lineWidth: 4 });
			renderer.path2D.rect(0, 0, 5, 5);
			shapes[name](...calls[name]);
			expect(
				log.filter((entry) => {
					return entry.startsWith("batcher");
				}),
			).toEqual(["batcher:primitive"]);
			expect(draws.length).toBeGreaterThan(0);
			// what is moved to whole pixels is put back
			expect(
				log.filter((entry) => {
					return entry.startsWith("snap");
				}).length,
			).toBe(
				log.filter((entry) => {
					return entry === "end:snapped";
				}).length,
			);
		});
	});

	it("fillRect draws two triangles that cover the rectangle", () => {
		const { shapes, draws, log } = recorder();
		shapes.fillRect(3, 4, 20, 10);
		expect(draws).toHaveLength(1);
		expect(draws[0].topology).toBe("triangle-list");
		expect(draws[0].verts).toHaveLength(6);
		expect(boxOf(draws[0].verts)).toEqual([3, 4, 23, 14]);
		expect(areaOf(draws[0].verts)).toBe(200);
		expect(log[0]).toBe("snap:3,4,20,10");
	});

	it("fillRect takes its place from each call, not from the last", () => {
		const { shapes, draws } = recorder();
		shapes.fillRect(3, 4, 20, 10);
		shapes.fillRect(-5, 0, 2, 2);
		expect(boxOf(draws[0].verts)).toEqual([3, 4, 23, 14]);
		expect(boxOf(draws[1].verts)).toEqual([-5, 0, -3, 2]);
	});

	it("fillRect draws a gradient as the image it is baked to", () => {
		const toCanvas = vi.fn(() => {
			return { canvas: "canvas", width: 8, height: 4 };
		});
		const { shapes, renderer, log, draws } = recorder({
			gradient: { toCanvas },
		});
		shapes.fillRect(3, 4, 20, 10);
		expect(toCanvas).toHaveBeenCalledWith(renderer, 3, 4, 20, 10);
		expect(log).toEqual(["image:0,0,8,4,3,4,20,10"]);
		expect(draws).toHaveLength(0);
	});

	it("strokeRect has four sides", () => {
		const { shapes, draws, log } = recorder({ lineWidth: 6 });
		shapes.strokeRect(1, 2, 10, 20);
		expect(draws).toHaveLength(1);
		expect(draws[0].topology).toBe("line-list");
		expect(draws[0].verts).toHaveLength(8);
		expect(boxOf(draws[0].verts)).toEqual([1, 2, 11, 22]);
		expect(log[0]).toBe("snap:1,2,10,20,3");
	});

	it.for([
		["a small radius", 5, 5],
		["no radius", 0, 0],
		["a radius larger than the rectangle", 500, 10],
	])("fillRoundRect with %s", ([, radius, used]) => {
		const { shapes, draws } = recorder();
		shapes.fillRoundRect(2, 3, 40, 20, radius);
		const { verts, topology } = draws[0];
		expect(topology).toBe("triangle-list");
		const box = boxOf(verts);
		[2, 3, 42, 23].forEach((edge, i) => {
			expect(box[i]).toBeCloseTo(edge);
		});
		// the square of each corner, less the quarter disc in it
		const area = 800 - (4 - Math.PI) * used * used;
		expect(areaOf(verts)).toBeLessThanOrEqual(area + 1e-6);
		expect(areaOf(verts)).toBeGreaterThan(area * 0.97);
	});

	it.for([
		["clockwise", 0, 1, false, 1],
		["anticlockwise", 1, 0, true, 1],
		["the long way round", 0, 1, true, Math.PI * 2 - 1],
		["past a whole turn", 0, 9, false, Math.PI * 2],
	])("fillArc %s", ([, start, end, antiClockwise, sweep]) => {
		const { shapes, draws } = recorder();
		shapes.fillArc(50, 50, 20, start, end, antiClockwise);
		const area = (sweep * 400) / 2;
		expect(areaOf(draws[0].verts)).toBeLessThanOrEqual(area + 1e-6);
		expect(areaOf(draws[0].verts)).toBeGreaterThan(area * 0.97);
		// it starts where it is told: the angle in the middle is covered
		const middle = antiClockwise ? start - sweep / 2 : start + sweep / 2;
		const x = 50 + Math.cos(middle) * 20;
		const y = 50 + Math.sin(middle) * 20;
		expect(
			Math.min(
				...draws[0].verts.map((v) => {
					return Math.hypot(v.x - x, v.y - y);
				}),
			),
		).toBeLessThan(4);
	});

	it("fillArc with nothing to cover draws nothing, and moves back", () => {
		const { shapes, draws, log } = recorder();
		shapes.fillArc(50, 50, 20, 1, 1, false);
		expect(draws).toHaveLength(0);
		expect(log.at(-1)).toBe("end:snapped");
	});

	it("strokeArc and strokeEllipse stay on their curve", () => {
		const { shapes, draws, log } = recorder({ lineWidth: 2 });
		shapes.strokeArc(50, 50, 20, 0, 1, false);
		shapes.strokeEllipse(50, 50, 30, 10);
		expect(draws[0].topology).toBe("line-list");
		for (const { x, y } of draws[0].verts) {
			expect(Math.hypot(x - 50, y - 50)).toBeCloseTo(20, 3);
			expect(Math.atan2(y - 50, x - 50)).toBeLessThan(1.001);
			expect(Math.atan2(y - 50, x - 50)).toBeGreaterThan(-0.001);
		}
		expect(draws[1].topology).toBe("line-list");
		for (const { x, y } of draws[1].verts) {
			expect(((x - 50) / 30) ** 2 + ((y - 50) / 10) ** 2).toBeCloseTo(1, 3);
		}
		expect(log[0]).toBe("snap:30,30,40,40,1");
		expect(log).toContain("snap:20,40,60,20,1");
	});

	it("fillEllipse fills it with its two radii", () => {
		const { shapes, draws, log } = recorder();
		shapes.fillEllipse(50, 50, 30, 10);
		const area = Math.PI * 300;
		expect(areaOf(draws[0].verts)).toBeLessThanOrEqual(area + 1e-6);
		expect(areaOf(draws[0].verts)).toBeGreaterThan(area * 0.97);
		expect(log[0]).toBe("snap:20,40,60,20");
	});

	it("strokeLine goes from one point to the other", () => {
		const { shapes, draws, log } = recorder({ lineWidth: 4 });
		shapes.strokeLine(10, 20, 4, 25);
		expect(draws).toEqual([
			{
				topology: "line-list",
				verts: [
					{ x: 10, y: 20 },
					{ x: 4, y: 25 },
				],
				closed: [],
			},
		]);
		expect(log[0]).toBe("snap:4,20,6,5,2");
	});

	it("a dashed line, outline or path has its gaps", () => {
		const { shapes, renderer, draws } = recorder({ lineDash: [2, 3] });
		const dashes = [
			{ x: 0, y: 0 },
			{ x: 2, y: 0 },
			{ x: 5, y: 0 },
			{ x: 7, y: 0 },
		];
		shapes.strokeLine(0, 0, 10, 0);
		expect(draws[0].verts).toEqual(dashes);
		shapes.strokePolygon(new Polygon(0, 0, SQUARE));
		expect(draws[1].verts.slice(0, 4)).toEqual(dashes);
		// two dashes on each of the four sides
		expect(draws[1].verts).toHaveLength(16);
		renderer.path2D.beginPath();
		renderer.path2D.moveTo(0, 0);
		renderer.path2D.lineTo(10, 0);
		shapes.strokePath();
		expect(draws[2].verts).toEqual(dashes);
	});

	it.for([
		["strokeRect", [0, 0, 10, 10]],
		["strokeRoundRect", [0, 0, 10, 10, 0]],
		["strokeEllipse", [0, 0, 10, 10]],
		["strokeArc", [0, 0, 10, 0, 4, false]],
	])("%s has its gaps too", ([name, args]) => {
		const lengthOf = ({ verts }) => {
			let length = 0;
			for (let i = 0; i < verts.length; i += 2) {
				length += Math.hypot(
					verts[i + 1].x - verts[i].x,
					verts[i + 1].y - verts[i].y,
				);
			}
			return length;
		};
		const plain = recorder();
		plain.shapes[name](...args);
		const dashed = recorder({ lineDash: [1, 3] });
		dashed.shapes[name](...args);
		expect(dashed.draws[0].topology).toBe("line-list");
		// one part in four is drawn
		expect(lengthOf(dashed.draws[0]) / lengthOf(plain.draws[0])).toBeCloseTo(
			0.25,
			1,
		);
	});

	it("strokePolygon closes the outline", () => {
		const { shapes, draws, log } = recorder({ lineWidth: 4 });
		shapes.strokePolygon(new Polygon(100, 50, SQUARE));
		expect(draws).toHaveLength(1);
		expect(draws[0].topology).toBe("line-list");
		expect(draws[0].verts).toHaveLength(8);
		expect(draws[0].verts.at(-1)).toEqual({ x: 0, y: 0 });
		// moved to the polygon, then back
		expect(log[0]).toBe("translate:100,50");
		expect(log[1]).toBe("snap:0,0,10,10,2");
		expect(log.at(-1)).toBe("translate:-100,-50");
	});

	it.for([
		["strokeRect", [0, 0, 10, 10], true],
		["strokeRoundRect", [0, 0, 10, 10, 2], true],
		["strokePolygon", [new Polygon(0, 0, SQUARE)], true],
		["strokeArc", [0, 0, 10, 0, 4, false], false],
	])("%s says whether its outline is closed", ([name, args, closed]) => {
		const { shapes, draws } = recorder({ lineWidth: 4 });
		shapes[name](...args);
		expect(draws[0].closed).toEqual(closed ? [0, draws[0].verts.length] : []);
	});

	it("strokePolygon does not close it twice", () => {
		const { shapes, draws } = recorder({ lineWidth: 4 });
		shapes.strokePolygon(new Polygon(0, 0, [...SQUARE, { x: 0, y: 0 }]));
		expect(draws[0].verts).toHaveLength(8);
	});

	it("fillPolygon fills a concave polygon, and leaves its points alone", () => {
		const { shapes, draws, log } = recorder();
		const cup = new Polygon(100, 50, CUP);
		const before = JSON.stringify(cup.points);
		shapes.fillPolygon(cup);
		// without the 20 x 30 opening
		expect(areaOf(draws[0].verts)).toBeCloseTo(1600 - 600);
		expect(JSON.stringify(cup.points)).toBe(before);
		expect(log).toEqual([
			"batcher:primitive",
			"translate:100,50",
			"snap:0,0,40,40",
			"draw:triangle-list",
			"end:snapped",
			"translate:-100,-50",
		]);
	});

	it("fillPolygon after a larger one only draws its own points", () => {
		const { shapes, draws } = recorder();
		shapes.fillPolygon(new Polygon(0, 0, CUP));
		shapes.fillPolygon(new Polygon(0, 0, SQUARE));
		expect(draws[1].verts).toHaveLength(6);
		expect(areaOf(draws[1].verts)).toBe(100);
	});

	it("fillPath fills the current path, strokePath draws its lines", () => {
		const { shapes, renderer, draws } = recorder();
		renderer.path2D.rect(1, 2, 10, 20);
		shapes.strokePath();
		shapes.fillPath();
		expect(draws[0].topology).toBe("line-list");
		expect(boxOf(draws[0].verts)).toEqual([1, 2, 11, 22]);
		expect(draws[1].topology).toBe("triangle-list");
		expect(areaOf(draws[1].verts)).toBeCloseTo(200);
	});

	describe("mask a gradient with the shape, over its own box", () => {
		const gradient = {};
		it.for([
			["fillArc", [50, 40, 10, 0, 3, false], "mask:40,30,20,20"],
			["fillEllipse", [50, 40, 10, 5], "mask:40,35,20,10"],
			["fillRoundRect", [5, 6, 30, 20, 4], "mask:5,6,30,20"],
			["fillPolygon", [new Polygon(100, 50, SQUARE)], "mask:0,0,10,10"],
		])("%s", ([name, args, mask]) => {
			const { shapes, renderer, log, draws } = recorder({ gradient });
			shapes[name](...args);
			const plain = recorder();
			plain.shapes[name](...args);
			// drawn once, inside the mask, as it is in a plain color
			expect(draws).toEqual(plain.draws);
			expect(log).toContain(mask);
			expect(log.indexOf("draw:triangle-list")).toBeGreaterThan(
				log.indexOf(mask),
			);
			expect(log.indexOf("draw:triangle-list")).toBeLessThan(
				log.indexOf("masked"),
			);
			expect(renderer.currentGradient).toBe(gradient);
		});

		it("which a polygon does on whole pixels, mask and fill alike", () => {
			const { shapes, log } = recorder({ gradient });
			shapes.fillPolygon(new Polygon(100, 50, SQUARE));
			expect(log).toEqual([
				"translate:100,50",
				"snap:0,0,10,10",
				"mask:0,0,10,10",
				"batcher:primitive",
				"draw:triangle-list",
				"masked",
				"end:snapped",
				"translate:-100,-50",
			]);
		});
	});
});

describe("generateRoundRect", () => {
	it("covers the cross and the corners once", () => {
		const verts = generateRoundRect(10, 20, 100, 60, 15, 64);
		const area = 6000 - (4 - Math.PI) * 225;
		expect(areaOf(verts)).toBeCloseTo(area, 0);
		// 3 rectangles, and 4 corners of 64 triangles
		expect(verts).toHaveLength(3 * 6 + 4 * 64 * 3);
		// nothing sticks out of a rounded corner
		for (const { x, y } of verts) {
			const dx = Math.max(25 - x, 0, x - 95);
			const dy = Math.max(35 - y, 0, y - 65);
			expect(Math.hypot(dx, dy)).toBeLessThan(15 + 1e-6);
		}
	});
});

describe.for(GPU_BACKENDS)("Shapes on screen, %s", ([, backend]) => {
	const SIZE = 64;
	const get = useGPUBackend(backend, SIZE, {
		failIfMajorPerformanceCaveat: false,
		antiAlias: false,
	});

	/** draw on black, and tell which of the points given are lit */
	async function lit(renderer, draw, points, paint = "#ffffff") {
		renderer.save();
		renderer.setProjection(renderer.projectionMatrix);
		renderer.clearColor("#000000", true);
		renderer.setColor(paint);
		draw(renderer);
		renderer.restore();
		renderer.lineWidth = 1;
		renderer.setLineDash([]);
		const { data } = await grabFrame(renderer);
		return points.map(([x, y]) => {
			const i = (y * SIZE + x) * 4;
			return data[i] + data[i + 1] + data[i + 2] > 60;
		});
	}

	function gradient() {
		const paint = new Gradient("linear", [0, 0, SIZE, 0]);
		paint.addColorStop(0, "#ff0000");
		paint.addColorStop(1, "#0000ff");
		return paint;
	}

	// what to draw, a point it covers and one it leaves
	const FILLS = {
		fillRect: [
			[8, 8, 40, 20],
			[
				[10, 10],
				[60, 10],
			],
		],
		fillRoundRect: [
			[8, 8, 40, 40, 16],
			[
				[28, 10],
				[10, 10],
			],
		],
		fillEllipse: [
			[32, 32, 24, 10],
			[
				[12, 32],
				[12, 24],
			],
		],
		fillArc: [
			[32, 32, 24, 0, Math.PI / 2],
			[
				[40, 40],
				[24, 24],
			],
		],
		fillPolygon: [
			[new Polygon(8, 8, CUP)],
			[
				[12, 12],
				[28, 12],
			],
		],
	};
	for (const [name, [args, points]] of Object.entries(FILLS)) {
		it.for(["a color", "a gradient"])(`${name} with %s`, async (paint, ctx) => {
			const renderer = get(ctx);
			const draw = () => {
				renderer[name](...args);
			};
			expect(
				await lit(
					renderer,
					draw,
					points,
					paint === "a color" ? "#ffffff" : gradient(),
				),
			).toEqual([true, false]);
		});
	}

	it("an outline leaves the middle empty, unless asked to fill", async (ctx) => {
		const renderer = get(ctx);
		const points = [
			[8, 28],
			[28, 28],
		];
		const calls = [
			["strokeRect", 8, 8, 40, 40],
			["strokeRoundRect", 8, 8, 40, 40, 8],
			["strokeEllipse", 28, 28, 20, 20],
			["strokeArc", 28, 28, 20, 0, Math.PI * 2, false],
			["strokePolygon", new Rect(8, 8, 40, 40)],
		];
		for (const [name, ...args] of calls) {
			for (const fill of [false, true]) {
				const draw = () => {
					renderer.lineWidth = 4;
					renderer[name](...args, fill);
				};
				expect([name, fill, await lit(renderer, draw, points)]).toEqual([
					name,
					fill,
					[true, fill],
				]);
			}
		}
	});

	it("stroke() and fill() draw a shape object, or the current path", async (ctx) => {
		const renderer = get(ctx);
		const points = [
			[9, 28],
			[28, 28],
		];
		const objects = [
			new Rect(8, 8, 40, 40),
			new RoundRect(8, 8, 40, 40, 6),
			new Ellipse(28, 28, 40, 40),
			undefined,
		];
		for (const object of objects) {
			const path = () => {
				renderer.lineWidth = 4;
				renderer.beginPath();
				renderer.rect(8, 8, 40, 40);
			};
			const outline = await lit(
				renderer,
				() => {
					path();
					renderer.stroke(object);
				},
				points,
			);
			const filled = await lit(
				renderer,
				() => {
					path();
					renderer.fill(object);
				},
				points,
			);
			expect(outline).toEqual([true, false]);
			expect(filled).toEqual([true, true]);
		}
	});

	// the browser's own drawing of the same path is the reference
	it.for([
		[
			"moveTo, lineTo, closePath",
			(to) => {
				to.moveTo(8, 8);
				to.lineTo(50, 12);
				to.lineTo(20, 50);
				to.closePath();
			},
		],
		[
			"quadraticCurveTo",
			(to) => {
				to.moveTo(6, 50);
				to.quadraticCurveTo(32, -30, 58, 50);
				to.closePath();
			},
		],
		[
			"bezierCurveTo",
			(to) => {
				to.moveTo(8, 40);
				to.bezierCurveTo(8, 4, 56, 4, 40, 56);
				to.closePath();
			},
		],
		[
			"arcTo",
			(to) => {
				to.moveTo(8, 8);
				to.arcTo(56, 8, 56, 56, 30);
				to.lineTo(56, 56);
				to.closePath();
			},
		],
		[
			"rect",
			(to) => {
				to.rect(8, 12, 40, 20);
			},
		],
		[
			"roundRect",
			(to) => {
				to.roundRect(8, 8, 48, 40, 18);
			},
		],
	])("%s follow the browser, filled and stroked", async ([, path], ctx) => {
		const renderer = get(ctx);
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = SIZE;
		const context = canvas.getContext("2d", { willReadFrequently: true });
		context.fillStyle = context.strokeStyle = "#ffffff";
		context.lineWidth = 3;
		const all = [];
		for (let i = 0; i < SIZE * SIZE; i++) {
			all.push([i % SIZE, Math.floor(i / SIZE)]);
		}
		for (const operation of ["fill", "stroke"]) {
			context.clearRect(0, 0, SIZE, SIZE);
			context.beginPath();
			path(context);
			context[operation]();
			const { data } = context.getImageData(0, 0, SIZE, SIZE);
			const drawn = await lit(
				renderer,
				() => {
					renderer.lineWidth = 3;
					renderer.beginPath();
					path(renderer);
					renderer[operation]();
				},
				all,
			);
			let covered = 0;
			let wrong = 0;
			for (let i = 0; i < all.length; i++) {
				const alpha = data[i * 4 + 3];
				covered += drawn[i] ? 1 : 0;
				// the edge itself is smoothed by the browser, and not here
				if ((alpha === 255 && !drawn[i]) || (alpha === 0 && drawn[i])) {
					wrong++;
				}
			}
			expect(covered).toBeGreaterThan(200);
			expect([operation, wrong / covered < 0.04, wrong]).toEqual([
				operation,
				true,
				wrong,
			]);
		}
	});

	it("strokeArc asked to fill turns the way it is told", async (ctx) => {
		const renderer = get(ctx);
		const points = [
			[40, 40],
			[20, 20],
		];
		for (const antiClockwise of [false, true]) {
			const draw = () => {
				renderer.strokeArc(32, 32, 24, 0, Math.PI / 2, antiClockwise, true);
			};
			expect(await lit(renderer, draw, points)).toEqual([
				!antiClockwise,
				antiClockwise,
			]);
		}
	});

	it("restore() brings back the gradient, or the plain color", async (ctx) => {
		const renderer = get(ctx);
		const sides = async (before, during) => {
			renderer.save();
			renderer.setProjection(renderer.projectionMatrix);
			renderer.clearColor("#000000", true);
			renderer.setColor(before);
			renderer.save();
			renderer.setColor(during);
			renderer.restore();
			renderer.fillRect(0, 0, SIZE, SIZE);
			renderer.fillEllipse(32, 32, 20, 20);
			renderer.restore();
			const { data } = await grabFrame(renderer);
			return [2, SIZE - 3].map((x) => {
				const i = (32 * SIZE + x) * 4;
				return ["red", "green", "blue"][
					[...data.slice(i, i + 3)].indexOf(Math.max(...data.slice(i, i + 3)))
				];
			});
		};
		expect(await sides(gradient(), "#00ff00")).toEqual(["red", "blue"]);
		expect(await sides("#00ff00", gradient())).toEqual(["green", "green"]);
	});

	it("a method that a game replaces is the one the others call", (ctx) => {
		const renderer = get(ctx);
		const fillRect = vi.spyOn(renderer, "fillRect");
		const strokeLine = vi.spyOn(renderer, "strokeLine");
		renderer.strokeRect(1, 2, 3, 4, true);
		renderer.fill(new Rect(5, 6, 7, 8));
		renderer.fillPoint(9, 9);
		renderer.fillLine(1, 2, 3, 4);
		expect(fillRect.mock.calls).toEqual([
			[1, 2, 3, 4],
			[5, 6, 7, 8],
		]);
		expect(strokeLine.mock.calls).toEqual([
			[9, 9, 10, 10],
			[1, 2, 3, 4],
		]);
		fillRect.mockRestore();
		strokeLine.mockRestore();
		renderer.flush();
	});

	it("a thick outline is mixed once by a blend mode that needs a shader", async (ctx) => {
		const renderer = get(ctx);
		const spy = vi.spyOn(renderer._advancedBlend, "close");
		renderer.save();
		renderer.setProjection(renderer.projectionMatrix);
		renderer.clearColor("#404040", true);
		renderer.setColor("#ffffff");
		renderer.setBlendMode("difference");
		renderer.lineWidth = 6;
		renderer.strokePolygon(new Polygon(12, 12, CUP));
		renderer.setBlendMode("normal");
		renderer.flush();
		renderer.restore();
		renderer.lineWidth = 1;
		const { data } = await grabFrame(renderer);
		expect(spy).toHaveBeenCalledTimes(1);
		spy.mockRestore();
		// white less the grey behind, on a join and along a side alike
		for (const [x, y] of [
			[12, 12],
			[12, 30],
		]) {
			expect(data[(y * SIZE + x) * 4]).toBeCloseTo(255 - 64, -1);
		}
	});
});

describe.for(GPU_BACKENDS)(
	"Outlines and paths like Canvas, %s",
	([, backend]) => {
		const SIZE = 128;
		const get = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});
		let canvas;

		beforeAll(async () => {
			canvas = new Application(SIZE, SIZE, {
				parent: "screen",
				renderer: video.CANVAS,
				consoleHeader: false,
			});
			await canvas.init();
		});

		afterAll(() => {
			canvas?.destroy();
		});

		const OUTLINES = {
			strokeLine: [10, 20, 118, 100],
			strokeRect: [16, 16, 96, 90],
			strokeRoundRect: [16, 16, 96, 90, 28],
			strokeEllipse: [64, 64, 50, 34],
			strokeArc: [64, 64, 48, 0.5, 5, false],
			strokePolygon: [
				new Polygon(16, 16, [
					{ x: 0, y: 0 },
					{ x: 96, y: 10 },
					{ x: 50, y: 90 },
				]),
			],
		};
		/** the same drawing by Canvas and by the backend, as pixels */
		const both = async (ctx, draw) => {
			const frames = [];
			for (const renderer of [canvas.renderer, get(ctx)]) {
				renderer.save();
				if (renderer !== canvas.renderer) {
					renderer.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
					renderer.setProjection(renderer.projectionMatrix);
				}
				renderer.clearColor("#000000", true);
				draw(renderer);
				renderer.lineWidth = 1;
				renderer.restore();
				const { data } = await grabFrame(renderer);
				frames.push((x, y) => {
					return [...data.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)];
				});
			}
			return frames;
		};

		it("a path is filled with a gradient, holes left out", async (ctx) => {
			const frames = await both(ctx, (renderer) => {
				const paint = renderer.createLinearGradient(14, 0, 114, 0);
				paint.addColorStop(0, "#ff0000");
				paint.addColorStop(1, "#0000ff");
				renderer.setColor(paint);
				renderer.beginPath();
				renderer.path2D.arc(64, 64, 50, 0, Math.PI * 2);
				renderer.path2D.moveTo(84, 64);
				renderer.path2D.arc(64, 64, 20, 0, Math.PI * 2, true);
				renderer.fill();
			});
			for (const at of frames) {
				const [red, , blue] = at(20, 64);
				expect(red).toBeGreaterThan(200);
				expect(blue).toBeLessThan(55);
				const [red2, , blue2] = at(108, 64);
				expect(red2).toBeLessThan(55);
				expect(blue2).toBeGreaterThan(200);
				expect(at(64, 64)).toEqual([0, 0, 0]);
				expect(at(4, 4)).toEqual([0, 0, 0]);
			}
		});

		it("a path is filled with a color again after a gradient", async (ctx) => {
			const frames = await both(ctx, (renderer) => {
				const paint = renderer.createLinearGradient(0, 0, 128, 0);
				paint.addColorStop(0, "#ff0000");
				paint.addColorStop(1, "#ff0000");
				for (const [color, y] of [
					[paint, 10],
					["#00ff00", 70],
				]) {
					renderer.setColor(color);
					renderer.beginPath();
					renderer.path2D.rect(20, y, 80, 40);
					renderer.fill();
				}
			});
			for (const at of frames) {
				expect(at(60, 30)).toEqual([255, 0, 0]);
				expect(at(60, 90)).toEqual([0, 255, 0]);
			}
		});

		it("nothing is drawn of an empty path with a gradient", async (ctx) => {
			const [, at] = await both(ctx, (renderer) => {
				const paint = renderer.createLinearGradient(0, 0, 128, 0);
				paint.addColorStop(0, "#ff0000");
				paint.addColorStop(1, "#ff0000");
				renderer.setColor(paint);
				renderer.beginPath();
				renderer.fill();
			});
			expect(at(64, 64)).toEqual([0, 0, 0]);
		});

		it("closePath() closes a path made on path2D", async (ctx) => {
			const frames = await both(ctx, (renderer) => {
				renderer.setColor("#ffffff");
				renderer.lineWidth = 6;
				renderer.beginPath();
				renderer.path2D.moveTo(20, 20);
				renderer.path2D.lineTo(108, 20);
				renderer.path2D.lineTo(108, 108);
				renderer.closePath();
				renderer.stroke();
			});
			for (const at of frames) {
				// the middle of the side that closes it
				expect(at(64, 64)[0]).toBeGreaterThan(200);
				expect(at(40, 90)[0]).toBe(0);
			}
		});

		it("a thick polygon has its first corner, like the others", async (ctx) => {
			for (const renderer of [canvas.renderer, get(ctx)]) {
				renderer.save();
				if (renderer !== canvas.renderer) {
					renderer.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
					renderer.setProjection(renderer.projectionMatrix);
				}
				renderer.clearColor("#000000", true);
				renderer.setColor("#ffffff");
				renderer.lineWidth = 12;
				renderer.strokePolygon(new Rect(20, 20, 80, 80));
				renderer.lineWidth = 1;
				renderer.restore();
				const { data } = await grabFrame(renderer);
				for (const [x, y] of [
					[17, 17],
					[102, 17],
					[102, 102],
					[17, 102],
				]) {
					expect(data[(y * SIZE + x) * 4]).toBeGreaterThan(200);
				}
			}
		});

		it.for(["round", "bevel", "miter"])(
			"a path has its corners too, %s, and is as light everywhere",
			async (join, ctx) => {
				const frames = await both(ctx, (renderer) => {
					renderer.setColor("rgba(255, 255, 255, 0.5)");
					renderer.lineWidth = 14;
					renderer.lineJoin = join;
					renderer.beginPath();
					renderer.path2D.moveTo(24, 24);
					renderer.path2D.lineTo(104, 24);
					renderer.path2D.lineTo(64, 104);
					renderer.closePath();
					renderer.stroke();
				});
				let drawn = 0;
				let wrong = 0;
				for (let y = 0; y < SIZE; y++) {
					for (let x = 0; x < SIZE; x++) {
						const [expected] = frames[0](x, y);
						const [actual] = frames[1](x, y);
						drawn += expected > 120 ? 1 : 0;
						wrong += Math.abs(expected - actual) > 100 ? 1 : 0;
						// nothing is drawn twice
						expect(actual).toBeLessThan(135);
					}
				}
				expect(drawn).toBeGreaterThan(2500);
				expect(wrong / drawn).toBeLessThan(0.02);
			},
		);

		it("a path of several parts, dashed, open and closed", async (ctx) => {
			const frames = await both(ctx, (renderer) => {
				renderer.setColor("#ffffff");
				renderer.lineWidth = 10;
				renderer.setLineDash([17, 9]);
				renderer.beginPath();
				renderer.path2D.rect(12, 12, 40, 30);
				renderer.path2D.moveTo(70, 20);
				renderer.path2D.lineTo(110, 20);
				renderer.path2D.lineTo(110, 60);
				// back at its start, and left open
				renderer.path2D.moveTo(20, 70);
				renderer.path2D.lineTo(80, 70);
				renderer.path2D.lineTo(50, 112);
				renderer.path2D.lineTo(20, 70);
				renderer.stroke();
				renderer.setLineDash([]);
			});
			let drawn = 0;
			let wrong = 0;
			for (let y = 0; y < SIZE; y++) {
				for (let x = 0; x < SIZE; x++) {
					const [expected] = frames[0](x, y);
					drawn += expected > 230 ? 1 : 0;
					wrong += Math.abs(expected - frames[1](x, y)[0]) > 200 ? 1 : 0;
				}
			}
			expect(drawn).toBeGreaterThan(1200);
			expect(wrong / drawn).toBeLessThan(0.03);
		});

		it.for([1, 1.3, 1.5, 2, 5, 10, 20])(
			"cuts the same corners as Canvas with a miterLimit of %d",
			async (limit, ctx) => {
				const frames = await both(ctx, (renderer) => {
					renderer.setColor("#ffffff");
					renderer.lineWidth = 8;
					renderer.miterLimit = limit;
					renderer.beginPath();
					// a right angle (1.41), then sharper ones (about 2.2 and 12)
					renderer.path2D.moveTo(12, 60);
					renderer.path2D.lineTo(12, 12);
					renderer.path2D.lineTo(60, 12);
					renderer.path2D.moveTo(20, 118);
					renderer.path2D.lineTo(45, 68);
					renderer.path2D.lineTo(70, 118);
					renderer.path2D.moveTo(98, 118);
					renderer.path2D.lineTo(103, 60);
					renderer.path2D.lineTo(108, 118);
					renderer.stroke();
				});
				let drawn = 0;
				let wrong = 0;
				for (let y = 0; y < SIZE; y++) {
					for (let x = 0; x < SIZE; x++) {
						const [expected] = frames[0](x, y);
						drawn += expected > 230 ? 1 : 0;
						wrong += Math.abs(expected - frames[1](x, y)[0]) > 200 ? 1 : 0;
					}
				}
				expect(drawn).toBeGreaterThan(1200);
				expect(wrong).toBeLessThan(6);
			},
		);

		it("save() and restore() keep the join", (ctx) => {
			const renderer = get(ctx);
			expect(renderer.lineJoin).toBe("miter");
			renderer.save();
			renderer.lineJoin = "round";
			renderer.restore();
			expect(renderer.lineJoin).toBe("miter");
		});

		it.for(
			Object.keys(OUTLINES).flatMap((name) => {
				return ["round", "bevel", "miter"].flatMap((join) => {
					return [[22, 14], [9], []].map((dash) => {
						return [name, join, dash];
					});
				});
			}),
		)("%s, %s, %o", async ([name, join, dash], ctx) => {
			const frames = [];
			for (const renderer of [canvas.renderer, get(ctx)]) {
				renderer.save();
				if (renderer !== canvas.renderer) {
					renderer.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
					renderer.setProjection(renderer.projectionMatrix);
				}
				renderer.clearColor("#000000", true);
				renderer.setColor("#ffffff");
				renderer.lineWidth = 8;
				renderer.lineJoin = join;
				renderer.setLineDash(dash);
				renderer[name](...OUTLINES[name]);
				renderer.setLineDash([]);
				renderer.lineWidth = 1;
				renderer.restore();
				frames.push((await grabFrame(renderer)).data);
			}
			let drawn = 0;
			let wrong = 0;
			for (let i = 0; i < frames[0].length; i += 4) {
				drawn += frames[0][i] > 230 ? 1 : 0;
				// clearly there on one and not on the other, past the edges
				wrong += Math.abs(frames[0][i] - frames[1][i]) > 200 ? 1 : 0;
			}
			expect(drawn).toBeGreaterThan(300);
			expect(wrong / drawn).toBeLessThan(0.04);
		});
	},
);
