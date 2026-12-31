import { createPool } from "../../system/pool.ts";
import Glyph from "./glyph.ts";

// bitmap constants
const capChars: string[] = [
	"M",
	"N",
	"B",
	"D",
	"C",
	"E",
	"F",
	"K",
	"A",
	"G",
	"H",
	"I",
	"J",
	"L",
	"O",
	"P",
	"Q",
	"R",
	"S",
	"T",
	"U",
	"V",
	"W",
	"X",
	"Y",
	"Z",
];

// a `name="value"` pair of the XML flavour. Bounded name/whitespace repetition
// keeps this strictly linear (no polynomial backtracking) on arbitrary font
// data; BMFont attribute names and the surrounding spacing are always short
const XML_PAIR = /(\w{1,64})\s{0,8}=\s{0,8}"([^"]*)"/g;

// a `name=value` pair of the text flavour, its value quoted when it is a string
const TEXT_PAIR = /(\w{1,64})=(?:"([^"]*)"|(\S*))/g;

/**
 * The values of an element, by name: one line of the text flavour, or one tag
 * of the XML one.
 * @ignore
 * @internal
 */
function readPairs(element: string, pair: RegExp): Map<string, string> {
	const values = new Map<string, string>();
	for (const match of element.matchAll(pair)) {
		values.set(match[1], match[2] ?? match[3]);
	}
	return values;
}

/**
 * A number among the values of an element, 0 when it is not there.
 * @ignore
 * @internal
 */
function readNumber(values: Map<string, string>, name: string): number {
	return parseFloat(values.get(name) ?? "0");
}

/**
 * Gets the first glyph in the map that is not a space character
 * @ignore
 * @internal
 * @param glyphs - the map of glyphs, each key is a char code
 * @returns the first glyph that is not a space character
 */
function getFirstGlyph(glyphs: any): Glyph | null {
	const keys = Object.keys(glyphs);
	for (let i = 0; i < keys.length; i++) {
		if (parseInt(keys[i]) > 32) {
			return glyphs[keys[i]];
		}
	}
	return null;
}

/**
 * Creates a glyph to use for the space character
 * @ignore
 * @internal
 * @param glyphs - the map of glyphs, each key is a char code
 */
function createSpaceGlyph(glyphs: any) {
	const spaceCharCode = " ".charCodeAt(0);
	let glyph = glyphs[spaceCharCode];
	if (!glyph) {
		glyph = new Glyph();
		glyph.id = spaceCharCode;
		const firstGlyph = getFirstGlyph(glyphs);
		glyph.xadvance = firstGlyph !== null ? firstGlyph.xadvance : 0;
		glyphs[spaceCharCode] = glyph;
	}
}

/**
 * a bitmap font data object — parses the AngelCode BMFont format in both its
 * text (`.fnt`) and XML serialisations (the flavour is auto-detected).
 * @category Text
 */
export default class BitmapTextData {
	padTop: number = 0;
	padRight: number = 0;
	padBottom: number = 0;
	padLeft: number = 0;
	lineHeight: number = 0;
	capHeight: number = 1;
	descent: number = 0;
	glyphMinTop: number = 0;
	glyphMaxBottom: number = 0;
	/**
	 * the parsed glyph map, keyed by char code.
	 *
	 * Internal because `Glyph` is: it carries `@internal` on the class and on
	 * every member, so it is stripped from the published declarations, and a
	 * public member naming it left the type unresolved rather than private.
	 * @ignore
	 * @internal
	 */
	glyphs: { [key: number]: Glyph } = {};

	constructor(data: string) {
		this.parse(data);
	}

	parse(fontData: string) {
		if (!fontData) {
			throw new Error(
				"File containing font data was empty, cannot load the bitmap font.",
			);
		}

		this.capHeight = 1;
		this.descent = 0;
		this.glyphMinTop = Infinity;
		this.glyphMaxBottom = 0;
		this.glyphs = {};

		// AngelCode BMFont ships in a text (.fnt) and an XML flavour — same data,
		// different serialisation. Detect which and dispatch.
		if (fontData.trimStart().startsWith("<")) {
			this.parseXML(fontData);
		} else {
			this.parseText(fontData);
		}

		if (this.glyphMinTop === Infinity) {
			this.glyphMinTop = 0;
		}

		this.descent += this.padBottom;

		createSpaceGlyph(this.glyphs);

		let capGlyph: Glyph | undefined;
		for (let i = 0; i < capChars.length; i++) {
			const capChar = capChars[i];
			capGlyph = this.glyphFor(capChar.charCodeAt(0));
			if (capGlyph) {
				break;
			}
		}
		if (!capGlyph) {
			for (const charCode in this.glyphs) {
				if (Object.prototype.hasOwnProperty.call(this.glyphs, charCode)) {
					const glyph = this.glyphs[charCode];
					if (glyph.height === 0 || glyph.width === 0) {
						continue;
					}
					this.capHeight = Math.max(this.capHeight, glyph.height);
				}
			}
		} else {
			this.capHeight = capGlyph.height;
		}
		this.capHeight -= this.padTop + this.padBottom;
	}

