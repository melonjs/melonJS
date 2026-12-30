/**
 * A `BitmapText` with one effect that draws around what it covers (a shadow, an
 * outline, a glow...). A label is one quad for each letter, and what such an
 * effect adds past the edge of a letter was cut off there.
 *
 * Its font is one white block of 8 by 8 pixels for each letter, with nothing
 * around it: all that is drawn next to a letter comes from the effect.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	BitmapText,
	BlurEffect,
	ChromaticAberrationEffect,
	DesaturateEffect,
	DropShadowEffect,
	GlowEffect,
	OutlineEffect,
	ShaderEffect,
	Sprite,
	SquishEffect,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { grabFrame, solidCanvas } from "./helpers/pixels.js";

const SIZE = 64;
const fontData = `info face="effect-test" size=8 padding=0,0,0,0 spacing=0,0
common lineHeight=12 base=8 scaleW=8 scaleH=8 pages=1 packed=0
page id=0 file="effect-test.png"
chars count=2
char id=65 x=0 y=0 width=8 height=8 xoffset=0 yoffset=0 xadvance=16 page=0 chnl=15
char id=66 x=0 y=0 width=8 height=8 xoffset=0 yoffset=0 xadvance=16 page=0 chnl=15`;

/** where the first letter is */
const LEFT = 16;
const TOP = 16;

for (const [name, backend] of GPU_BACKENDS) {
	describe(`BitmapText with one effect: ${name}`, () => {
		const getRenderer = useGPUBackend(backend, SIZE, { antiAlias: false });
		const made = [];

		afterEach(() => {
			vi.restoreAllMocks();
			for (const one of made.splice(0)) {
				one.destroy();
			}
		});

		const label = (text = "AB") => {
			const one = new BitmapText(LEFT, TOP, {
				font: solidCanvas("#ffffff", 8),
				fontData,
				text,
			});
			made.push(one);
			return one;
		};

		/** an effect that changes nothing: with it, a label is drawn whole */
		const passThrough = (renderer) => {
			return new ShaderEffect(renderer, {
				glsl: "vec4 apply(vec4 color, vec2 uv) { return color; }",
				wgsl: "fn apply(color : vec4f, uv : vec2f) -> vec4f { return color; }",
			});
		};

		/** draws it over red, and gives the color at a pixel */
		const draw = async (renderer, one) => {
			renderer.clear();
			renderer.save();
			renderer.resetTransform();
			renderer.clearColor("#ff0000", true);
			one.preDraw(renderer);
			one.draw(renderer);
			one.postDraw(renderer);
			renderer.restore();
			const { data } = await grabFrame(renderer);
			const pixel = (x, y) => {
				return [...data.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)];
			};
			return { data, pixel };
		};

		const shadow = (renderer, offsetX, offsetY) => {
			return new DropShadowEffect(renderer, {
				offsetX,
				offsetY,
				color: [0, 0, 1],
				opacity: 1,
			});
		};

		it("a shadow is whole, below and beside each letter", async (ctx) => {
			const renderer = getRenderer(ctx);
			const one = label();
			one.addPostEffect(shadow(renderer, 3, 4));
			const { pixel } = await draw(renderer, one);
			for (const x of [LEFT, LEFT + 16]) {
				expect(pixel(x + 4, TOP + 4)).toEqual([255, 255, 255]);
				// under it, to its right, and nothing past the shadow
				expect(pixel(x + 5, TOP + 9)).toEqual([0, 0, 255]);
				expect(pixel(x + 5, TOP + 11)).toEqual([0, 0, 255]);
				expect(pixel(x + 10, TOP + 6)).toEqual([0, 0, 255]);
				expect(pixel(x + 5, TOP + 13)).toEqual([255, 0, 0]);
				expect(pixel(x + 12, TOP + 6)).toEqual([255, 0, 0]);
			}
		});

		it("a shadow is as far in the pixels of the font, at any size", async (ctx) => {
			const renderer = getRenderer(ctx);
			for (const chained of [false, true]) {
				const one = label("A");
				one.resize(2);
				one.addPostEffect(shadow(renderer, 0, 3));
				if (chained) {
					one.addPostEffect(passThrough(renderer));
				}
				const { pixel } = await draw(renderer, one);
				// a letter of 16 pixels, and a shadow of 6 under it
				expect(pixel(LEFT + 8, TOP + 15)).toEqual([255, 255, 255]);
				expect(pixel(LEFT + 8, TOP + 17)).toEqual([0, 0, 255]);
				expect(pixel(LEFT + 8, TOP + 20)).toEqual([0, 0, 255]);
				expect(pixel(LEFT + 8, TOP + 23)).toEqual([255, 0, 0]);
			}
		});

		for (const [effect, make] of Object.entries({
			DropShadowEffect: (r) => {
				return shadow(r, 2, 2);
			},
			OutlineEffect: (r) => {
				return new OutlineEffect(r, { color: [0, 0, 1], width: 2 });
			},
			GlowEffect: (r) => {
				return new GlowEffect(r, { color: [0, 0, 1], width: 3 });
			},
			BlurEffect: (r) => {
				return new BlurEffect(r, { strength: 2 });
			},
			ChromaticAberrationEffect: (r) => {
				return new ChromaticAberrationEffect(r, { offset: 2 });
			},
		})) {
			it(`${effect} draws past a letter, as with a second effect`, async (ctx) => {
				const renderer = getRenderer(ctx);
				const alone = label();
				alone.addPostEffect(make(renderer));
				const chained = label();
				chained.addPostEffect(make(renderer));
				chained.addPostEffect(passThrough(renderer));
				const one = await draw(renderer, alone);
				const two = await draw(renderer, chained);
				expect(one.pixel(LEFT + 8, TOP + 4)).not.toEqual([255, 0, 0]);
				let most = 0;
				one.data.forEach((value, i) => {
					most = Math.max(most, Math.abs(value - two.data[i]));
				});
				// a second pass over what is translucent rounds it once more
				expect(most).toBeLessThanOrEqual(1);
			});
		}

		it("only that is drawn whole: the rest stays as fast", async (ctx) => {
			const renderer = getRenderer(ctx);
			// made on first use with WebGPU
			const pool = renderer._postEffectPool?.() ?? renderer._renderTargetPool;
			const begin = vi.spyOn(pool, "begin");
			const colored = label();
			colored.addPostEffect(new DesaturateEffect(renderer));
			await draw(renderer, colored);
			// stretches the quad it draws, which is each letter
			const squished = label();
			squished.addPostEffect(new SquishEffect(renderer, { bulge: 0.5 }));
			const { pixel } = await draw(renderer, squished);
			expect(pixel(LEFT + 9, TOP + 4)).toEqual([255, 255, 255]);
			const disabled = label();
			disabled.addPostEffect(shadow(renderer, 3, 4)).enabled = false;
			await draw(renderer, disabled);
			// one quad, all of it the sprite's own
			const sprite = new Sprite(32, 32, { image: solidCanvas("#ffffff", 8) });
			made.push(sprite);
			sprite.addPostEffect(shadow(renderer, 3, 4));
			await draw(renderer, sprite);
			expect(begin).not.toHaveBeenCalled();

			const shadowed = label();
			shadowed.addPostEffect(shadow(renderer, 3, 4));
			await draw(renderer, shadowed);
			expect(begin).toHaveBeenCalledOnce();
		});
	});
}
