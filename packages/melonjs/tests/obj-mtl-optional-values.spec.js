import { describe, expect, it, vi } from "vitest";
import { loader } from "../src/index.js";
import { parseMTL } from "../src/loader/parsers/mtl.js";
import { parseOBJ } from "../src/loader/parsers/obj.js";

describe("optional values of OBJ and MTL", () => {
	const parse = (line) => {
		return parseMTL("newmtl m\n" + line, "tex/").m;
	};

	it.each(["map_Kd", "map_d", "map_bump"])(
		"`%s` with `-cc`, the color correction, still finds its file",
		(keyword) => {
			expect(parse(keyword + " -cc on my wood.png")[keyword]).toBe(
				"tex/my wood.png",
			);
			expect(parse(keyword + " -clamp on -cc off -s 1 1 a.png")[keyword]).toBe(
				"tex/a.png",
			);
		},
	);

	it.each(["map_Kd", "map_d", "map_bump"])(
		"`%s` without a file has no texture",
		(keyword) => {
			expect(parse(keyword)[keyword]).toBe(null);
			expect(parse(keyword + " -clamp on")[keyword]).toBe(null);
		},
	);

	it("`d -halo` gives its opacity", () => {
		expect(parse("d -halo 0.5").d).toBe(0.5);
		expect(parse("d 0.25").d).toBe(0.25);
	});

	it("the loader fetches the texture, and nothing for a line without a file", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await loader.load({
			name: "texture-options",
			type: "mtl",
			src: "/data/models/texture-options.mtl",
		});
		const { corrected, faded } = loader.getMTL("texture-options");
		expect(corrected.map_Kd).toBe("/data/models/multitex-a.png");
		expect(loader.getImage(corrected.map_Kd)).not.toBe(null);
		expect([faded.map_Kd, faded.d]).toEqual([null, 0.5]);
		// a texture that could not be loaded is a warning
		expect(warn).not.toHaveBeenCalled();
		warn.mockRestore();
	});

	it("a texture coordinate with one number has 0 for the other", () => {
		const face = "v 0 0 0\nv 1 0 0\nv 1 1 0\nf 1/1 2/2 3/2\n";
		const one = parseOBJ("vt 0\nvt 0.5\n" + face);
		const two = parseOBJ("vt 0 0\nvt 0.5 0\n" + face);
		expect(Array.from(one.uvs)).toEqual(Array.from(two.uvs));
		expect(Array.from(one.uvs)).toEqual([0, 1, 0.5, 1, 0.5, 1]);
	});
});
