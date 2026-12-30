/**
 * One effect on a renderable of a game's own that draws with shapes. No shape
 * reads the effect it is drawn with: the renderer notices, and from its next
 * draw on the renderable is drawn whole first, then through its effect.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Container,
	InvertEffect,
	Rect,
	Renderable,
	Sprite,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";

const SIZE = 64;
const WHITE = [255, 255, 255];
const RED = [255, 0, 0];
const CYAN = [0, 255, 255];
const MAGENTA = [255, 0, 255];

/** draws what the test gives it */
class Custom extends Renderable {
	constructor(paint) {
		super(8, 8, 48, 48);
		this.anchorPoint.set(0, 0);
		this.paint = paint;
	}
	draw(renderer) {
		this.paint(renderer);
	}
}

for (const [name, backend] of GPU_BACKENDS) {
	describe(`one effect on shapes: ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, { antiAlias: false });
		const made = [];

		afterEach(() => {
			vi.restoreAllMocks();
			for (const one of made.splice(0)) {
				one.destroy();
			}
		});

		const custom = (paint) => {
			const one = new Custom(paint);
			made.push(one);
			return one;
		};

		/** the renderer's call to draw something whole first */
		const spyOnCapture = (renderer) => {
			// made on first use with WebGPU
			const pool = renderer._postEffectPool?.() ?? renderer._renderTargetPool;
			return vi.spyOn(pool, "begin");
		};

		/** draws it over white, and gives the color at a pixel */
		const draw = async (renderer, one) => {
			renderer.clear();
			renderer.save();
			renderer.resetTransform();
			renderer.clearColor("#ffffff", true);
			one.preDraw(renderer);
			one.draw(renderer);
			one.postDraw(renderer);
			renderer.restore();
			const { data } = await grabFrame(renderer);
			return (x, y) => {
				return [...data.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)];
			};
		};

		for (const [shape, paint] of Object.entries({
			fillRect: (r) => {
				r.fillRect(8, 8, 48, 48);
			},
			fillEllipse: (r) => {
				r.fillEllipse(32, 32, 24, 24);
			},
			"a thick strokeLine": (r) => {
				r.lineWidth = 20;
				r.strokeLine(8, 32, 56, 32);
			},
			"a path": (r) => {
				r.beginPath();
				r.rect(8, 8, 48, 48);
				r.fill();
			},
			"fill(shape)": (r) => {
				r.fill(new Rect(8, 8, 48, 48));
			},
		})) {
			it(`${shape} goes through it, from its second draw`, async (ctx) => {
				const renderer = getRenderer(ctx);
				const one = custom((r) => {
					r.setColor("#ff0000");
					paint(r);
				});
				one.addPostEffect(new InvertEffect(renderer));
				// drawn all the same, before the renderer knows
				expect((await draw(renderer, one))(32, 32)).toEqual(RED);
				for (let i = 0; i < 2; i++) {
					const pixel = await draw(renderer, one);
					expect(pixel(32, 32)).toEqual(CYAN);
					// and nothing around it
					expect(pixel(3, 3)).toEqual(WHITE);
				}
			});
		}

		it("images and shapes together: each through it once", async (ctx) => {
			const renderer = getRenderer(ctx);
			const image = solidCanvas("#00ff00", 8);
			const one = custom((r) => {
				r.drawImage(image, 0, 0, 8, 8, 8, 8, 8, 8);
				r.setColor("#ff0000");
				r.fillRect(32, 32, 8, 8);
			});
			one.addPostEffect(new InvertEffect(renderer));
			expect((await draw(renderer, one))(12, 12)).toEqual(MAGENTA);
			const pixel = await draw(renderer, one);
			expect(pixel(12, 12)).toEqual(MAGENTA);
			expect(pixel(36, 36)).toEqual(CYAN);
		});

		it("without an effect, or with it disabled, nothing is captured", async (ctx) => {
			const renderer = getRenderer(ctx);
			const begin = spyOnCapture(renderer);
			const one = custom((r) => {
				r.setColor("#ff0000");
				r.fillRect(8, 8, 48, 48);
			});
			await draw(renderer, one);
			expect((await draw(renderer, one))(32, 32)).toEqual(RED);
			one.addPostEffect(new InvertEffect(renderer)).enabled = false;
			await draw(renderer, one);
			expect((await draw(renderer, one))(32, 32)).toEqual(RED);
			expect(begin).not.toHaveBeenCalled();
		});

		it("what draws images only stays as fast, masked or not", async (ctx) => {
			const renderer = getRenderer(ctx);
			const begin = spyOnCapture(renderer);
			const image = solidCanvas("#00ff00", 8);
			const drawImage = (r) => {
				r.drawImage(image, 0, 0, 8, 8, 8, 8, 48, 48);
			};
			const plain = custom(drawImage);
			// its own mask, and one it sets as it draws
			const masked = custom(drawImage);
			masked.mask = new Rect(0, 0, 40, 40);
			const clipped = custom((r) => {
				r.save();
				r.setMask(new Rect(8, 8, 40, 40));
				drawImage(r);
				r.clearMask();
				r.restore();
			});
			const sprite = new Sprite(32, 32, { image });
			made.push(sprite);
			for (const one of [plain, masked, clipped, sprite]) {
				one.addPostEffect(new InvertEffect(renderer));
				await draw(renderer, one);
				expect((await draw(renderer, one))(32, 32)).toEqual(MAGENTA);
			}
			expect(begin).not.toHaveBeenCalled();
		});

		it("a gradient, which is an image to the renderer, stays as fast", async (ctx) => {
			const renderer = getRenderer(ctx);
			const begin = spyOnCapture(renderer);
			const gradient = renderer.createLinearGradient(0, 0, 0, 64);
			gradient.addColorStop(0, "#ff0000").addColorStop(1, "#ff0000");
			for (const paint of [
				(r) => {
					r.fillRect(8, 8, 48, 48);
				},
				(r) => {
					r.fillEllipse(32, 32, 24, 24);
				},
			]) {
				const one = custom((r) => {
					r.setColor(gradient);
					paint(r);
				});
				one.addPostEffect(new InvertEffect(renderer));
				await draw(renderer, one);
				expect((await draw(renderer, one))(32, 32)).toEqual(CYAN);
			}
			expect(begin).not.toHaveBeenCalled();
		});

		it("only what drew the shapes is captured, whatever else has an effect", async (ctx) => {
			const renderer = getRenderer(ctx);
			const drawImage = (r) => {
				r.drawImage(solidCanvas("#00ff00", 8), 0, 0, 8, 8, 8, 8, 48, 48);
			};
			// draws an image that has an effect of its own, after a shape
			const icon = custom(drawImage);
			icon.addPostEffect(new InvertEffect(renderer));
			const panel = custom((r) => {
				r.fillRect(8, 8, 48, 48);
				icon.preDraw(r);
				icon.draw(r);
				icon.postDraw(r);
			});
			const shared = new InvertEffect(renderer);
			shared.shared = true;
			panel.addPostEffect(shared);
			await draw(renderer, panel);
			expect(icon.postEffectNeedsCapture).toBe(false);
			expect(panel.postEffectNeedsCapture).toBe(true);
			// and drawn next with that same effect
			const other = custom(drawImage);
			other.addPostEffect(shared);
			await draw(renderer, other);
			expect(other.postEffectNeedsCapture).toBe(false);
			shared.destroy();
		});

		it("shapes of a child are not taken for those of its container", async (ctx) => {
			const renderer = getRenderer(ctx);
			const container = new Container(0, 0, SIZE, SIZE);
			made.push(container);
			const child = new Custom((r) => {
				r.setColor("#ff0000");
				r.fillRect(8, 8, 48, 48);
			});
			container.addChild(child);
			child.inViewport = true;
			const fx = new InvertEffect(renderer);
			child.addPostEffect(fx);
			await draw(renderer, container);
			expect((await draw(renderer, container))(32, 32)).toEqual(CYAN);
			expect(child.postEffectNeedsCapture).toBe(true);
			expect(container.postEffectNeedsCapture).toBe(false);
		});
	});
}
