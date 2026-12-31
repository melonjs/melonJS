import { describe, expect, it } from "vitest";
import {
	CanvasRenderTarget,
	Color,
	Light2d,
	ShaderEffect,
	video,
} from "../src/index.js";
import { GPU_BACKENDS, useGPUApp } from "./helpers/backends.js";
import { grabFrame } from "./helpers/pixels.js";

/**
 * A compressed texture is not only for sprites: it can be the normal map of a
 * lit one, and the texture of an effect.
 */

const SIZE = 64;

/** 4x4 pixels of one color, in DXT1 */
const dxt1 = (r, g, b) => {
	const color = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
	const data = new Uint8Array(8);
	new DataView(data.buffer).setUint16(0, color, true);
	new DataView(data.buffer).setUint16(2, color, true);
	return {
		compressed: true,
		format: 0x83f0,
		width: 4,
		height: 4,
		mipmaps: [{ data, width: 4, height: 4 }],
	};
};

const white = () => {
	const target = new CanvasRenderTarget(32, 32);
	target.context.fillStyle = "#ffffff";
	target.context.fillRect(0, 0, 32, 32);
	return target.canvas;
};

for (const [name, backend] of GPU_BACKENDS) {
	describe(`a compressed texture on ${name}`, () => {
		const getApp = useGPUApp(backend, SIZE);

		/** draw twice, as the first draw can wait for its pipeline */
		const draw = async (ctx, what) => {
			const { renderer } = getApp(ctx);
			if (!renderer.hasSupportedCompressedFormats(0x83f0)) {
				ctx.skip(`no S3TC on this ${name}`);
			}
			const { device } = renderer;
			let frame;
			device?.pushErrorScope("validation");
			for (let i = 0; i < 2; i++) {
				renderer.clear();
				what(renderer);
				renderer.flush();
				frame = await grabFrame(renderer);
			}
			if (backend === video.WEBGPU) {
				expect(await device.popErrorScope()).toBeNull();
			}
			const at = (16 * SIZE + 16) * 4;
			return [...frame.data.slice(at, at + 3)];
		};

		it("as an effect's texture", async (ctx) => {
			const { renderer } = getApp(ctx);
			const image = white();
			const effect = new ShaderEffect(renderer, {
				glsl: `uniform sampler2D uPic;
					vec4 apply(vec4 color, vec2 uv) { return texture2D(uPic, uv); }`,
				wgsl: `@group(3) @binding(1) var uPic : texture_2d<f32>;
					@group(3) @binding(2) var uPicSampler : sampler;
					fn apply(color : vec4f, uv : vec2f) -> vec4f { return textureSample(uPic, uPicSampler, uv); }`,
			});
			effect.setTexture("uPic", dxt1(255, 0, 0));
			const color = await draw(ctx, (r) => {
				r.save();
				r.customShader = effect;
				r.drawImage(image, 0, 0);
				r.restore();
			});
			expect(color).toEqual([255, 0, 0]);
			effect.destroy();
		});

		it("as a normal map", async (ctx) => {
			const image = white();
			const light = new Light2d(16, 16, 200, 200, "#ffffff", 1);
			light.centerOn(16, 16);
			const lit = (normals) => {
				return draw(ctx, (r) => {
					r.setLightUniforms([light], new Color(0, 0, 0), 0, 0);
					r.currentNormalMap = normals;
					r.drawImage(image, 0, 0);
					r.currentNormalMap = null;
				});
			};
			// facing the screen, then away from it
			const [facing] = await lit(dxt1(128, 128, 255));
			const [away] = await lit(dxt1(128, 128, 0));
			expect(facing).toBeGreaterThan(100);
			expect(away).toBeLessThan(facing / 2);
		});
	});
}
