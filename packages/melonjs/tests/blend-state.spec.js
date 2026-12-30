import { afterAll, beforeAll, describe, expect, it } from "vitest";
import AdvancedBlend from "../src/video/gpu/advancedblend.js";
import { GPU_BACKENDS, useGPUBackend } from "./helpers/backends.js";
import { readPixel } from "./helpers/pixels.js";
import {
	getWebGLRenderer,
	releaseWebGLRenderer,
	requireWebGL,
} from "./helpers/webgl-context.js";

/**
 * What `setBlendMode` leaves on the WebGL context for every mode, read back
 * from the context itself.
 */
const SOURCE_OVER = ["ONE", "ONE_MINUS_SRC_ALPHA"];
const EXPECTED = {
	normal: SOURCE_OVER,
	additive: ["ONE", "ONE"],
	add: ["ONE", "ONE"],
	lighter: ["ONE", "ONE"],
	multiply: ["DST_COLOR", "ONE_MINUS_SRC_ALPHA"],
	screen: ["ONE", "ONE_MINUS_SRC_COLOR"],
	exclusion: ["ONE_MINUS_DST_COLOR", "ONE_MINUS_SRC_COLOR", ...SOURCE_OVER],
	// drawn as source-over, then composited by a shader
	overlay: SOURCE_OVER,
	darken: SOURCE_OVER,
	// not a mode of the engine
	luminosity: SOURCE_OVER,
};

/** lose the renderer's context, or device, and have it back */
async function loseContext(renderer) {
	if (renderer.type === "WebGPU") {
		await renderer.restoreDevice();
		return;
	}
	const canvas = renderer.getCanvas();
	const happens = (event) => {
		return new Promise((resolve) => {
			canvas.addEventListener(event, resolve, { once: true });
		});
	};
	const lose = renderer.gl.getExtension("WEBGL_lose_context");
	const lost = happens("webglcontextlost");
	lose.loseContext();
	await lost;
	// it may only be asked back once the event is over
	await new Promise((resolve) => {
		setTimeout(resolve, 0);
	});
	const restored = happens("webglcontextrestored");
	lose.restoreContext();
	await restored;
}

/** #224466, and what a white square drawn over it in `difference` gives */
const BACKDROP = [0x22, 0x44, 0x66, 0xff];
const MIXED = [0xdd, 0xbb, 0x99, 0xff];

/** draw that square over the whole canvas, and read its last corner */
async function difference(renderer, size) {
	renderer.setProjection(renderer.projectionMatrix);
	renderer.clearColor("#224466", true);
	renderer.setBlendMode("difference");
	renderer.setColor("#ffffff");
	renderer.fillRect(0, 0, size, size);
	renderer.setBlendMode("normal");
	return [...(await readPixel(renderer, size - 2, size - 2))];
}

describe("which draws are bracketed", () => {
	/** an `AdvancedBlend` that notes what it is asked to do */
	const make = (currentBlendMode) => {
		const blend = new AdvancedBlend({ currentBlendMode });
		blend.log = [];
		blend.open = () => {
			blend.log.push("open");
			blend.isOpen = true;
		};
		blend.close = () => {
			blend.log.push("close");
			blend.isOpen = false;
		};
		blend.warnFallback = (what) => {
			blend.log.push(what);
		};
		return blend;
	};

	it("each one in a mode that needs a shader, and no other", () => {
		const blend = make("overlay");
		blend.beforeDraw("quad");
		blend.beforeDraw("primitive");
		expect(blend.log).toEqual(["open", "close", "open"]);
		blend.renderer.currentBlendMode = "multiply";
		blend.beforeDraw("quad");
		blend.beforeDraw("quad");
		expect(blend.log).toEqual(["open", "close", "open", "close"]);
	});

	it.each(["mesh", "litMesh"])("a %s only when it has no depth", (batcher) => {
		const blend = make("overlay");
		blend.beforeDraw(batcher, false);
		expect(blend.log).toEqual(["3D meshes"]);
		blend.beforeDraw(batcher, true);
		expect(blend.log).toEqual(["3D meshes", "open"]);
	});

	it("none while it is suspended, which can be nested", () => {
		const blend = make("overlay");
		blend.beforeDraw("quad");
		blend.suspend();
		blend.suspend();
		blend.resume();
		blend.beforeDraw("quad");
		expect(blend.drain()).toBe(false);
		expect(blend.log).toEqual(["open"]);
		blend.resume();
		expect(blend.drain()).toBe(true);
		expect(blend.drain()).toBe(false);
		expect(blend.log).toEqual(["open", "close"]);
	});
});

