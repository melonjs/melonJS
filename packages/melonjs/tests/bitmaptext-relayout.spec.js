import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Application, BitmapText, boot, video } from "../src/index.js";

/**
 * A `BitmapText` is laid out again when its alignment or its scale changes.
 *
 * `set("right")` without a scale changed where the text is drawn but not its
 * bounds, which is what the engine culls and picks it by: a label moved to the
 * left of its position could be drawn on screen with bounds off it, and vanish.
 *
 * `resize()` measured the lines wrapped at the old scale. `wordWrapWidth` is in
 * pixels, so a label made larger went past it, and one made smaller kept the
 * line breaks it no longer needed.
 *
 * Every check compares the label with one created that way to begin with.
 */
describe("BitmapText laid out again", () => {
	// a minimal BMFont: 4x4 glyphs, 6px advance, a 6px line
	const fontData = `info face="rel" size=4 padding=0,0,0,0 spacing=0,0
common lineHeight=6 base=4 scaleW=4 scaleH=4 pages=1 packed=0
page id=0 file="rel.png"
chars count=3
char id=32 x=0 y=0 width=0 height=0 xoffset=0 yoffset=0 xadvance=6 page=0 chnl=15
char id=65 x=0 y=0 width=4 height=4 xoffset=0 yoffset=0 xadvance=6 page=0 chnl=15
char id=66 x=0 y=0 width=4 height=4 xoffset=0 yoffset=0 xadvance=6 page=0 chnl=15`;

	let app;
	let image;

	beforeAll(async () => {
		boot();
		app = new Application(200, 100, {
			parent: "screen",
			renderer: video.CANVAS,
		});
		await app.init();
		image = document.createElement("canvas");
		image.width = image.height = 4;
	});

	afterAll(() => {
		app?.destroy();
	});

	const create = (settings) => {
		return new BitmapText(100, 50, {
			font: image,
			fontData,
			text: "AB AB AB AB",
			...settings,
		});
	};

	const boundsOf = (label) => {
		const { left, top, right, bottom } = label.getBounds();
		return { left, top, right, bottom };
	};

	it.each([
		["left", "right"],
		["left", "center"],
		["right", "left"],
	])("set() from %s to %s moves the bounds", (from, to) => {
		const label = create({ textAlign: from });
		const before = boundsOf(label);
		label.set(to);
		const expected = create({ textAlign: to });
		expect(boundsOf(label)).toEqual(boundsOf(expected));
		expect(boundsOf(label)).not.toEqual(before);
		label.destroy();
		expected.destroy();
	});

	it("a label aligned back onto the screen is in view", () => {
		// 10 pixels past the right edge: off the screen, until it is drawn to
		// the left of its position
		const label = create({});
		app.world.addChild(label);
		label.pos.x = 210;
		app.world.update(16);
		expect(label.inViewport).toBe(false);
		label.set("right");
		app.world.update(16);
		expect(label.inViewport).toBe(true);
		app.world.removeChildNow(label);
	});

	it("resize() wraps the text again, from the lines it was given", () => {
		const wrapped = (size) => {
			return create({ size, wordWrapWidth: 80, text: "AB AB AB AB\nA" });
		};
		const label = wrapped(1);
		const small = [...label._text];

		label.resize(2);
		const large = wrapped(2);
		expect(label._text.length).toBeGreaterThan(small.length);
		expect(label._text).toEqual(large._text);
		expect(boundsOf(label)).toEqual(boundsOf(large));
		expect(label.getBounds().width).toBeLessThanOrEqual(80);

		// and back: the breaks added for the larger size are gone
		label.resize(1);
		expect(label._text).toEqual(small);

		label.destroy();
		large.destroy();
	});

	it("resize() takes the line breaks away once word wrapping is off", () => {
		const given = ["AB AB AB AB", "A"];
		const label = create({ wordWrapWidth: 40, text: given });
		expect(label._text.length).toBeGreaterThan(2);
		label.wordWrapWidth = -1;
		label.resize(2);
		expect(label._text).toEqual(given);
		// the array the game gave is its own
		label.destroy();
		expect(given).toEqual(["AB AB AB AB", "A"]);
	});

	it("resize() leaves a text without word wrapping on its lines", () => {
		const label = create({ text: "AB AB\nA" });
		label.resize(3);
		expect(label._text).toEqual(["AB AB", "A"]);
		const expected = create({ size: 3, text: "AB AB\nA" });
		expect(boundsOf(label)).toEqual(boundsOf(expected));
		label.destroy();
		expected.destroy();
	});
});