	/**
	 * Record a parsed glyph and fold it into the font's vertical metrics.
	 * @ignore
	 * @internal
	 */
	recordGlyph(glyph: Glyph, baseLine: number) {
		if (glyph.width > 0 && glyph.height > 0) {
			this.descent = Math.min(baseLine + glyph.yoffset, this.descent);
			this.glyphMinTop = Math.min(this.glyphMinTop, glyph.yoffset);
			this.glyphMaxBottom = Math.max(
				this.glyphMaxBottom,
				glyph.yoffset + glyph.height,
			);
		}
		this.glyphs[glyph.id] = glyph;
	}

	/**
	 * Look up a glyph by char code, honestly typed as possibly missing (the
	 * glyph map's index signature otherwise hides that a lookup can be absent).
	 * @ignore
	 * @internal
	 */
	glyphFor(id: number): Glyph | undefined {
		return this.glyphs[id];
	}

	/**
	 * Parse the AngelCode BMFont text (.fnt) format: one element a line, named
	 * by its first word.
	 * @ignore
	 * @internal
	 */
	parseText(fontData: string) {
		let info = new Map<string, string>();
		let common: Map<string, string> | undefined;
		const chars: Map<string, string>[] = [];
		const kernings: Map<string, string>[] = [];

		for (const line of fontData.split(/\r\n|\n/)) {
			const element = line.trim();
			switch (element.split(/\s/, 1)[0]) {
				case "info":
					info = readPairs(element, TEXT_PAIR);
					break;
				case "common":
					common = readPairs(element, TEXT_PAIR);
					break;
				case "char":
					chars.push(readPairs(element, TEXT_PAIR));
					break;
				case "kerning":
					kernings.push(readPairs(element, TEXT_PAIR));
					break;
			}
		}
		if (common === undefined) {
			throw new Error("Invalid BMFont text: missing `common` line.");
		}
		this.readFont(info, common, chars, kernings);
	}

	/**
	 * Parse the AngelCode BMFont XML format (same data as the .fnt text form).
	 * @ignore
	 * @internal
	 */
	parseXML(fontData: string) {
		// Parsed with simple regex rather than DOMParser, so it also works where
		// no DOM is available (Node / SSR / headless). BMFont XML is a flat,
		// attributes-only format, which makes this safe and dependency-free.
		const readAll = (tag: RegExp) => {
			return Array.from(fontData.matchAll(tag), (match) => {
				return readPairs(match[0], XML_PAIR);
			});
		};
		const common = readAll(/<common\b[^>]*>/g).at(0);
		if (common === undefined) {
			throw new Error("Invalid BMFont XML: missing <common> element.");
		}
		this.readFont(
			readAll(/<info\b[^>]*>/g).at(0) ?? new Map<string, string>(),
			common,
			readAll(/<char\b[^>]*>/g),
			readAll(/<kerning\b[^>]*>/g),
		);
	}

	/**
	 * Take the font from its elements, which are the same in both flavours.
	 * @ignore
	 * @internal
	 */
	readFont(
		info: Map<string, string>,
		common: Map<string, string>,
		chars: Map<string, string>[],
		kernings: Map<string, string>[],
	) {
		// padding is optional (frostyfreeze leaves it out) → default to 0.
		// AngelCode order is up, RIGHT, down, LEFT (T/R/B/L, like CSS)
		const padding = (info.get("padding") ?? "0,0,0,0").split(",");
		this.padTop = parseFloat(padding[0]);
		this.padRight = parseFloat(padding[1]);
		this.padBottom = parseFloat(padding[2]);
		this.padLeft = parseFloat(padding[3]);
		this.lineHeight = readNumber(common, "lineHeight");
		const baseLine = readNumber(common, "base");

		for (const char of chars) {
			const glyph = new Glyph();
			glyph.id = readNumber(char, "id");
			glyph.x = readNumber(char, "x");
			glyph.y = readNumber(char, "y");
			glyph.width = readNumber(char, "width");
			glyph.height = readNumber(char, "height");
			glyph.xoffset = readNumber(char, "xoffset");
			glyph.yoffset = readNumber(char, "yoffset");
			glyph.xadvance = readNumber(char, "xadvance");
			this.recordGlyph(glyph, baseLine);
		}
		for (const kerning of kernings) {
			this.glyphFor(readNumber(kerning, "first"))?.setKerning(
				readNumber(kerning, "second"),
				readNumber(kerning, "amount"),
			);
		}
	}
}

export const bitmapTextDataPool = createPool<
	BitmapTextData,
	[fontData: string]
>((fontData: string) => {
	const instance = new BitmapTextData(fontData);

	return {
		instance,
		reset(fontData) {
			instance.parse(fontData);
		},
	};
});