describe("the blend state of each mode (WebGL)", () => {
	let renderer;

	beforeAll(async () => {
		renderer = await getWebGLRenderer(32, 32);
	});

	afterAll(() => {
		releaseWebGLRenderer();
	});

	const factors = (gl) => {
		return [
			gl.getParameter(gl.BLEND_SRC_RGB),
			gl.getParameter(gl.BLEND_DST_RGB),
			gl.getParameter(gl.BLEND_SRC_ALPHA),
			gl.getParameter(gl.BLEND_DST_ALPHA),
		];
	};

	const values = (gl, names) => {
		return (names.length === 2 ? [...names, ...names] : names).map((name) => {
			return gl[name];
		});
	};

	it.for(Object.entries(EXPECTED))("%s", ([mode, names], ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		renderer.setBlendMode("none");
		expect(gl.isEnabled(gl.BLEND)).toBe(false);
		renderer.setBlendMode(mode);
		expect(gl.isEnabled(gl.BLEND)).toBe(true);
		expect(gl.getParameter(gl.BLEND_EQUATION_RGB)).toBe(gl.FUNC_ADD);
		expect(gl.getParameter(gl.BLEND_EQUATION_ALPHA)).toBe(gl.FUNC_ADD);
		expect(factors(gl)).toEqual(values(gl, names));
		renderer.setBlendMode("normal");
	});

	it("scales a source that is not premultiplied by its alpha", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		renderer.setBlendMode("normal", false);
		expect(factors(gl)).toEqual(
			values(gl, ["SRC_ALPHA", "ONE_MINUS_SRC_ALPHA"]),
		);
		renderer.setBlendMode("additive", false);
		expect(factors(gl)).toEqual(values(gl, ["SRC_ALPHA", "ONE"]));
		renderer.setBlendMode("normal", true);
		expect(factors(gl)).toEqual(values(gl, SOURCE_OVER));
	});

	it("leaves the renderer's own mode alone around a blended mesh", (ctx) => {
		requireWebGL(ctx, renderer);
		const gl = renderer.gl;
		renderer.setBlendMode("multiply");
		const batcher = renderer.setBatcher("mesh");
		batcher.beginBlendedDraw("additive");
		expect(gl.isEnabled(gl.BLEND)).toBe(true);
		expect(factors(gl)).toEqual(values(gl, ["ONE", "ONE"]));
		expect(renderer.getBlendMode()).toBe("multiply");
		batcher.endBlendedDraw();
		// a mesh that replaces what is under it
		batcher.beginBlendedDraw("none");
		expect(gl.isEnabled(gl.BLEND)).toBe(false);
		batcher.endBlendedDraw();
		expect(factors(gl)).toEqual(
			values(gl, ["DST_COLOR", "ONE_MINUS_SRC_ALPHA"]),
		);
		renderer.setBatcher("quad");
		renderer.setBlendMode("normal");
	});
});

for (const [name, backend] of GPU_BACKENDS) {
	describe(`the blend modes of the renderer, ${name}`, () => {
		const SIZE = 32;
		const getRenderer = useGPUBackend(backend, SIZE, {
			failIfMajorPerformanceCaveat: false,
		});

		it("getBlendMode gives the mode that was set, by the name it was given", (ctx) => {
			const renderer = getRenderer(ctx);
			for (const mode of ["add", "lighter", "additive", "screen", "overlay"]) {
				expect(renderer.setBlendMode(mode)).toBe(mode);
				expect(renderer.getBlendMode()).toBe(mode);
			}
			expect(renderer.setBlendMode("luminosity")).toBe("normal");
			expect(renderer.getBlendMode()).toBe("normal");
		});

		it("a bracket nothing was drawn in leaves the picture as it was", async (ctx) => {
			const renderer = getRenderer(ctx);
			// what this draws is still in the target after it
			expect(await difference(renderer, SIZE)).toEqual(MIXED);
			renderer.clearColor("#224466", true);
			renderer.setBlendMode("difference");
			renderer.setBatcher("quad");
			renderer.setBlendMode("normal");
			expect([...(await readPixel(renderer, SIZE / 2, SIZE / 2))]).toEqual(
				BACKDROP,
			);
		});

		it("follows the canvas to another size", async (ctx) => {
			const renderer = getRenderer(ctx);
			expect(await difference(renderer, SIZE)).toEqual(MIXED);
			renderer.resize(SIZE * 2, SIZE * 2);
			renderer.projectionMatrix.ortho(0, SIZE * 2, SIZE * 2, 0, -1000, 1000);
			expect(await difference(renderer, SIZE * 2)).toEqual(MIXED);
			const { target } = renderer._advancedBlend;
			expect([target.width, target.height]).toEqual([SIZE * 2, SIZE * 2]);
			renderer.resize(SIZE, SIZE);
			renderer.projectionMatrix.ortho(0, SIZE, SIZE, 0, -1000, 1000);
			expect(await difference(renderer, SIZE)).toEqual(MIXED);
		});

		it("`difference` blends again once a lost context is back", async (ctx) => {
			const renderer = getRenderer(ctx);
			expect(await difference(renderer, SIZE)).toEqual(MIXED);
			await loseContext(renderer);
			expect(await difference(renderer, SIZE)).toEqual(MIXED);
		});
	});
}
