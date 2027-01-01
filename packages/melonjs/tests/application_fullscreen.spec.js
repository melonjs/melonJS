import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Application, boot, device, video } from "../src/index.js";

describe("Application#requestFullscreen", () => {
	let app;
	let fullscreenElement = null;

	beforeAll(async () => {
		boot();
		app = new Application(100, 100, { renderer: video.CANVAS });
		await app.init();
	});

	/** An element whose request is answered later, as a browser does. */
	const elementThat = (answer) => {
		const element = document.createElement("div");
		vi.spyOn(document, "fullscreenElement", "get").mockImplementation(() => {
			return fullscreenElement;
		});
		element.requestFullscreen = vi.fn(async () => {
			await new Promise((resolve) => {
				setTimeout(resolve, 20);
			});
			answer(element);
		});
		return element;
	};

	afterEach(() => {
		fullscreenElement = null;
		vi.restoreAllMocks();
	});

	it("resolves true once the browser is fullscreen", async (ctx) => {
		ctx.skip(!device.hasFullscreenSupport, "no fullscreen in this browser");
		const element = elementThat((target) => {
			fullscreenElement = target;
		});
		const result = app.requestFullscreen(element);
		// asked for at once, or the click it answers would be over
		expect(element.requestFullscreen).toHaveBeenCalledTimes(1);
		expect(app.isFullscreen()).toBe(false);
		expect(await result).toBe(true);
		// already fullscreen: nothing more to ask
		expect(await app.requestFullscreen(element)).toBe(true);
		expect(element.requestFullscreen).toHaveBeenCalledTimes(1);
	});

	it("resolves false when the browser refuses, without rejecting", async (ctx) => {
		ctx.skip(!device.hasFullscreenSupport, "no fullscreen in this browser");
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const element = elementThat(() => {
			throw new TypeError("not from a user gesture");
		});
		expect(await app.requestFullscreen(element)).toBe(false);
		expect(logged).toHaveBeenCalledTimes(1);
	});
});
