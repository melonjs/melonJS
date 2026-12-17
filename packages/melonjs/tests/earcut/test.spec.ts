import { expect, test } from "vitest";
import { earcut } from "../../src/geometries/earcut";
import expected from "./expected.json";
import { deviation, flatten } from "./utils";

test("indices-2d", () => {
	const indices = earcut([10, 0, 0, 50, 60, 60, 70, 10]);
	expect(indices).toStrictEqual([1, 0, 3, 3, 2, 1]);
});

test("indices-3d", () => {
	const indices = earcut([10, 0, 0, 0, 50, 0, 60, 60, 0, 70, 10, 0], null, 3);
	expect(indices).toStrictEqual([1, 0, 3, 3, 2, 1]);
});

test("empty", () => {
	expect(earcut([])).toStrictEqual([]);
});

const keys = Object.keys(
	expected.triangles,
) as (keyof typeof expected.triangles)[];

const isExpectedError = (
	prop: string,
): prop is keyof typeof expected.errors => {
	return prop in expected.errors;
};

const isExpectedRotationError = (
	prop: string,
): prop is keyof (typeof expected)["errors-with-rotation"] => {
	return prop in expected["errors-with-rotation"];
};

// as earcut's own suite: every fixture, turned by a quarter turn at a time,
// with the triangle count checked unturned and the area error at each turn
for (const id of keys) {
	for (const rotation of [0, 90, 180, 270]) {
		test(`${id} rotation ${rotation}`, async () => {
			const fixture = await import(`./fixtures/${id}.json`);
			const theta = (rotation * Math.PI) / 180;
			const xx = Math.round(Math.cos(theta));
			const xy = Math.round(-Math.sin(theta));
			const yx = Math.round(Math.sin(theta));
			const yy = Math.round(Math.cos(theta));
			const coords = (fixture.default as number[][][]).map((ring) => {
				return ring.map(([x, y]) => {
					return [xx * x + xy * y, yx * x + yy * y];
				});
			});
			const data = flatten(coords),
				indices = earcut(data.vertices, data.holes, data.dimensions),
				err = deviation(data.vertices, data.holes, data.dimensions, indices),
				expectedTriangles = expected.triangles[id],
				expectedDeviation =
					(rotation !== 0 && isExpectedRotationError(id)
						? expected["errors-with-rotation"][id]
						: 0) || (isExpectedError(id) ? expected.errors[id] : 0);

			const numTriangles = indices.length / 3;
			if (rotation === 0) {
				expect(
					numTriangles,
					`${numTriangles} triangles when expected ${expectedTriangles}`,
				).toBe(expectedTriangles);
			}

			if (expectedTriangles > 0) {
				expect(
					err,
					`deviation ${err} <= ${expectedDeviation}`,
				).toBeLessThanOrEqual(expectedDeviation);
			}
		});
	}
}

test("infinite-loop", () => {
	earcut([1, 2, 2, 2, 1, 2, 1, 1, 1, 2, 4, 1, 5, 1, 3, 2, 4, 2, 4, 1], [5], 2);
});
