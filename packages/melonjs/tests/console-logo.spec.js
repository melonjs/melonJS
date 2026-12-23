/**
 * The first line of the console header: the melonJS logo, drawn in block
 * characters where the console takes styles, else the version and the address
 * as text. It prints once a page, from the first Application whose
 * `consoleHeader` is on, so this file creates its applications in order.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { bannerArgs, logoMessage } from "../src/application/logo.ts";
import { Application, version } from "../src/index.js";

/** the text of a logo message, its lines, without the `%c` */
const linesOf = (format) => {
	return format.replaceAll("%c", "").split("\n");
};

/** the banner calls among what console.log was given */
const banners = (spy) => {
	return spy.mock.calls.filter((args) => {
		return String(args[0]).includes(`v${version}`);
	});
};

afterEach(() => {
	vi.restoreAllMocks();
});

describe("the logo", () => {
	it("is twelve lines of block characters, a style for each run", () => {
		const [format, ...styles] = logoMessage(true);
		const lines = linesOf(format);
		// 24 pixels high, two to a character
		expect(lines).toHaveLength(12);
		expect(format.split("%c")).toHaveLength(styles.length + 1);
		expect(lines.join("")).toMatch(/^[ █▀▄v0-9.|a-z:/]+$/);
		// the version under the wordmark, three columns past the mark
		expect(lines[9]).toMatch(
			new RegExp(
				`^.{27}v${version.replaceAll(".", "\\.")} \\| https://melonjs\\.org$`,
			),
		);
		// every style keeps the lines a character high, Menlo first
		for (const style of styles) {
			expect(style).toContain("font-family:Menlo,");
			expect(style).toContain("line-height:1");
		}
	});

	it("draws the wordmark light on a dark console, dark on a light one", () => {
		const colors = (dark) => {
			return new Set(
				logoMessage(dark)
					.slice(1)
					.flatMap((style) => {
						return style.match(/rgb\([0-9,]+\)/g) ?? [];
					}),
			);
		};
		expect(colors(true)).toEqual(
			new Set(["rgb(107,168,49)", "rgb(209,101,91)", "rgb(240,240,240)"]),
		);
		expect(colors(false)).toEqual(
			new Set(["rgb(107,168,49)", "rgb(209,101,91)", "rgb(32,32,32)"]),
		);
	});

	it("is the same characters with no colours for Safari, whose console can lose them", () => {
		const plain = logoMessage(true, true);
		expect(plain).toHaveLength(1);
		expect(plain[0]).not.toContain("%c");
		// two colours in one character are one with its two halves filled
		const colored = linesOf(logoMessage(true)[0]);
		linesOf(plain[0]).forEach((line, y) => {
			expect(line.replace(/█/g, "▀")).toBe(colored[y].replace(/█/g, "▀"));
		});
		expect(bannerArgs(true, true, true)).toEqual(plain);
	});

	it("is the version and the address on one line where it is not drawn", () => {
		expect(bannerArgs(false)).toEqual([
			`melonJS 2 (v${version}) | https://melonjs.org`,
		]);
		expect(bannerArgs(true, false)).toEqual(logoMessage(false));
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
		// a browser driven by a script, as this one is, gets the line
		const styled = !globalThis.navigator.webdriver;
		const dark =
			styled && globalThis.matchMedia("(prefers-color-scheme: dark)").matches;
		expect(banners(log)).toEqual([bannerArgs(styled, dark)]);
		expect(log.mock.calls[0]).toEqual(bannerArgs(styled, dark));
	});

	it("is not shown again by another application", () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		const app = new Application(32, 32);
		expect(app.settings.consoleHeader).toBe(true);
		expect(banners(log)).toEqual([]);
	});
});
