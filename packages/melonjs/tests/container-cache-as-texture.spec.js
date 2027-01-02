/**
 * `Container#cacheAsTexture`: the children of a container are drawn once into
 * a texture, and the container from it until something in it changes.
 *
 * Most scenes here are drawn twice, frame by frame, without the flag and with
 * it, by a real application, and the frames compared.
 */
import "./helpers/webgpu-globals.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Camera2d,
	Camera3d,
	Container,
	Ellipse,
	event,
	input,
	Rect,
	Renderable,
	ShaderEffect,
	Sprite,
	state,
	TileLayer,
	Tileset,
	TilesetGroup,
	video,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";

const SIZE = 128;
// the world's background: opaque, and no color of a scene
const GREY = [64, 64, 64, 255];

/**
 * What an opacity may put a channel off by: the children are rounded to 8
 * bits once in the texture, and once more on the screen.
 */
const ROUNDING = 2;

/** a rectangle of one color, that counts how often any is drawn */
class Box extends Renderable {
	static draws = 0;

	constructor(x, y, w, h, color) {
		super(x, y, w, h);
		this.anchorPoint.set(0, 0);
		this.color = color;
		// what it moves by in its update
		this.speed = 0;
	}

	update(dt) {
		if (this.speed !== 0) {
			this.pos.x += this.speed;
		}
		return super.update(dt);
	}

	draw(renderer) {
		Box.draws++;
		renderer.setColor(this.color);
		renderer.fillRect(this.pos.x, this.pos.y, this.width, this.height);
	}
}

/** a sprite of one color, `size` across, its top left corner at `x`, `y` */
function tile(x, y, size, color) {
	const sprite = new Sprite(x, y, { image: solidCanvas(color, size) });
	sprite.anchorPoint.set(0, 0);
	return sprite;
}

/** put `children` in a container, in the order given and for good */
function fill(container, ...children) {
	container.autoSort = false;
	for (const child of children) {
		container.addChild(child);
	}
	return container;
}

/**
 * Three boxes and three sprites, none over another: mirrored, upside down or
 * moved by a pixel, it looks different. Two of the boxes are in the corners.
 */
function panel(x = 16, y = 12) {
	// (kept off the edges of the screen by the tests: cut there, a slanted
	// edge may be rounded another way)
	const turned = new Sprite(52, 20, { image: solidCanvas("#ff8000", 12) });
	turned.rotate(0.45);
	return fill(
		new Container(x, y, 80, 60),
		new Box(0, 0, 10, 14, "#ff0000"),
		new Box(66, 44, 14, 16, "#00ff00"),
		new Box(20, 8, 24, 6, "#0000ff"),
		tile(4, 40, 16, "#ffff00"),
		tile(40, 30, 8, "#ff00ff"),
		turned,
	);
}

/** how many boxes {@link panel} has */
const BOXES = 3;

function pixel(frame, x, y) {
	const o = (y * frame.width + x) * 4;
	return Array.from(frame.data.subarray(o, o + 4));
}

/** where a frame has a channel further than `tolerance` from another's */
function differences(a, b, tolerance = 0) {
	const places = [];
	for (let i = 0; i < a.data.length; i += 4) {
		for (let c = i; c < i + 4; c++) {
			if (Math.abs(a.data[c] - b.data[c]) > tolerance) {
				places.push([(i / 4) % a.width, Math.floor(i / 4 / a.width)]);
				break;
			}
		}
	}
	return places;
}

/** how many pixels differ by more than `tolerance` */
function differing(a, b, tolerance) {
	return differences(a, b, tolerance).length;
}

/** the pixels of a frame that something was drawn on */
function drawn(frame) {
	let count = 0;
	for (let i = 0; i < frame.data.length; i += 4) {
		if (
			GREY.some((value, c) => {
				return frame.data[i + c] !== value;
			})
		) {
			count++;
		}
	}
	return count;
}

/** the same pixels, to `tolerance` */
function expectSame(plain, cached, label, tolerance = 0) {
	expect(drawn(plain), `${label}: nothing drawn`).toBeGreaterThan(50);
	const places = differences(plain, cached, tolerance);
	// the first few, as [x, y, without the flag, with it]
	const seen = places.slice(0, 3).map(([x, y]) => {
		return [x, y, pixel(plain, x, y), pixel(cached, x, y)];
	});
	expect(
		places.length,
		`${label}: pixels that differ, ${JSON.stringify(seen)}`,
	).toBe(0);
}

/**
 * The tolerance of the RESAMPLED cases, and of no other: a cached container
 * that is scaled or rotated shows its texture resampled, which moves or blurs an edge by up to a pixel. Each pixel has to lie within
 * the ones the uncached frame has around it, so nothing may differ away from
 * an edge. Were the children drawn again at the size they are shown at, this
 * would be `expectSame`.
 */
function expectResampled(plain, cached, label) {
	const REACH = 1;
	expect(drawn(plain), `${label}: nothing drawn`).toBeGreaterThan(50);
	const { width, height } = plain;
	let count = 0;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			for (let c = 0; c < 4; c++) {
				let low = 255;
				let high = 0;
				for (
					let j = Math.max(0, y - REACH);
					j <= Math.min(height - 1, y + REACH);
					j++
				) {
					for (
						let i = Math.max(0, x - REACH);
						i <= Math.min(width - 1, x + REACH);
						i++
					) {
						const value = plain.data[(j * width + i) * 4 + c];
						low = Math.min(low, value);
						high = Math.max(high, value);
					}
				}
				const value = cached.data[(y * width + x) * 4 + c];
				if (value < low - ROUNDING || value > high + ROUNDING) {
					count++;
					break;
				}
			}
		}
	}
	expect(count, `${label}: pixels that no neighbor explains`).toBe(0);
}

/** the camera of the stage, which the applications of a page share */
function camera() {
	return state.current().cameras.get("default");
}

/** run `task` with a second camera in the stage, drawn after the other */
async function withCamera(second, task) {
	state.current().cameras.set("second", second);
	try {
		await task();
	} finally {
		state.current().cameras.delete("second");
		second.destroy();
	}
}

/** a tile layer wider and taller than the view, with no two columns alike */
function ground() {
	const TILE = 8;
	const image = solidCanvas("#ff0000", TILE * 4);
	const context = image.getContext("2d");
	for (const [i, color] of ["#00ff00", "#0000ff", "#ffff00"].entries()) {
		context.fillStyle = color;
		context.fillRect((i + 1) * TILE, 0, TILE, TILE);
	}
	const layer = new TileLayer({
		name: "ground",
		cols: 32,
		rows: 32,
		tilewidth: TILE,
		tileheight: TILE,
		tilesets: new TilesetGroup([
			new Tileset({ image, tilewidth: TILE, tileheight: TILE }),
		]),
	});
	for (let row = 0; row < 32; row++) {
		for (let col = 0; col < 32; col++) {
			layer.setCell(col, row, 1 + ((col * col + row * 3 + (col >> 2)) % 4));
		}
	}
	return layer;
}

/** an effect that swaps two channels */
function swap(renderer) {
	return new ShaderEffect(renderer, {
		glsl: "vec4 apply(vec4 color, vec2 uv) { return color.grba; }",
		wgsl: "fn apply(color : vec4f, uv : vec2f) -> vec4f { return color.grba; }",
	});
}

/** two effects, that turn red into blue and blue into red */
function swapTwice(renderer) {
	return [
		swap(renderer),
		new ShaderEffect(renderer, {
			glsl: "vec4 apply(vec4 color, vec2 uv) { return color.brga; }",
			wgsl: "fn apply(color : vec4f, uv : vec2f) -> vec4f { return color.brga; }",
		}),
	];
}

/** whether a container is still to hear of a lost context */
function listens(container) {
	return event.has(event.ONCONTEXT_LOST, container._releaseCache, container);
}

