import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
	Application,
	boot,
	Camera2d,
	Color,
	Container,
	Ellipse,
	ImageLayer,
	InvertEffect,
	Polygon,
	Rect,
	Renderable,
	RoundRect,
	video,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";

/** look at the whole canvas: the application draws frames of its own between tests */
const setView = (renderer, size) => {
	renderer.setProjection(
		renderer.projectionMatrix.ortho(0, size, size, 0, -1000, 1000),
	);
};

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
			setView(renderer, 100);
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

describe.for([
	["Canvas", video.CANVAS, false],
	...GPU_BACKENDS.flatMap(([name, backend]) => {
		return [
			[name, backend, false],
			[`${name}, antiAlias`, backend, true],
		];
	}),
])("masks of a container and its children: %s", ([, backend, antiAlias]) => {
	const SIZE = 120;
	const isCanvas = backend === video.CANVAS;
	const getRenderer = useGPUBackend(backend, SIZE, {
		antiAlias,
		failIfMajorPerformanceCaveat: false,
	});
	const made = [];
	const camera = new Camera2d(0, 0, SIZE, SIZE);

	/** a white box of 30 by 60, whose draw can be replaced */
	class Box extends Renderable {
		constructor(x, mask, paint) {
			super(x, 20, 30, 60);
			this.anchorPoint.set(0, 0);
			this.mask = mask;
			this.paint = paint;
		}

		update() {
			return true;
		}

		draw(renderer) {
			renderer.setColor("#ffffff");
			if (this.paint !== undefined) {
				this.paint(renderer, this.pos.x, this.pos.y);
			} else {
				renderer.fillRect(this.pos.x, this.pos.y, 30, 60);
			}
		}
	}

	/** keeps the top 30 pixels of its children */
	const halved = (...children) => {
		const container = new Container(0, 0, SIZE, SIZE);
		container.anchorPoint.set(0, 0);
		container.mask = new Rect(0, 0, SIZE, 50);
		children.forEach((child, i) => {
			container.addChild(child, i + 1);
		});
		return container;
	};

	const withEffects = (renderer, renderable, count) => {
		for (let i = 0; i < count; i++) {
			renderable.addPostEffect(new InvertEffect(renderer));
		}
		return renderable;
	};

	/** what an update would do: everything is on screen, and in order */
	const prepare = (renderable) => {
		renderable.inViewport = true;
		renderable.children?.sort((a, b) => {
			return b.pos.z - a.pos.z;
		});
		renderable.children?.forEach(prepare);
	};

	/** which of the points are painted, once `root` is drawn */
	const litBy = async (renderer, root, points) => {
		made.push(root);
		prepare(root);
		renderer.clear();
		renderer.save();
		renderer.resetTransform();
		setView(renderer, SIZE);
		renderer.clearColor("#000000", true);
		renderer.setGlobalAlpha(1);
		root.preDraw(renderer);
		root.draw(renderer, camera);
		root.postDraw(renderer);
		renderer.restore();
		const { data, width } = await grabFrame(renderer);
		return points
			.filter(([x, y]) => {
				return data[(y * width + x) * 4] > 127;
			})
			.map(([x, y]) => {
				return `${x},${y}`;
			});
	};

	afterEach(() => {
		for (const root of made.splice(0)) {
			root.destroy();
		}
	});

	// three boxes side by side: their top left corner, their middle line above
	// the edge of the container's mask, and below it
	const ALL = [5, 45, 85].flatMap((x) => {
		return [
			[x + 1, 21],
			[x + 15, 45],
			[x + 15, 65],
		];
	});
	// a disc in a box, which leaves its corners out
	const disc = () => {
		return new Ellipse(15, 30, 30, 60);
	};

	it("a child's mask ends with it, and the container's goes on", async (ctx) => {
		const root = halved(new Box(5, disc()), new Box(45), new Box(85));
		expect(await litBy(getRenderer(ctx), root, ALL)).toEqual([
			"20,45",
			"46,21",
			"60,45",
			"86,21",
			"100,45",
		]);
	});

	it("each child has its own mask", async (ctx) => {
		const root = halved(
			new Box(5, disc()),
			new Box(45, disc()),
			new Box(85, disc()),
		);
		expect(await litBy(getRenderer(ctx), root, ALL)).toEqual([
			"20,45",
			"60,45",
			"100,45",
		]);
	});

	it("masks end in turn, whatever their depth", async (ctx) => {
		// inside the halved one, a container that leaves out the left 40 pixels
		// of what it holds
		const inner = new Container(0, 0, SIZE, SIZE);
		inner.anchorPoint.set(0, 0);
		inner.mask = new Rect(40, 0, 80, SIZE);
		inner.addChild(new Box(45, disc()), 1);
		inner.addChild(new Box(25), 2);
		const root = halved(inner, new Box(85));
		expect(
			await litBy(getRenderer(ctx), root, [
				...ALL,
				// the second box of the inner container, out of its mask and in it
				[30, 30],
				[43, 30],
			]),
		).toEqual(["46,21", "60,45", "86,21", "100,45", "43,30"]);
	});

	it("a mask set in draw() ends there, and the container's goes on", async (ctx) => {
		const clipped = new Box(5, undefined, (renderer, x, y) => {
			renderer.setMask(new Ellipse(x + 15, y + 30, 30, 60));
			renderer.fillRect(x, y, 30, 60);
			renderer.clearMask();
		});
		const root = halved(clipped, new Box(45), new Box(85));
		expect(await litBy(getRenderer(ctx), root, ALL)).toEqual([
			"20,45",
			"46,21",
			"60,45",
			"86,21",
			"100,45",
		]);
	});

	it("an inverted mask in a masked container leaves the rest of it", async (ctx) => {
		// two of them, then one that is not
		const pierced = new Box(5, undefined, (renderer) => {
			renderer.setMask(new Rect(0, 0, 40, SIZE), true);
			renderer.setMask(new Rect(80, 0, 40, SIZE), true);
			renderer.fillRect(0, 0, SIZE, SIZE);
			renderer.setMask(new Rect(40, 0, 10, SIZE));
			renderer.setColor("#000000");
			renderer.fillRect(0, 0, SIZE, SIZE);
			renderer.clearMask();
		});
		const root = halved(pierced, new Box(85));
		expect(await litBy(getRenderer(ctx), root, ALL)).toEqual([
			"60,45",
			"86,21",
			"100,45",
		]);
	});

	it("a mask does not take the gradient or the blend mode of what is drawn", async (ctx) => {
		const painted = new Box(5, undefined, (renderer, x, y) => {
			const gradient = renderer.createLinearGradient(0, 0, SIZE, 0);
			gradient.addColorStop(0, "#ffffff").addColorStop(1, "#ffffff");
			renderer.setColor(gradient);
			renderer.setBlendMode("difference");
			renderer.setMask(new Ellipse(x + 15, y + 30, 30, 60));
			renderer.fillRect(x, y, 30, 60);
			renderer.clearMask();
		});
		const root = halved(painted, new Box(45));
		expect(await litBy(getRenderer(ctx), root, ALL)).toEqual([
			"20,45",
			"46,21",
			"60,45",
		]);
	});

	it("a shape filled with a gradient leaves the masks as they were", async (ctx) => {
		// two that overlap, in no mask, in one and in two: what comes after is
		// still masked, and not by them
		const twice = (renderer, x, y) => {
			const gradient = renderer.createLinearGradient(0, 0, SIZE, 0);
			gradient.addColorStop(0, "#ffffff").addColorStop(1, "#ffffff");
			renderer.setColor(gradient);
			renderer.fillEllipse(x + 15, y + 30, 15, 30);
			renderer.fillEllipse(x + 15, y + 30, 10, 30);
		};
		const box = (x) => {
			return new Box(x, disc(), (renderer, left, y) => {
				twice(renderer, left, y);
				renderer.setColor("#ffffff");
				renderer.fillRect(left, y, 30, 60);
			});
		};
		const renderer = getRenderer(ctx);
		const alone = new Box(5, undefined, twice);
		expect(await litBy(renderer, alone, ALL)).toEqual(["20,45", "20,65"]);
		const root = halved(new Box(5, undefined, twice), box(45), new Box(85));
		expect(await litBy(renderer, root, ALL)).toEqual([
			"20,45",
			"60,45",
			"86,21",
			"100,45",
		]);
		expect(renderer.maskLevel).toBe(0);
	});

	it("a clipping container ends its mask where it is not clipped too", async (ctx) => {
		// its mask is the whole of it, and it clips to its left half
		const clipping = new Container(5, 20, 30, 60);
		clipping.anchorPoint.set(0, 0);
		clipping.mask = new Rect(0, 0, 30, 60);
		clipping.clipping = true;
		const narrow = new Container(0, 0, 10, 60);
		narrow.anchorPoint.set(0, 0);
		narrow.clipping = true;
		narrow.mask = new Rect(0, 0, 30, 60);
		clipping.addChild(narrow);
		// drawn over the same place, in the container's mask alone
		const root = halved(clipping, new Box(5), new Box(45));
		expect(await litBy(getRenderer(ctx), root, ALL)).toEqual([
			"6,21",
			"20,45",
			"46,21",
			"60,45",
		]);
	});

	it("a mask left set by a draw() ends with what set it", async (ctx) => {
		const careless = new Box(5, disc(), (renderer, x, y) => {
			renderer.setMask(new Rect(x, 0, 20, SIZE));
			renderer.setMask(new Rect(x, 0, 18, SIZE));
			renderer.fillRect(x, y, 30, 60);
		});
		const root = halved(careless, new Box(45));
		expect(await litBy(getRenderer(ctx), root, ALL)).toEqual([
			"20,45",
			"46,21",
			"60,45",
		]);
	});

	it("a mask given or taken by a draw() applies from the next one", async (ctx) => {
		const taken = new Box(5, disc(), (renderer, x, y) => {
			taken.mask = undefined;
			renderer.fillRect(x, y, 30, 60);
		});
		const given = new Box(45, undefined, (renderer, x, y) => {
			given.mask = disc();
			renderer.fillRect(x, y, 30, 60);
		});
		const root = halved(taken, given, new Box(85));
		expect(await litBy(getRenderer(ctx), root, ALL)).toEqual([
			"20,45",
			"46,21",
			"60,45",
			"86,21",
			"100,45",
		]);
	});

	it("a frame that fails in a mask leaves none to the next", async (ctx) => {
		const renderer = getRenderer(ctx);
		const broken = new Box(5, disc(), () => {
			throw new Error("a bug in the game");
		});
		withEffects(renderer, broken, 2);
		await expect(litBy(renderer, halved(broken), ALL)).rejects.toThrow("bug");
		// what the application does as the next one starts
		renderer.reset();
		renderer.resetFrameState();
		expect(renderer.maskLevel).toBe(0);
		expect(await litBy(renderer, new Box(5), ALL)).toEqual([
			"6,21",
			"20,45",
			"20,65",
		]);
		const root = halved(new Box(5, disc()), new Box(45));
		expect(await litBy(renderer, root, ALL)).toEqual([
			"20,45",
			"46,21",
			"60,45",
		]);
	});

	it.for([0, 1, 2])(
		"an image layer with a mask and %i effects",
		async (count, ctx) => {
			const renderer = getRenderer(ctx);
			const white = count % 2 === 0 || isCanvas;
			const layer = new ImageLayer(0, 0, {
				image: solidCanvas(white ? "#ffffff" : "#000000", 64),
				name: "layer",
				repeat: "repeat",
			});
			// made as it joins a game
			layer._pattern = renderer.createPattern(layer.image, "repeat");
			layer.mask = new Rect(0, 0, 40, SIZE);
			withEffects(renderer, layer, count);
			const root = halved(layer, new Box(85));
			expect(await litBy(renderer, root, ALL)).toEqual([
				"6,21",
				"20,45",
				"86,21",
				"100,45",
			]);
		},
	);

	describe.for([1, 2, 3])("with %i effects", (count) => {
		// an even number of inversions, or on Canvas where there are none, gives
		// white back: an odd one is given black to draw
		const paint = (renderer, x, y) => {
			renderer.setColor(count % 2 === 0 || isCanvas ? "#ffffff" : "#000000");
			renderer.fillRect(x, y, 30, 60);
		};

		it("the mask of a renderable applies", async (ctx) => {
			const renderer = getRenderer(ctx);
			// twice: a single effect is captured from the second draw on
			for (let i = 0; i < 2; i++) {
				const box = withEffects(renderer, new Box(5, disc(), paint), count);
				box.postEffectNeedsCapture = true;
				expect(await litBy(renderer, box, ALL)).toEqual(["20,45", "20,65"]);
			}
		});

		it("the mask of its container applies, and goes on after it", async (ctx) => {
			const renderer = getRenderer(ctx);
			const box = withEffects(renderer, new Box(5, disc(), paint), count);
			box.postEffectNeedsCapture = true;
			const root = halved(box, new Box(45), new Box(85));
			expect(await litBy(renderer, root, ALL)).toEqual([
				"20,45",
				"46,21",
				"60,45",
				"86,21",
				"100,45",
			]);
		});

		it("masks inside a container with effects apply", async (ctx) => {
			const renderer = getRenderer(ctx);
			const group = new Container(0, 0, SIZE, SIZE);
			group.anchorPoint.set(0, 0);
			const color = (r, x, y) => {
				paint(r, x, y);
			};
			group.addChild(new Box(5, disc(), color), 1);
			group.addChild(new Box(45, undefined, color), 2);
			withEffects(renderer, group, count).postEffectNeedsCapture = true;
			const root = halved(group, new Box(85));
			expect(await litBy(renderer, root, ALL)).toEqual([
				"20,45",
				"46,21",
				"60,45",
				"86,21",
				"100,45",
			]);
		});
	});
});
