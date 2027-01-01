import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Application, boot, video } from "../src/index.js";

/**
 * `textureFilter` with the Canvas renderer, which only looked at `antiAlias`:
 * `antiAlias: true, textureFilter: "nearest"`, crisp pixel art with smooth
 * edges, was drawn blurred.
 */
describe("textureFilter with the Canvas renderer", () => {
	let app;

	beforeAll(() => {
		boot();
	});

	afterEach(() => {
		app?.destroy();
		app = undefined;
	});

	const start = async (settings) => {
		app = new Application(64, 64, {
			parent: "screen",
			renderer: video.CANVAS,
			...settings,
		});
		await app.init();
		return app.renderer;
	};

	/** an image of two pixels, black and white, drawn 32 times larger: is it blurred? */
	const isBlurred = (renderer) => {
		const image = document.createElement("canvas");
		image.width = 2;
		image.height = 1;
		const pixels = image.getContext("2d");
		pixels.fillStyle = "#000";
		pixels.fillRect(0, 0, 1, 1);
		pixels.fillStyle = "#fff";
		pixels.fillRect(1, 0, 1, 1);
		renderer.drawImage(image, 0, 0, 2, 1, 0, 0, 64, 64);
		const { data } = renderer.getContext().getImageData(0, 32, 64, 1);
		return data.some((value, i) => {
			return i % 4 === 0 && value > 8 && value < 247;
		});
	};

	for (const [antiAlias, textureFilter, blurred] of [
		[true, "nearest", false],
		[false, "linear", true],
		[false, "linear-mipmap", true],
		[true, "auto", true],
		[false, "auto", false],
	]) {
		it(`antiAlias ${antiAlias}, "${textureFilter}": ${blurred ? "smooth" : "crisp"}`, async () => {
			const renderer = await start({ antiAlias, textureFilter });
			expect(isBlurred(renderer)).toBe(blurred);
			// the stretch of the whole frame stays with `antiAlias`
			expect(renderer.getCanvas().style.imageRendering).toBe(
				antiAlias ? "auto" : "pixelated",
			);
		});
	}

	it("is kept when the canvas is resized, and reset", async () => {
		const renderer = await start({ antiAlias: true, textureFilter: "nearest" });
		renderer.resize(96, 96);
		expect(isBlurred(renderer)).toBe(false);
		renderer.save();
		renderer.reset();
		expect(isBlurred(renderer)).toBe(false);
	});

	it("changes at runtime, and is not undone by antiAlias", async () => {
		const renderer = await start({ antiAlias: true, textureFilter: "auto" });
		renderer.setTextureFilter("nearest");
		expect(isBlurred(renderer)).toBe(false);
		renderer.setAntiAlias(false);
		renderer.setAntiAlias(true);
		expect(isBlurred(renderer)).toBe(false);
		renderer.setTextureFilter("auto");
		expect(isBlurred(renderer)).toBe(true);
	});
});