/** the container holds no target, the one it had is freed, and nothing is left */
function expectReleased(container, target) {
	expect(container._cache).toBeNull();
	expect(target.texture).toBeNull();
	expect(listens(container)).toBe(false);
}

/** run `task` and count the draw calls it makes, on either backend */
function drawCalls(renderer, task) {
	const isWebGL = renderer.gl !== undefined;
	const on = isWebGL ? renderer.gl : GPURenderPassEncoder.prototype;
	const names = isWebGL
		? [
				"drawArrays",
				"drawElements",
				"drawArraysInstanced",
				"drawElementsInstanced",
			]
		: ["draw", "drawIndexed"];
	const natives = names.map((name) => {
		return Object.getOwnPropertyDescriptor(on, name);
	});
	let calls = 0;
	for (const name of names) {
		const native = on[name];
		Object.defineProperty(on, name, {
			configurable: true,
			value(...args) {
				calls++;
				return native.apply(this, args);
			},
		});
	}
	try {
		task();
		return calls;
	} finally {
		for (const [i, name] of names.entries()) {
			// (a context has none of its own, they are its prototype's)
			if (natives[i] === undefined) {
				delete on[name];
			} else {
				Object.defineProperty(on, name, natives[i]);
			}
		}
	}
}

/**
 * An application, its game paused and run one frame at a time, its world
 * emptied after each test.
 */
function useScene(backend, settings) {
	const getApp = useGPUApp(backend, SIZE, {
		// on a software device too
		failIfMajorPerformanceCaveat: false,
		...settings,
	});
	const added = [];

	const clear = () => {
		for (const child of added.splice(0)) {
			child.ancestor?.removeChildNow(child);
		}
		camera().pos.set(0, 0);
		camera().zoom = 1;
	};
	afterEach(() => {
		clear();
		vi.restoreAllMocks();
		state.resume();
	});

	return (ctx) => {
		const app = getApp(ctx);
		app.world.backgroundColor.setColor(...GREY.slice(0, 3), 1);
		state.pause();

		/** add a container, or the outermost one it is in, to the world */
		const add = (container) => {
			let root = container;
			while (root.ancestor) {
				root = root.ancestor;
			}
			app.world.addChild(root);
			added.push(root);
			return container;
		};
		/** run a frame: how many boxes it drew */
		const step = (dt) => {
			Box.draws = 0;
			expect(app.step(1, dt)).toBe(true);
			return Box.draws;
		};
		/** run a frame, and read it back */
		const shot = async (dt) => {
			const draws = step(dt);
			return { draws, frame: await grabFrame(app.renderer) };
		};
		/**
		 * Draw a scene, then once more after each of `steps`.
		 * @param {(cached: boolean) => Container} build - makes the scene, and
		 * returns the container to cache
		 */
		const play = async (build, cached, steps) => {
			clear();
			const container = build(cached);
			container.cacheAsTexture = cached;
			add(container);
			const shots = [await shot()];
			for (const change of steps) {
				change(container);
				shots.push(await shot());
			}
			return {
				container,
				frames: shots.map(({ frame }) => {
					return frame;
				}),
				draws: shots.map(({ draws }) => {
					return draws;
				}),
				// whether it was drawn from a texture in the last frame
				held: container._cache !== null,
			};
		};
		/** draw a scene without the flag and with it, and compare each frame */
		const compare = async (
			build,
			steps = [],
			{ expectFrame = expectSame, tolerance } = {},
		) => {
			const plain = await play(build, false, steps);
			const cached = await play(build, true, steps);
			expect(plain.held).toBe(false);
			for (const [i, frame] of plain.frames.entries()) {
				expectFrame(frame, cached.frames[i], `frame ${i}`, tolerance);
			}
			return { plain, cached };
		};
		return { app, renderer: app.renderer, add, step, shot, play, compare };
	};
}

const nothing = () => {};

/**
 * The draw calls of ten children and the world around them, as they were
 * before there was a flag: one for each child, and shared
 */
const OFF_CALLS = {
	"WebGL 2": { crowd: 10, batch: 2 },
	WebGPU: { crowd: 11, batch: 3 },
};

// (first in the file: pointer events go to the first application of a page)
describe("Container#cacheAsTexture, pointer events", () => {
	const getScene = useScene(video.WEBGL);

	it("sends them to the children, where they are", (ctx) => {
		const { app, renderer, add, step } = getScene(ctx);
		const child = new Box(20, 20, 40, 40, "#ff0000");
		child.isKinematic = false;
		const container = fill(new Container(16, 12, 80, 60), child);
		container.cacheAsTexture = true;
		add(container);
		step();
		step();
		expect(container._cache).not.toBeNull();
		app.world.broadphase.clear();
		app.world.broadphase.insertContainer(app.world);
		const pressed = vi.fn();
		input.registerPointerEvent("pointerdown", child, pressed);
		const press = (x, y) => {
			const canvas = renderer.getCanvas();
			const bounds = canvas.getBoundingClientRect();
			canvas.dispatchEvent(
				new PointerEvent("pointerdown", {
					clientX: bounds.left + (x * bounds.width) / canvas.width,
					clientY: bounds.top + (y * bounds.height) / canvas.height,
					pointerId: 1,
					width: 1,
					height: 1,
					isPrimary: true,
					bubbles: true,
				}),
			);
		};
		try {
			// in the container, beside the child
			press(20, 16);
			expect(pressed).not.toHaveBeenCalled();
			press(56, 52);
			expect(pressed).toHaveBeenCalledOnce();
		} finally {
			input.releasePointerEvent("pointerdown", child);
		}
	});
});

