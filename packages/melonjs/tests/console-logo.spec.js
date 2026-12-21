/**
 * The first line of the console header: the melonJS logo, drawn as an image
 * where the console takes one, else the version and the address as text.
 * It prints once a page, from the first Application whose `consoleHeader` is
 * on, so this file creates its applications in order.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { bannerArgs, logoMessage } from "../src/application/logo.ts";
import { Application, version } from "../src/index.js";
import { appleVendor } from "../src/system/platform.ts";

/** the SVG drawn in the logo's style */
const svgOf = (style) => {
	const url = /url\("data:image\/svg\+xml,([^"]+)"\)/.exec(style);
	expect(url).not.toBeNull();
	return decodeURIComponent(url[1]);
};

/** the banner calls among what console.log was given */
const banners = (spy) => {
	return spy.mock.calls.filter((args) => {
		return String(args[0]).includes("https://melonjs.org");
	});
};

afterEach(() => {
	vi.restoreAllMocks();
});

describe("the logo", () => {
	it("is an image, with the version and the address under it as text", () => {
		const [format, image, caption] = logoMessage();
		expect(format).toBe(`%c %c\nv${version} | https://melonjs.org`);
		// the box takes the image's size from its padding: the mark (24),
		// three columns, the wordmark (40) and the tile's margins (2 x 2):
		// 71 pixels of 7 px wide, 28 of 6 px tall
		expect(image).toContain("padding:84px 248.5px");
		expect(image).toContain("color:transparent");
		// under the wordmark: past the tile's margin and the mark
		expect(caption).toContain("padding-left:203px");
	});

	it("draws the mark, the wordmark and the tile they sit on", () => {
		const svg = svgOf(logoMessage()[1]);
		expect(svg).toContain('width="497" height="168"');
		expect(svg).toContain('preserveAspectRatio="none"');
		expect(svg).toContain('shape-rendering="crispEdges"');
		// the dark tile first, under everything else
		expect(svg).toMatch(
			/^<svg[^>]*><rect width="71" height="28"[^>]*fill="#202020"/,
		);
		for (const color of [
			"rgb(107,168,49)",
			"rgb(209,101,91)",
			"rgb(240,240,240)",
		]) {
			expect(svg).toContain(`fill="${color}"`);
		}
	});

	it("is the version and the address on one line where it is not drawn", () => {
		expect(bannerArgs(false)).toEqual([
			`melonJS 2 (v${version}) | https://melonjs.org`,
		]);
		expect(bannerArgs(true)).toEqual(logoMessage());
	});
});

describe("the banner, once a page", () => {
	it("is left out with the rest of the header", () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		const app = new Application(32, 32, { consoleHeader: false });
		expect(app.settings.consoleHeader).toBe(false);
		expect(banners(log)).toEqual([]);
	});

	it("comes first, from the first application that shows the header", () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		const app = new Application(32, 32);
		expect(app.settings.consoleHeader).toBe(true);
		// a browser driven by a script (this one) or Safari gets the line
		const styled = !globalThis.navigator.webdriver && !appleVendor;
		expect(banners(log)).toEqual([bannerArgs(styled)]);
		expect(log.mock.calls[0]).toEqual(bannerArgs(styled));
	});

	it("is not shown again by another application", () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		const app = new Application(32, 32);
		expect(app.settings.consoleHeader).toBe(true);
		expect(banners(log)).toEqual([]);
	});
});
