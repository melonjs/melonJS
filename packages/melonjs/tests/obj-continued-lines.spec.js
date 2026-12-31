import { describe, expect, it } from "vitest";
import { parseOBJ } from "../src/loader/parsers/obj.js";

/**
 * A backslash at the end of a line joins the next line to it. It was read as
 * a corner of the face, which made a vertex of NaN, and the corners on the
 * next line were lost.
 */
describe("OBJ lines continued with a backslash", () => {
	const VERTICES = "v 0 0 0\nv 2 0 0\nv 3 1 0\nv 2 2 0\nv 0 2 0\n";
	const whole = parseOBJ(VERTICES + "f 1 2 3 4 5\n");

	it.each([
		["LF", "f 1 2 3 \\\n4 5\n"],
		["CRLF", "f 1 2 3 \\\r\n4 5\r\n"],
		["several times, indented", "f 1 2 \\\n  3 \\\n  4 5\n"],
		["right after a corner", "f 1 2 3\\\n 4 5\n"],
		["with nothing left on the next line", "f 1 2 3 4 5 \\\n\n"],
		["at the end of the file", "f 1 2 3 4 5 \\"],
		["with a comment after it", "f 1 2 3 4 5 # five corners\n"],
	])("a face, %s", (_name, face) => {
		const data = parseOBJ(VERTICES + face);
		expect(Array.from(data.vertices)).toEqual(Array.from(whole.vertices));
		expect(Array.from(data.indices)).toEqual(Array.from(whole.indices));
	});

	it("a comment is not continued", () => {
		// it may end with a folder of Windows
		const data = parseOBJ("# from C:\\models\\\n" + VERTICES + "f 1 2 3 4 5\n");
		expect(Array.from(data.vertices)).toEqual(Array.from(whole.vertices));
	});

	it.each(["o", "g", "usemtl", "mtllib"])(
		"a name is not continued: `%s` with a folder of Windows",
		(keyword) => {
			const data = parseOBJ(
				VERTICES + keyword + " C:\\models\\\nf 1 2 3 4 5\n",
			);
			expect(Array.from(data.vertices)).toEqual(Array.from(whole.vertices));
			expect(Array.from(data.indices)).toEqual(Array.from(whole.indices));
		},
	);

	it("a vertex", () => {
		const data = parseOBJ("v 0 0 0\nv 1 \\\n0 0\nv 1 1 0\nf 1 2 3\n");
		expect(Array.from(data.vertices)).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0]);
	});
});
