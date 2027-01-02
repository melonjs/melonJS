import { afterEach, describe, expect, it } from "vitest";
import { Application, video } from "../src/index.js";

// an element with an id is a global of that name: `<div id="canvas">` is
// `globalThis.canvas`, which the renderer looks at for a given canvas
describe("a page with an element called canvas", () => {
	let element;
	let app;

	const start = async (tag, renderer) => {
		element = document.createElement(tag);
		element.id = "canvas";
		document.body.appendChild(element);
		expect(globalThis.canvas).toBe(element);
		app = new Application(64, 64, {
			parent: document.body,
			renderer,
			scale: 1,
		});
		await app.init();
		return app.renderer.getCanvas();
	};

	afterEach(() => {
		app?.destroy();
		app = undefined;
		element.remove();
	});

	for (const tag of ["div", "button"]) {
		for (const [name, renderer] of [
			["Canvas", video.CANVAS],
			["WebGL", video.WEBGL],
		]) {
			it(`starts on a canvas of its own beside a <${tag}>, with ${name}`, async () => {
				const canvas = await start(tag, renderer);
				expect(canvas).not.toBe(element);
				expect(canvas).toBeInstanceOf(HTMLCanvasElement);
				expect(canvas.width).toBe(64);
			});
		}
	}

	it("still draws on it when it is a canvas", async () => {
		expect(await start("canvas", video.CANVAS)).toBe(element);
	});
});
