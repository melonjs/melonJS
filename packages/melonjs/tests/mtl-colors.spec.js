import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMTL } from "../src/loader/parsers/mtl.js";

/**
 * "The g and b arguments are optional. If only r is specified, then g, and b
 * are assumed to be equal to r." A color given that way had NaN for them.
 */
describe("MTL colors", () => {
	const parse = (...lines) => {
		return parseMTL(["newmtl m", ...lines].join("\n"), "").m;
	};

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each(["Kd", "Ke", "Ka", "Ks"])(
		"`%s` with one number gives it to the three channels",
		(keyword) => {
			expect(parse(keyword + " 0.8")[keyword]).toEqual([0.8, 0.8, 0.8]);
			expect(parse(keyword + " 0")[keyword]).toEqual([0, 0, 0]);
			expect(parse(keyword + " 0.1 0.2 0.3")[keyword]).toEqual([0.1, 0.2, 0.3]);
		},
	);

	it("a comment after a color is not read as one of its numbers", () => {
		expect(parse("Kd 0.8 # gray").Kd).toEqual([0.8, 0.8, 0.8]);
		expect(parse("Kd 0.1 0.2 0.3 # blue").Kd).toEqual([0.1, 0.2, 0.3]);
	});

	it("a color that is not RGB is reported, and leaves the default", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const material = parse("Kd spectral red.rfl 1", "Ks xyz 0.4 0.2 0.1");
		expect(material.Kd).toEqual([1, 1, 1]);
		expect(material.Ks).toEqual([0, 0, 0]);
		expect(warn.mock.calls).toEqual([
			["MTL: 'Kd spectral' is not supported and will be ignored"],
			["MTL: 'Ks xyz' is not supported and will be ignored"],
		]);
	});
});
