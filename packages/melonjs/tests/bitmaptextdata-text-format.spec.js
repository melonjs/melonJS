import { describe, expect, it } from "vitest";
import { BitmapText, boot, loader } from "../src/index.js";
import BitmapTextData from "../src/renderable/text/bitmaptextdata.ts";

/**
 * The text flavour of BMFont was read by position, where the XML one is read
 * by name: a value left out, or written in another order, broke the font.
 */
describe("BMFont text format", () => {
	const INFO = 'info face="Open Sans" size=32 padding=1,2,3,4 spacing=1,1';
	const COMMON = "common lineHeight=36 base=29 scaleW=256 scaleH=256 pages=1";
	const CHAR =
		"char id=65 x=1 y=2 width=20 height=21 xoffset=-1 yoffset=5 xadvance=22 page=0";
	const KERNING = "kerning first=65 second=66 amount=-2";

	const parse = ({
		info = INFO,
		common = COMMON,
		char = CHAR,
		kerning = KERNING,
	} = {}) => {
		return new BitmapTextData(
			[
				info,
				common,
				'page id=0 file="a.png"',
				"chars count=1",
				char,
				"kernings count=1",
				kerning,
				"",
			].join("\n"),
		);
	};
	const glyph = (data) => {
		const { id, x, y, width, height, xoffset, yoffset, xadvance } =
			data.glyphs[65];
		return [id, x, y, width, height, xoffset, yoffset, xadvance];
	};
	const EXPECTED = [65, 1, 2, 20, 21, -1, 5, 22];
	const padding = (data) => {
		return [data.padTop, data.padRight, data.padBottom, data.padLeft];
	};

	it("reads a standard file", () => {
		const data = parse();
		expect(glyph(data)).toEqual(EXPECTED);
		expect(data.lineHeight).toBe(36);
		expect(padding(data)).toEqual([1, 2, 3, 4]);
		expect(data.glyphs[65].getKerning(66)).toBe(-2);
	});

	it.each([
		[
			"in another order",
			"char id=65 width=20 height=21 x=1 y=2 xadvance=22 yoffset=5 xoffset=-1",
		],
		[
			"after a value of the tool's own",
			"char index=3 id=65 x=1 y=2 width=20 height=21 xoffset=-1 yoffset=5 xadvance=22",
		],
		[
			"before a letter that is an equals sign",
			'char id=65 x=1 y=2 width=20 height=21 xoffset=-1 yoffset=5 xadvance=22 letter="="',
		],
	])("reads the values of a glyph by name: %s", (_name, char) => {
		expect(glyph(parse({ char }))).toEqual(EXPECTED);
	});

	it("reads a kerning by name", () => {
		const data = parse({ kerning: "kerning amount=-2 second=66 first=65" });
		expect(data.glyphs[65].getKerning(66)).toBe(-2);
	});

	it("takes no padding for 0, as in the XML format", () => {
		const data = parse({ info: 'info face="Open Sans" size=32' });
		expect(padding(data)).toEqual([0, 0, 0, 0]);
		expect(glyph(data)).toEqual(EXPECTED);
	});

	it("keeps decimals, and a negative base", () => {
		const data = parse({ common: "common lineHeight=36.5 base=-3.5" });
		expect(data.lineHeight).toBe(36.5);
		expect(glyph(data)).toEqual(EXPECTED);
	});

	it("does not depend on the lines that come first", () => {
		const data = new BitmapTextData(`\n${COMMON}\n${CHAR}\n`);
		expect(data.lineHeight).toBe(36);
		expect(glyph(data)).toEqual(EXPECTED);
	});

	it("a font without padding, in another order, measures and draws the same", async () => {
		boot();
		await loader.load({
			name: "xolo12",
			type: "image",
			src: "/data/fnt/xolo12.png",
		});
		const standard = await (await fetch("/data/fnt/xolo12.fnt")).text();
		const other = standard
			.replace(/ padding=\S+/, "")
			.replace(
				/^char (id=\S+) (x=\S+ y=\S+) (width=\S+ height=\S+)/gm,
				"char $1 $3 $2",
			);
		expect(other).not.toBe(standard);

		const draw = (fontData) => {
			const label = new BitmapText(0, 0, {
				font: "xolo12",
				fontData,
				text: "Hello 2027",
			});
			const drawn = [];
			label.draw({
				save: () => {},
				restore: () => {},
				drawImage: (_image, ...rect) => {
					drawn.push(rect);
				},
			});
			return [label.getBounds().width, label.getBounds().height, drawn];
		};
		const expected = draw(standard);
		expect(expected[2].length).toBeGreaterThan(5);
		expect(draw(other)).toEqual(expected);
	});

	it("tells what is missing from a file that is not a font", () => {
		expect(() => {
			return new BitmapTextData("hello");
		}).toThrow("common");
	});
});