for (const [name, backend] of GPU_BACKENDS) {
	for (const antiAlias of [false, true]) {
		describe(`Container#cacheAsTexture looks the same (${name}${antiAlias ? ", antialiased" : ""})`, () => {
			const getScene = useScene(backend, { antiAlias });

			it("at rest", async (ctx) => {
				const { compare } = getScene(ctx);
				const { plain, cached } = await compare(() => {
					return panel();
				}, [nothing, nothing]);
				expect(plain.draws).toEqual([BOXES, BOXES, BOXES]);
				expect(cached.draws).toEqual([BOXES, 0, 0]);
				expect(cached.held).toBe(true);
			});

			it("with its bounds taken from its children", async (ctx) => {
				const { compare } = getScene(ctx);
				const { cached } = await compare(() => {
					const container = new Container(50, 40);
					container.enableChildBoundsUpdate = true;
					// above and left of its own position too
					return fill(
						container,
						new Box(-30, -20, 10, 14, "#ff0000"),
						new Box(20, 30, 14, 16, "#00ff00"),
						tile(-10, 4, 16, "#ffff00"),
					);
				}, [nothing]);
				expect(cached.held).toBe(true);
			});

			it("with children that let what is behind them through", async (ctx) => {
				const { compare } = getScene(ctx);
				const { cached } = await compare(
					() => {
						const container = panel();
						container.backgroundColor.setColor(0, 80, 160, 0.5);
						container.getChildAt(2).setOpacity(0.5);
						container.getChildAt(3).setOpacity(0.25);
						container.addChild(new Box(6, 6, 60, 44, "rgba(255,255,255,0.3)"));
						return container;
					},
					[nothing],
					{ tolerance: ROUNDING },
				);
				expect(cached.held).toBe(true);
			});

			it("with bounds from its children that start between two pixels", async (ctx) => {
				const { compare } = getScene(ctx);
				const { cached } = await compare(() => {
					const container = new Container(50, 40);
					container.enableChildBoundsUpdate = true;
					return fill(
						container,
						new Box(-7.5, -7.5, 15, 15, "#ff0000"),
						new Box(20, 30, 14, 16, "#00ff00"),
						tile(-4, 12, 16, "#ffff00"),
					);
				}, [nothing]);
				expect(cached.held).toBe(true);
			});

			it("flipped", async (ctx) => {
				const { compare } = getScene(ctx);
				const { cached } = await compare(() => {
					const container = panel();
					// (an edge of a turned one may round the other way, mirrored)
					container.removeChildNow(container.getChildAt(5));
					return container;
				}, [
					(container) => {
						container.flipX(true);
					},
					(container) => {
						container.flipY(true);
					},
				]);
				expect(cached.draws).toEqual([BOXES, 0, 0]);
			});

			it.for([
				[
					"scaled up",
					(container) => {
						container.scale(1.25, 1.5);
					},
				],
				[
					"scaled down",
					(container) => {
						container.scale(0.75, 0.75);
					},
				],
				[
					"rotated",
					(container) => {
						container.rotate(0.4);
					},
				],
			])("%s, its texture resampled", async ([, change], ctx) => {
				const { compare } = getScene(ctx);
				const { plain, cached } = await compare(
					() => {
						return panel();
					},
					[change, nothing],
					{ expectFrame: expectResampled },
				);
				expect(differing(plain.frames[0], plain.frames[1])).toBeGreaterThan(50);
				// at rest before that: the same pixels
				expectSame(plain.frames[0], cached.frames[0], "before");
				expect(cached.draws).toEqual([BOXES, 0, 0]);
			});

			it("between two pixels, where it goes on whole ones", async (ctx) => {
				const { compare, renderer } = getScene(ctx);
				const move = (x, y) => {
					return (container) => {
						container.pos.set(x, y);
					};
				};
				const { plain, cached } = await compare(() => {
					const container = panel();
					// (a turned one is put on no pixel of its own)
					container.removeChildNow(container.getChildAt(5));
					return container;
				}, [
					move(20.4, 15.7),
					move(20.6, 15.2),
					move(19.5, 14.5),
					() => {
						camera().pos.set(3.3, 7.8);
					},
				]);
				for (const i of [1, 2, 3, 4]) {
					expect(
						differing(plain.frames[i - 1], plain.frames[i]),
					).toBeGreaterThan(50);
				}
				expect(cached.draws).toEqual([BOXES, 0, 0, 0, 0]);
				// and what it is put there by is undone
				expect(renderer._pixelSnapDepth).toBe(0);
			});

			it("faded, by its own opacity and by its parent's", async (ctx) => {
				const { compare } = getScene(ctx);
				const { plain, cached } = await compare(
					() => {
						const container = panel();
						fill(new Container(0, 0, SIZE, SIZE), container);
						return container;
					},
					[
						(container) => {
							container.setOpacity(0.5);
						},
						(container) => {
							container.ancestor.setOpacity(0.5);
						},
					],
					{ tolerance: ROUNDING },
				);
				expect(differing(plain.frames[0], plain.frames[1])).toBeGreaterThan(50);
				expect(differing(plain.frames[1], plain.frames[2])).toBeGreaterThan(50);
				expect(cached.draws).toEqual([BOXES, 0, 0]);
			});

			it("faded, but for children over each other: they fade as one picture", async (ctx) => {
				const { play } = getScene(ctx);
				const build = () => {
					const container = fill(
						new Container(16, 12, 80, 60),
						// (the first child is drawn last)
						new Box(20, 10, 30, 30, "#00ff00"),
						new Box(0, 0, 40, 40, "#ff0000"),
					);
					container.setOpacity(0.5);
					return container;
				};
				const plain = (await play(build, false, [])).frames[0];
				const cached = (await play(build, true, [])).frames[0];
				// where there is one of them
				expect(differing(plain, cached, ROUNDING)).toBe(20 * 30);
				const [r, g, b] = pixel(cached, 16 + 30, 12 + 20);
				// half green over the grey, and no red
				expect(Math.abs(r - 32)).toBeLessThanOrEqual(ROUNDING);
				expect(Math.abs(g - 159.5)).toBeLessThanOrEqual(ROUNDING);
				expect(Math.abs(b - 32)).toBeLessThanOrEqual(ROUNDING);
				expect(pixel(plain, 16 + 30, 12 + 20)[0]).toBeGreaterThan(70);
			});

			it("under a camera that scrolls", async (ctx) => {
				const { compare } = getScene(ctx);
				const scroll = (x, y) => {
					return () => {
						camera().pos.set(x, y);
					};
				};
				const { cached } = await compare(() => {
					return panel();
				}, [scroll(9, 5), scroll(-20, -41), scroll(30, 16), scroll(0, 0)]);
				expect(cached.draws).toEqual([BOXES, 0, 0, 0, 0]);
			});

			it.for([
				[-24, 96],
				[90, -20],
				[-40, 30],
			])(
				"partly off screen at %i, %i, then brought into view",
				async ([x, y], ctx) => {
					const { compare } = getScene(ctx);
					const { plain, cached } = await compare(() => {
						return panel(x, y);
					}, [
						() => {
							camera().pos.set(x - 20, y - 20);
						},
					]);
					// all of it in view, where some was not
					expect(drawn(plain.frames[1])).toBeGreaterThan(
						drawn(plain.frames[0]) + 50,
					);
					expect(cached.held).toBe(true);
					expect(cached.draws[1]).toBe(0);
				},
			);

			it("at 2 pixels for a unit, its texture as sharp as the screen", async (ctx) => {
				const { compare } = getScene(ctx);
				const { plain, cached } = await compare(() => {
					camera().zoom = 2;
					return panel(2, 2);
				}, [nothing]);
				expect(drawn(plain.frames[0])).toBeGreaterThan(50);
				expect(cached.draws[1]).toBe(0);
				const { target } = cached.container._cache;
				expect([target.width, target.height]).toEqual([160, 120]);
			});

			it("scaled when its children are drawn, its texture at that scale", async (ctx) => {
				const { compare } = getScene(ctx);
				const { cached } = await compare(() => {
					const container = panel(2, 2);
					container.scale(2, 2);
					return container;
				}, [nothing]);
				expect(cached.draws).toEqual([BOXES, 0]);
				const { target } = cached.container._cache;
				expect([target.width, target.height]).toEqual([160, 120]);
			});

			it("smaller than it is, its texture at a scale of 1 and resampled", async (ctx) => {
				const { compare } = getScene(ctx);
				for (const shrink of [
					() => {
						camera().zoom = 0.5;
					},
					(container) => {
						container.scale(0.5, 0.5);
					},
				]) {
					const { cached } = await compare(
						() => {
							const container = panel(2, 2);
							shrink(container);
							return container;
						},
						[nothing],
						{ expectFrame: expectResampled },
					);
					expect(cached.draws).toEqual([BOXES, 0]);
					const { target } = cached.container._cache;
					expect([target.width, target.height]).toEqual([80, 60]);
				}
			});

			it("grown from almost nothing to its size, as sharp as without it", async (ctx) => {
				const { play } = getScene(ctx);
				const build = () => {
					// (a camera nearer than the texture is sharp)
					camera().zoom = 4;
					const container = panel(2, 2);
					container.scale(0.05, 0.05);
					return container;
				};
				const grow = (container) => {
					camera().zoom = 1;
					container.currentTransform.identity();
				};
				const plain = await play(build, false, [grow]);
				const cached = await play(build, true, [grow]);
				expectSame(plain.frames[1], cached.frames[1], "grown");
				expect(cached.draws).toEqual([BOXES, 0]);
				expect(cached.container._cache.target.width).toBe(80);
			});

			it("one inside another, at rest, scrolled and at 2 pixels for a unit", async (ctx) => {
				const { compare } = getScene(ctx);
				let inner;
				for (const zoom of [1, 2]) {
					const { cached } = await compare(
						(flag) => {
							camera().zoom = zoom;
							inner = panel(6, 10);
							inner.cacheAsTexture = flag;
							return fill(
								new Container(4, 4, 110, 100),
								new Box(0, 0, 10, 10, "#ffffff"),
								inner,
								new Box(100, 90, 10, 10, "#00ffff"),
							);
						},
						[
							nothing,
							() => {
								camera().pos.set(7, 3);
							},
						],
						// smoothed at 2 pixels for a unit, an edge through the middle
						// of a pixel falls on either side of it in a texture
						zoom === 2 && antiAlias ? { expectFrame: expectResampled } : {},
					);
					// (all of them, in view or not)
					expect(cached.draws).toEqual([BOXES + 2, 0, 0]);
					const { target } = inner._cache;
					expect([target.width, target.height]).toEqual([80 * zoom, 60 * zoom]);
				}
			});
		});
	}

	describe(`Container#cacheAsTexture, drawn again when it has to be (${name})`, () => {
		const getScene = useScene(backend);

		/**
		 * Change something in a still container: the frame that follows has it,
		 * and the one after is drawn from the texture again.
		 */
		async function expectRefresh(scene, build, change, options) {
			const { plain, cached } = await scene.compare(
				build,
				[nothing, change, nothing],
				options,
			);
			expect(
				differing(plain.frames[1], plain.frames[2]),
				"the change shows",
			).toBeGreaterThan(20);
			expect(cached.draws[1]).toBe(0);
			expect(cached.draws[2]).toBeGreaterThan(0);
			expect(cached.draws[3]).toBe(0);
			expect(cached.held).toBe(true);
		}

		it.for([
			[
				"added",
				(container) => {
					container.addChild(new Box(30, 40, 20, 12, "#ffffff"));
				},
			],
			[
				"added at an index",
				(container) => {
					container.addChildAt(new Box(4, 4, 30, 30, "#ffffff"), 0);
				},
			],
			[
				"removed",
				(container) => {
					container.removeChildNow(container.getChildAt(0));
				},
			],
			[
				"moved",
				(container) => {
					container.getChildAt(0).pos.x += 24;
				},
			],
			[
				"faded",
				(container) => {
					container.getChildAt(0).setOpacity(0);
				},
			],
			[
				"brought to the front",
				(container) => {
					container.moveToTop(container.getChildAt(6));
				},
			],
			[
				"sorted",
				(container) => {
					container.getChildAt(6).pos.z = 100;
					container.sortNow();
				},
			],
		])("a child %s shows on the next frame", async ([, change], ctx) => {
			await expectRefresh(
				getScene(ctx),
				() => {
					const container = panel();
					// under the others
					container.addChild(new Box(0, 0, 50, 50, "#008080"));
					// the front one first
					for (const [i, child] of container.getChildren().entries()) {
						child.pos.z = 50 - i;
					}
					return container;
				},
				change,
			);
		});

		it("a child animated or moving shows on every frame", async (ctx) => {
			const { compare } = getScene(ctx);
			const { plain, cached } = await compare(() => {
				const container = panel();
				container.getChildAt(2).speed = 2;
				return container;
			}, [
				nothing,
				nothing,
				(container) => {
					container.getChildAt(2).speed = 0;
				},
				nothing,
			]);
			for (const i of [1, 2]) {
				expect(differing(plain.frames[i - 1], plain.frames[i])).toBeGreaterThan(
					0,
				);
			}
			expect(cached.draws).toEqual([BOXES, BOXES, BOXES, 0, 0]);
		});

		it("the frames of an animated sprite show as they come", async (ctx) => {
			const { add, shot } = getScene(ctx);
			const sheet = solidCanvas("#ff0000", 32);
			const context = sheet.getContext("2d");
			context.fillStyle = "#0000ff";
			context.fillRect(16, 0, 16, 32);
			const sprite = new Sprite(20, 20, {
				image: sheet,
				framewidth: 16,
				frameheight: 16,
			});
			sprite.addAnimation("blink", [0, 1], 100);
			sprite.setCurrentAnimation("blink");
			const mark = new Box(40, 0, 8, 8, "#00ff00");
			const container = fill(new Container(0, 0, 64, 64), sprite, mark);
			container.cacheAsTexture = true;
			add(container);
			const colors = [];
			const draws = [];
			for (let i = 0; i < 8; i++) {
				const { frame, draws: count } = await shot(50);
				colors.push(pixel(frame, 20, 20).slice(0, 3).join());
				draws.push(count);
				// what shows is the frame the sprite is at
				expect(colors[i]).toBe(
					sprite.getCurrentAnimationFrame() === 0 ? "255,0,0" : "0,0,255",
				);
			}
			expect(new Set(colors).size).toBe(2);
			// and it is drawn again for a new one only
			for (let i = 1; i < 8; i++) {
				expect(draws[i]).toBe(colors[i] === colors[i - 1] ? 0 : 1);
			}
		});

		it("a change deep in it shows, and so does one in a cached container inside", async (ctx) => {
			const scene = getScene(ctx);
			for (const nested of [false, true]) {
				let inner;
				await expectRefresh(
					scene,
					(flag) => {
						inner = panel(10, 10);
						inner.cacheAsTexture = nested && flag;
						return fill(
							new Container(4, 4, 120, 100),
							fill(new Container(0, 0, 110, 90), inner),
						);
					},
					() => {
						inner.getChildAt(0).pos.x += 24;
					},
				);
			}
		});

		it("a property set by setChildsProperty() shows, in a cached container inside too", async (ctx) => {
			const scene = getScene(ctx);
			for (const nested of [false, true]) {
				await expectRefresh(
					scene,
					(flag) => {
						if (!nested) {
							return panel();
						}
						const inner = panel(6, 10);
						inner.cacheAsTexture = flag;
						return fill(new Container(4, 4, 110, 100), inner);
					},
					(container) => {
						container.setChildsProperty("alpha", 0.5, nested);
					},
					{ tolerance: ROUNDING },
				);
			}
		});

		it("not for one sized by its children, moved by parts of a pixel", async (ctx) => {
			const { compare } = getScene(ctx);
			const FRAMES = 40;
			const { plain, cached } = await compare(
				() => {
					const container = new Container(36, 30);
					container.enableChildBoundsUpdate = true;
					return fill(
						container,
						new Box(-30, -20, 10, 14, "#ff0000"),
						new Box(20, 30, 14, 16, "#00ff00"),
						tile(-10, 4, 16, "#ffff00"),
					);
				},
				Array(FRAMES).fill((container) => {
					container.pos.x += 0.37;
					container.pos.y += 0.37;
				}),
			);
			expect(cached.draws).toEqual([2, ...Array(FRAMES).fill(0)]);
			// whole, and somewhere else
			expect(drawn(plain.frames[FRAMES])).toBe(drawn(plain.frames[0]));
			expect(differing(plain.frames[0], plain.frames[FRAMES])).toBeGreaterThan(
				50,
			);
		});

		it("a change it is not told of waits for invalidateCache()", async (ctx) => {
			const { add, shot, step } = getScene(ctx);
			const box = new Box(0, 0, 20, 20, "#ff0000");
			const container = fill(new Container(10, 10, 40, 40), box);
			container.cacheAsTexture = true;
			add(container);
			step();
			box.color = "#0000ff";
			let { frame, draws } = await shot();
			expect(draws).toBe(0);
			expect(pixel(frame, 15, 15)).toEqual([255, 0, 0, 255]);
			container.invalidateCache();
			({ frame, draws } = await shot());
			expect(draws).toBe(1);
			expect(pixel(frame, 15, 15)).toEqual([0, 0, 255, 255]);
			expect(step()).toBe(0);
		});

		it("invalidateCache() of a cached container inside another shows with no update", async (ctx) => {
			const { app, add, step, renderer } = getScene(ctx);
			const box = new Box(0, 0, 20, 20, "#ff0000");
			const inner = fill(new Container(0, 0, 40, 40), box);
			inner.cacheAsTexture = true;
			const outer = fill(new Container(10, 10, 60, 60), inner);
			outer.cacheAsTexture = true;
			add(outer);
			step();
			expect(step()).toBe(0);
			box.color = "#0000ff";
			inner.invalidateCache();
			// drawn and not updated, as while the game is paused
			Box.draws = 0;
			app.isDirty = true;
			app.draw();
			expect(Box.draws).toBe(1);
			expect(pixel(await grabFrame(renderer), 15, 15)).toEqual([
				0, 0, 255, 255,
			]);
		});

		it("a cached container resized inside another shows at its new size", async (ctx) => {
			const { add, shot, step } = getScene(ctx);
			const inner = fill(
				new Container(0, 0, 40, 40),
				new Box(0, 0, 40, 40, "#ff0000"),
			);
			inner.cacheAsTexture = true;
			const outer = fill(new Container(10, 10, 60, 60), inner);
			outer.cacheAsTexture = true;
			add(outer);
			step();
			expect(step()).toBe(0);
			inner.resize(20, 20);
			const { frame, draws } = await shot();
			expect(draws).toBe(1);
			expect(pixel(frame, 20, 20)).toEqual([255, 0, 0, 255]);
			expect(pixel(frame, 40, 40)).toEqual(GREY);
			expect(step()).toBe(0);
		});

		it("a child moved out of view leaves the texture", async (ctx) => {
			const { compare } = getScene(ctx);
			await compare(() => {
				// wider than the view
				return fill(
					new Container(0, 12, 400, 60),
					new Box(20, 0, 30, 30, "#ff0000"),
					new Box(70, 20, 10, 14, "#00ff00"),
				);
			}, [
				nothing,
				(container) => {
					container.getChildAt(0).pos.x = 300;
				},
				nothing,
				() => {
					camera().pos.x = 240;
				},
			]);
		});

		it("a child moved from a place out of view to another leaves the texture", async (ctx) => {
			const { compare } = getScene(ctx);
			const { cached } = await compare(() => {
				// wider than the view, its second child out of it
				return fill(
					new Container(0, 12, 600, 60),
					new Box(20, 0, 30, 30, "#ff0000"),
					new Box(200, 20, 30, 30, "#00ff00"),
				);
			}, [
				nothing,
				(container) => {
					container.getChildAt(1).pos.x = 260;
				},
				nothing,
				() => {
					// where it was, and where it is
					camera().pos.x = 190;
				},
			]);
			expect(cached.draws).toEqual([2, 0, 2, 0, 0]);
		});

		it("a child moved out of view in a group that follows its children leaves the texture", async (ctx) => {
			const { compare } = getScene(ctx);
			const { cached } = await compare(() => {
				const group = new Container(0, 0);
				group.enableChildBoundsUpdate = true;
				fill(group, new Box(200, 20, 30, 30, "#00ff00"));
				return fill(
					new Container(0, 12, 600, 60),
					new Box(20, 0, 30, 30, "#ff0000"),
					group,
				);
			}, [
				nothing,
				(container) => {
					container.getChildAt(1).getChildAt(0).pos.x = 260;
				},
				nothing,
				() => {
					camera().pos.x = 190;
				},
			]);
			expect(cached.draws).toEqual([2, 0, 2, 0, 0]);
		});

		it("not for a child on a layer the camera does not draw, which is never drawn", (ctx) => {
			const { add, step } = getScene(ctx);
			camera().cullMask = 1;
			try {
				for (const layer of [0, 2]) {
					const container = panel();
					container.getChildAt(2).visibilityLayer = layer;
					container.cacheAsTexture = true;
					add(container);
					expect([step(), step(), step()]).toEqual([BOXES - 1, 0, 0]);
					container.ancestor.removeChildNow(container);
				}
			} finally {
				camera().cullMask = -1;
			}
		});

		it("a container resized shows at its new size, in the texture it had", async (ctx) => {
			const { compare, renderer } = getScene(ctx);
			const made = vi.spyOn(renderer, "createRenderTarget");
			const { cached } = await compare(() => {
				const container = panel();
				// (without the flag, its children are not cut)
				container.clipping = true;
				return container;
			}, [
				(container) => {
					container.resize(50, 40);
				},
				nothing,
				(container) => {
					container.resize(90, 70);
				},
			]);
			expect(cached.draws).toEqual([BOXES, BOXES, 0, BOXES]);
			expect(made).toHaveBeenCalledOnce();
			const { target } = cached.container._cache;
			expect([target.width, target.height]).toEqual([90, 70]);
		});

		it("not for the camera scrolled, nor the container moved, scaled, rotated or faded", async (ctx) => {
			const { add, step, renderer } = getScene(ctx);
			const made = vi.spyOn(renderer, "createRenderTarget");
			const container = panel();
			container.cacheAsTexture = true;
			add(container);
			expect(step()).toBe(BOXES);
			const { target } = container._cache;
			for (const change of [
				() => {
					camera().pos.set(13.5, 7);
				},
				() => {
					container.pos.set(30, 20);
				},
				() => {
					container.scale(2);
				},
				() => {
					container.rotate(1);
				},
				() => {
					container.setOpacity(0.5);
				},
				() => {
					container.flipX(true);
				},
				() => {
					// off the screen, and back
					container.pos.set(900, 900);
				},
				() => {
					container.pos.set(20, 20);
				},
			]) {
				change();
				expect(step(), String(change)).toBe(0);
			}
			expect(container._cache.target).toBe(target);
			expect(made).toHaveBeenCalledOnce();
		});

		it("not for a camera that zooms nor a container that grows, until it is asked to", async (ctx) => {
			const { add, step } = getScene(ctx);
			const container = panel(0, 0);
			container.cacheAsTexture = true;
			add(container);
			expect(step()).toBe(BOXES);
			for (const zoom of [2, 4, 1, 0.5, 2]) {
				camera().zoom = zoom;
				expect(step()).toBe(0);
				expect(container._cache.target.width).toBe(80);
			}
			// at the scale it has on the screen when a child changes
			container.getChildAt(2).pos.x += 4;
			expect(step()).toBe(BOXES);
			expect(container._cache.target.width).toBe(160);
			container.scale(1.5, 1);
			expect(step()).toBe(0);
			expect(container._cache.target.width).toBe(160);
			container.invalidateCache();
			expect(step()).toBe(BOXES);
			expect(container._cache.target.width).toBe(240);
			expect(container._cache.target.height).toBe(180);
			// and no larger than that, once it is smaller again
			camera().zoom = 1;
			container.currentTransform.identity();
			expect(step()).toBe(0);
			container.invalidateCache();
			expect(step()).toBe(BOXES);
			expect(container._cache.target.width).toBe(80);
		});

		it("once for two cameras, at the scale of the first to draw it", async (ctx) => {
			const { add, step, renderer } = getScene(ctx);
			for (const [first, second] of [
				[1, 2],
				[2, 1],
			]) {
				const made = vi.spyOn(renderer, "createRenderTarget");
				const other = new Camera2d(0, 0, SIZE, SIZE);
				other.zoom = second;
				await withCamera(other, () => {
					const container = panel(4, 4);
					container.cacheAsTexture = true;
					add(container);
					camera().zoom = first;
					expect(step()).toBe(BOXES);
					const { target } = container._cache;
					const resized = vi.spyOn(target, "resize");
					expect([target.width, target.height]).toEqual([
						80 * first,
						60 * first,
					]);
					for (let i = 0; i < 4; i++) {
						expect(step()).toBe(0);
					}
					// a change is drawn once, for both
					container.getChildAt(2).pos.x += 4;
					expect(step()).toBe(BOXES);
					expect(step()).toBe(0);
					expect(resized).not.toHaveBeenCalled();
					expect(container._cache.target).toBe(target);
					expect(made).toHaveBeenCalledOnce();
					container.ancestor.removeChildNow(container);
				});
				made.mockRestore();
			}
		});
	});

	describe(`Container#cacheAsTexture, draw calls (${name})`, () => {
		const getScene = useScene(backend);

		/** `count` children that take draw calls of their own without the flag */
		const crowd = (count) => {
			const children = [];
			for (let i = 0; i < count; i++) {
				const x = (i * 13) % 70;
				const y = (i * 29) % 50;
				children.push(
					i % 2 === 0
						? new Box(x, y, 8, 8, "#ff0000")
						: tile(x, y, 8, `rgb(0, ${i}, 255)`),
				);
			}
			return fill(new Container(16, 12, 80, 60), ...children);
		};

		/** children that share draw calls: sprites of one image, then shapes */
		const batch = () => {
			const { image } = tile(0, 0, 8, "#0000ff");
			const children = [];
			for (let i = 0; i < 5; i++) {
				children.push(new Sprite(i * 12 + 4, 8, { image }));
			}
			for (let i = 0; i < 5; i++) {
				children.push(new Box(i * 12, 30, 8, 8, "#ff0000"));
			}
			return fill(new Container(16, 12, 80, 60), ...children);
		};

		/** the draw calls of a still frame with `container` in it */
		const still = ({ renderer, add, step }, container) => {
			add(container);
			step();
			step();
			const calls = drawCalls(renderer, () => {
				step();
			});
			container.ancestor.removeChildNow(container);
			return calls;
		};

		it("stay the same whatever the number of children", (ctx) => {
			const scene = getScene(ctx);
			const empty = still(scene, new Container(0, 0, 10, 10));
			const calls = [1, 10, 100].map((count) => {
				const container = crowd(count);
				container.cacheAsTexture = true;
				return still(scene, container);
			});
			// one quad
			expect(calls).toEqual([empty + 1, empty + 1, empty + 1]);
			expect(still(scene, crowd(100))).toBeGreaterThan(empty + 10);
		});

		it("are one quad for a cached container with others inside", (ctx) => {
			const scene = getScene(ctx);
			const empty = still(scene, new Container(0, 0, 10, 10));
			const inner = crowd(10);
			inner.cacheAsTexture = true;
			const outer = fill(new Container(0, 0, 120, 100), crowd(10), inner);
			outer.cacheAsTexture = true;
			expect(still(scene, outer)).toBe(empty + 1);
		});

		it("with the flag off are those of before, and no target is made", (ctx) => {
			const scene = getScene(ctx);
			const { renderer } = scene;
			const made = vi.spyOn(renderer, "createRenderTarget");
			const begun = vi.spyOn(renderer._targetPass, "begin");
			const quad = vi.spyOn(renderer, "_drawTarget");
			// as counted before there was a flag
			expect({
				crowd: still(scene, crowd(10)),
				batch: still(scene, batch()),
			}).toEqual(OFF_CALLS[name]);
			expect(made).not.toHaveBeenCalled();
			expect(begun).not.toHaveBeenCalled();
			expect(quad).not.toHaveBeenCalled();
			// and the same once it was on
			const container = crowd(10);
			container.cacheAsTexture = true;
			scene.add(container);
			scene.step();
			expect(quad).toHaveBeenCalled();
			container.cacheAsTexture = false;
			scene.app.world.removeChildNow(container, true);
			expect(still(scene, container)).toBe(OFF_CALLS[name].crowd);
		});
	});

	describe(`Container#cacheAsTexture, the life of its target (${name})`, () => {
		const getScene = useScene(backend);

		/** a cached panel in the world, drawn once */
		const cachedPanel = ({ add, step }) => {
			const container = panel();
			container.cacheAsTexture = true;
			add(container);
			step();
			const { target } = container._cache;
			expect(target.texture).not.toBeNull();
			expect(listens(container)).toBe(true);
			return { container, target };
		};

		it("is off by default, and no target is made before a draw uses one", (ctx) => {
			const { add, step, renderer } = getScene(ctx);
			const made = vi.spyOn(renderer, "createRenderTarget");
			const container = panel();
			expect(container.cacheAsTexture).toBe(false);
			add(container);
			step();
			expect(container._cache).toBeNull();
			container.cacheAsTexture = true;
			expect(container.cacheAsTexture).toBe(true);
			// told to draw again, and updated, but not drawn
			container.invalidateCache();
			container.update(16);
			expect(container._cache).toBeNull();
			expect(listens(container)).toBe(false);
			expect(made).not.toHaveBeenCalled();
			step();
			step();
			expect(container._cache).not.toBeNull();
			expect(made).toHaveBeenCalledOnce();
		});

		it("is not made for one out of view", (ctx) => {
			const { add, step } = getScene(ctx);
			const container = panel(500, 500);
			container.cacheAsTexture = true;
			add(container);
			step();
			expect(container._cache).toBeNull();
		});

		it("is released when the flag is turned off, and made again when on", (ctx) => {
			const scene = getScene(ctx);
			const { container, target } = cachedPanel(scene);
			container.cacheAsTexture = false;
			expectReleased(container, target);
			expect(scene.step()).toBe(BOXES);
			expect(container._cache).toBeNull();
			container.cacheAsTexture = true;
			expect(scene.step()).toBe(BOXES);
			expect(container._cache.target).not.toBe(target);
			expect(scene.step()).toBe(0);
		});

		it("is released when it leaves the world, and made again when it is back", async (ctx) => {
			const scene = getScene(ctx);
			const { container, target } = cachedPanel(scene);
			const { frame } = await scene.shot();
			scene.app.world.removeChildNow(container, true);
			expectReleased(container, target);
			scene.add(container);
			const back = await scene.shot();
			expect(back.draws).toBe(BOXES);
			expectSame(frame, back.frame, "back");
			expect(container._cache.target).not.toBe(target);
		});

		it("is released with a container around it that leaves the world", (ctx) => {
			const { app, add, step } = getScene(ctx);
			const container = panel();
			container.cacheAsTexture = true;
			const outer = fill(
				new Container(0, 0, SIZE, SIZE),
				fill(new Container(0, 0, SIZE, SIZE), container),
			);
			add(container);
			step();
			const { target } = container._cache;
			app.world.removeChildNow(outer, true);
			expectReleased(container, target);
			outer.destroy();
		});

		it("is released for a subclass whose onDeactivateEvent() does not call super", (ctx) => {
			const { app, add, step } = getScene(ctx);
			class Silent extends Container {
				onDeactivateEvent() {}
			}
			for (const keepalive of [true, false]) {
				for (const inside of [false, true]) {
					const container = fill(
						new Silent(0, 0, 40, 40),
						new Box(0, 0, 20, 20, "#ff0000"),
					);
					container.cacheAsTexture = true;
					const root = inside
						? fill(new Silent(0, 0, 60, 60), container)
						: container;
					add(root);
					step();
					const { target } = container._cache;
					expect(listens(container)).toBe(true);
					app.world.removeChildNow(root, keepalive);
					expectReleased(container, target);
					if (keepalive) {
						root.destroy();
					}
				}
			}
		});

		it("is released when it is removed for good", (ctx) => {
			const scene = getScene(ctx);
			const { container, target } = cachedPanel(scene);
			scene.app.world.removeChildNow(container);
			expectReleased(container, target);
		});

		it("is released by destroy(), for one drawn out of the world", (ctx) => {
			const { renderer } = getScene(ctx);
			const container = panel();
			container.cacheAsTexture = true;
			renderer.clear();
			// as before any camera: a unit is a pixel
			renderer.projectionMatrix.identity();
			container.preDraw(renderer);
			container.draw(renderer);
			container.postDraw(renderer);
			renderer.flush();
			const { target } = container._cache;
			expect([target.width, target.height]).toEqual([80, 60]);
			expect(listens(container)).toBe(true);
			container.destroy();
			expectReleased(container, target);
		});

		it("is released when what is in it can no longer be cached", (ctx) => {
			const scene = getScene(ctx);
			const { container, target } = cachedPanel(scene);
			container.resize(scene.renderer.maxTextureSize + 1, 60);
			scene.step();
			expectReleased(container, target);
			container.resize(80, 60);
			scene.step();
			expect(container._cache).not.toBeNull();
		});
	});

	describe(`Container#cacheAsTexture, a lost context (${name})`, () => {
		const getScene = useScene(backend);
		const wait = (ms) => {
			return new Promise((resolve) => {
				setTimeout(resolve, ms);
			});
		};

		/** lose the context, run `meanwhile`, and have it restored */
		async function cycle(renderer, meanwhile) {
			if (backend === video.WEBGL) {
				const context = renderer.gl.getExtension("WEBGL_lose_context");
				context.loseContext();
				await vi.waitUntil(() => {
					return renderer.isContextValid === false;
				});
				meanwhile();
				// a context cannot be restored from the event of its loss
				await wait(20);
				context.restoreContext();
				await vi.waitUntil(() => {
					return renderer.isContextValid;
				});
				return;
			}
			// A page cannot have its device lost, only destroy it, which the
			// renderer takes for its own doing: what it does for a lost one
			const { device } = renderer;
			renderer.isContextValid = false;
			event.emit(event.ONCONTEXT_LOST, renderer);
			device.destroy();
			meanwhile();
			await renderer.restoreDevice();
			expect(renderer.device).not.toBe(device);
		}

		it("releases every target, made again after the restore", async (ctx) => {
			const { add, step, shot, renderer } = getScene(ctx);
			const inner = panel(4, 50);
			const outer = fill(
				new Container(0, 0, 100, 120),
				inner,
				new Box(0, 0, 20, 20, "#ffffff"),
			);
			const other = fill(
				new Container(100, 0, 20, 20),
				new Box(0, 0, 20, 20, "#00ffff"),
			);
			const all = [outer, inner, other];
			for (const container of all) {
				container.cacheAsTexture = true;
			}
			add(outer);
			add(other);
			const before = await shot();
			expect(before.draws).toBe(BOXES + 2);
			expect(step()).toBe(0);
			const targets = all.map((container) => {
				return container._cache.target;
			});
			await cycle(renderer, () => {
				for (const [i, container] of all.entries()) {
					expectReleased(container, targets[i]);
				}
			});
			const after = await shot();
			expect(after.draws).toBe(BOXES + 2);
			expectSame(before.frame, after.frame, "restored");
			for (const [i, container] of all.entries()) {
				expect(container._cache.target).not.toBe(targets[i]);
			}
			const still = await shot();
			expect(still.draws).toBe(0);
			expectSame(before.frame, still.frame, "restored, from the texture");
		});
	});

	describe(`Container#cacheAsTexture, drawn as without it (${name})`, () => {
		const getScene = useScene(backend);

		const expectFallback = ({ plain, cached }) => {
			expect(cached.draws).toEqual(plain.draws);
			expect(cached.container._cache).toBeNull();
			expect(listens(cached.container)).toBe(false);
		};

		it("larger than a texture can be, across or down", async (ctx) => {
			const scene = getScene(ctx);
			const { renderer, compare } = scene;
			const made = vi.spyOn(renderer, "createRenderTarget");
			const max = renderer.maxTextureSize;
			expect(max).toBeLessThan(Infinity);
			for (const [width, height] of [
				[max + 1, 60],
				[80, max + 1],
			]) {
				expectFallback(
					await compare(() => {
						const container = panel();
						container.resize(width, height);
						return container;
					}, [nothing]),
				);
			}
			expect(made).not.toHaveBeenCalled();
		});

		it("but not one that fits at a lower scale than it has on the screen", (ctx) => {
			const { renderer, add, step } = getScene(ctx);
			const max = renderer.maxTextureSize;
			for (const [width, height] of [
				[max, 8],
				[max / 2 + 64, 16],
			]) {
				const container = panel();
				container.resize(width, 8);
				container.cacheAsTexture = true;
				add(container);
				camera().zoom = 2;
				container.scale(2, 2);
				expect(step()).toBeGreaterThan(0);
				const { target } = container._cache;
				// (the largest scale that fits, for both sides)
				expect(target.width).toBe(max);
				expect(target.height).toBe(height);
				expect(step()).toBe(0);
				expect(container._cache.target).toBe(target);
				container.ancestor.removeChildNow(container);
			}
		});

		it.for([
			[
				"with a perspective",
				() => {
					return new Camera3d(0, 0, SIZE, SIZE);
				},
			],
		])(
			"by a second camera %s, the first keeping its texture",
			async ([, make], ctx) => {
				const { renderer, add, step } = getScene(ctx);
				const made = vi.spyOn(renderer, "createRenderTarget");
				await withCamera(make(), () => {
					const container = panel();
					container.resize(renderer.maxTextureSize, 60);
					container.cacheAsTexture = true;
					add(container);
					// both cameras, then the second alone
					const first = step();
					const second = step();
					expect(second).toBeGreaterThan(0);
					expect(first).toBe(BOXES + second);
					const { target } = container._cache;
					expect(step()).toBe(second);
					expect(step()).toBe(second);
					expect(container._cache.target).toBe(target);
					expect(target.texture).not.toBeNull();
					expect(made).toHaveBeenCalledOnce();
				});
			},
		);

		it("with no bounds", async (ctx) => {
			const { compare } = getScene(ctx);
			expectFallback(
				await compare(() => {
					const container = fill(
						new Container(10, 10),
						new Box(0, 0, 20, 20, "#ff0000"),
					);
					// (drawn so only: no camera sees what has no bounds)
					container.floating = true;
					return container;
				}, [nothing]),
			);
		});

		it.for([1, 3])("with a floating child, %i deep", async (depth, ctx) => {
			const { compare } = getScene(ctx);
			expectFallback(
				await compare(() => {
					let child = new Box(60, 90, 20, 20, "#ffffff");
					child.floating = true;
					for (let i = 1; i < depth; i++) {
						child = fill(new Container(0, 0, 60, 60), child);
					}
					const container = panel();
					container.addChild(child);
					return container;
				}, [
					() => {
						// it stays where it is on the screen
						camera().pos.set(10, 6);
					},
					nothing,
				]),
			);
		});

		it.for([1, 3])("with a tile layer, %i deep", async (depth, ctx) => {
			const { compare } = getScene(ctx);
			const scene = await compare(() => {
				let child = ground();
				for (let i = 1; i < depth; i++) {
					child = fill(new Container(0, 0, 256, 256), child);
				}
				return fill(
					new Container(8, 8, 256, 256),
					new Box(20, 20, 20, 20, "#ffffff"),
					child,
				);
			}, [
				() => {
					// tiles that were out of view
					camera().pos.set(120, 100);
				},
				nothing,
			]);
			expectFallback(scene);
			// tiles all over the view, and others
			expect(drawn(scene.plain.frames[1])).toBe(SIZE * SIZE);
			expect(
				differing(scene.plain.frames[0], scene.plain.frames[1]),
			).toBeGreaterThan(1000);
		});

		it("from a floating child being added until it is removed", (ctx) => {
			const { add, step } = getScene(ctx);
			const container = panel();
			container.cacheAsTexture = true;
			add(container);
			step();
			const { target } = container._cache;
			const child = new Box(60, 90, 20, 20, "#ffffff");
			child.floating = true;
			container.addChild(child);
			expect(step()).toBe(BOXES + 1);
			expectReleased(container, target);
			expect(step()).toBe(BOXES + 1);
			container.removeChildNow(child);
			expect(step()).toBe(BOXES);
			expect(container._cache).not.toBeNull();
			expect(step()).toBe(0);
		});

		it("by a camera that draws other layers than the texture has", async (ctx) => {
			const { play } = getScene(ctx);
			const build = () => {
				const container = panel();
				container.getChildAt(0).visibilityLayer = 2;
				return container;
			};
			const second = new Camera2d(0, 0, SIZE, SIZE);
			second.cullMask = 1;
			await withCamera(second, async () => {
				const plain = await play(build, false, [nothing]);
				const cached = await play(build, true, [nothing]);
				expectSame(plain.frames[1], cached.frames[1], "two cameras");
				expect(cached.held).toBe(true);
				// one camera from the texture, the other the two on its layer
				expect(cached.draws[1]).toBe(BOXES - 1);
			});
		});

		it("by such a camera, and a child changed after its update still shows", async (ctx) => {
			const { add, shot } = getScene(ctx);
			const second = new Camera2d(0, 0, SIZE, SIZE);
			second.cullMask = 1;
			await withCamera(second, async () => {
				const box = new Box(0, 0, 20, 20, "#ff0000");
				const container = fill(new Container(10, 10, 80, 40), box);
				container.cacheAsTexture = true;
				add(container);
				await shot();
				await shot();
				// as an object updated after the container would
				const update = container.update.bind(container);
				container.update = (dt) => {
					const updated = update(dt);
					container.update = update;
					box.pos.x = 40;
					return updated;
				};
				await shot();
				expect(box.pos.x).toBe(40);
				// into the texture again, and by the second camera; then by it alone
				const { frame, draws } = await shot();
				expect(draws).toBe(2);
				expect(pixel(frame, 15, 15)).toEqual(GREY);
				expect(pixel(frame, 55, 15)).toEqual([255, 0, 0, 255]);
				expect((await shot()).draws).toBe(1);
			});
		});
	});

	describe(`Container#cacheAsTexture, what its children do (${name})`, () => {
		const getScene = useScene(backend);

		const kinds = [
			[
				"a clip",
				() => {
					const clip = fill(
						new Container(10, 16, 40, 24),
						new Box(-6, -6, 20, 20, "#ff0000"),
						new Box(30, 14, 30, 30, "#00ff00"),
					);
					clip.clipping = true;
					return clip;
				},
			],
			[
				"a clip in a clip",
				() => {
					const inner = fill(
						new Container(10, 8, 40, 40),
						new Box(-20, -20, 90, 90, "#ff0000"),
					);
					inner.clipping = true;
					const outer = fill(
						new Container(10, 16, 40, 24),
						inner,
						new Box(-6, -6, 90, 90, "#0000ff"),
					);
					outer.clipping = true;
					return outer;
				},
			],
			[
				"a mask",
				() => {
					const box = new Box(10, 16, 40, 30, "#ff0000");
					box.mask = new Ellipse(20, 15, 30, 20);
					return box;
				},
			],
			[
				"a post effect",
				(renderer) => {
					const box = new Box(10, 16, 40, 30, "#ff0000");
					box.addPostEffect(swap(renderer));
					return box;
				},
			],
			[
				"two post effects",
				(renderer) => {
					const inner = fill(
						new Container(10, 16, 40, 30),
						new Box(0, 0, 12, 12, "#ff0000"),
						new Box(20, 10, 12, 12, "#ffff00"),
					);
					inner.postEffects.push(...swapTwice(renderer));
					return inner;
				},
			],
			[
				"a post effect in a cached container",
				(renderer, cached) => {
					const box = new Box(0, 0, 40, 30, "#ff0000");
					box.addPostEffect(swap(renderer));
					const inner = fill(new Container(10, 16, 40, 30), box);
					inner.cacheAsTexture = cached;
					return inner;
				},
			],
			[
				"a cached container",
				(_renderer, cached) => {
					const inner = fill(
						new Container(10, 16, 40, 30),
						new Box(0, 0, 12, 12, "#ff0000"),
						new Box(20, 10, 12, 12, "#ffff00"),
					);
					inner.cacheAsTexture = cached;
					return inner;
				},
			],
		];

		/** something of each kind, between two boxes that it must leave alone */
		const around = (child) => {
			return fill(
				new Container(6, 4, 80, 60),
				new Box(66, 4, 8, 50, "#ffffff"),
				child,
				new Box(0, 0, 60, 10, "#00ffff"),
			);
		};

		it.for(kinds)("%s inside is in the texture", async ([label, make], ctx) => {
			const { compare, renderer } = getScene(ctx);
			for (const zoom of [1, 2]) {
				const { plain, cached } = await compare(
					(flag) => {
						camera().zoom = zoom;
						return around(make(renderer, flag));
					},
					[
						nothing,
						() => {
							camera().pos.set(4, 2);
						},
						nothing,
					],
				);
				if (label.includes("effect")) {
					// red is what goes in
					const [x, y] = [18 * zoom, 22 * zoom];
					expect(pixel(plain.frames[1], x, y)[0]).toBe(0);
				}
				expect(cached.draws[0]).toBeGreaterThan(2);
				expect(cached.draws.slice(2)).toEqual([0, 0]);
				expect(cached.held).toBe(true);
			}
		});

		it("a clip inside is where it should be at 2 pixels for a unit", async (ctx) => {
			const { play } = getScene(ctx);
			const { frames } = await play(
				() => {
					camera().zoom = 2;
					return around(kinds[0][1]());
				},
				true,
				[nothing],
			);
			// the clip is 40 by 24 units at 16, 20
			for (const frame of frames) {
				expect(pixel(frame, 32, 40)).toEqual([255, 0, 0, 255]);
				expect(pixel(frame, 31, 40)).toEqual(GREY);
				expect(pixel(frame, 32, 39)).toEqual(GREY);
				expect(pixel(frame, 111, 87)).toEqual([0, 255, 0, 255]);
				expect(pixel(frame, 112, 87)).toEqual(GREY);
				expect(pixel(frame, 111, 88)).toEqual(GREY);
			}
		});

		it.for(["a clip", "a mask", "two post effects", "a cached container"])(
			"%s around it applies to the texture",
			async (label, ctx) => {
				const { compare, renderer } = getScene(ctx);
				const { plain, cached } = await compare(
					(flag) => {
						const container = panel(8, 6);
						const outer = fill(new Container(10, 10, 60, 44), container);
						if (label === "a clip") {
							outer.clipping = true;
						} else if (label === "a mask") {
							outer.mask = new Rect(6, 4, 50, 30);
						} else if (label === "two post effects") {
							// (a single one does nothing on a container)
							outer.postEffects.push(...swapTwice(renderer));
						} else {
							outer.resize(100, 80);
							outer.cacheAsTexture = flag;
						}
						return container;
					},
					[nothing],
				);
				expect(cached.draws).toEqual([BOXES, 0]);
				expect(cached.held).toBe(true);
				if (label === "two post effects") {
					// the red box
					expect(pixel(plain.frames[1], 20, 20)).toEqual([0, 0, 255, 255]);
				}
			},
		);

		it.for([
			[
				"clip",
				(container) => {
					container.clipping = true;
					container.getChildAt(0).pos.set(-4, -4, 0);
				},
			],
			[
				"mask",
				(container) => {
					container.mask = new Ellipse(40, 30, 70, 50);
				},
			],
			[
				"pair of post effects",
				(container, renderer) => {
					container.postEffects.push(...swapTwice(renderer));
				},
			],
		])("a %s of its own applies to the texture", async ([, set], ctx) => {
			const { compare, play, renderer } = getScene(ctx);
			const bare = await play(
				() => {
					return panel();
				},
				false,
				[],
			);
			const { plain, cached } = await compare(() => {
				const container = panel();
				set(container, renderer);
				return container;
			}, [nothing]);
			expect(differing(bare.frames[0], plain.frames[1])).toBeGreaterThan(20);
			expect(cached.draws).toEqual([BOXES, 0]);
			expect(cached.held).toBe(true);
		});
	});
}

describe("Container#cacheAsTexture, drawn as without it (Canvas)", () => {
	const getScene = useScene(video.CANVAS);

	it("has no texture", async (ctx) => {
		const { compare } = getScene(ctx);
		const { plain, cached } = await compare(() => {
			return panel();
		}, [
			nothing,
			(container) => {
				container.getChildAt(0).pos.x += 24;
				container.scale(1.25, 1.5);
				container.rotate(0.2);
			},
			(container) => {
				container.invalidateCache();
				camera().pos.set(5, 3);
			},
		]);
		expect(plain.draws).toEqual([BOXES, BOXES, BOXES, BOXES]);
		expect(cached.draws).toEqual(plain.draws);
		expect(cached.held).toBe(false);
		expect(listens(cached.container)).toBe(false);
	});
});
