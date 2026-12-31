import { describe, expect, it } from "vitest";
import { parseOBJ } from "../src/loader/parsers/obj.js";

describe("OBJ trailing slashes in face indices", () => {
	const header =
		"v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nvn 0 0 1\n";

	it("treats `v/` the same as `v` without duplicating shared vertices", () => {
		const clean = parseOBJ(`${header}f 1 2 3\nf 1 3 4\n`);
		const trailing = parseOBJ(`${header}f 1 2 3\nf 1/ 3/ 4/\n`);
		expect(trailing.vertexCount).toBe(clean.vertexCount);
		expect(Array.from(trailing.uvs)).toEqual(Array.from(clean.uvs));
		expect(Array.from(trailing.indices)).toEqual(Array.from(clean.indices));
		expect(Array.from(trailing.normals)).toEqual(Array.from(clean.normals));
	});

	it("treats `v/vt/` the same as `v/vt` without duplicating shared vertices", () => {
		const clean = parseOBJ(`${header}f 1/1 2/2 3/3\nf 1/1 3/3 4/4\n`);
		const trailing = parseOBJ(`${header}f 1/1 2/2 3/3\nf 1/1/ 3/3/ 4/4/\n`);
		expect(trailing.vertexCount).toBe(clean.vertexCount);
		expect(Array.from(trailing.uvs)).toEqual(Array.from(clean.uvs));
		expect(Array.from(trailing.indices)).toEqual(Array.from(clean.indices));
		expect(Array.from(trailing.normals)).toEqual(Array.from(clean.normals));
	});

	it("treats `v//` the same as `v` without duplicating shared vertices", () => {
		const clean = parseOBJ(`${header}f 1 2 3\nf 1 3 4\n`);
		const trailing = parseOBJ(`${header}f 1 2 3\nf 1// 3// 4//\n`);
		expect(trailing.vertexCount).toBe(clean.vertexCount);
		expect(Array.from(trailing.uvs)).toEqual(Array.from(clean.uvs));
		expect(Array.from(trailing.indices)).toEqual(Array.from(clean.indices));
		expect(Array.from(trailing.normals)).toEqual(Array.from(clean.normals));
	});
});
