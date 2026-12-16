import { Renderable } from "melonjs";
import { describe, expect, it } from "vitest";
import {
	authored,
	customRows,
	FAILED,
	field,
	fixed,
	readValue,
} from "../../src/properties/rows.ts";
import {
	asNumber,
	asObject,
	asText,
	call,
	namesOf,
	read,
} from "../../src/util/read.ts";

describe("reading what may not be there", () => {
	it("reads a field by name, of anything", () => {
		expect(read({ a: 1 }, "a")).toBe(1);
		expect(read({ a: 1 }, "b")).toBeUndefined();
		expect(read(null, "a")).toBeUndefined();
		expect(read(undefined, "a")).toBeUndefined();
	});

	it("keeps a value only when it is of the kind asked for", () => {
		const object = {};
		expect(asObject(object)).toBe(object);
		expect(asObject(null)).toBeUndefined();
		expect(asObject("text")).toBeUndefined();
		expect(asNumber(0)).toBe(0);
		expect(asNumber(Number.NaN)).toBeUndefined();
		expect(asNumber(Number.POSITIVE_INFINITY)).toBeUndefined();
		expect(asNumber("3")).toBeUndefined();
		expect(asText("name")).toBe("name");
		expect(asText("")).toBeUndefined();
		expect(asText(3)).toBeUndefined();
	});

	it("calls a method that may not be there, as the object's own", () => {
		const target = {
			base: 10,
			add(this: { base: number }, more: number) {
				return this.base + more;
			},
			fail() {
				throw new Error("no");
			},
			notOne: 3,
		};
		expect(call(target, "add", 5)).toBe(15);
		expect(call(target, "missing")).toBeUndefined();
		expect(call(target, "notOne")).toBeUndefined();
		expect(call(undefined, "add", 1)).toBeUndefined();
		// one that throws says nothing
		expect(call(target, "fail")).toBeUndefined();
	});

	it("joins the names of the things in a list", () => {
		expect(namesOf([{ name: "tiles" }, { name: "props" }])).toBe(
			"tiles, props",
		);
		// what has no name is left out
		expect(namesOf([{ name: "tiles" }, {}, null, { name: "" }])).toBe("tiles");
		expect(namesOf([{ id: "a" }], "id")).toBe("a");
		expect(namesOf([])).toBeUndefined();
		expect(namesOf([{}])).toBeUndefined();
		expect(namesOf("tiles")).toBeUndefined();
	});
});

describe("the rows of a section", () => {
	const target = new Renderable(0, 0, 4, 4);

	it("reads a field of the renderable, or shows a value worked out before", () => {
		target.name = "box";
		expect(field("Name", "name").get(target)).toBe("box");
		expect(field("Name", "name").label).toBe("Name");
		expect(field("None", "nothing").get(target)).toBeUndefined();
		expect(fixed("Layer", "things").get(target)).toBe("things");
	});

	it("says so when a value could not be read", () => {
		expect(readValue({ label: "ok", get: () => 3 }, target)).toBe(3);
		expect(
			readValue(
				{
					label: "broken",
					get: () => {
						throw new Error("no");
					},
				},
				target,
			),
		).toBe(FAILED);
	});

	it("writes out what an author typed, where a count would say little", () => {
		// what a row shows well is left as it is
		expect(authored(3)).toBe(3);
		expect(authored("cave")).toBe("cave");
		expect(authored(true)).toBe(true);
		expect(authored(undefined)).toBeUndefined();
		expect(authored(null)).toBeNull();
		expect(authored(["Gold", "Potion"])).toBe("Gold, Potion");
		expect(authored([])).toBe("none");
		expect(authored({ x: 1, y: "up" })).toBe("{ x: 1, y: up }");
		expect(authored([{ cx: 1 }, null])).toBe("{ cx: 1 }, none");
	});

	it("cuts a long list, and says how long it is", () => {
		const long = Array.from(
			{ length: 100 },
			(_unused, i) => `item${String(i)}`,
		);
		const text = authored(long) as string;
		expect(text.endsWith("… (100 in all)")).toBe(true);
		expect(text.length).toBeLessThan(150);
	});

	it("lets an editor's own records be named", () => {
		const describe = (value: object): string | undefined =>
			"cx" in value ? "a point" : undefined;
		expect(authored({ cx: 1, cy: 2 }, describe)).toBe("a point");
		expect(authored([{ cx: 1 }, { other: 2 }], describe)).toBe(
			"a point, { other: 2 }",
		);
	});

	it("stops at a record that holds itself", () => {
		const loop: Record<string, unknown> = { name: "loop" };
		loop.self = loop;
		const text = authored(loop) as string;
		expect(text.startsWith("{ name: loop, self: { name: loop")).toBe(true);
		expect(text).toContain("{…}");
	});

	it("makes a row of each value an author gave", () => {
		const rows = customRows({ gold: 250, loots: ["Gold", "Key"] });
		expect(rows.map((row) => [row.label, row.get(target)])).toEqual([
			["gold", 250],
			["loots", "Gold, Key"],
		]);
		expect(customRows(undefined)).toEqual([]);
		expect(customRows("text")).toEqual([]);
	});
});
