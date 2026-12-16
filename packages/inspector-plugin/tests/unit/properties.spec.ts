import { Renderable, Vector2d } from "melonjs";
import { describe, expect, it } from "vitest";
import { propertyFilter } from "../../src/properties/propertyFilter.ts";
import {
	innerValues,
	isExpandable,
	isReference,
	MOST_ENTRIES,
} from "../../src/properties/references.ts";
import { formatValue } from "../../src/util/format.ts";
import { NodePath } from "../../src/util/nodePath.ts";

describe("the filter over the Inspector dock", () => {
	it("keeps everything while nothing is typed", () => {
		expect(propertyFilter("")).toBeNull();
		expect(propertyFilter("   ")).toBeNull();
		expect(propertyFilter(" | | ")).toBeNull();
	});

	it("keeps the rows whose label or value holds the text, in any case", () => {
		const match = propertyFilter("Pos");
		expect(match?.("Position", "10, 20")).toBe(true);
		expect(match?.("World position", "0, 0")).toBe(true);
		expect(match?.("Opacity", "1")).toBe(false);
		// in the value too
		expect(propertyFilter("walk")?.("Frame", "WALK0001.png")).toBe(true);
		expect(propertyFilter("true")?.("Floating", "true")).toBe(true);
	});

	it("keeps the rows matching either side of a bar", () => {
		const match = propertyFilter(" pos | vel |health");
		expect(match?.("Position", "1, 2")).toBe(true);
		expect(match?.("Velocity", "0, 0")).toBe(true);
		expect(match?.("health", "3")).toBe(true);
		expect(match?.("Opacity", "1")).toBe(false);
		// a bar left open is not a part that matches everything
		expect(propertyFilter("pos|")?.("Opacity", "1")).toBe(false);
	});

	it("does not match across the label and the value", () => {
		expect(propertyFilter("ty1")?.("Opacity", "1")).toBe(false);
	});
});

describe("a value that is another object", () => {
	it("opens a plain object or a list that has something in it", () => {
		expect(isExpandable({ hp: 3 })).toBe(true);
		expect(isExpandable([1, 2])).toBe(true);
		expect(isExpandable(Object.assign(Object.create(null), { a: 1 }))).toBe(
			true,
		);
		expect(isExpandable({})).toBe(false);
		expect(isExpandable([])).toBe(false);
		expect(isExpandable(null)).toBe(false);
		expect(isExpandable("text")).toBe(false);
		// an instance of a class is named, not opened
		expect(isExpandable(new Renderable(0, 0, 1, 1))).toBe(false);
		expect(isExpandable(new Map([["a", 1]]))).toBe(false);
		// what a row writes out whole needs no opening
		expect(isExpandable({ x: 1, y: 2 })).toBe(false);
		expect(isExpandable(new Vector2d(1, 2))).toBe(false);
		expect(isExpandable({ left: 0, top: 0, width: 4, height: 4 })).toBe(false);
	});

	it("lists a field that leads somewhere, and not an engine's innards", () => {
		expect(isReference(new Renderable(0, 0, 1, 1))).toBe(true);
		expect(isReference({ hp: 3, name: "slime", pos: new Vector2d() })).toBe(
			true,
		);
		expect(isReference(["key", "sword"])).toBe(true);
		expect(isReference({ slot: null })).toBe(true);
		// an object of objects is a graph: not listed
		expect(isReference({ stats: { hp: 3 } })).toBe(false);
		expect(isReference([new Renderable(0, 0, 1, 1)])).toBe(false);
		expect(isReference({})).toBe(false);
		expect(isReference(new Map())).toBe(false);
		expect(isReference(3)).toBe(false);
	});

	it("writes out what is in it, one level down and no further", () => {
		const inside = { deep: { deeper: true } };
		expect(
			innerValues({ hp: 3, name: "slime", at: new Vector2d(1, 2), inside }),
		).toEqual([
			["hp", "3"],
			["name", "slime"],
			["at", "1, 2"],
			["inside", "Object"],
		]);
		expect(innerValues(["key", 2, null])).toEqual([
			["0", "key"],
			["1", "2"],
			["2", "none"],
		]);
	});

	it("is not walked round a cycle", () => {
		const a: Record<string, unknown> = { name: "a" };
		a.self = a;
		expect(innerValues(a)).toEqual([
			["name", "a"],
			["self", "Object"],
		]);
		expect(isReference(a)).toBe(false);
	});

	it("cuts a long list and a large object, and says so", () => {
		const list = Array.from({ length: 5000 }, (_, index) => index);
		const rows = innerValues(list);
		expect(rows).toHaveLength(MOST_ENTRIES + 1);
		expect(rows.at(-1)).toEqual([
			"…",
			`and ${String(5000 - MOST_ENTRIES)} more`,
		]);
		const large = Object.fromEntries(list.map((index) => [`k${index}`, index]));
		const some = innerValues(large);
		expect(some).toHaveLength(MOST_ENTRIES + 1);
		expect(some.at(-1)).toEqual(["…", "and more"]);
		// exactly as many as are shown: nothing is said to be left
		expect(innerValues(list.slice(0, MOST_ENTRIES))).toHaveLength(MOST_ENTRIES);
	});

	it("reads a value whose getter throws as unknown, and carries on", () => {
		const trap = {
			toHex8: () => {
				throw new Error("no");
			},
			toHex: () => "",
		};
		expect(innerValues({ trap, after: 1 })).toEqual([
			["trap", "?"],
			["after", "1"],
		]);
	});
});

describe("the way to a node", () => {
	it("reads as a line wherever a value is only written", () => {
		const nodes = [0, 1, 2].map(() => new Renderable(0, 0, 1, 1));
		const path = new NodePath(nodes, ["world", "HUD", "score / lives"]);
		expect(path.text).toBe("world / HUD / score / lives");
		expect(formatValue(path)).toBe("world / HUD / score / lives");
		expect(path.nodes).toHaveLength(3);
		expect(path.labels[2]).toBe("score / lives");
	});
});
