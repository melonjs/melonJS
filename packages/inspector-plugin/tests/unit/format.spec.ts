import {
	Color,
	Container,
	Rect,
	Renderable,
	Vector2d,
	Vector3d,
} from "melonjs";
import { describe, expect, it } from "vitest";
import { registerClassNames } from "../../src/index.ts";
import {
	className,
	formatBytes,
	formatDegrees,
	formatNumber,
	formatSeconds,
	formatSize,
	formatValue,
	isColor,
	isSimple,
	rounded,
} from "../../src/util/format.ts";

describe("formatting a value", () => {
	it("writes a number as short as it reads", () => {
		expect(formatNumber(2)).toBe("2");
		expect(formatNumber(0.1 + 0.2)).toBe("0.3");
		expect(formatNumber(1.23456)).toBe("1.235");
		expect(formatNumber(-0)).toBe("0");
		expect(formatNumber(Number.NaN)).toBe("NaN");
		expect(formatNumber(Number.POSITIVE_INFINITY)).toBe("Infinity");
	});

	it("rounds to as many decimals as asked, and no more than needed", () => {
		expect(rounded(1.26, 1)).toBe("1.3");
		expect(rounded(1.004, 2)).toBe("1");
		expect(rounded(16.6667, 0)).toBe("17");
	});

	it("writes a size, with what is counted", () => {
		expect(formatSize(320, 200)).toBe("320 × 200");
		expect(formatSize(10, 4, "tiles")).toBe("10 × 4 tiles");
		expect(formatSize(0.5, 2)).toBe("0.5 × 2");
		// a side that is not known is no size
		expect(formatSize(undefined, 4)).toBeUndefined();
		expect(formatSize(10, "4")).toBeUndefined();
		expect(formatSize(10, Number.NaN)).toBeUndefined();
	});

	it("writes an angle in degrees and a time in seconds", () => {
		expect(formatDegrees(Math.PI / 2)).toBe("90°");
		expect(formatDegrees(1)).toBe("57.3°");
		expect(formatDegrees(-Math.PI)).toBe("-180°");
		expect(formatSeconds(1.2345)).toBe("1.23 s");
		expect(formatSeconds(3)).toBe("3 s");
	});

	it("writes a size in bytes as a person reads one", () => {
		expect(formatBytes(0)).toBe("0 B");
		expect(formatBytes(1023)).toBe("1023 B");
		expect(formatBytes(1024)).toBe("1 kB");
		expect(formatBytes(1536)).toBe("1.5 kB");
		expect(formatBytes(1048576)).toBe("1 MB");
		expect(formatBytes(3.25 * 1048576)).toBe("3.3 MB");
		// just under 1 MB rounds to 1024.0 kB, which is 1 MB
		expect(formatBytes(1048575)).toBe("1 MB");
		expect(formatBytes(1048525)).toBe("1 MB");
		expect(formatBytes(1048524)).toBe("1023.9 kB");
	});

	it("shows each kind of value its own way", () => {
		expect(formatValue(1.5)).toBe("1.5");
		expect(formatValue("idle")).toBe("idle");
		expect(formatValue(true)).toBe("true");
		expect(formatValue(false)).toBe("false");
		expect(formatValue(undefined)).toBe("");
		expect(formatValue(null)).toBe("none");
		expect(formatValue(() => 1)).toBe("function");
		expect(formatValue(10n)).toBe("10");
		expect(formatValue(Symbol("s"))).toBe("Symbol(s)");
		expect(formatValue([])).toBe("0 items");
		expect(formatValue([1])).toBe("1 item");
		expect(formatValue([1, 2])).toBe("2 items");
	});

	it("shows the engine's own values as they read", () => {
		expect(formatValue(new Vector2d(1, 2.5))).toBe("1, 2.5");
		expect(formatValue(new Vector3d(1, 2, 3))).toBe("1, 2, 3");
		expect(formatValue({ x: 4, y: 5 })).toBe("4, 5");
		expect(formatValue(new Rect(1, 2, 30, 40))).toBe("1, 2  30 × 40");
		const red = new Color(255, 0, 0);
		expect(formatValue(red)).toBe(red.toHex8());
		// a renderable by what it is, not by the box it takes
		const hero = new Renderable(10, 20, 4, 4);
		expect(formatValue(hero)).toBe("Renderable");
		hero.name = "hero";
		expect(formatValue(hero)).toBe('Renderable "hero"');
		// anything else by the class it was made from
		expect(formatValue(new Map())).toBe("Map");
		expect(formatValue({})).toBe("Object");
		expect(formatValue(Object.create(null))).toBe("Object");
	});

	it("tells what reads on one line from what does not", () => {
		expect(isSimple(3)).toBe(true);
		expect(isSimple("x")).toBe(true);
		expect(isSimple(false)).toBe(true);
		expect(isSimple(new Vector2d())).toBe(true);
		expect(isSimple(new Color())).toBe(true);
		expect(isSimple(null)).toBe(false);
		expect(isSimple(undefined)).toBe(false);
		expect(isSimple([1, 2])).toBe(false);
		expect(isSimple({ x: "1", y: 2 })).toBe(false);
		expect(isSimple(() => 1)).toBe(false);
		expect(isColor(new Color())).toBe(true);
		expect(isColor({ toHex: () => "#fff" })).toBe(false);
		expect(isColor("#fff")).toBe(false);
	});
});

describe("naming a class", () => {
	it("names an engine class as the engine exports it", () => {
		expect(className(new Renderable(0, 0, 1, 1))).toBe("Renderable");
		expect(className(new Container(0, 0, 1, 1))).toBe("Container");
		expect(className(new Vector2d())).toBe("Vector2d");
	});

	it("names a game's class by its own name, or the one it registers", () => {
		class Hero extends Renderable {}
		expect(className(new Hero(0, 0, 1, 1))).toBe("Hero");
		// what a minifier leaves of a name
		const Short = { e: class extends Renderable {} }.e;
		expect(className(new Short(0, 0, 1, 1))).toBe("e");
		registerClassNames({ SlimeEnemy: Short });
		expect(className(new Short(0, 0, 1, 1))).toBe("SlimeEnemy");
		// one that extends it is another class
		class Boss extends Short {}
		expect(className(new Boss(0, 0, 1, 1))).toBe("Boss");
	});

	it("drops what a bundler adds to a class it moves", () => {
		const moved = {
			_Thing: class {
				kind = "thing";
			},
		}._Thing;
		expect(className(new moved())).toBe("Thing");
		// one with no name at all
		const nameless = (() =>
			class {
				kind = "none";
			})();
		expect(className(new nameless())).toBe("Object");
	});
});
