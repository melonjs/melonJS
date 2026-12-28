import { describe, expect, it } from "vitest";
import { parseMTL } from "../src/loader/parsers/mtl.js";
import { parseOBJ } from "../src/loader/parsers/obj.js";

/**
 * The name after `newmtl` is the key that `usemtl` looks up. A name with a
 * space was cut at its first word on the MTL side only, so the two no longer
 * met and that part of the model was drawn without its material.
 */
describe("MTL material names", () => {
	it("keeps the spaces of a name", () => {
		const materials = parseMTL("newmtl Dark Wood\nKd 1 0 0\n", "");
		expect(Object.keys(materials)).toEqual(["Dark Wood"]);
		expect(materials["Dark Wood"].name).toBe("Dark Wood");
		expect(materials["Dark Wood"].Kd).toEqual([1, 0, 0]);
	});

	it("keeps two materials apart that start with the same word", () => {
		const materials = parseMTL(
			"newmtl Wood Dark\nKd 0.2 0.1 0\nnewmtl Wood Light\nKd 0.8 0.6 0.4\n",
			"",
		);
		expect(materials["Wood Dark"].Kd).toEqual([0.2, 0.1, 0]);
		expect(materials["Wood Light"].Kd).toEqual([0.8, 0.6, 0.4]);
	});

	it("gives the name that `usemtl` asks for", () => {
		// tabs and repeated spaces are read the same way in both files
		const materials = parseMTL("newmtl  Dark \t Wood\r\nKd 1 0 0\r\n", "");
		const { groups } = parseOBJ(
			"v 0 0 0\nv 1 0 0\nv 1 1 0\nusemtl Dark Wood\nf 1 2 3\n",
		);
		expect(materials[groups[0].materialName].Kd).toEqual([1, 0, 0]);
	});
});
