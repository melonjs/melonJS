import { beforeAll, describe, expect, it } from "vitest";
import { Color, getPool } from "../src/index.js";

describe("Color", () => {
	let red_color: Color;
	let green_color: Color;
	let blue_color: Color;

	//ToDo changing this to 'beforeEach' shows that currently tests leak their state into other tests, which is not good
	beforeAll(() => {
		red_color = new Color(255, 0, 0, 0.5);
		green_color = new Color().parseCSS("green");
		blue_color = new Color().parseHex("#0000FF");
	});

	describe("Color constructor", () => {
		it("creates a new Color instance with default values", () => {
			expect(green_color.r).toEqual(0);
			expect(green_color.g).toEqual(128);
			expect(green_color.b).toEqual(0);
			expect(green_color.alpha).toEqual(1);
		});

		it("REGRESSION: rejects null as an invalid parameter, not with a TypeError", () => {
			// `typeof null` is "object", so null was read as a Color and the
			// constructor failed on `null.normalizedRGBA`
			expect(() => {
				// @ts-expect-error null is not a Color, which is the point
				return new Color(null);
			}).toThrow("Color: invalid parameter");
		});

		it("creates a new Color instance using another Color object as parameter", () => {
			const color = new Color(red_color);
			expect(color.r).toEqual(255);
			expect(color.g).toEqual(0);
			expect(color.b).toEqual(0);
			expect(color.alpha).toEqual(0.5);
		});
	});

	describe("get a Color instance from the pool", () => {
		const pColor = getPool("color").get(0, 128, 0, 1);
		it("creates a new Color instance with specific values", () => {
			expect(pColor.r).toEqual(0);
			expect(pColor.g).toEqual(128);
			expect(pColor.b).toEqual(0);
			expect(pColor.alpha).toEqual(1);
		});

		it("get Color instance from the pool using another Color object as parameter", () => {
			const pColor2 = getPool("color").get(pColor);
			expect(pColor2.r).toEqual(0);
			expect(pColor2.g).toEqual(128);
			expect(pColor2.b).toEqual(0);
			expect(pColor2.alpha).toEqual(1);
		});

		it("get Color instance from the pool using a CSS String object as parameter", () => {
			const pColor2 = getPool("color").get("#008000");
			expect(pColor2.r).toEqual(0);
			expect(pColor2.g).toEqual(128);
			expect(pColor2.b).toEqual(0);
			expect(pColor2.alpha).toEqual(1);
		});

		it("get Color instance from the pool using a rgb String object as parameter", () => {
			const pColor3 = getPool("color").get("rgb(0,0,255)");
			expect(pColor3.r).toEqual(0);
			expect(pColor3.g).toEqual(0);
			expect(pColor3.b).toEqual(255);
			expect(pColor3.alpha).toEqual(1);
		});

		it("get Color instance from the pool usinng default values", () => {
			const pColor4 = getPool("color").get();
			expect(pColor4.r).toEqual(0);
			expect(pColor4.g).toEqual(0);
			expect(pColor4.b).toEqual(0);
			expect(pColor4.alpha).toEqual(1);
		});
	});

	describe("parseHex Function", () => {
		// #RGB
		it("#00F value is rgb(0, 0, 255)", () => {
			expect(blue_color.parseHex("#0000FF").toRGB()).toEqual("rgb(0,0,255)");
		});
		// #RGBA
		it("#0F08 preserves its 4-bit alpha", () => {
			expect(blue_color.parseHex("#0F08").alpha).toBeCloseTo(8 / 15);
		});
		// #RRGGBB
		it("#FF00FF value is rgba(255, 0, 255, 1)", () => {
			expect(blue_color.parseHex("#FF00FF").toRGBA()).toEqual(
				"rgba(255,0,255,1)",
			);
		});
		// #RRGGBBAA (finish with the blue color so that the test below passes)
		it("#0000FF80 value is rgba(0, 0, 255, 0.5)", () => {
			expect(blue_color.parseHex("#0000FF80").alpha).toBeCloseTo(128 / 255);
		});

		it("preserves low alpha values", () => {
			expect(blue_color.parseHex("#0000FF01").alpha).toBeCloseTo(1 / 255);
		});

		// override the alpha with a specific value
		it("#0000FF80 value is rgba(0, 0, 255, 0.5)", () => {
			expect(blue_color.parseHex("#0000FF80").toRGBA(1.0)).toEqual(
				"rgba(0,0,255,1)",
			);
		});
	});

	describe("parseRGB Function (CSS Color 4 syntax)", () => {
		const parse = (css: string) => {
			const c = new Color().parseCSS(css);
			return [c.r, c.g, c.b, c.alpha];
		};

		it("still parses the legacy integer comma syntax", () => {
			expect(parse("rgb(255, 0, 0)")).toEqual([255, 0, 0, 1]);
			expect(parse("RGBA( 0 , 0 , 255 , 0.5 )")).toEqual([0, 0, 255, 0.5]);
		});

		it("accepts percentages for channels and alpha", () => {
			expect(parse("rgb(20%, 0%, 100%)")).toEqual([51, 0, 255, 1]);
			expect(parse("rgba(0, 0, 0, 50%)")).toEqual([0, 0, 0, 0.5]);
		});

		it("accepts decimal and exponent channel values", () => {
			const c = new Color().parseCSS("rgb(12.5, 0, 1e2)");
			expect(c.toArray()[0]).toBeCloseTo(12.5 / 255, 6);
			expect(c.b).toEqual(100);
		});

		it("clamps out of range values, like CSS", () => {
			expect(parse("rgb(300, -5, 0)")).toEqual([255, 0, 0, 1]);
			expect(parse("rgba(0, 0, 0, 2)")).toEqual([0, 0, 0, 1]);
		});

		it("accepts the space syntax with a slash alpha", () => {
			expect(parse("rgb(255 0 0)")).toEqual([255, 0, 0, 1]);
			expect(parse("rgb(0 0 255 / 25%)")).toEqual([0, 0, 255, 0.25]);
			expect(parse("rgba(0 255 0 / 0.5)")).toEqual([0, 255, 0, 0.5]);
		});

		it("parses hsl() and hsla()", () => {
			expect(parse("hsl(120, 100%, 50%)")).toEqual([0, 255, 0, 1]);
			expect(parse("hsla(240, 100%, 50%, 0.5)")).toEqual([0, 0, 255, 0.5]);
			expect(parse("hsl(240deg 100% 50% / 50%)")).toEqual([0, 0, 255, 0.5]);
			expect(parse("hsl(0.5turn 100% 50%)")).toEqual([0, 255, 255, 1]);
			expect(parse("hsl(0, 0%, 100%)")).toEqual([255, 255, 255, 1]);
		});

		it("accepts a color written over several lines", () => {
			expect(parse("rgb(1,\n2,\n3)")).toEqual([1, 2, 3, 1]);
			expect(parse("rgb(\n\t1\n\t2\n\t3\n\t/ 0.5\n)")).toEqual([1, 2, 3, 0.5]);
		});

		it("reads every unit of a hue, and wraps it", () => {
			for (const hue of [
				"180",
				"180deg",
				"200grad",
				"0.5turn",
				"-180",
				"540",
			]) {
				expect(parse(`hsl(${hue} 100% 50%)`), hue).toEqual([0, 255, 255, 1]);
			}
			const c = new Color().parseCSS(`hsl(${Math.PI}rad 100% 50%)`);
			expect(c.toHex()).toEqual("#00FFFF");
		});

		it("leaves the color as it was when it throws", () => {
			const c = new Color(1, 2, 3, 0.25);
			for (const css of [
				"rgb(9, 9, 9deg)",
				"hsl(9, 9deg, 9%)",
				"rgb(9 9 9 / 1deg)",
			]) {
				expect(() => c.parseCSS(css), css).toThrow();
				expect([c.r, c.g, c.b, c.alpha], css).toEqual([1, 2, 3, 0.25]);
			}
		});

		it("a long run of digits in a malformed color costs nothing", () => {
			const start = performance.now();
			expect(() => {
				new Color().parseCSS(`rgb(${"9".repeat(60000)}x, 0, 0)`);
			}).toThrow();
			// 4 seconds, when each way to split the digits was tried
			expect(performance.now() - start).toBeLessThan(500);
		});

		it("a long run of spaces in a malformed color costs nothing", () => {
			// 2000 spaces took over a second with a pattern that backtracks
			const spaces = " ".repeat(2000);
			const before = performance.now();
			for (const css of [`rgb(${spaces}x`, `rgb(1${spaces}2${spaces}x)`]) {
				expect(() => new Color().parseCSS(css)).toThrow();
			}
			expect(performance.now() - before).toBeLessThan(300);
		});

		it("still rejects malformed colors", () => {
			for (const css of [
				"rgb()",
				"rgb(1 2)",
				"rgb(1, 2, 3, 4, 5)",
				"rgb(1, 2, 3 / 4)",
				"rgb(1 2 3 / 4 / 5)",
				"rgb(1deg, 0, 0)",
				"hsl(0, 10deg, 5%)",
				"rgb(a, b, c)",
			]) {
				expect(() => new Color().parseCSS(css), css).toThrow();
			}
		});
	});

	describe("parseHSV Function", () => {
		// reuse blue_color to test the HSV2RGB functions
		it("(0, 0, 0) value is rgb(0, 0, 0)", () => {
			expect(blue_color.setHSV(0, 0, 0).toRGB()).toEqual("rgb(0,0,0)");
		});
		it("(0, 0, 1) value is rgb(255,255,255)", () => {
			expect(blue_color.setHSV(0, 0, 1).toRGB()).toEqual("rgb(255,255,255)");
		});
		it("(0.5, 1, 1) value is rgb(0,255,255)", () => {
			expect(blue_color.setHSV(0.5, 1, 1).toRGB()).toEqual("rgb(0,255,255)");
		});
		it("(0, 0, .75) value is rgb(0,255,255)", () => {
			expect(blue_color.setHSV(0, 0, 0.75).toRGB()).toEqual("rgb(191,191,191)");
		});
	});

	describe("parseHSL Function", () => {
		// reuse blue_color to test the HSL2RGB functions
		it("(0, 0, 0) value is rgb(0, 0, 0)", () => {
			expect(blue_color.setHSL(0, 0, 0).toRGB()).toEqual("rgb(0,0,0)");
		});
		it("(0, 0, 1) value is rgb(255,255,255)", () => {
			expect(blue_color.setHSL(0, 0, 1).toRGB()).toEqual("rgb(255,255,255)");
		});
		it("(0.5, 1, 0.25) value is rgb(0,128,128), CSS teal", () => {
			expect(blue_color.setHSL(0.5, 1, 0.25).toRGB()).toEqual("rgb(0,128,128)");
		});
		it("(0, 0, .75) value is rgb(191,191,191)", () => {
			expect(blue_color.setHSL(0, 0, 0.75).toRGB()).toEqual("rgb(191,191,191)");
		});

		// ── full hue wheel coverage at full saturation, mid lightness ──
		// catches sign / branch errors in `hue2rgb` that the achromatic-
		// only cases above miss. Reference values from the standard
		// HSL→RGB formula: h in [0..1] maps red → yellow → green → cyan →
		// blue → magenta → red.
		it("(0, 1, 0.5) is pure red rgb(255,0,0)", () => {
			expect(blue_color.setHSL(0, 1, 0.5).toRGB()).toEqual("rgb(255,0,0)");
		});
		it("(1/6, 1, 0.5) is yellow rgb(255,255,0)", () => {
			expect(blue_color.setHSL(1 / 6, 1, 0.5).toRGB()).toEqual(
				"rgb(255,255,0)",
			);
		});
		it("(1/3, 1, 0.5) is green rgb(0,255,0)", () => {
			expect(blue_color.setHSL(1 / 3, 1, 0.5).toRGB()).toEqual("rgb(0,255,0)");
		});
		it("(0.5, 1, 0.5) is cyan rgb(0,255,255)", () => {
			expect(blue_color.setHSL(0.5, 1, 0.5).toRGB()).toEqual("rgb(0,255,255)");
		});
		it("(2/3, 1, 0.5) is blue rgb(0,0,255)", () => {
			expect(blue_color.setHSL(2 / 3, 1, 0.5).toRGB()).toEqual("rgb(0,0,255)");
		});
		it("(5/6, 1, 0.5) is magenta rgb(255,0,255)", () => {
			expect(blue_color.setHSL(5 / 6, 1, 0.5).toRGB()).toEqual(
				"rgb(255,0,255)",
			);
		});
		it("(1, 1, 0.5) wraps to red rgb(255,0,0)", () => {
			// h=1 should equal h=0 (the hue wheel is circular)
			expect(blue_color.setHSL(1, 1, 0.5).toRGB()).toEqual("rgb(255,0,0)");
		});
		it("wraps a hue of several turns, or a negative one", () => {
			// an animated hue such as setHSL(time * 0.1, 1, 0.5) passes 2
			const green = "rgb(0,255,0)";
			expect(blue_color.setHSL(1 / 3 + 2, 1, 0.5).toRGB()).toEqual(green);
			expect(blue_color.setHSL(1 / 3 + 5, 1, 0.5).toRGB()).toEqual(green);
			expect(blue_color.setHSL(1 / 3 - 2, 1, 0.5).toRGB()).toEqual(green);
			expect(blue_color.setHSV(1 / 3 + 2, 1, 1).toRGB()).toEqual(green);
			expect(blue_color.setHSV(1 / 3 - 1, 1, 1).toRGB()).toEqual(green);
			expect(blue_color.setHSV(-0.5, 1, 1).toRGB()).toEqual("rgb(0,255,255)");
		});

		// ── lightness extremes preserve achromatic regardless of hue ──
		it("(0.25, 1, 0) is black regardless of hue", () => {
			expect(blue_color.setHSL(0.25, 1, 0).toRGB()).toEqual("rgb(0,0,0)");
		});
		it("(0.25, 1, 1) is white regardless of hue", () => {
			expect(blue_color.setHSL(0.25, 1, 1).toRGB()).toEqual("rgb(255,255,255)");
		});

		// ── partial saturation desaturates toward grey ──
		it("(1/3, 0.5, 0.5) is desaturated green rgb(64,191,64)", () => {
			// hue stays green; saturation 0.5 pulls r,b channels toward
			// the mid-grey at p≈0.25 (63.75, rounded to 64 in `get r`),
			// g stays at q≈0.75 (191).
			expect(blue_color.setHSL(1 / 3, 0.5, 0.5).toRGB()).toEqual(
				"rgb(64,191,64)",
			);
		});

		// ── lightness above 0.5 uses the upper-half branch (q = l+s-l*s) ──
		// distinct codepath from the l<0.5 branch — must produce the
		// pastel variant of the same hue rather than the saturated one.
		it("(0.5, 1, 0.75) is pastel cyan rgb(128,255,255)", () => {
			expect(blue_color.setHSL(0.5, 1, 0.75).toRGB()).toEqual(
				"rgb(128,255,255)",
			);
		});

		// ── chaining returns `this` (the color), not a fresh instance ──
		it("returns the same Color instance for chaining", () => {
			const c = blue_color.setHSL(0.5, 1, 0.5);
			expect(c).toBe(blue_color);
		});
	});

	describe("setHSLDeg (degrees variant)", () => {
		// CSS / Photoshop / D3 convention: hue in [0..360].
		// Should produce the same RGB as setHSL(hDeg/360, s, l).
		it("(0deg, 1, 0.5) is pure red rgb(255,0,0)", () => {
			expect(blue_color.setHSLDeg(0, 1, 0.5).toRGB()).toEqual("rgb(255,0,0)");
		});
		it("(120deg, 1, 0.5) is pure green rgb(0,255,0)", () => {
			expect(blue_color.setHSLDeg(120, 1, 0.5).toRGB()).toEqual("rgb(0,255,0)");
		});
		it("(240deg, 1, 0.5) is pure blue rgb(0,0,255)", () => {
			expect(blue_color.setHSLDeg(240, 1, 0.5).toRGB()).toEqual("rgb(0,0,255)");
		});
		it("(180deg, 1, 0.5) is cyan rgb(0,255,255)", () => {
			expect(blue_color.setHSLDeg(180, 1, 0.5).toRGB()).toEqual(
				"rgb(0,255,255)",
			);
		});
		it("(360deg, 1, 0.5) wraps to red rgb(255,0,0)", () => {
			expect(blue_color.setHSLDeg(360, 1, 0.5).toRGB()).toEqual("rgb(255,0,0)");
		});
		it("(60deg, 1, 0.5) is yellow rgb(255,255,0)", () => {
			expect(blue_color.setHSLDeg(60, 1, 0.5).toRGB()).toEqual(
				"rgb(255,255,0)",
			);
		});
		it("(300deg, 1, 0.5) is magenta rgb(255,0,255)", () => {
			expect(blue_color.setHSLDeg(300, 1, 0.5).toRGB()).toEqual(
				"rgb(255,0,255)",
			);
		});
		it("matches setHSL with hue/360 for the same s,l", () => {
			// pick a non-cardinal hue to exercise the actual divide
			const fromDeg = blue_color.setHSLDeg(200, 0.65, 0.42).toRGB();
			const fromNorm = blue_color.setHSL(200 / 360, 0.65, 0.42).toRGB();
			expect(fromDeg).toEqual(fromNorm);
		});

		// ── multi-turn wrap (the JSDoc says out-of-range hues are
		// accepted) ─────────────────────────────────────────────────
		// Regression for PR #1464 review: the underlying `hue2rgb`
		// only adjusts by one turn, so degree inputs > 360 or < 0
		// have to be normalized before delegation; otherwise hues like
		// 720° don't match 0° despite the documented wrap behavior.
		it("(720deg, 1, 0.5) wraps to red (two turns)", () => {
			expect(blue_color.setHSLDeg(720, 1, 0.5).toRGB()).toEqual("rgb(255,0,0)");
		});
		it("(-360deg, 1, 0.5) wraps to red (negative one turn)", () => {
			expect(blue_color.setHSLDeg(-360, 1, 0.5).toRGB()).toEqual(
				"rgb(255,0,0)",
			);
		});
		it("(480deg, 1, 0.5) wraps to green (one turn + 120°)", () => {
			expect(blue_color.setHSLDeg(480, 1, 0.5).toRGB()).toEqual("rgb(0,255,0)");
		});
		it("(-120deg, 1, 0.5) wraps to blue (negative, no turn)", () => {
			expect(blue_color.setHSLDeg(-120, 1, 0.5).toRGB()).toEqual(
				"rgb(0,0,255)",
			);
		});
		it("returns the same Color instance for chaining", () => {
			const c = blue_color.setHSLDeg(120, 1, 0.5);
			expect(c).toBe(blue_color);
		});
	});

	describe("red_color", () => {
		it("is an instance of Color", () => {
			expect(red_color).toBeInstanceOf(Color);
		});

		it("red_color.r == 255", () => {
			expect(red_color.r).toEqual(255);
		});

		it("red_color.g == 0", () => {
			expect(red_color.g).toEqual(0);
		});

		it("red_color.b == 0", () => {
			expect(red_color.b).toEqual(0);
		});

		it("red_color.alpha == 0.5", () => {
			expect(red_color.alpha).toEqual(0.5);
		});

		it("red_color hex value is #FF0000", () => {
			expect(red_color.toHex()).toEqual("#FF0000");
		});

		it("red_color RGBA hex value is #FF000080", () => {
			expect(red_color.toHex8()).toEqual("#FF000080");
		});

		it("red_color rgba value is rgba(255,0,0,0.5)", () => {
			expect(red_color.toRGBA()).toEqual("rgba(255,0,0,0.5)");
		});
	});

	describe("green_color", () => {
		it("green_color.r == 0", () => {
			expect(green_color.r).toEqual(0);
		});

		it("green_color.g == 128", () => {
			expect(green_color.g).toEqual(128);
		});

		it("green_color.b == 0", () => {
			expect(green_color.b).toEqual(0);
		});

		it("green_color.alpha == 1", () => {
			expect(green_color.alpha).toEqual(1);
		});

		it("green_color hex value is #008000", () => {
			expect(green_color.toHex()).toEqual("#008000");
		});

		it("(green_color + red_color) hex value is #FF8000", () => {
			expect(red_color.add(green_color).toHex()).toEqual("#FF8000");
		});

		it("darken (green_color + red_color) by 0.5 hex value is #804000", () => {
			expect(red_color.darken(0.5).toHex()).toEqual("#804000");
		});

		it("final red_color rgba value is rgba(128,64,0,0.75)", () => {
			expect(red_color.toRGBA()).toEqual("rgba(128,64,0,0.75)");
		});
	});

	describe("blue_color", () => {
		it("blue_color hex value is #0000FF", () => {
			blue_color.parseHex("#0000FF80");
			expect(blue_color.toHex()).toEqual("#0000FF");
		});

		it("blue_color rgb value is rgb(0, 0, 255)", () => {
			expect(blue_color.toRGB()).toEqual("rgb(0,0,255)");
		});

		it("blue_color preserves its 8-bit alpha", () => {
			expect(blue_color.alpha).toBeCloseTo(128 / 255);
		});

		it("lighten blue_color hex by 0.5 value is #8080FF", () => {
			expect(blue_color.lighten(0.5).toHex()).toEqual("#8080FF");
		});
	});

	describe("toHex", () => {
		it("converts black to #000000", () => {
			expect(new Color(0, 0, 0).toHex()).toEqual("#000000");
		});

		it("converts white to #FFFFFF", () => {
			expect(new Color(255, 255, 255).toHex()).toEqual("#FFFFFF");
		});

		it("converts primary red", () => {
			expect(new Color(255, 0, 0).toHex()).toEqual("#FF0000");
		});

		it("converts primary green", () => {
			expect(new Color(0, 255, 0).toHex()).toEqual("#00FF00");
		});

		it("converts primary blue", () => {
			expect(new Color(0, 0, 255).toHex()).toEqual("#0000FF");
		});

		it("converts low nibble values (1-9)", () => {
			expect(new Color(1, 2, 3).toHex()).toEqual("#010203");
			expect(new Color(9, 9, 9).toHex()).toEqual("#090909");
		});

		it("converts high nibble boundary (16 = 0x10)", () => {
			expect(new Color(16, 32, 48).toHex()).toEqual("#102030");
		});

		it("converts nibble boundary (15 = 0x0F)", () => {
			expect(new Color(15, 15, 15).toHex()).toEqual("#0F0F0F");
		});

		it("converts value 128 (0x80) correctly", () => {
			expect(new Color(128, 128, 128).toHex()).toEqual("#808080");
		});

		it("converts value 170 (0xAA) correctly", () => {
			expect(new Color(170, 170, 170).toHex()).toEqual("#AAAAAA");
		});

		it("converts mixed low/high values", () => {
			expect(new Color(1, 255, 0).toHex()).toEqual("#01FF00");
			expect(new Color(254, 1, 127).toHex()).toEqual("#FE017F");
		});

		it("ignores alpha component", () => {
			expect(new Color(255, 0, 0, 0.5).toHex()).toEqual("#FF0000");
			expect(new Color(255, 0, 0, 0).toHex()).toEqual("#FF0000");
			expect(new Color(255, 0, 0, 1).toHex()).toEqual("#FF0000");
		});

		it("is consistent with parseHex round-trip", () => {
			const c = new Color().parseHex("#3A7BCD");
			expect(c.toHex()).toEqual("#3A7BCD");
		});

		it("handles color created via setColor", () => {
			const c = new Color();
			c.setColor(64, 128, 192);
			expect(c.toHex()).toEqual("#4080C0");
		});

		it("handles color created via setFloat", () => {
			const c = new Color();
			c.setFloat(1.0, 0.0, 0.5);
			expect(c.toHex()).toEqual("#FF0080");
		});

		it("rounds fractional channels to the nearest byte, like CSS", () => {
			// CSS hsl(120 100% 25%) is green, #008000: its g channel is 127.5
			expect(new Color().setHSL(1 / 3, 1, 0.25).toHex()).toEqual("#008000");
			// halfway from black to white is #808080 in CSS color-mix()
			const mid = new Color(0, 0, 0).lerp(new Color(255, 255, 255), 0.5);
			expect(mid.toHex()).toEqual("#808080");
			expect(mid.toRGB()).toEqual("rgb(128,128,128)");
			expect(mid.toUint32()).toEqual(0xff808080);
			// the byte the GPU gets from the same float, round to nearest
			expect(Math.round(mid.toArray()[0] * 255)).toEqual(mid.r);
		});
	});

	describe("setLinear", () => {
		it("encodes linear to sRGB rather than copying the number", () => {
			// the whole point: linear 0.42 is sRGB 173, NOT 107 (0.42 * 255)
			const c = new Color().setLinear(0.42, 0.42, 0.42);
			expect(c.r).toBe(173);
			expect(c.g).toBe(173);
			expect(c.b).toBe(173);
		});

		it("differs from setFloat, which treats the same range as sRGB", () => {
			const linear = new Color().setLinear(0.42, 0.37, 0.33);
			const asIs = new Color().setFloat(0.42, 0.37, 0.33);
			expect(linear.r).not.toBe(asIs.r);
			// the byte getters round the encoded values to the nearest byte
			expect([linear.r, linear.g, linear.b]).toEqual([173, 164, 155]);
			expect([asIs.r, asIs.g, asIs.b]).toEqual([107, 94, 84]);
		});

		it("keeps full float precision rather than going through 8 bits", () => {
			// what the renderer actually samples is the normalized array, and
			// storing the encoded float there is why this is not just
			// an encode that rounds to 8 bits on the way in
			const c = new Color().setLinear(0.37, 0.37, 0.37);
			const expected = 1.055 * 0.37 ** (1 / 2.4) - 0.055;
			expect(c.toArray()[0]).toBeCloseTo(expected, 6);
		});

		it("matches the sRGB transfer function to within the byte truncation", () => {
			// the reference encode, rounded to 8 bits. This class keeps the
			// float and its byte getters truncate, so the two can sit one
			// count apart in that view and no more.
			const reference = (c: number) => {
				const v = c <= 0 ? 0 : c >= 1 ? 1 : c;
				const sr = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
				return Math.round(sr * 255);
			};
			for (const v of [0, 0.002, 0.1, 0.29, 0.42, 0.73, 1]) {
				expect(
					Math.abs(new Color().setLinear(v, v, v).r - reference(v)),
				).toBeLessThanOrEqual(1);
			}
		});

		it("keeps the endpoints exact", () => {
			const black = new Color().setLinear(0, 0, 0);
			expect([black.r, black.g, black.b]).toEqual([0, 0, 0]);
			const white = new Color().setLinear(1, 1, 1);
			expect([white.r, white.g, white.b]).toEqual([255, 255, 255]);
		});

		it("uses the linear segment near black", () => {
			// below 0.0031308 the curve is the straight 12.92x, not the power
			const c = new Color().setLinear(0.002, 0.002, 0.002);
			expect(c.toArray()[0]).toBeCloseTo(0.002 * 12.92, 6);
		});

		it("clamps out-of-range factors instead of producing NaN", () => {
			// exporters do emit these, and a negative base under a fractional
			// power is NaN, which would poison the whole colour
			const c = new Color().setLinear(-0.5, 2, Number.NaN);
			expect(c.r).toBe(0);
			expect(c.g).toBe(255);
			expect(Number.isNaN(c.b)).toBe(false);
			// the stored float the WebGL renderer reads, not only the byte getter
			expect(c.toArray()[2]).toBe(0);
		});

		it("passes alpha through untouched — it carries no transfer function", () => {
			const c = new Color().setLinear(0.5, 0.5, 0.5, 0.25);
			expect(c.alpha).toBeCloseTo(0.25, 5);
		});

		it("is monotonic across the range", () => {
			// ported here when `level/gltf/srgb.js` was folded into this class
			let prev = -1;
			for (let i = 0; i <= 20; i++) {
				const c = new Color().setLinear(i / 20, i / 20, i / 20);
				expect(c.r).toBeGreaterThanOrEqual(prev);
				prev = c.r;
			}
		});

		it("returns itself for chaining, like its siblings", () => {
			const c = new Color();
			expect(c.setLinear(0.5, 0.5, 0.5)).toBe(c);
		});
	});

	describe("toHex8", () => {
		it("converts full alpha", () => {
			expect(new Color(255, 0, 0, 1).toHex8()).toEqual("#FF0000FF");
		});

		it("converts zero alpha", () => {
			expect(new Color(255, 0, 0, 0).toHex8()).toEqual("#FF000000");
		});

		it("converts half alpha", () => {
			expect(new Color(0, 255, 0, 0.5).toHex8()).toEqual("#00FF0080");
		});

		it("converts quarter alpha", () => {
			expect(new Color(0, 0, 255, 0.25).toHex8()).toEqual("#0000FF40");
		});

		it("converts black with full alpha", () => {
			expect(new Color(0, 0, 0, 1).toHex8()).toEqual("#000000FF");
		});

		it("converts white with zero alpha", () => {
			expect(new Color(255, 255, 255, 0).toHex8()).toEqual("#FFFFFF00");
		});

		it("accepts alpha override parameter", () => {
			expect(new Color(0, 0, 255, 1).toHex8(0)).toEqual("#0000FF00");
			expect(new Color(0, 0, 255, 0).toHex8(1)).toEqual("#0000FFFF");
			expect(new Color(0, 0, 255, 0).toHex8(0.5)).toEqual("#0000FF80");
		});

		it("round-trips every 8-bit hex alpha", () => {
			for (let alpha = 0; alpha <= 255; alpha++) {
				const hexAlpha = alpha.toString(16).padStart(2, "0").toUpperCase();
				const hexColor = `#3A7BCD${hexAlpha}` as const;
				expect(new Color().parseHex(hexColor).toHex8()).toEqual(hexColor);
			}
		});

		it("round-trips every 4-bit hex alpha", () => {
			for (const hexAlpha of "0123456789ABCDEF") {
				expect(new Color().parseHex(`#ABC${hexAlpha}`).toHex8()).toEqual(
					`#AABBCC${hexAlpha}${hexAlpha}`,
				);
			}
		});

		it("parses CSS color strings with whitespace or in another case", () => {
			expect(new Color().parseCSS("rgb( 255 , 128 , 0 )").toRGBA()).toEqual(
				"rgba(255,128,0,1)",
			);
			expect(new Color().parseCSS("rgba(255,128,0,0.5 )").toRGBA()).toEqual(
				"rgba(255,128,0,0.5)",
			);
			expect(new Color().parseCSS("RGB(255, 128, 0)").toHex()).toEqual(
				"#FF8000",
			);
			expect(new Color().parseCSS("Red").toHex()).toEqual("#FF0000");
			expect(new Color().parseCSS(" DarkGray ").toHex()).toEqual("#A9A9A9");
			expect(new Color("CornflowerBlue").toHex()).toEqual("#6495ED");
		});

		it("parses the transparent keyword", () => {
			expect(new Color().parseCSS("transparent").toRGBA()).toEqual(
				"rgba(0,0,0,0)",
			);
			expect(new Color("Transparent").alpha).toEqual(0);
		});

		it("rounds an rgba() alpha that is not a whole byte", () => {
			// 0.5 is 127.5 of 255, which rounds to 0x80 like CSS does
			expect(new Color().parseRGB("rgba(0, 0, 255, 0.5)").toHex8()).toEqual(
				"#0000FF80",
			);
		});

		it("alpha override does not modify instance alpha", () => {
			const c = new Color(255, 0, 0, 1);
			c.toHex8(0);
			expect(c.alpha).toEqual(1);
		});
	});

	describe("toRGB", () => {
		it("formats black correctly", () => {
			expect(new Color(0, 0, 0).toRGB()).toEqual("rgb(0,0,0)");
		});

		it("formats white correctly", () => {
			expect(new Color(255, 255, 255).toRGB()).toEqual("rgb(255,255,255)");
		});

		it("formats primary colors", () => {
			expect(new Color(255, 0, 0).toRGB()).toEqual("rgb(255,0,0)");
			expect(new Color(0, 255, 0).toRGB()).toEqual("rgb(0,255,0)");
			expect(new Color(0, 0, 255).toRGB()).toEqual("rgb(0,0,255)");
		});

		it("formats mid-range values", () => {
			expect(new Color(128, 64, 32).toRGB()).toEqual("rgb(128,64,32)");
		});

		it("ignores alpha", () => {
			expect(new Color(100, 200, 50, 0.3).toRGB()).toEqual("rgb(100,200,50)");
			expect(new Color(100, 200, 50, 0).toRGB()).toEqual("rgb(100,200,50)");
			expect(new Color(100, 200, 50, 1).toRGB()).toEqual("rgb(100,200,50)");
		});
	});

	describe("toRGBA", () => {
		it("includes alpha", () => {
			expect(new Color(255, 128, 0, 0.75).toRGBA()).toEqual(
				"rgba(255,128,0,0.75)",
			);
		});

		it("defaults to instance alpha", () => {
			expect(new Color(0, 0, 0, 0.25).toRGBA()).toEqual("rgba(0,0,0,0.25)");
		});

		it("formats full alpha", () => {
			expect(new Color(255, 255, 255, 1).toRGBA()).toEqual(
				"rgba(255,255,255,1)",
			);
		});

		it("formats zero alpha", () => {
			expect(new Color(128, 64, 32, 0).toRGBA()).toEqual("rgba(128,64,32,0)");
		});

		it("accepts alpha override parameter", () => {
			expect(new Color(0, 0, 0, 0.25).toRGBA(1)).toEqual("rgba(0,0,0,1)");
			expect(new Color(255, 255, 255, 1).toRGBA(0)).toEqual(
				"rgba(255,255,255,0)",
			);
			expect(new Color(128, 64, 32, 0).toRGBA(0.5)).toEqual(
				"rgba(128,64,32,0.5)",
			);
		});

		it("alpha override does not modify instance alpha", () => {
			const c = new Color(255, 0, 0, 1);
			c.toRGBA(0);
			expect(c.alpha).toEqual(1);
		});

		it("formats black with various alphas", () => {
			expect(new Color(0, 0, 0, 0).toRGBA()).toEqual("rgba(0,0,0,0)");
			expect(new Color(0, 0, 0, 0.5).toRGBA()).toEqual("rgba(0,0,0,0.5)");
			expect(new Color(0, 0, 0, 1).toRGBA()).toEqual("rgba(0,0,0,1)");
		});
	});

	describe("color lerp function", () => {
		it("Linearly interpolates between colors", () => {
			const _colorA = new Color(0, 0, 0);
			const _colorB = new Color(255, 128, 64);

			_colorA.lerp(_colorB, 0.5);

			expect(_colorA.r).toEqual(128);
			expect(_colorA.g).toEqual(64);
			expect(_colorA.b).toEqual(32);
		});
	});

	describe("color random function", () => {
		it("generate random colors using different ranges", () => {
			const _colorA = new Color().random();
			const _colorB = new Color().random(64, 127);
			const _colorC = new Color().random(-1, 256);

			// they should all be between 0 and 255
			expect(_colorA.r).toBeGreaterThan(-1);
			expect(_colorA.g).toBeGreaterThan(-1);
			expect(_colorA.b).toBeGreaterThan(-1);
			expect(_colorA.r).toBeLessThan(256);
			expect(_colorA.g).toBeLessThan(256);
			expect(_colorA.b).toBeLessThan(256);

			expect(_colorB.r).toBeGreaterThan(63);
			expect(_colorB.g).toBeGreaterThan(63);
			expect(_colorB.b).toBeGreaterThan(63);
			expect(_colorB.r).toBeLessThan(128);
			expect(_colorB.g).toBeLessThan(128);
			expect(_colorB.b).toBeLessThan(128);

			expect(_colorC.r).toBeGreaterThan(-1);
			expect(_colorC.g).toBeGreaterThan(-1);
			expect(_colorC.b).toBeGreaterThan(-1);
			expect(_colorC.r).toBeLessThan(256);
			expect(_colorC.g).toBeLessThan(256);
			expect(_colorC.b).toBeLessThan(256);
		});
	});

	describe("Color toUint32 function", () => {
		it("should return an unsigned 32-bit ARGB value", () => {
			const color = new Color(255, 0, 0);
			const uint32 = color.toUint32(1.0);
			expect(uint32).toEqual(0xffff0000);
		});

		it("should handle alpha values", () => {
			const color = new Color(255, 0, 0);
			const uint32 = color.toUint32(0.5);
			expect(uint32).toEqual(0x80ff0000);
		});

		it("an alpha past 1 is opaque, and one below 0 transparent", () => {
			// what a light's intensity can be: 1.002 rounds to 256, one more
			// than its byte holds
			const color = new Color(255, 0, 0);
			for (const alpha of [1, 1.002, 1.5, 2]) {
				expect(color.toUint32(alpha), `alpha ${alpha}`).toEqual(0xffff0000);
				expect(color.toHex8(alpha), `alpha ${alpha}`).toEqual("#FF0000FF");
			}
			for (const alpha of [0, -0.002, -1]) {
				expect(color.toUint32(alpha), `alpha ${alpha}`).toEqual(0x00ff0000);
				expect(color.toHex8(alpha), `alpha ${alpha}`).toEqual("#FF000000");
			}
		});

		it("every whole byte survives the way through the stored floats", () => {
			for (let n = 0; n < 256; n++) {
				const color = new Color(n, 255 - n, n);
				expect([color.r, color.g, color.b]).toEqual([n, 255 - n, n]);
				expect(color.toUint32(n / 255)).toEqual(
					((n << 24) | (n << 16) | ((255 - n) << 8) | n) >>> 0,
				);
			}
		});

		it("should shift the alpha value to the first byte", () => {
			const color = new Color(0, 0, 0);
			const uint32 = color.toUint32(0.25);
			expect(uint32).toEqual(0x40000000);
		});

		it("should shift the red value to the second byte", () => {
			const color = new Color(255, 0, 0);
			const uint32 = color.toUint32(1.0);
			expect(uint32).toEqual(0xffff0000);
		});

		it("should shift the green value to the third byte", () => {
			const color = new Color(0, 255, 0);
			const uint32 = color.toUint32(1.0);
			expect(uint32).toEqual(0xff00ff00);
		});

		it("should leave the blue value in the fourth byte", () => {
			const color = new Color(0, 0, 255);
			const uint32 = color.toUint32(1.0);
			expect(uint32).toEqual(0xff0000ff);
		});
	});

	describe("color clone function", () => {
		it("cloned color hex value is #2060FF", () => {
			const _color = new Color().parseHex("#2060FF");
			const clone = _color.clone();
			expect(clone.r).toEqual(32);
			expect(clone.g).toEqual(96);
			expect(clone.b).toEqual(255);
		});
	});

	describe("color copy function", () => {
		it("copied color hex value is #8040FF", () => {
			const _color = new Color().parseHex("#8040FF");
			const copy = new Color().copy(_color);
			expect(copy.toHex()).toEqual("#8040FF");
		});
	});
	describe("toUint32 signedness", () => {
		it("round-trips through a Uint32Array unchanged", () => {
			// the comparison a caller actually makes, e.g. against Mesh#vertexColors
			const packed = new Uint32Array(1);
			const color = new Color(12, 34, 56, 0.75);
			packed[0] = color.toUint32(0.75);
			expect(packed[0]).toBe(color.toUint32(0.75));
		});

		it("is never negative, whatever the alpha", () => {
			// `|` yields a signed int32, so every colour with alpha >= 0.5 set
			// bit 31 and came back negative from a method named toUint32
			for (const alpha of [0, 0.25, 0.5, 0.75, 1]) {
				expect(new Color(200, 100, 50).toUint32(alpha)).toBeGreaterThanOrEqual(
					0,
				);
			}
		});
	});
});
