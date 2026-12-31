/**
 * What `save()` and `restore()` keep, the transforms, and the clip they bring
 * back: the same with the three renderers.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Matrix2d, Matrix3d, Rect, ShaderEffect, video } from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { expectPixelClose, grabFrame } from "./helpers/pixels.js";
import { random } from "./helpers/random.js";

const SIZE = 64;
const RED = [255, 0, 0];
const GREEN = [0, 255, 0];
const BLACK = [0, 0, 0];

const RENDERERS = [["Canvas", video.CANVAS], ...GPU_BACKENDS];

for (const [name, backend] of RENDERERS) {
	const isGPU = backend !== video.CANVAS;

	describe(`renderer state: ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE);
		let drawing;

		/** starts a frame, on black unless told otherwise */
		const start = (ctx, background = "#000000") => {
			const renderer = getRenderer(ctx);
			renderer.backgroundColor.parseCSS(background);
			renderer.clear();
			renderer.save();
			renderer.resetTransform();
			renderer.setColor("#ff0000");
			drawing = renderer;
			return renderer;
		};

		/** ends the frame, and gives the color at a pixel */
		const finish = async (renderer) => {
			renderer.restore();
			drawing = undefined;
			const { data } = await grabFrame(renderer);
			return (x, y) => {
				const at = (y * SIZE + x) * 4;
				return [...data.slice(at, at + 3)];
			};
		};

		afterEach(() => {
			// a test that failed in the middle of a frame leaves it open
			drawing?.restore();
			drawing = undefined;
		});

		describe("save and restore", () => {
			it("bring back every setting", (ctx) => {
				const renderer = start(ctx);
				const effect = isGPU
					? new ShaderEffect(renderer, {
							glsl: "vec4 apply(vec4 color, vec2 uv) { return color; }",
							wgsl: "fn apply(color : vec4f, uv : vec2f) -> vec4f { return color; }",
						})
					: { name: "not read by Canvas" };
				const set = (color, alpha, tint, width, join, limit, dash) => {
					renderer.setColor(color);
					renderer.setGlobalAlpha(alpha);
					renderer.currentTint.parseCSS(tint);
					renderer.lineWidth = width;
					renderer.lineJoin = join;
					renderer.miterLimit = limit;
					renderer.setLineDash(dash);
				};
				const read = () => {
					return {
						color: renderer.currentColor.toHex(),
						alpha: Math.round(renderer.getGlobalAlpha() * 100),
						tint: renderer.currentTint.toHex(),
						width: renderer.lineWidth,
						join: renderer.lineJoin,
						limit: renderer.miterLimit,
						dash: renderer.getLineDash(),
						blend: renderer.getBlendMode(),
						shader: renderer.customShader === effect,
						depth: renderer.currentDepth,
					};
				};

				set("#00ff00", 0.5, "#ff00ff", 6, "bevel", 4, [3, 2]);
				renderer.setBlendMode("multiply");
				renderer.customShader = effect;
				renderer.currentDepth = 7;
				const before = read();
				expect(before).toEqual({
					color: "#00FF00",
					alpha: 50,
					tint: "#FF00FF",
					width: 6,
					join: "bevel",
					limit: 4,
					dash: [3, 2],
					blend: "multiply",
					shader: true,
					depth: 7,
				});

				renderer.save();
				expect(read()).toEqual(before);
				set("#0000ff", 0.25, "#ffff00", 2, "round", 8, []);
				renderer.setBlendMode("normal");
				renderer.customShader = undefined;
				renderer.currentDepth = 1;
				expect(read()).not.toEqual(before);
				renderer.restore();
				expect(read()).toEqual(before);

				renderer.customShader = undefined;
				effect.destroy?.();
			});

			it("keep each level of many, more than the stack starts with", (ctx) => {
				const renderer = start(ctx);
				const levels = 70;
				for (let i = 1; i <= levels; i++) {
					renderer.lineWidth = i;
					renderer.miterLimit = i + 100;
					renderer.setLineDash([i, 1]);
					renderer.save();
				}
				for (let i = levels; i > 0; i--) {
					renderer.lineWidth = 500;
					renderer.miterLimit = 500;
					renderer.restore();
					expect(renderer.lineWidth).toBe(i);
					expect(renderer.miterLimit).toBe(i + 100);
					expect(renderer.getLineDash()).toEqual([i, 1]);
				}
			});

			it("a restore() without a save() changes nothing", (ctx) => {
				const renderer = start(ctx);
				renderer.restore();
				drawing = undefined;
				const effect = { name: "an effect" };
				renderer.lineWidth = 9;
				renderer.setBlendMode("add");
				renderer.customShader = effect;

				renderer.restore();
				expect(renderer.lineWidth).toBe(9);
				expect(renderer.getBlendMode()).toBe("add");
				expect(renderer.customShader).toBe(effect);

				renderer.customShader = undefined;
				renderer.setBlendMode("normal");
				renderer.lineWidth = 1;
			});
		});

		describe("settings, as the HTML standard has them", () => {
			it("a line width stays from one frame to the next", async (ctx) => {
				const renderer = getRenderer(ctx);
				renderer.lineWidth = 9;
				for (let frame = 0; frame < 3; frame++) {
					start(ctx);
					expect(renderer.lineWidth).toBe(9);
					renderer.strokeLine(0, 32, 64, 32);
					const pixel = await finish(renderer);
					expectPixelClose(pixel(32, 32), RED);
					expectPixelClose(pixel(32, 29), RED);
					expectPixelClose(pixel(32, 35), RED);
					expectPixelClose(pixel(32, 25), BLACK);
					expectPixelClose(pixel(32, 39), BLACK);
				}
				renderer.lineWidth = 1;
			});

			it("a value that is not a valid one is ignored", (ctx) => {
				const renderer = start(ctx);
				renderer.lineWidth = 4;
				for (const width of [0, -1, Number.NaN, Infinity]) {
					renderer.lineWidth = width;
					expect(renderer.lineWidth).toBe(4);
				}
				renderer.setGlobalAlpha(0.5);
				for (const alpha of [-0.1, 1.1, Number.NaN, Infinity]) {
					renderer.setGlobalAlpha(alpha);
					expect(renderer.getGlobalAlpha()).toBe(0.5);
				}
				renderer.setGlobalAlpha(0);
				expect(renderer.getGlobalAlpha()).toBe(0);
				renderer.setGlobalAlpha(1);
				expect(renderer.getGlobalAlpha()).toBe(1);
			});

			it("a dash pattern is taken whole, or not at all", (ctx) => {
				const renderer = start(ctx);
				renderer.setLineDash([5, 2]);
				for (const dash of [
					[4, -1],
					[4, Number.NaN],
					[Infinity, 4],
				]) {
					renderer.setLineDash(dash);
					expect(renderer.getLineDash()).toEqual([5, 2]);
				}
				// an odd one is repeated
				renderer.setLineDash([5, 2, 3]);
				expect(renderer.getLineDash()).toEqual([5, 2, 3, 5, 2, 3]);
				// and it is a copy
				const mine = [1, 2];
				renderer.setLineDash(mine);
				mine[0] = 9;
				expect(renderer.getLineDash()).toEqual([1, 2]);
				renderer.setLineDash([]);
				expect(renderer.getLineDash()).toEqual([]);
			});
		});

		describe("transforms", () => {
			/** red over a 16 pixel square, and nothing around it */
			const expectSquareAt = async (renderer, x, y) => {
				const pixel = await finish(renderer);
				for (const [px, py] of [
					[x + 2, y + 2],
					[x + 13, y + 2],
					[x + 2, y + 13],
					[x + 13, y + 13],
				]) {
					expectPixelClose(pixel(px, py), RED);
				}
				for (const [px, py] of [
					[x - 3, y + 8],
					[x + 18, y + 8],
					[x + 8, y - 3],
					[x + 8, y + 18],
				]) {
					expectPixelClose(pixel(px, py), BLACK);
				}
			};

			it("apply in the order they are called", async (ctx) => {
				const renderer = start(ctx);
				renderer.translate(40, 8);
				renderer.rotate(Math.PI / 2);
				renderer.scale(2, 4);
				// (0, 0) to (8, 4), then 16 by 16, turned to the left of x = 40
				renderer.fillRect(0, 0, 8, 4);
				await expectSquareAt(renderer, 24, 8);
			});

			it("a negative scale mirrors", async (ctx) => {
				const renderer = start(ctx);
				renderer.translate(40, 40);
				renderer.scale(-1, -1);
				renderer.fillRect(0, 0, 16, 16);
				await expectSquareAt(renderer, 24, 24);
			});

			for (const [how, args] of [
				["six numbers", [2, 0, 0, 2, 16, 8]],
				["a Matrix2d", [new Matrix2d().translate(16, 8).scale(2, 2)]],
				["a Matrix3d", [new Matrix3d().translate(16, 8).scale(2, 2)]],
			]) {
				it(`transform() adds ${how} to what is set`, async (ctx) => {
					const renderer = start(ctx);
					renderer.translate(8, 8);
					renderer.transform(...args);
					renderer.fillRect(0, 0, 8, 8);
					await expectSquareAt(renderer, 24, 16);
				});

				it(`setTransform() replaces it with ${how}`, async (ctx) => {
					const renderer = start(ctx);
					renderer.translate(8, 8);
					renderer.setTransform(...args);
					renderer.fillRect(0, 0, 8, 8);
					await expectSquareAt(renderer, 16, 8);
				});
			}

			it("resetTransform() starts over", async (ctx) => {
				const renderer = start(ctx);
				renderer.translate(8, 8);
				renderer.rotate(1);
				renderer.resetTransform();
				renderer.fillRect(16, 16, 16, 16);
				await expectSquareAt(renderer, 16, 16);
			});

			it("restore() brings the transform back", async (ctx) => {
				const renderer = start(ctx);
				renderer.translate(16, 16);
				renderer.save();
				renderer.rotate(1);
				renderer.scale(3, 3);
				renderer.restore();
				renderer.fillRect(0, 0, 16, 16);
				await expectSquareAt(renderer, 16, 16);
			});
		});

		describe("the clip", () => {
			it("holds what is drawn before restore(), and not what comes after", async (ctx) => {
				const renderer = start(ctx);
				renderer.save();
				renderer.clipRect(0, 0, 32, 32);
				renderer.fillRect(0, 0, 64, 64);
				renderer.restore();
				renderer.setColor("#00ff00");
				renderer.fillRect(48, 48, 16, 16);
				const pixel = await finish(renderer);
				expectPixelClose(pixel(16, 16), RED);
				expectPixelClose(pixel(40, 40), BLACK);
				expectPixelClose(pixel(56, 56), GREEN);
			});

			it("goes back to the outer one, then to none", async (ctx) => {
				const renderer = start(ctx);
				renderer.save();
				renderer.clipRect(0, 0, 48, 48);
				renderer.save();
				renderer.clipRect(0, 0, 16, 16);
				renderer.restore();
				renderer.fillRect(0, 0, 64, 64);
				renderer.restore();
				renderer.setColor("#00ff00");
				renderer.fillRect(56, 0, 8, 64);
				const pixel = await finish(renderer);
				expectPixelClose(pixel(40, 40), RED);
				expectPixelClose(pixel(52, 40), BLACK);
				expectPixelClose(pixel(60, 60), GREEN);
			});

			it("holds a draw in a blend mode that takes a shader", async (ctx) => {
				const renderer = start(ctx, "#ffffff");
				renderer.save();
				renderer.clipRect(0, 0, 32, 32);
				renderer.setBlendMode("difference");
				// white less red, still waiting to be mixed at restore()
				renderer.fillRect(0, 0, 64, 64);
				renderer.restore();
				const pixel = await finish(renderer);
				expectPixelClose(pixel(16, 16), [0, 255, 255]);
				expectPixelClose(pixel(48, 48), [255, 255, 255]);
				expectPixelClose(pixel(48, 16), [255, 255, 255]);
			});

			it("holds such a draw when an outer clip comes back", async (ctx) => {
				const renderer = start(ctx, "#ffffff");
				renderer.save();
				renderer.clipRect(0, 0, 48, 48);
				renderer.save();
				renderer.clipRect(0, 0, 16, 16);
				renderer.setBlendMode("difference");
				renderer.fillRect(0, 0, 64, 64);
				renderer.restore();
				renderer.restore();
				const pixel = await finish(renderer);
				expectPixelClose(pixel(8, 8), [0, 255, 255]);
				expectPixelClose(pixel(32, 32), [255, 255, 255]);
				expectPixelClose(pixel(56, 56), [255, 255, 255]);
			});
		});

		it("clearRect() erases that part alone, and leaves the settings", async (ctx) => {
			const renderer = start(ctx);
			renderer.lineWidth = 5;
			renderer.fillRect(0, 0, 64, 64);
			renderer.clearRect(16, 16, 16, 16);
			expect(renderer.lineWidth).toBe(5);
			expect(renderer.currentColor.toHex()).toBe("#FF0000");
			renderer.fillRect(20, 20, 4, 4);
			const pixel = await finish(renderer);
			expectPixelClose(pixel(8, 8), RED);
			expectPixelClose(pixel(28, 28), BLACK);
			expectPixelClose(pixel(22, 22), RED);
			expectPixelClose(pixel(40, 40), RED);
		});

		describe("nested as deep as one likes", () => {
			const pick = (next, list) => {
				return list[Math.floor(next() * list.length)];
			};

			/** a tree of save(), restore(), changes and squares */
			const makeCalls = (seed) => {
				const next = random(seed);
				const calls = [];
				let depth = 0;
				const side = () => {
					return Math.floor(next() * 40);
				};
				for (let i = 0; i < 160; i++) {
					const what = next();
					if (what < 0.22) {
						depth++;
						calls.push(["save"]);
					} else if (what < 0.4 && depth > 0) {
						depth--;
						calls.push(["restore"]);
					} else if (what < 0.5) {
						calls.push(["translate", side() - 12, side() - 12]);
					} else if (what < 0.55) {
						calls.push(["scale", pick(next, [1, 2, -1]), pick(next, [1, -1])]);
					} else if (what < 0.6) {
						calls.push(["clipRect", side() - 8, side() - 8, 40, 36]);
					} else if (what < 0.66) {
						const color = pick(next, ["#ff8040", "#40c0ff", "#80ff20"]);
						calls.push(["setColor", color]);
					} else if (what < 0.7) {
						calls.push(["setGlobalAlpha", pick(next, [0.25, 0.5, 1])]);
					} else if (what < 0.74) {
						const mode = pick(next, ["normal", "add", "multiply"]);
						calls.push(["setBlendMode", mode]);
					} else {
						calls.push(["fillRect", side() - 8, side() - 8, 16, 12]);
					}
				}
				while (depth-- > 0) {
					calls.push(["restore"], ["fillRect", side(), side(), 9, 9]);
				}
				return calls;
			};

			const drawNested = (renderer, calls) => {
				for (const [name, ...args] of calls) {
					renderer[name](...args);
				}
			};

			/** each square alone, after the changes still in effect there */
			const drawFlat = (renderer, calls) => {
				const levels = [[]];
				for (const call of calls) {
					if (call[0] === "save") {
						levels.push([]);
					} else if (call[0] === "restore") {
						levels.pop();
					} else if (call[0] === "fillRect") {
						renderer.save();
						drawNested(renderer, [...levels.flat(), call]);
						renderer.restore();
					} else {
						levels.at(-1).push(call);
					}
				}
			};

			for (const seed of [2, 3, 4, 5, 6, 7, 8, 9]) {
				it(`draws what it does without nesting (${seed})`, async (ctx) => {
					const calls = makeCalls(seed);
					const pictures = [];
					for (const draw of [drawFlat, drawNested]) {
						const renderer = start(ctx, "#404040");
						draw(renderer, calls);
						renderer.restore();
						drawing = undefined;
						pictures.push((await grabFrame(renderer)).data.slice());
					}
					const [flat, nested] = pictures;
					expect(
						flat.some((value, i) => {
							return i % 4 !== 3 && value !== 0x40;
						}),
					).toBe(true);
					const wrong = nested.findIndex((value, i) => {
						return Math.abs(value - flat[i]) > 1;
					});
					expect(wrong, "the first value that differs").toBe(-1);
				});
			}
		});

		describe("reset() in the middle of a draw", () => {
			/** all of the screen is drawn on again */
			const expectWhole = async (renderer, ctx, projection) => {
				drawing = undefined;
				renderer.setProjection(projection);
				const again = start(ctx);
				again.fillRect(0, 0, 64, 64);
				const pixel = await finish(again);
				for (const at of [2, 24, 40, 61]) {
					expectPixelClose(pixel(at, at), RED);
				}
			};

			it("puts every setting back to what it starts at", (ctx) => {
				const renderer = start(ctx);
				const projection = renderer.projectionMatrix.clone();
				const smoothing = renderer.settings.antiAlias;
				renderer.save();
				renderer.lineWidth = 3;
				renderer.lineJoin = "round";
				renderer.miterLimit = 4;
				renderer.setLineDash([5, 2]);
				renderer.setGlobalAlpha(0.5);
				renderer.setBlendMode("add");
				renderer.currentTint.parseCSS("#ff0000");
				renderer.save();
				renderer.reset();
				drawing = undefined;
				expect(renderer.lineWidth).toBe(1);
				expect(renderer.lineJoin).toBe("miter");
				expect(renderer.miterLimit).toBe(10);
				expect(renderer.getLineDash()).toEqual([]);
				expect(renderer.getGlobalAlpha()).toBe(1);
				expect(renderer.getBlendMode()).toBe("normal");
				expect(renderer.currentColor.toHex()).toBe("#000000");
				expect(renderer.currentTint.toHex()).toBe("#FFFFFF");
				if (!isGPU) {
					// and so are those of the context itself
					const context = renderer.getContext();
					expect(context.globalAlpha).toBe(1);
					expect(context.globalCompositeOperation).toBe("source-over");
					expect(context.getLineDash()).toEqual([]);
					expect(context.imageSmoothingEnabled).toBe(smoothing);
				}
				renderer.setProjection(projection);
			});

			it("leaves no clip, however deep", async (ctx) => {
				const renderer = start(ctx);
				const projection = renderer.projectionMatrix.clone();
				renderer.save();
				renderer.clipRect(0, 0, 32, 32);
				renderer.save();
				renderer.clipRect(0, 0, 16, 16);
				renderer.reset();
				await expectWhole(renderer, ctx, projection);
			});

			it("leaves no mask", async (ctx) => {
				const renderer = start(ctx);
				const projection = renderer.projectionMatrix.clone();
				renderer.save();
				renderer.setMask(new Rect(0, 0, 16, 16));
				renderer.save();
				renderer.reset();
				await expectWhole(renderer, ctx, projection);
			});

			it("the restore() calls still to come change nothing", async (ctx) => {
				const renderer = start(ctx);
				const projection = renderer.projectionMatrix.clone();
				renderer.save();
				renderer.clipRect(0, 0, 16, 16);
				renderer.reset();
				renderer.setProjection(projection);
				renderer.setColor("#00ff00");
				renderer.restore();
				renderer.restore();
				renderer.fillRect(0, 0, 64, 64);
				drawing = undefined;
				const { data } = await grabFrame(renderer);
				expectPixelClose([...data.slice(0, 3)], GREEN);
				expectPixelClose([...data.slice(-4, -1)], GREEN);
				await expectWhole(renderer, ctx, projection);
			});

			it("in a view that leans back", async (ctx) => {
				const renderer = start(ctx, "#00ff00");
				const projection = renderer.projectionMatrix.clone();
				const leaning = projection.clone();
				leaning.val[7] = 0.005;
				renderer.save();
				renderer.setProjection(leaning);
				renderer.save();
				renderer.clipRect(0, 0, 16, 16);
				renderer.reset();
				if (!isGPU) {
					// cleared already, on the canvas and not on what leans
					const { data } = await grabFrame(renderer);
					expectPixelClose([...data.slice(0, 3)], GREEN);
					expectPixelClose([...data.slice(-4, -1)], GREEN);
				}
				await expectWhole(renderer, ctx, projection);
			});
		});

		if (isGPU) {
			it("restore() keeps the batch, unless the clip changes", (ctx) => {
				const renderer = start(ctx);
				const [host, names] = renderer.gl
					? [renderer.gl, ["drawElements", "drawArrays"]]
					: [GPURenderPassEncoder.prototype, ["drawIndexed", "draw"]];
				const spies = names.map((name) => {
					return vi.spyOn(host, name);
				});
				/** the draw calls three squares take, the second in a save() */
				const callsFor = (clip, clipInside) => {
					renderer.flush();
					for (const spy of spies) {
						spy.mockClear();
					}
					renderer.save();
					clip();
					renderer.fillRect(0, 0, 8, 8);
					renderer.save();
					clipInside();
					renderer.fillRect(16, 0, 8, 8);
					renderer.restore();
					renderer.fillRect(32, 0, 8, 8);
					renderer.flush();
					renderer.restore();
					return spies.reduce((sum, spy) => {
						return sum + spy.mock.calls.length;
					}, 0);
				};
				const none = () => {};
				const large = () => {
					renderer.clipRect(0, 0, 48, 48);
				};
				const small = () => {
					renderer.clipRect(0, 0, 32, 32);
				};
				try {
					expect(callsFor(none, none)).toBe(1);
					expect(callsFor(large, none)).toBe(1);
					expect(callsFor(large, large)).toBe(1);
					expect(callsFor(none, small)).toBe(3);
					expect(callsFor(large, small)).toBe(3);
				} finally {
					for (const spy of spies) {
						spy.mockRestore();
					}
				}
			});

			it("toFrameTexture() lets draws blend again, even when it fails", (ctx) => {
				const renderer = start(ctx);
				const suspended = renderer._advancedBlend.suspended;
				const seen = [];
				const spy = vi
					.spyOn(renderer, "_toFrameTexture")
					.mockImplementation((options) => {
						seen.push([renderer._advancedBlend.suspended, options]);
						if (options.fail) {
							throw new Error("no texture");
						}
						return "a texture";
					});
				expect(renderer.toFrameTexture()).toBe("a texture");
				expect(() => {
					renderer.toFrameTexture({ fail: true });
				}).toThrow("no texture");
				expect(seen).toEqual([
					[suspended + 1, {}],
					[suspended + 1, { fail: true }],
				]);
				expect(renderer._advancedBlend.suspended).toBe(suspended);
				spy.mockRestore();
			});

			it("addBatcher() takes this renderer's batchers, each name once", (ctx) => {
				const renderer = getRenderer(ctx);
				const quad = renderer.batchers.get("quad");
				const Batcher = Object.getPrototypeOf(Object.getPrototypeOf(quad));
				const batcher = Object.create(Batcher);
				expect(() => {
					renderer.addBatcher({}, "mine");
				}).toThrow("must be a WebG");
				renderer.addBatcher(batcher, "mine");
				expect(renderer.batchers.get("mine")).toBe(batcher);
				expect(renderer.currentBatcher).not.toBe(batcher);
				expect(() => {
					renderer.addBatcher(batcher, "mine");
				}).toThrow("Invalid Batcher name");
				renderer.batchers.delete("mine");

				const set = vi.spyOn(renderer, "setBatcher").mockReturnValue(batcher);
				renderer.addBatcher(batcher, "active", true);
				expect(set).toHaveBeenCalledWith("active");
				set.mockRestore();
				renderer.batchers.delete("active");
			});

			it("deleteMeshGeometry() releases it, and forgets its waiting draws", (ctx) => {
				const renderer = getRenderer(ctx);
				const mesh = { name: "a mesh" };
				const forget = vi.spyOn(renderer, "removeQueuedTransparent");
				const releases = [...renderer.batchers.values()]
					.filter((batcher) => {
						return typeof batcher.releaseRetained === "function";
					})
					.map((batcher) => {
						return vi.spyOn(batcher, "releaseRetained");
					});
				expect(releases.length).toBeGreaterThan(0);
				renderer.deleteMeshGeometry(mesh);
				expect(forget).toHaveBeenCalledWith(mesh);
				for (const release of releases) {
					expect(release).toHaveBeenCalledWith(mesh);
					release.mockRestore();
				}
				forget.mockRestore();
			});

			it("the shadow of a set waits for the transparent pass", (ctx) => {
				const renderer = getRenderer(ctx);
				const mesh = { _shadowParams: new Float32Array(4) };
				const matrix = new Matrix3d();
				const drawInstancedShadow = vi.fn();
				const queue = vi
					.spyOn(renderer, "queueTransparent")
					.mockImplementation(() => {});
				const batcher = renderer.currentBatcher;
				renderer.currentBatcher = { drawInstancedShadow };
				const set = vi
					.spyOn(renderer, "setBatcher")
					.mockReturnValue(renderer.currentBatcher);
				try {
					const quad = { lit: false };
					renderer.drawInstancedShadow(mesh, matrix, quad);
					const tint = queue.mock.calls[0][2];
					expect(queue).toHaveBeenCalledWith(
						quad,
						matrix,
						tint,
						"normal",
						mesh,
					);
					expect(drawInstancedShadow).not.toHaveBeenCalled();

					renderer._transparentFlushing = true;
					renderer.drawInstancedShadow(mesh, matrix, quad);
					expect(set).toHaveBeenLastCalledWith("mesh");
					expect(drawInstancedShadow).toHaveBeenLastCalledWith(
						mesh,
						matrix,
						tint,
						quad,
						mesh._shadowParams,
					);
					const lit = { lit: true };
					const params = new Float32Array(4);
					renderer.drawInstancedShadow(mesh, matrix, lit, params);
					expect(set).toHaveBeenLastCalledWith("litMesh");
					expect(drawInstancedShadow.mock.lastCall[4]).toBe(params);
				} finally {
					renderer._transparentFlushing = false;
					renderer.currentBatcher = batcher;
					queue.mockRestore();
					set.mockRestore();
				}
			});
		}
	});
}

for (const [name, backend] of RENDERERS) {
	describe(`renderer state, on a transparent canvas: ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, { transparent: true });

		it("clearRect() leaves nothing there, not black", async (ctx) => {
			const renderer = getRenderer(ctx);
			renderer.clear();
			renderer.setColor("#ff0000");
			renderer.fillRect(0, 0, 64, 64);
			renderer.clearRect(16, 16, 16, 16);
			const { data } = await grabFrame(renderer);
			const alphaAt = (x, y) => {
				return data[(y * SIZE + x) * 4 + 3];
			};
			expect(alphaAt(8, 8)).toBe(255);
			expect(alphaAt(24, 24)).toBe(0);
			expect(alphaAt(40, 40)).toBe(255);
		});
	});
}
