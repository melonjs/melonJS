import { describe, expect, it, vi } from "vitest";
import { parseMTL } from "../src/loader/parsers/mtl.js";

describe("MTL missing and invalid values", () => {
	it("does not overwrite the previous material after a nameless newmtl", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const materials = parseMTL(
				"newmtl first\nKd 1 0 0\nnewmtl\nKd 0 1 0\nnewmtl second\nKd 0 0 1\n",
				"",
			);
			expect(Object.keys(materials)).toEqual(["first", "second"]);
			expect(materials.first.Kd).toEqual([1, 0, 0]);
			expect(materials.second.Kd).toEqual([0, 0, 1]);
		} finally {
			warn.mockRestore();
		}
	});

	it.each([
		["illum", "illum", null],
		["illum abc", "illum", null],
		["Ns", "Ns", 0],
		["Ns abc", "Ns", 0],
		["Pr", "Pr", null],
		["Pr abc", "Pr", null],
		["Pm", "Pm", null],
		["Pm abc", "Pm", null],
		["d", "d", 1.0],
		["d -halo", "d", 1.0],
		["d abc", "d", 1.0],
		["Tr", "d", 1.0],
		["Tr abc", "d", 1.0],
	])(
		"keeps the default value when `%s` has no valid number",
		(line, field, expected) => {
			const materials = parseMTL(`newmtl probe\n${line}\n`, "");
			expect(materials.probe[field]).toBe(expected);
		},
	);

	it("keeps earlier valid values when a later numeric line is invalid", () => {
		const materials = parseMTL(
			"newmtl probe\nillum 2\nillum bad\nNs 50\nNs bad\nPr 0.4\nPr\nPm 0.7\nPm\nd 0.6\nd -halo\nTr\n",
			"",
		);
		expect(materials.probe.illum).toBe(2);
		expect(materials.probe.Ns).toBe(50);
		expect(materials.probe.Pr).toBe(0.4);
		expect(materials.probe.Pm).toBe(0.7);
		expect(materials.probe.d).toBe(0.6);
	});
});
