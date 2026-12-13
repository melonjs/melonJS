import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Application,
	Bounds,
	boot,
	Container,
	Renderable,
	video,
} from "../src/index.js";

describe("Renderable", () => {
	describe("bounds updates", () => {
		let renderable;
		beforeEach(() => {
			renderable = new Renderable(50, 50, 100, 100);
			renderable.anchorPoint.set(0, 0);
		});

		it("renderable has correct bounds", () => {
			const bounds = renderable.getBounds();
			expect(bounds.x).toEqual(50);
			expect(bounds.y).toEqual(50);
			expect(bounds.width).toEqual(100);
			expect(bounds.height).toEqual(100);
		});

		it("renderable has correct bounds when changing anchor point", () => {
			renderable.anchorPoint.set(0.5, 0.5);
			const bounds = renderable.getBounds();
			expect(bounds.x).toEqual(0);
			expect(bounds.y).toEqual(0);
			expect(bounds.width).toEqual(100);
			expect(bounds.height).toEqual(100);
		});

		it("setting x, y position changes bounds pos", () => {
			renderable.anchorPoint.set(0, 0);
			renderable.pos.x = 10;
			expect(renderable.getBounds().x).toEqual(10);
			renderable.pos.y = 120;
			expect(renderable.getBounds().y).toEqual(120);
		});

		it("resizing the renderable changes its bounds width", () => {
			renderable.resize(20, 20);
			expect(renderable.getBounds().width).toEqual(20);
		});

		it("resizing the renderable changes its bounds height", () => {
			renderable.resize(20, 20);
			expect(renderable.getBounds().height).toEqual(20);
		});
	});

	describe("bounds with no transform", () => {
		// the box as it was computed before the no-transform path wrote it
		// directly: a cleared Bounds, the frame added, moved by the anchor,
		// then centred on the absolute position
		const reference = (r, absolute) => {
			const b = new Bounds();
			b.clear();
			b.addFrame(0, 0, r.width, r.height);
			b.translate(-r.width * r.anchorPoint.x, -r.height * r.anchorPoint.y);
			if (absolute) {
				const p = r.getAbsolutePosition();
				b.centerOn(p.x + b.x + b.width / 2, p.y + b.y + b.height / 2);
			}
			return [b.min.x, b.min.y, b.max.x, b.max.y];
		};
		const box = (b) => {
			return [b.min.x, b.min.y, b.max.x, b.max.y];
		};

		it("gives the same box as clear, addFrame, translate and centerOn, to the last bit", () => {
			const positions = [
				0, 0.1, -0.3, 12.345678, 1e-7, 123456789.123, -98765.4321,
			];
			const sizes = [
				0,
				0.1,
				7.3,
				33.333333,
				1000000.7,
				-5,
				// negative and fractional: the right edge is not the left one plus
				// the width, to the last bit
				-12.077,
				Infinity,
				Number.NaN,
			];
			const anchors = [0, 0.5, 1, 0.3, 1 / 3];
			const parent = new Container(0.1, 0.7, 100, 100);
			parent.autoDepth = false;
			const r = new Renderable(0, 0, 10, 10);
			parent.addChild(r);
			let checked = 0;
			for (const x of positions) {
				for (const w of sizes) {
					for (const a of anchors) {
						r.pos.set(x, -x * 0.7, 0);
						r.width = w;
						r.height = sizes[(sizes.indexOf(w) + 3) % sizes.length];
						r.anchorPoint.set(a, 1 - a);
						for (const absolute of [true, false]) {
							// Object.is on each number: -0 and NaN must match too
							expect(box(r.updateBounds(absolute))).toEqual(
								reference(r, absolute),
							);
							checked++;
						}
					}
				}
			}
			expect(checked).toEqual(
				positions.length * sizes.length * anchors.length * 2,
			);
		});

		it("ignores a transform the renderable does not apply, as a mesh does", () => {
			const r = new Renderable(40.25, 13.5, 30, 20);
			r.autoTransform = false;
			r.rotate(0.7);
			r.scale(2, 3);
			expect(box(r.updateBounds())).toEqual(reference(r, true));
			expect(r.getBounds().width).toEqual(30);
		});

		it("takes the same path once a transform is undone", () => {
			const r = new Renderable(40.25, 13.5, 30, 20);
			r.rotate(0.5);
			r.currentTransform.identity();
			expect(box(r.updateBounds())).toEqual(reference(r, true));
		});

		it("a rotated renderable is still bounded by its turned corners, around its position", () => {
			const r = new Renderable(200, 100, 100, 100);
			r.anchorPoint.set(0.5, 0.5);
			r.rotate(Math.PI / 4);
			// the matrix holds 32-bit floats: exact to about 1e-6
			const b = r.updateBounds();
			expect(b.width).toBeCloseTo(100 * Math.SQRT2, 4);
			expect(b.height).toBeCloseTo(100 * Math.SQRT2, 4);
			expect(b.centerX).toBeCloseTo(200, 4);
			expect(b.centerY).toBeCloseTo(100, 4);
			// relative to the renderable alone, without its position
			const local = r.updateBounds(false);
			expect(local.centerX).toBeCloseTo(0, 4);
			expect(local.centerY).toBeCloseTo(0, 4);
		});
	});

	describe("visibleInAllCameras", () => {
		it("should default to false", () => {
			const renderable = new Renderable(0, 0, 50, 50);
			expect(renderable.visibleInAllCameras).toEqual(false);
		});

		it("should be settable to true", () => {
			const renderable = new Renderable(0, 0, 50, 50);
			renderable.visibleInAllCameras = true;
			expect(renderable.visibleInAllCameras).toEqual(true);
		});

		it("should be independent from floating", () => {
			const renderable = new Renderable(0, 0, 50, 50);
			renderable.floating = true;
			expect(renderable.visibleInAllCameras).toEqual(false);
			renderable.visibleInAllCameras = true;
			expect(renderable.floating).toEqual(true);
			expect(renderable.visibleInAllCameras).toEqual(true);
		});
	});

	describe("getAbsoluteBounds returns the correct value", () => {
		let rootContainer;
		let childContainer;
		let renderable;
		beforeAll(() => {
			rootContainer = new Container(0, 0, 1000, 1000, true);
			childContainer = new Container(100, 100, 500, 500);
			renderable = new Renderable(50, 50, 50, 50);
			childContainer.anchorPoint.set(0, 0);
			renderable.anchorPoint.set(0, 0);
			childContainer.enableChildBoundsUpdate = true;
		});

		it("create and add a child container to the root container", () => {
			rootContainer.addChild(childContainer);
			expect(childContainer.isAttachedToRoot()).toEqual(true);
		});

		it("renderable should have a correct absolute position once added", () => {
			childContainer.addChild(renderable);
			expect(renderable.getBounds().x).toEqual(150);
			expect(renderable.getBounds().y).toEqual(150);
		});

		it("changing the renderable position, change the absolute pos", () => {
			renderable.pos.set(200, 100, 0);
			expect(renderable.getBounds().x).toEqual(300);
			expect(renderable.getBounds().y).toEqual(200);
		});

		it("changing the parent container position, also change the renderable absolute pos", () => {
			childContainer.shift(200, 300);
			expect(renderable.getBounds().x).toEqual(400); // 200 + 200
			expect(renderable.getBounds().y).toEqual(400); // 100 + 300
		});

		it("renderable in a floating container", () => {
			expect(renderable.isFloating).toEqual(false);
			childContainer.floating = true;
			expect(renderable.isFloating).toEqual(true);
		});

		it("floating renderable in a container", () => {
			childContainer.floating = false;
			renderable.floating = true;
			expect(renderable.isFloating).toEqual(true);
		});
	});

	describe("postEffects", () => {
		let renderable;
		beforeEach(() => {
			renderable = new Renderable(0, 0, 100, 100);
		});

		it("should start with an empty postEffects array", () => {
			expect(renderable.postEffects).toEqual([]);
		});

		it("addPostEffect should add and return the effect", () => {
			const effect = { enabled: true };
			const result = renderable.addPostEffect(effect);
			expect(result).toBe(effect);
			expect(renderable.postEffects).toHaveLength(1);
			expect(renderable.postEffects[0]).toBe(effect);
		});

		it("addPostEffect should support multiple effects", () => {
			const a = { enabled: true };
			const b = { enabled: true };
			renderable.addPostEffect(a);
			renderable.addPostEffect(b);
			expect(renderable.postEffects).toHaveLength(2);
			expect(renderable.postEffects[0]).toBe(a);
			expect(renderable.postEffects[1]).toBe(b);
		});

		it("getPostEffect with class should find by instanceof", () => {
			class EffectA {
				constructor() {
					this.enabled = true;
				}
			}
			class EffectB {
				constructor() {
					this.enabled = true;
				}
			}
			const a = new EffectA();
			const b = new EffectB();
			renderable.addPostEffect(a);
			renderable.addPostEffect(b);
			expect(renderable.getPostEffect(EffectA)).toBe(a);
			expect(renderable.getPostEffect(EffectB)).toBe(b);
		});

		it("getPostEffect with class should return undefined if not found", () => {
			class EffectA {
				constructor() {
					this.enabled = true;
				}
			}
			expect(renderable.getPostEffect(EffectA)).toBeUndefined();
		});

		it("getPostEffect without args should return the full array", () => {
			const a = { enabled: true };
			renderable.addPostEffect(a);
			const result = renderable.getPostEffect();
			expect(result).toBe(renderable.postEffects);
			expect(result).toHaveLength(1);
		});

		it("removePostEffect should remove the effect", () => {
			const a = { enabled: true };
			const b = { enabled: true };
			renderable.addPostEffect(a);
			renderable.addPostEffect(b);
			renderable.removePostEffect(a);
			expect(renderable.postEffects).toHaveLength(1);
			expect(renderable.postEffects[0]).toBe(b);
		});

		it("removePostEffect should call destroy if available", () => {
			let destroyed = false;
			const effect = {
				enabled: true,
				destroy() {
					destroyed = true;
				},
			};
			renderable.addPostEffect(effect);
			renderable.removePostEffect(effect);
			expect(destroyed).toEqual(true);
		});

		it("removePostEffect should be a no-op for unknown effects", () => {
			const a = { enabled: true };
			const b = { enabled: true };
			renderable.addPostEffect(a);
			renderable.removePostEffect(b);
			expect(renderable.postEffects).toHaveLength(1);
		});

		it("direct array assignment should work", () => {
			const a = { enabled: true };
			const b = { enabled: true };
			renderable.postEffects = [a, b];
			expect(renderable.postEffects).toHaveLength(2);
			expect(renderable.postEffects[0]).toBe(a);
		});
	});

	describe("shader (deprecated getter/setter)", () => {
		let renderable;
		beforeEach(() => {
			renderable = new Renderable(0, 0, 100, 100);
		});

		it("shader getter should return postEffects[0]", () => {
			const effect = { enabled: true };
			renderable.postEffects = [effect];
			expect(renderable.shader).toBe(effect);
		});

		it("shader getter should return undefined when no effects", () => {
			expect(renderable.shader).toBeUndefined();
		});

		it("shader setter should set postEffects to [value]", () => {
			const effect = { enabled: true };
			renderable.shader = effect;
			expect(renderable.postEffects).toHaveLength(1);
			expect(renderable.postEffects[0]).toBe(effect);
		});

		it("shader setter with undefined should clear postEffects", () => {
			renderable.addPostEffect({ enabled: true });
			renderable.addPostEffect({ enabled: true });
			renderable.shader = undefined;
			expect(renderable.postEffects).toHaveLength(0);
		});

		it("shader setter should replace all existing effects", () => {
			renderable.addPostEffect({ enabled: true, id: 1 });
			renderable.addPostEffect({ enabled: true, id: 2 });
			const newEffect = { enabled: true, id: 3 };
			renderable.shader = newEffect;
			expect(renderable.postEffects).toHaveLength(1);
			expect(renderable.postEffects[0]).toBe(newEffect);
		});
	});

	describe("destroy cleans up postEffects", () => {
		it("should destroy all effects on renderable destroy", () => {
			const renderable = new Renderable(0, 0, 100, 100);
			let destroyCount = 0;
			renderable.addPostEffect({
				enabled: true,
				destroy() {
					destroyCount++;
				},
			});
			renderable.addPostEffect({
				enabled: true,
				destroy() {
					destroyCount++;
				},
			});
			renderable.destroy();
			expect(destroyCount).toEqual(2);
			expect(renderable.postEffects).toHaveLength(0);
		});
	});

	describe("postEffect pipeline integration", () => {
		let app;
		beforeAll(async () => {
			boot();
			app = new Application(800, 600, {
				parent: "screen",
				scale: "auto",
				renderer: video.CANVAS,
			});
			await app.init();
		});

		it("preDraw with single effect should set customShader", () => {
			const renderer = app.renderer;
			const renderable = new Renderable(0, 0, 100, 100);
			const effect = { enabled: true };
			renderable.addPostEffect(effect);

			renderable.preDraw(renderer);
			expect(renderer.customShader).toBe(effect);
			renderable.postDraw(renderer);
		});

		it("preDraw with no effects should not set customShader", () => {
			const renderer = app.renderer;
			const renderable = new Renderable(0, 0, 100, 100);

			renderable.preDraw(renderer);
			expect(renderer.customShader).toBeUndefined();
			renderable.postDraw(renderer);
		});

		it("preDraw/postDraw should not leak customShader state", () => {
			const renderer = app.renderer;
			const renderable = new Renderable(0, 0, 100, 100);
			const effect = { enabled: true };
			renderable.addPostEffect(effect);

			renderable.preDraw(renderer);
			// during draw, customShader should be set (single-effect fast path)
			expect(renderer.customShader).toBe(effect);
			renderable.postDraw(renderer);
			// after postDraw's restore(), customShader should be cleared
			expect(renderer.customShader).toBeUndefined();
		});

		it("a child with no effects of its own drops its container's shader", () => {
			// in the order Container#draw calls them: the child draws inside
			// its container's preDraw/postDraw, and starts without its shader
			const renderer = app.renderer;
			const group = new Container(0, 0, 100, 100);
			const effect = { enabled: true };
			group.addPostEffect(effect);
			const child = new Renderable(10, 10, 10, 10);

			// recorded, and checked once every save has its restore, so a
			// failure here leaves the renderer as the next test expects it
			const seen = [];
			group.preDraw(renderer);
			seen.push(renderer.customShader);
			child.preDraw(renderer);
			seen.push(renderer.customShader);
			child.postDraw(renderer);
			seen.push(renderer.customShader);
			group.postDraw(renderer);
			seen.push(renderer.customShader);

			expect(seen).toEqual([effect, undefined, effect, undefined]);
		});

		it("disabled single effect should not be set as customShader", () => {
			const renderer = app.renderer;
			const renderable = new Renderable(0, 0, 100, 100);
			renderable.addPostEffect({ enabled: false });

			renderable.preDraw(renderer);
			// disabled effect should not set customShader
			expect(renderer.customShader).toBeUndefined();
			renderable.postDraw(renderer);
			expect(renderer.customShader).toBeUndefined();
		});

		it("_postEffectManaged flag should prevent preDraw from calling beginPostEffect", () => {
			const renderer = app.renderer;
			const renderable = new Renderable(0, 0, 100, 100);
			renderable.addPostEffect({ enabled: true });
			renderable.addPostEffect({ enabled: true });

			// simulate camera-managed mode
			renderable._postEffectManaged = true;
			renderable.preDraw(renderer);
			// managed mode: beginPostEffect is NOT called from preDraw,
			// so customShader should not be set
			expect(renderer.customShader).toBeUndefined();
			renderable.postDraw(renderer);
			expect(renderer.customShader).toBeUndefined();
			renderable._postEffectManaged = false;
		});

		it("multiple effects on renderable should trigger beginPostEffect", () => {
			const renderer = app.renderer;
			const renderable = new Renderable(0, 0, 100, 100);
			renderable.addPostEffect({ enabled: true });
			renderable.addPostEffect({ enabled: true });

			// On the Canvas renderer beginPostEffect returns false (no-op), so the
			// only thing observable here is that it was REACHED. The test is named
			// for that, so assert it: previously the body just called preDraw and
			// postDraw and asserted nothing, passing whether or not the effect
			// path ran at all.
			const beginSpy = vi.spyOn(renderer, "beginPostEffect");
			renderable.preDraw(renderer);
			renderable.postDraw(renderer);
			expect(beginSpy).toHaveBeenCalled();
			beginSpy.mockRestore();
		});

		it("clearPostEffects should remove all and destroy", () => {
			const renderable = new Renderable(0, 0, 100, 100);
			let count = 0;
			renderable.addPostEffect({
				enabled: true,
				destroy() {
					count++;
				},
			});
			renderable.addPostEffect({
				enabled: true,
				destroy() {
					count++;
				},
			});
			renderable.clearPostEffects();
			expect(renderable.postEffects).toHaveLength(0);
			expect(count).toEqual(2);
		});
	});
});
