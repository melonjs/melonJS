import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
	AABB3d,
	Application,
	boot,
	Camera3d,
	Color,
	Matrix2d,
	Matrix3d,
	Mesh,
	Renderable,
	Sphere,
	Sprite3d,
	Stage,
	state,
	TextureAtlas,
	TriangleMesh3d,
	Vector2d,
	Vector3d,
	video,
} from "../src/index.js";
import {
	boundingRadius,
	normalizeVertices,
	projectVertices,
	transformedBounds,
} from "../src/math/vertex.ts";
import Renderer from "../src/video/renderer.js";

// ── Vertex Utilities ────────────────────────────────────────────────────────

describe("transformedBounds()", () => {
	const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

	it("extends an AABB by identity-transformed vertices", () => {
		const v = new Float32Array([-1, 2, 0, 3, -4, 5]);
		const min = [Infinity, Infinity, Infinity];
		const max = [-Infinity, -Infinity, -Infinity];
		transformedBounds(v, 2, IDENTITY, min, max);
		expect(min).toEqual([-1, -4, 0]);
		expect(max).toEqual([3, 2, 5]);
	});

	it("applies the matrix translation + scale", () => {
		// scale 2, translate (10, 20, 30) — column-major
		const m = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 10, 20, 30, 1];
		const v = new Float32Array([1, 1, 1]);
		const min = [Infinity, Infinity, Infinity];
		const max = [-Infinity, -Infinity, -Infinity];
		transformedBounds(v, 1, m, min, max);
		expect(min).toEqual([12, 22, 32]);
		expect(max).toEqual([12, 22, 32]);
	});

	it("accumulates across multiple calls (multi-node scene)", () => {
		const min = [Infinity, Infinity, Infinity];
		const max = [-Infinity, -Infinity, -Infinity];
		transformedBounds(new Float32Array([0, 0, 0]), 1, IDENTITY, min, max);
		transformedBounds(new Float32Array([5, -3, 7]), 1, IDENTITY, min, max);
		expect(min).toEqual([0, -3, 0]);
		expect(max).toEqual([5, 0, 7]);
	});

	// ── adversarial ──────────────────────────────────────────────────────

	it("ADVERSARIAL: captures ROTATED extents (catches row/col-major transposition)", () => {
		// +90° about Z (column-major): (x,y,z) → (-y, x, z).
		// A transposed implementation (reading rows, not columns) would give a
		// different result — the prior tests, being diagonal-only, can't see it.
		const m = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
		const v = new Float32Array([2, 0, 0, 0, 3, 0]); // → (0,2,0) and (-3,0,0)
		const min = [Infinity, Infinity, Infinity];
		const max = [-Infinity, -Infinity, -Infinity];
		transformedBounds(v, 2, m, min, max);
		expect(min[0]).toBeCloseTo(-3, 5);
		expect(min[1]).toBeCloseTo(0, 5);
		expect(max[0]).toBeCloseTo(0, 5);
		expect(max[1]).toBeCloseTo(2, 5);
	});

	it("ADVERSARIAL: applies off-diagonal (shear) columns, not just the diagonal", () => {
		// shear X by 0.5·Y (m4 set). A diagonal-only impl would drop the term
		// and place the vertex at x=0 instead of x=1.
		const m = [1, 0, 0, 0, 0.5, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
		const v = new Float32Array([0, 2, 0]); // x' = 0 + 0.5·2 = 1 → (1, 2, 0)
		const min = [Infinity, Infinity, Infinity];
		const max = [-Infinity, -Infinity, -Infinity];
		transformedBounds(v, 1, m, min, max);
		expect(min).toEqual([1, 2, 0]);
		expect(max).toEqual([1, 2, 0]);
	});

	it("ADVERSARIAL: reads only the first `count` vertices, ignoring trailing data", () => {
		const v = new Float32Array([1, 1, 1, 99, 99, 99]); // 2nd vert must be ignored
		const min = [Infinity, Infinity, Infinity];
		const max = [-Infinity, -Infinity, -Infinity];
		transformedBounds(v, 1, IDENTITY, min, max);
		expect(min).toEqual([1, 1, 1]);
		expect(max).toEqual([1, 1, 1]);
	});

	it("ADVERSARIAL: negative (mirroring) scale keeps min ≤ max ordering", () => {
		const m = [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];
		const v = new Float32Array([2, 3, 4, -2, -3, -4]); // → (-2,-3,-4),(2,3,4)
		const min = [Infinity, Infinity, Infinity];
		const max = [-Infinity, -Infinity, -Infinity];
		transformedBounds(v, 2, m, min, max);
		expect(min).toEqual([-2, -3, -4]);
		expect(max).toEqual([2, 3, 4]);
	});

	it("ADVERSARIAL: count = 0 leaves the seeded AABB untouched", () => {
		const min = [Infinity, Infinity, Infinity];
		const max = [-Infinity, -Infinity, -Infinity];
		transformedBounds(new Float32Array([5, 5, 5]), 0, IDENTITY, min, max);
		expect(min).toEqual([Infinity, Infinity, Infinity]);
		expect(max).toEqual([-Infinity, -Infinity, -Infinity]);
	});

	it("ADVERSARIAL: accumulates across nodes with DIFFERENT transforms", () => {
		const min = [Infinity, Infinity, Infinity];
		const max = [-Infinity, -Infinity, -Infinity];
		// node A: translated +X; node B: translated -Y — union must span both
		transformedBounds(
			new Float32Array([0, 0, 0]),
			1,
			[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1],
			min,
			max,
		);
		transformedBounds(
			new Float32Array([0, 0, 0]),
			1,
			[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -7, 0, 1],
			min,
			max,
		);
		expect(min).toEqual([0, -7, 0]);
		expect(max).toEqual([10, 0, 0]);
	});
});

describe("boundingRadius()", () => {
	it("returns the distance to the farthest vertex (no matrix)", () => {
		const v = new Float32Array([1, 0, 0, 0, 3, 0, 0, 0, 0]);
		expect(boundingRadius(v, 3)).toBeCloseTo(3, 5);
	});

	it("applies the matrix rotation/scale but ignores translation", () => {
		// scale 2 + translate (100,100,100): radius must reflect scale (2)
		// not the translation, since it is measured around the node origin
		const m = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 100, 100, 100, 1];
		const v = new Float32Array([1, 0, 0]);
		expect(boundingRadius(v, 1, m)).toBeCloseTo(2, 5);
	});

	it("is zero for a single vertex at the origin", () => {
		expect(boundingRadius(new Float32Array([0, 0, 0]), 1)).toBe(0);
	});

	// ── adversarial ──────────────────────────────────────────────────────

	it("ADVERSARIAL: is INVARIANT under pure rotation (length is preserved)", () => {
		// +90° about Z: a rotation must not change the radius at all.
		const m = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
		const v = new Float32Array([2, 0, 0]);
		expect(boundingRadius(v, 1, m)).toBeCloseTo(2, 5);
		// same value as the un-transformed radius
		expect(boundingRadius(v, 1)).toBeCloseTo(2, 5);
	});

	it("ADVERSARIAL: picks the farthest vertex AFTER non-uniform scale, not before", () => {
		// pre-scale both vertices are length 1 (a tie). Scaling Y by 10 makes
		// the y-axis vertex the farthest — the radius must reflect the
		// post-transform distance, not the pre-transform one.
		const m = [1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
		const v = new Float32Array([1, 0, 0, 0, 1, 0]);
		expect(boundingRadius(v, 2, m)).toBeCloseTo(10, 5);
	});

	it("ADVERSARIAL: reads only the first `count` vertices", () => {
		// the far (100,0,0) vertex must be ignored at count = 1
		const v = new Float32Array([1, 0, 0, 100, 0, 0]);
		expect(boundingRadius(v, 1)).toBeCloseTo(1, 5);
	});

	it("ADVERSARIAL: returns 0 for count = 0", () => {
		expect(boundingRadius(new Float32Array([9, 9, 9]), 0)).toBe(0);
	});

	it("ADVERSARIAL: ignores even a huge translation (radius is origin-centered)", () => {
		// translation in the millions must not inflate the radius — it is
		// measured around the transform's own origin (for the cull sphere).
		const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1e6, -1e6, 1e6, 1];
		const v = new Float32Array([3, 0, 0]);
		expect(boundingRadius(v, 1, m)).toBeCloseTo(3, 5);
	});
});

describe("normalizeVertices()", () => {
	it("centers vertices at the origin", () => {
		const v = new Float32Array([1, 2, 3, 5, 6, 7]);
		normalizeVertices(v);
		// center should be at 0
		const cx = (v[0] + v[3]) / 2;
		const cy = (v[1] + v[4]) / 2;
		const cz = (v[2] + v[5]) / 2;
		expect(cx).toBeCloseTo(0, 5);
		expect(cy).toBeCloseTo(0, 5);
		expect(cz).toBeCloseTo(0, 5);
	});

	it("scales to fit within [-0.5, 0.5]", () => {
		const v = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]);
		normalizeVertices(v);
		for (let i = 0; i < v.length; i++) {
			expect(v[i]).toBeGreaterThanOrEqual(-0.5);
			expect(v[i]).toBeLessThanOrEqual(0.5);
		}
	});

	it("preserves aspect ratio (uniform scale)", () => {
		const v = new Float32Array([0, 0, 0, 10, 2, 4]);
		normalizeVertices(v);
		// largest axis was 10, so x range should be 10/10=1, y range should be 2/10=0.2
		const rangeX = v[3] - v[0];
		const rangeY = v[4] - v[1];
		expect(rangeX).toBeCloseTo(1.0, 5);
		expect(rangeY).toBeCloseTo(0.2, 5);
	});

	it("handles single vertex (no crash)", () => {
		const v = new Float32Array([5, 10, 15]);
		normalizeVertices(v);
		expect(v[0]).toBeCloseTo(0, 5);
		expect(v[1]).toBeCloseTo(0, 5);
		expect(v[2]).toBeCloseTo(0, 5);
	});

	it("handles already-normalized vertices", () => {
		const v = new Float32Array([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
		normalizeVertices(v);
		expect(v[0]).toBeCloseTo(-0.5, 5);
		expect(v[3]).toBeCloseTo(0.5, 5);
	});
});

describe("projectVertices()", () => {
	it("identity matrix maps to center of display area", () => {
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		const identity = new Matrix3d().val;
		projectVertices(src, dst, 1, identity, 200, 100);
		expect(dst[0]).toBeCloseTo(100, 5); // halfW
		expect(dst[1]).toBeCloseTo(50, 5); // halfH
	});

	it("applies offset", () => {
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		const identity = new Matrix3d().val;
		projectVertices(src, dst, 1, identity, 200, 100, 10, 20);
		expect(dst[0]).toBeCloseTo(110, 5); // halfW + offsetX
		expect(dst[1]).toBeCloseTo(70, 5); // halfH + offsetY
	});

	it("computes Z when zScale is non-zero", () => {
		const src = new Float32Array([0, 0, 0.5]);
		const dst = new Float32Array(3);
		const identity = new Matrix3d().val;
		projectVertices(src, dst, 1, identity, 200, 100, 0, 0, 1000);
		expect(dst[2]).toBeCloseTo(-500, 1); // -0.5 * 1000
	});

	it("Z is 0 when zScale is 0", () => {
		const src = new Float32Array([0, 0, 0.5]);
		const dst = new Float32Array(3);
		const identity = new Matrix3d().val;
		projectVertices(src, dst, 1, identity, 200, 100);
		expect(dst[2]).toEqual(0);
	});

	it("applies translation from matrix", () => {
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		const m = new Matrix3d();
		m.translate(0.5, 0, 0);
		projectVertices(src, dst, 1, m.val, 200, 100);
		expect(dst[0]).toBeCloseTo(200, 5); // halfW + 0.5 * width
	});

	it("handles perspective divide", () => {
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		const m = new Matrix3d();
		m.perspective(Math.PI / 4, 1, 0.1, 10);
		m.translate(0, 0, -2);
		projectVertices(src, dst, 1, m.val, 400, 400);
		// should be centered
		expect(dst[0]).toBeCloseTo(200, 0);
		expect(dst[1]).toBeCloseTo(200, 0);
	});
});

// ── OBJ Parser ──────────────────────────────────────────────────────────────

import { objList } from "../src/loader/cache.js";
// import the parser directly (not exported from index)
import { preloadOBJ } from "../src/loader/parsers/obj.js";

/**
 * Helper: parse an OBJ string synchronously by feeding it to the parser internals.
 * We bypass the fetch/preload and call parseOBJ directly via a dynamic import.
 */
async function parseOBJString(text) {
	// The parseOBJ function is not exported, so we test via preloadOBJ indirectly
	// or we can import the module and access it. For now, test via the cache.
	// We'll use a data URL approach with the preload function.
	const name = "test_" + Math.random();
	const blob = new Blob([text], { type: "text/plain" });
	const url = URL.createObjectURL(blob);

	return new Promise((resolve, reject) => {
		preloadOBJ(
			{ name, src: url },
			() => {
				URL.revokeObjectURL(url);
				resolve(objList[name]);
			},
			(err) => {
				URL.revokeObjectURL(url);
				reject(err);
			},
			{},
		);
	});
}

describe("OBJ Parser", () => {
	it("parses vertices and faces", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			f 1 2 3
		`);
		expect(obj.vertexCount).toEqual(3);
		expect(obj.indices.length).toEqual(3);
		expect(obj.vertices[0]).toEqual(0);
		expect(obj.vertices[3]).toEqual(1);
		expect(obj.vertices[6]).toEqual(1);
		expect(obj.vertices[7]).toEqual(1);
	});

	it("parses UV coordinates", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			vt 0 0
			vt 1 0
			vt 1 1
			f 1/1 2/2 3/3
		`);
		expect(obj.uvs[0]).toEqual(0);
		expect(obj.uvs[1]).toEqual(1); // V is flipped (1 - 0 = 1)
		expect(obj.uvs[2]).toEqual(1);
		expect(obj.uvs[3]).toEqual(1); // V is flipped (1 - 0 = 1)
		expect(obj.uvs[4]).toEqual(1);
		expect(obj.uvs[5]).toEqual(0); // V is flipped (1 - 1 = 0)
	});

	it("triangulates quads", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			v 0 1 0
			f 1 2 3 4
		`);
		// quad → 2 triangles → 6 indices
		expect(obj.indices.length).toEqual(6);
		expect(obj.vertexCount).toEqual(4);
	});

	it("handles v/vt/vn format (ignores normals)", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			vt 0 0
			vt 1 0
			vt 1 1
			vn 0 0 1
			vn 0 0 1
			vn 0 0 1
			f 1/1/1 2/2/2 3/3/3
		`);
		expect(obj.vertexCount).toEqual(3);
		expect(obj.indices.length).toEqual(3);
	});

	it("handles missing UVs with default (0,0)", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			f 1 2 3
		`);
		expect(obj.uvs[0]).toEqual(0);
		expect(obj.uvs[1]).toEqual(0);
	});

	it("skips comments and empty lines", async () => {
		const obj = await parseOBJString(`
			# this is a comment

			v 0 0 0
			# another comment
			v 1 0 0
			v 0 1 0
			f 1 2 3
		`);
		expect(obj.vertexCount).toEqual(3);
	});

	it("auto-corrects CW winding to CCW", async () => {
		// CW triangle (negative signed volume)
		const obj = await parseOBJString(`
			v -1 -1 -1
			v -1  1 -1
			v  1 -1 -1
			v  1  1 -1
			v -1 -1  1
			v -1  1  1
			v  1 -1  1
			v  1  1  1
			f 1 3 4 2
			f 5 6 8 7
			f 1 2 6 5
			f 3 7 8 4
			f 1 5 7 3
			f 2 4 8 6
		`);
		// Should still produce valid geometry (winding may be flipped)
		expect(obj.vertexCount).toBeGreaterThan(0);
		expect(obj.indices.length).toBeGreaterThan(0);
	});

	// ── multi-material groups (glTF "groups" convention) ─────────────────

	it("emits a single material-less group for OBJs with no usemtl", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			f 1 2 3
		`);
		expect(Array.isArray(obj.groups)).toBe(true);
		expect(obj.groups.length).toBe(1);
		expect(obj.groups[0].materialName).toBe(null);
		expect(obj.groups[0].start).toBe(0);
		expect(obj.groups[0].count).toBe(obj.indices.length);
	});

	it("emits one group per usemtl directive, slicing the index buffer", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			v 0 1 0
			v 2 0 0
			v 2 1 0
			usemtl red
			f 1 2 3
			usemtl blue
			f 1 3 4
			usemtl green
			f 2 5 6
		`);
		expect(obj.groups.length).toBe(3);
		expect(obj.groups[0].materialName).toBe("red");
		expect(obj.groups[0].start).toBe(0);
		expect(obj.groups[0].count).toBe(3);
		expect(obj.groups[1].materialName).toBe("blue");
		expect(obj.groups[1].start).toBe(3);
		expect(obj.groups[1].count).toBe(3);
		expect(obj.groups[2].materialName).toBe("green");
		expect(obj.groups[2].start).toBe(6);
		expect(obj.groups[2].count).toBe(3);
		// every index is covered by exactly one group
		const total = obj.groups.reduce((s, g) => {
			return s + g.count;
		}, 0);
		expect(total).toBe(obj.indices.length);
	});

	it("emits an anonymous null-material group for faces declared before any usemtl", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			v 0 1 0
			f 1 2 3
			usemtl red
			f 1 3 4
		`);
		// 2 groups: the anonymous pre-usemtl chunk + the explicit "red"
		expect(obj.groups.length).toBe(2);
		expect(obj.groups[0].materialName).toBe(null);
		expect(obj.groups[0].count).toBe(3);
		expect(obj.groups[1].materialName).toBe("red");
		expect(obj.groups[1].count).toBe(3);
	});

	it("handles triangulated quads inside a material group", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			v 0 1 0
			usemtl panels
			f 1 2 3 4
		`);
		// quad → 2 triangles → 6 indices
		expect(obj.groups.length).toBe(1);
		expect(obj.groups[0].materialName).toBe("panels");
		expect(obj.groups[0].count).toBe(6);
		expect(obj.indices.length).toBe(6);
	});

	it("group boundaries survive CW→CCW winding correction", async () => {
		// CW winding (negative volume) gets flipped; the per-triangle
		// index reorder must not move triangles between groups
		const obj = await parseOBJString(`
			v -1 -1 -1
			v -1  1 -1
			v  1 -1 -1
			v  1  1 -1
			usemtl front
			f 1 3 4
			f 1 4 2
		`);
		expect(obj.groups.length).toBe(1);
		expect(obj.groups[0].materialName).toBe("front");
		// count is total indices, regardless of winding flip
		expect(obj.groups[0].count).toBe(obj.indices.length);
	});

	it("empty OBJ produces an empty groups array (not null)", async () => {
		const obj = await parseOBJString(``);
		expect(Array.isArray(obj.groups)).toBe(true);
		expect(obj.groups.length).toBe(0);
	});

	it("usemtl with no following faces leaves a zero-count group", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			usemtl red
			f 1 2 3
			usemtl unused
		`);
		expect(obj.groups.length).toBe(2);
		expect(obj.groups[0].materialName).toBe("red");
		expect(obj.groups[0].count).toBe(3);
		expect(obj.groups[1].materialName).toBe("unused");
		expect(obj.groups[1].count).toBe(0);
	});
});

// ── Matrix3d extensions ─────────────────────────────────────────────────────

describe("Matrix3d", () => {
	describe("perspective()", () => {
		it("produces a valid perspective matrix", () => {
			const m = new Matrix3d();
			m.perspective(Math.PI / 4, 1, 0.1, 100);
			const v = m.val;
			// element [15] should be 0 (perspective projection)
			expect(v[15]).toEqual(0);
			// element [11] should be -1
			expect(v[11]).toEqual(-1);
			// element [0] should equal f/aspect where f = 1/tan(fov/2)
			const f = 1 / Math.tan(Math.PI / 8);
			expect(v[0]).toBeCloseTo(f, 5);
			expect(v[5]).toBeCloseTo(f, 5);
		});

		it("returns reference for chaining", () => {
			const m = new Matrix3d();
			expect(m.perspective(Math.PI / 4, 1, 0.1, 100)).toBe(m);
		});
	});

	describe("toMatrix2d()", () => {
		it("extracts correct 2D affine components", () => {
			const m = new Matrix3d();
			m.identity();
			m.translate(10, 20, 0);
			const m2d = m.toMatrix2d();
			// tx, ty should be preserved
			expect(m2d.tx).toBeCloseTo(10, 5);
			expect(m2d.ty).toBeCloseTo(20, 5);
		});

		it("extracts rotation correctly", () => {
			const m = new Matrix3d();
			const angle = Math.PI / 6;
			m.rotate(angle, new Vector3d(0, 0, 1));
			const m2d = m.toMatrix2d();
			expect(m2d.val[0]).toBeCloseTo(Math.cos(angle), 5);
			expect(m2d.val[1]).toBeCloseTo(Math.sin(angle), 5);
		});

		it("reuses output matrix when provided", () => {
			const m = new Matrix3d();
			m.translate(5, 10, 0);
			const out = new Matrix2d();
			const result = m.toMatrix2d(out);
			expect(result).toBe(out);
			expect(out.tx).toBeCloseTo(5, 5);
		});
	});
});

// ── Renderable with Matrix3d ────────────────────────────────────────────────

describe("Renderable (Matrix3d currentTransform)", () => {
	it("currentTransform is a Matrix3d", () => {
		const r = new Renderable(0, 0, 100, 100);
		expect(r.currentTransform).toBeInstanceOf(Matrix3d);
	});

	it("starts as identity", () => {
		const r = new Renderable(0, 0, 100, 100);
		expect(r.currentTransform.isIdentity()).toBe(true);
	});

	it("rotate() defaults to Z axis", () => {
		const r = new Renderable(0, 0, 100, 100);
		r.rotate(Math.PI / 4);
		const v = r.currentTransform.val;
		// Z-axis rotation: cos in [0],[5] and sin in [1], -sin in [4]
		const cos = Math.cos(Math.PI / 4);
		const sin = Math.sin(Math.PI / 4);
		expect(v[0]).toBeCloseTo(cos, 5);
		expect(v[1]).toBeCloseTo(sin, 5);
		expect(v[4]).toBeCloseTo(-sin, 5);
		expect(v[5]).toBeCloseTo(cos, 5);
	});

	it("rotate() accepts a 3D axis", () => {
		const r = new Renderable(0, 0, 100, 100);
		r.rotate(Math.PI / 2, new Vector3d(0, 1, 0));
		// Y-axis rotation by 90°: [0]=cos≈0, [8]=sin≈1
		expect(r.currentTransform.val[0]).toBeCloseTo(0, 4);
	});

	it("scale() defaults z to 1", () => {
		const r = new Renderable(0, 0, 100, 100);
		r.scale(2, 3);
		const v = r.currentTransform.val;
		expect(v[0]).toEqual(2);
		expect(v[5]).toEqual(3);
		expect(v[10]).toEqual(1); // z preserved
	});

	it("translate() modifies the transform", () => {
		const r = new Renderable(0, 0, 100, 100);
		r.translate(10, 20);
		const v = r.currentTransform.val;
		expect(v[12]).toEqual(10); // tx
		expect(v[13]).toEqual(20); // ty
		expect(v[14]).toEqual(0); // tz default
	});

	it("translate() supports z offset", () => {
		const r = new Renderable(0, 0, 100, 100);
		r.translate(0, 0, 5);
		expect(r.currentTransform.val[14]).toEqual(5);
	});
});

// ── Matrix3d.multiply ────────────────────────────────────────────────────────

describe("Matrix3d.multiply()", () => {
	it("Matrix3d × Matrix3d identity = no change", () => {
		const m = new Matrix3d();
		m.translate(10, 20, 30);
		const before = Float32Array.from(m.val);
		m.multiply(new Matrix3d());
		for (let i = 0; i < 16; i++) {
			expect(m.val[i]).toBeCloseTo(before[i], 5);
		}
	});

	it("Matrix3d × Matrix3d produces correct result", () => {
		const a = new Matrix3d();
		a.translate(5, 0, 0);
		const b = new Matrix3d();
		b.translate(0, 10, 0);
		a.multiply(b);
		expect(a.tx).toBeCloseTo(5, 5);
		expect(a.ty).toBeCloseTo(10, 5);
	});

	it("Matrix3d × Matrix2d produces same result as Matrix2d × Matrix2d", () => {
		// set up identical transforms in both formats
		const m2a = new Matrix2d();
		const m2b = new Matrix2d();
		m2a.translate(10, 20);
		m2a.rotate(Math.PI / 6);
		m2b.scale(2, 3);
		m2b.translate(5, 7);

		const m3a = new Matrix3d();
		m3a.translate(10, 20);
		m3a.rotate(Math.PI / 6, new Vector3d(0, 0, 1));

		// multiply m3a × m2b (Matrix3d × Matrix2d)
		m3a.multiply(m2b);
		// multiply m2a × m2b (Matrix2d × Matrix2d)
		m2a.multiply(m2b);

		// verify the 2D components match
		const r3 = m3a.toMatrix2d();
		expect(r3.val[0]).toBeCloseTo(m2a.val[0], 4);
		expect(r3.val[1]).toBeCloseTo(m2a.val[1], 4);
		expect(r3.val[3]).toBeCloseTo(m2a.val[3], 4);
		expect(r3.val[4]).toBeCloseTo(m2a.val[4], 4);
		expect(r3.tx).toBeCloseTo(m2a.tx, 4);
		expect(r3.ty).toBeCloseTo(m2a.ty, 4);
	});

	it("Matrix3d × Matrix2d identity = no change", () => {
		const m = new Matrix3d();
		m.translate(10, 20, 30);
		m.rotate(0.5, new Vector3d(1, 0, 0));
		const before = Float32Array.from(m.val);
		m.multiply(new Matrix2d());
		for (let i = 0; i < 16; i++) {
			expect(m.val[i]).toBeCloseTo(before[i], 5);
		}
	});

	it("Matrix3d × Matrix2d translation is correct", () => {
		const m3 = new Matrix3d();
		const m2 = new Matrix2d();
		m2.translate(100, 200);
		m3.multiply(m2);
		expect(m3.tx).toBeCloseTo(100, 5);
		expect(m3.ty).toBeCloseTo(200, 5);
	});

	it("Matrix3d × Matrix2d scale is correct", () => {
		const m3 = new Matrix3d();
		const m2 = new Matrix2d();
		m2.scale(3, 5);
		m3.multiply(m2);
		expect(m3.val[0]).toBeCloseTo(3, 5);
		expect(m3.val[5]).toBeCloseTo(5, 5);
		// Z should be unaffected
		expect(m3.val[10]).toBeCloseTo(1, 5);
	});

	it("Matrix3d × Matrix2d rotation is correct", () => {
		const m3 = new Matrix3d();
		const m2 = new Matrix2d();
		m2.rotate(Math.PI / 4);
		m3.multiply(m2);
		const cos = Math.cos(Math.PI / 4);
		const sin = Math.sin(Math.PI / 4);
		expect(m3.val[0]).toBeCloseTo(cos, 5);
		expect(m3.val[1]).toBeCloseTo(sin, 5);
		expect(m3.val[4]).toBeCloseTo(-sin, 5);
		expect(m3.val[5]).toBeCloseTo(cos, 5);
	});

	it("returns reference for chaining", () => {
		const m = new Matrix3d();
		expect(m.multiply(new Matrix3d())).toBe(m);
		expect(m.multiply(new Matrix2d())).toBe(m);
	});
});

// ── Matrix3d.apply parity with Matrix2d ─────────────────────────────────────

describe("Matrix3d.apply(Vector2d)", () => {
	it("matches Matrix2d.apply for translation", () => {
		const m2 = new Matrix2d();
		const m3 = new Matrix3d();
		m2.translate(10, 20);
		m3.translate(10, 20);

		const v2 = new Vector2d(5, 7);
		const v3 = new Vector2d(5, 7);
		m2.apply(v2);
		m3.apply(v3);

		expect(v3.x).toBeCloseTo(v2.x, 5);
		expect(v3.y).toBeCloseTo(v2.y, 5);
	});

	it("matches Matrix2d.apply for rotation", () => {
		const m2 = new Matrix2d();
		const m3 = new Matrix3d();
		m2.rotate(Math.PI / 6);
		m3.rotate(Math.PI / 6, new Vector3d(0, 0, 1));

		const v2 = new Vector2d(10, 0);
		const v3 = new Vector2d(10, 0);
		m2.apply(v2);
		m3.apply(v3);

		expect(v3.x).toBeCloseTo(v2.x, 5);
		expect(v3.y).toBeCloseTo(v2.y, 5);
	});

	it("matches Matrix2d.apply for scale + translate", () => {
		const m2 = new Matrix2d();
		const m3 = new Matrix3d();
		m2.scale(2, 3);
		m2.translate(5, 10);
		m3.scale(2, 3, 1);
		m3.translate(5, 10);

		const v2 = new Vector2d(1, 1);
		const v3 = new Vector2d(1, 1);
		m2.apply(v2);
		m3.apply(v3);

		expect(v3.x).toBeCloseTo(v2.x, 5);
		expect(v3.y).toBeCloseTo(v2.y, 5);
	});
});

// ── Matrix3d.rotate() edge cases ────────────────────────────────────────────

describe("Matrix3d.rotate() edge cases", () => {
	it("defaults to Z axis when no axis provided", () => {
		const m = new Matrix3d();
		m.rotate(Math.PI / 4);
		expect(m.val[0]).toBeCloseTo(Math.cos(Math.PI / 4), 5);
		expect(m.val[1]).toBeCloseTo(Math.sin(Math.PI / 4), 5);
	});

	it("returns this (not null) for zero-length axis", () => {
		const m = new Matrix3d();
		const result = m.rotate(1, new Vector3d(0, 0, 0));
		expect(result).toBe(m);
		// should be unchanged (no-op)
		expect(m.isIdentity()).toBe(true);
	});

	it("angle of 0 is a no-op", () => {
		const m = new Matrix3d();
		m.translate(5, 10);
		const before = Float32Array.from(m.val);
		m.rotate(0);
		for (let i = 0; i < 16; i++) {
			expect(m.val[i]).toEqual(before[i]);
		}
	});
});

// ── Matrix3d.scale() edge cases ─────────────────────────────────────────────

describe("Matrix3d.scale() edge cases", () => {
	it("defaults z to 1 (not 0)", () => {
		const m = new Matrix3d();
		m.scale(2, 3);
		expect(m.val[10]).toEqual(1); // z row preserved
	});

	it("scale(1) is identity-like", () => {
		const m = new Matrix3d();
		m.scale(1);
		expect(m.isIdentity()).toBe(true);
	});
});

// ── OBJ Parser edge cases ───────────────────────────────────────────────────

describe("OBJ Parser edge cases", () => {
	it("handles n-gon faces (5+ vertices)", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1.5 0.5 0
			v 1 1 0
			v 0 1 0
			f 1 2 3 4 5
		`);
		// 5-vertex polygon → 3 triangles → 9 indices
		expect(obj.indices.length).toEqual(9);
		expect(obj.vertexCount).toEqual(5);
	});

	it("handles v//vn format (vertex + normal, no UV)", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			vn 0 0 1
			vn 0 0 1
			vn 0 0 1
			f 1//1 2//2 3//3
		`);
		expect(obj.vertexCount).toEqual(3);
		// UVs should default to 0,0
		expect(obj.uvs[0]).toEqual(0);
		expect(obj.uvs[1]).toEqual(0);
	});

	it("handles empty file", async () => {
		const obj = await parseOBJString("");
		expect(obj.vertexCount).toEqual(0);
		expect(obj.indices.length).toEqual(0);
	});

	it("handles file with only comments", async () => {
		const obj = await parseOBJString(`
			# this is a comment
			# another comment
		`);
		expect(obj.vertexCount).toEqual(0);
	});

	it("ignores mtllib and usemtl lines", async () => {
		const obj = await parseOBJString(`
			mtllib materials.mtl
			usemtl default
			v 0 0 0
			v 1 0 0
			v 1 1 0
			f 1 2 3
		`);
		expect(obj.vertexCount).toEqual(3);
	});

	it("handles mixed faces (some with UVs, some without)", async () => {
		const obj = await parseOBJString(`
			v 0 0 0
			v 1 0 0
			v 1 1 0
			v 0 1 0
			vt 0.5 0.5
			f 1 2 3
			f 1/1 3/1 4/1
		`);
		expect(obj.indices.length).toEqual(6);
		expect(obj.vertexCount).toBeGreaterThanOrEqual(4);
	});
});

// ── Matrix3d.toMatrix2d() round-trip ────────────────────────────────────────

describe("Matrix3d / Matrix2d round-trip", () => {
	it("fromMat3d extracts correct translation", () => {
		const m3 = new Matrix3d();
		m3.translate(42, 84);
		const m2 = m3.toMatrix2d();
		expect(m2.tx).toBeCloseTo(42, 5);
		expect(m2.ty).toBeCloseTo(84, 5);
	});

	it("fromMat3d extracts correct rotation", () => {
		const m3 = new Matrix3d();
		m3.rotate(Math.PI / 3);
		const m2 = m3.toMatrix2d();
		expect(m2.val[0]).toBeCloseTo(Math.cos(Math.PI / 3), 5);
		expect(m2.val[1]).toBeCloseTo(Math.sin(Math.PI / 3), 5);
	});

	it("fromMat3d extracts correct scale + translate combo", () => {
		const m3 = new Matrix3d();
		m3.scale(2, 3);
		m3.translate(10, 20);
		const m2 = m3.toMatrix2d();
		expect(m2.val[0]).toBeCloseTo(2, 5); // scaleX
		expect(m2.val[4]).toBeCloseTo(3, 5); // scaleY
		expect(m2.tx).toBeCloseTo(20, 5); // tx = 10 * scaleX
		expect(m2.ty).toBeCloseTo(60, 5); // ty = 20 * scaleY
	});
});

/**
 * Mesh.draw() picks a projection path based on the active camera:
 * - Camera2d (or any non-Camera3d) → legacy self-projection via
 *   `projectionMatrix × currentTransform`.
 * - Camera3d → world-space output via `_projectVerticesWorld`, with
 *   a lazy one-time triangle-winding reversal so backface culling
 *   stays correct under the Y-flip in that path.
 *
 * These tests cover the runtime branch + the lazy setup, plus the
 * vertex math itself (offsets, scale, Y-flip).
 */
describe("Mesh × Camera3d world-space path", () => {
	let app;
	beforeAll(async () => {
		boot();
		app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			renderer: video.CANVAS,
			cameraClass: Camera3d,
		});
		await app.init();
		// state.change is async; force a stage swap so app.viewport
		// becomes the Camera3d the test cares about.
		const s = new Stage({ cameraClass: Camera3d });
		state.set(state.DEFAULT, s);
		state.change(state.DEFAULT, true);
	});

	afterAll(() => {
		// release the WebGL context this describe owns — browsers cap
		// live contexts, and a leak surfaces as UNRELATED specs failing
		app?.destroy();
	});

	afterAll(async () => {
		// reset to default Camera2d so later spec files don't inherit
		// our Camera3d viewport.
		const app = new Application(800, 600, {
			parent: "screen",
			scale: "auto",
			// Canvas: this app exists only to reset global state for later
			// spec files. Under AUTO it took a WebGL context and was never
			// destroyed — see webgl_vao_teardown.spec.js.
			renderer: video.CANVAS,
		});
		await app.init();
	});

	// Minimal mesh-shaped object passed to drawMesh — the path we test
	// only mutates the Mesh itself, so the renderer can be a stub. Mesh
	// constructor doesn't need a texture for raw-vertex meshes that
	// route through the white-pixel fallback.
	const stubRenderer = { drawMesh() {} };

	// 12-vertex / 4-triangle pyramid as a minimal raw-data Mesh. Keeps
	// the test isolated from the OBJ + MTL loader.
	function buildPyramidSettings() {
		return {
			vertices: new Float32Array([
				// apex
				0, 1, 0,
				// base
				-1, -1, -1, 1, -1, -1, 1, -1, 1, -1, -1, 1,
			]),
			uvs: new Float32Array([0.5, 0, 0, 1, 1, 1, 1, 1, 0, 1]),
			indices: new Uint16Array([
				0,
				1,
				2,
				0,
				2,
				3,
				0,
				3,
				4,
				0,
				4,
				1, // sides
			]),
			width: 60,
			height: 60,
			cullBackFaces: true,
		};
	}

	it("normalizes a copy, leaving the vertex array it was given as it was", () => {
		const settings = buildPyramidSettings();
		const given = settings.vertices;
		const authored = Array.from(given);
		const m = new Mesh(0, 0, settings);
		expect(Array.from(given)).toEqual(authored);
		expect(m.originalVertices).not.toBe(given);
		// the mesh's own copy is fitted into the unit cube
		for (const v of m.originalVertices) {
			expect(Math.abs(v)).toBeLessThanOrEqual(0.5 + 1e-6);
		}
	});

	it("keeps the array it was given when normalize is false", () => {
		const settings = { ...buildPyramidSettings(), normalize: false };
		const m = new Mesh(0, 0, settings);
		expect(m.originalVertices).toBe(settings.vertices);
	});

	it("activation under Camera3d marks the mesh for world-space draw", () => {
		const m = new Mesh(0, 0, buildPyramidSettings());
		expect(m._useWorldSpace).toBeUndefined();
		// onActivateEvent fires when the renderable joins the world.
		// Calling it directly mirrors what addChild does in production.
		m.onActivateEvent();
		expect(m._useWorldSpace).toBe(true);
	});

	it("activation under Camera3d drops the anchor offset, before any draw", () => {
		// A world-space mesh pivots about its own origin, and the built-in
		// physics measures its collision shapes from there. The flag used to
		// be cleared at the first draw only: a body was tested half its
		// mesh's bounds away from it until then, and for as long as the mesh
		// stayed out of view.
		const m = new Mesh(0, 0, buildPyramidSettings());
		expect(m.applyAnchorTransform).toBe(true);
		m.onActivateEvent();
		expect(m.applyAnchorTransform).toBe(false);
	});

	it("a body made from the mesh is where the mesh is from its first step, with no draw", () => {
		// a platform as a model has one: flat, facing up (the model's +Y),
		// 200 across once fitted to its width
		const platform = new Mesh(0, 0, {
			vertices: new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]),
			uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
			indices: new Uint16Array([0, 2, 1, 0, 3, 2]),
			width: 200,
			height: 200,
		});
		const draw = vi.spyOn(platform, "draw");
		const shape = TriangleMesh3d.fromMesh(platform);
		platform.bodyDef = { type: "static", shapes: [shape] };
		// where its triangles are, about its own origin: 200 across and flat
		const around = shape.getBounds3d();
		expect(around.max.x - around.min.x).toBeCloseTo(200, 3);
		expect(around.max.y - around.min.y).toBeCloseTo(0, 6);

		const world = app.world;
		world.addChild(platform, 0);
		platform.pos.set(400, 300, 0);
		// in the world: about its own origin now, not half its size off it
		expect(platform.applyAnchorTransform).toBe(false);

		// a ball over each end of it, and one just past each end
		const drop = (x) => {
			const ball = new Renderable(0, 0, 20, 20);
			ball.applyAnchorTransform = false;
			ball.alwaysUpdate = true;
			ball.bodyDef = {
				type: "dynamic",
				shapes: [new Sphere(0, 0, 0, 10)],
				maxVelocity: { x: 6, y: 8 },
			};
			world.addChild(ball, 0);
			ball.pos.set(x, 300 + around.min.y - 40, 0);
			return ball;
		};
		const left = 400 + around.min.x;
		const right = 400 + around.max.x;
		const on = [drop(left + 5), drop(400), drop(right - 5)];
		const off = [drop(left - 15), drop(right + 15)];
		try {
			for (let i = 0; i < 60; i++) {
				world.update(1000 / 60);
			}
			// nothing was drawn: the steps alone
			expect(draw).not.toHaveBeenCalled();
			for (const ball of on) {
				// at rest on its top, a radius over it
				expect(ball.pos.y).toBeCloseTo(300 + around.min.y - 10, 3);
				expect(world.adapter.isGrounded(ball)).toBe(true);
			}
			for (const ball of off) {
				// past its end by more than a radius: fell on by
				expect(ball.pos.y).toBeGreaterThan(300 + around.min.y + 100);
				expect(world.adapter.isGrounded(ball)).toBe(false);
			}
		} finally {
			for (const child of [platform, ...on, ...off]) {
				world.removeChildNow(child);
			}
			draw.mockRestore();
		}
	});

	it("first draw under Camera3d swaps indices to a winding-reversed copy", () => {
		const m = new Mesh(0, 0, buildPyramidSettings());
		m.onActivateEvent();
		const original = m.indices;

		expect(m._worldSpace).toBeUndefined();
		m.draw(stubRenderer);

		expect(m._worldSpace).toBe(true);
		expect(m.indices).not.toBe(original);
		// every triangle's last two indices should be swapped vs original
		for (let i = 0; i < original.length; i += 3) {
			expect(m.indices[i]).toBe(original[i]);
			expect(m.indices[i + 1]).toBe(original[i + 2]);
			expect(m.indices[i + 2]).toBe(original[i + 1]);
		}
	});

	it("second draw doesn't rebuild the winding-reversed indices", () => {
		const m = new Mesh(0, 0, buildPyramidSettings());
		m.onActivateEvent();
		m.draw(stubRenderer);
		const swapped = m.indices;
		m.draw(stubRenderer);
		// identity-equal — proves _setupWorldSpace ran exactly once
		expect(m.indices).toBe(swapped);
	});

	it("world-space output scales by width and translates by (px, py, pz)", () => {
		// Probe _projectVerticesWorld directly so the test doesn't depend
		// on normalizeVertices' centering rules — pick an axis-aligned
		// source where every component is independently verifiable.
		const m = new Mesh(0, 0, buildPyramidSettings());
		m.originalVertices = new Float32Array([0.5, 0.3, -0.2]);
		m.vertices = new Float32Array(3);
		m.vertexCount = 1;
		m._projectVerticesWorld(100, 50, 200);

		// X: 0.5 × width(60) + 100 = 130
		// Y: −(0.3) × 60 + 50    = −18 + 50 = 32   (Y-flip is the engine's
		//                                            Y-up→Y-down convention)
		// Z: (−0.2) × 60 + 200   = −12 + 200 = 188
		expect(m.vertices[0]).toBeCloseTo(130, 4);
		expect(m.vertices[1]).toBeCloseTo(32, 4);
		expect(m.vertices[2]).toBeCloseTo(188, 4);
	});

	it("world-space output applies currentTransform translation (PR #1464 review)", () => {
		// Regression: `_projectVerticesWorld` used to compute the
		// matrix-vec product `M × (vx, vy, vz)` with only the rotation/
		// scale columns of `currentTransform`, dropping the translation
		// column (m[12..14]). That made `mesh.translate(...)` a silent
		// no-op under Camera3d while the Camera2d path (via
		// `projectVertices` in vertex.ts) correctly honored it.
		const m = new Mesh(0, 0, buildPyramidSettings());
		m.originalVertices = new Float32Array([0.5, 0.3, -0.2]);
		m.vertices = new Float32Array(3);
		m.vertexCount = 1;

		// Translate the mesh by (4, 5, 6) — applied to the original
		// transform before projection. With width=60 from
		// `buildPyramidSettings`, the per-axis contribution is
		// `translate × width` (= 240, 300, 360 respectively).
		m.translate(4, 5, 6);
		m._projectVerticesWorld(100, 50, 200);

		// X: (0.5 + 4) × 60 + 100 = 4.5 × 60 + 100 = 370
		// Y: −(0.3 + 5) × 60 + 50 = −5.3 × 60 + 50 = −268
		// Z: (−0.2 + 6) × 60 + 200 = 5.8 × 60 + 200 = 548
		expect(m.vertices[0]).toBeCloseTo(370, 4);
		expect(m.vertices[1]).toBeCloseTo(-268, 4);
		expect(m.vertices[2]).toBeCloseTo(548, 4);
	});

	it("draw picks the path from the rendering viewport, not the activation viewport (PR #1464 review)", async () => {
		// Regression: `_useWorldSpace` is captured from `app.viewport`
		// once at `onActivateEvent` and never updated. A stage with
		// multiple cameras (e.g. Camera3d main + Camera2d minimap) ends
		// up running the wrong projection for whichever camera doesn't
		// match the activation viewport. The fix reads the path off
		// the viewport passed into `draw(renderer, viewport)` each
		// frame.
		const m = new Mesh(0, 0, buildPyramidSettings());
		m.onActivateEvent(); // captured: _useWorldSpace=true (Camera3d in beforeAll)
		const Camera2d = (await import("../src/camera/camera2d.ts")).default;
		const cam2d = new Camera2d(0, 0, 800, 600);

		// Pretend Camera2d renders the mesh. The world-space path
		// should NOT run; indices should be the original (not the
		// reversed copy).
		m.draw(stubRenderer, cam2d);
		expect(m.indices).toBe(m._indicesOriginal);
	});

	it("draw under Camera2d after Camera3d restores the original winding", () => {
		// Regression: _setupWorldSpace used to replace this.indices
		// permanently, so a Mesh that was first rendered under Camera3d
		// kept the reversed winding even when the active stage swapped
		// back to a Camera2d. Under `cullBackFaces: true` the model
		// would then look hollow.
		const m = new Mesh(0, 0, buildPyramidSettings());
		const originalIndices = m.indices;

		// First draw under Camera3d — builds the reversed buffer.
		m.onActivateEvent();
		m.draw(stubRenderer);
		expect(m.indices).not.toBe(originalIndices);
		expect(m.indices).toBe(m._indicesReversed);

		// Now pretend the stage swapped to Camera2d: _useWorldSpace
		// flips to false on next activation.
		m._useWorldSpace = false;
		m.draw(stubRenderer);

		// The original buffer (same identity) is back in place.
		expect(m.indices).toBe(originalIndices);
		expect(m.indices).toBe(m._indicesOriginal);

		// And a follow-up Camera3d frame re-uses the cached reversed
		// buffer — no rebuild.
		m._useWorldSpace = true;
		const reversed = m._indicesReversed;
		m.draw(stubRenderer);
		expect(m.indices).toBe(reversed);
	});

	it("world-space output Y-flips OBJ Y-up to engine Y-down", () => {
		const m = new Mesh(0, 0, buildPyramidSettings());
		m.originalVertices = new Float32Array([
			0,
			0.4,
			0, // +Y_obj should land at -Y_world
			0,
			-0.4,
			0, // -Y_obj should land at +Y_world
		]);
		m.vertices = new Float32Array(6);
		m.vertexCount = 2;
		m._projectVerticesWorld(0, 0, 0);

		// width = 60 from buildPyramidSettings
		expect(m.vertices[1]).toBeCloseTo(-24, 4);
		expect(m.vertices[4]).toBeCloseTo(24, 4);
	});

	// ── review fixes ──────────────────────────────────────────────────────

	const litPyramid = () => {
		const s = buildPyramidSettings();
		s.normals = new Float32Array(s.vertices.length); // 5 verts × 3
		for (let i = 0; i < s.normals.length; i += 3) {
			s.normals[i + 1] = 1; // +Y
		}
		s.rightHanded = true;
		return s;
	};

	it("C1: an UNLIT world-space mesh skips normal projection (perf gate)", () => {
		const m = new Mesh(0, 0, litPyramid());
		m.onActivateEvent(); // _useWorldSpace = true
		m.lit = false;
		m.draw(stubRenderer); // Camera3d world-space path, but unlit
		// normals must stay zero — the unlit batcher never reads them
		expect(
			Array.from(m.normals).every((v) => {
				return v === 0;
			}),
		).toBe(true);
	});

	it("C1: a LIT world-space mesh DOES project normals", () => {
		const m = new Mesh(0, 0, litPyramid());
		m.onActivateEvent();
		m.lit = true;
		m.draw(stubRenderer);
		// +Y source normals → world +Y after the rightHanded Y-flip is (0,-1,0)
		expect(
			Array.from(m.normals).some((v) => {
				return v !== 0;
			}),
		).toBe(true);
		expect(m.normals[1]).toBeCloseTo(-1, 5); // first normal's y
	});

	it("L1: a degenerate (zero) source normal projects to unit +Y, not NaN/zero", () => {
		const s = buildPyramidSettings();
		s.normals = new Float32Array(s.vertices.length); // all zero
		s.rightHanded = true;
		const m = new Mesh(0, 0, s);
		m._projectNormalsWorld();
		expect([m.normals[0], m.normals[1], m.normals[2]]).toEqual([0, 1, 0]);
		expect(Number.isNaN(m.normals[0])).toBe(false);
	});

	it("warns ONCE, and only for a LIT mesh, under a 2D camera (#1576)", async () => {
		// A FRESH module registry, because the one-shot latch is module scope
		// (deliberately — the message is about the scene's setup, not about one
		// mesh). Any earlier test in this file that draws on the 2D path
		// consumes it, so asserting on the shared instance proves nothing
		// either way: silence would be the latch, not the guard.
		vi.resetModules();
		const { default: FreshMesh } = await import("../src/renderable/mesh.js");
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const said = () => {
			return warn.mock.calls.filter((c) => {
				return String(c[0]).includes("Camera2d");
			});
		};

		// an UNLIT mesh on the same path must stay quiet: the warning is about
		// the FLAG, not the path, and every 2D game drawing a plain mesh would
		// otherwise be nagged
		const plain = new FreshMesh(0, 0, litPyramid());
		plain._useWorldSpace = false;
		plain.lit = false;
		plain.draw(stubRenderer);
		expect(said()).toHaveLength(0);

		// now a lit one: exactly one line, naming the fix
		const lit = new FreshMesh(0, 0, litPyramid());
		lit._useWorldSpace = false;
		lit.lit = true;
		lit.draw(stubRenderer);
		expect(said()).toHaveLength(1);
		expect(String(said()[0][0])).toContain("Camera3d");

		// ...and not again, however many meshes or frames follow
		lit.draw(stubRenderer);
		const another = new FreshMesh(0, 0, litPyramid());
		another._useWorldSpace = false;
		another.lit = true;
		another.draw(stubRenderer);
		expect(said()).toHaveLength(1);
		warn.mockRestore();
	});

	it("H2: a rightHanded mesh skips the reversed-index allocation", () => {
		const m = new Mesh(0, 0, litPyramid()); // rightHanded: true
		m.onActivateEvent();
		m.draw(stubRenderer);
		expect(m._indicesReversed).toBeUndefined(); // never allocated
		expect(m.indices).toBe(m._indicesOriginal); // uses original winding
	});

	it("H2: a non-rightHanded reversed buffer matches the source index type", () => {
		const m = new Mesh(0, 0, buildPyramidSettings()); // rightHanded: false
		// force a Uint32 source to prove no Uint16 truncation in the copy
		m._indicesOriginal = new Uint32Array([0, 1, 2, 3, 4, 5]);
		m._setupWorldSpace();
		expect(m._indicesReversed).toBeInstanceOf(Uint32Array);
		// winding reversed per triangle
		expect(Array.from(m._indicesReversed)).toEqual([0, 2, 1, 3, 5, 4]);
	});

	it("preserves a Uint32 index buffer — no >65535 truncation (large meshes)", () => {
		// 70000 wraps to 4464 under a Uint16 coercion; it must survive intact
		const idx = new Uint32Array([0, 1, 70000]);
		const m = new Mesh(0, 0, {
			vertices: new Float32Array(3),
			uvs: new Float32Array(2),
			indices: idx,
			width: 10,
			normalize: false,
		});
		expect(m.indices).toBeInstanceOf(Uint32Array);
		expect(m.indices[2]).toBe(70000); // not truncated to 4464
		expect(m.indices).toBe(idx); // kept by reference, no copy
	});

	it("materializes a plain index array as Uint16 (small-mesh default)", () => {
		const m = new Mesh(0, 0, {
			vertices: new Float32Array(3),
			uvs: new Float32Array(2),
			indices: [0, 1, 2],
			width: 10,
			normalize: false,
		});
		expect(m.indices).toBeInstanceOf(Uint16Array);
		expect(Array.from(m.indices)).toEqual([0, 1, 2]);
	});

	// ── textureRepeat setting (tiling UVs, e.g. glTF default wrap) ──────────

	it("textureRepeat is kept per-mesh and never mutates the shared atlas (#1503)", () => {
		const m = new Mesh(0, 0, {
			vertices: new Float32Array(9),
			uvs: new Float32Array(6),
			indices: [0, 1, 2],
			texture: Renderer.createCanvas(8, 8),
			width: 10,
			normalize: false,
			textureRepeat: "repeat",
		});
		// the wrap lives on the mesh (threaded to the batcher at draw
		// time), NOT on the per-image TextureAtlas shared with every
		// other consumer of the same image
		expect(m.textureRepeat).toBe("repeat");
		expect(m.texture.repeat).toBe("no-repeat");
	});

	it("textureRepeat is undefined when omitted (mesh samples with the texture's own wrap)", () => {
		const m = new Mesh(0, 0, {
			vertices: new Float32Array(9),
			uvs: new Float32Array(6),
			indices: [0, 1, 2],
			texture: Renderer.createCanvas(8, 8),
			width: 10,
			normalize: false,
		});
		expect(m.textureRepeat).toBeUndefined();
		expect(m.texture.repeat).toBe("no-repeat");
	});

	it("ADVERSARIAL: textureRepeat is ignored for the white-pixel fallback (no global mutation)", () => {
		// no texture/material → the shared 1×1 white pixel is used; mutating its
		// repeat would poison every other untextured mesh in the engine
		const m = new Mesh(0, 0, {
			vertices: new Float32Array(9),
			uvs: new Float32Array(6),
			indices: [0, 1, 2],
			width: 10,
			normalize: false,
			textureRepeat: "repeat",
		});
		expect(m.texture.repeat).not.toBe("repeat");
		// the per-mesh override is dropped too — a REPEAT sample of the
		// shared 1×1 white pixel would just burn a texture unit for nothing
		expect(m.textureRepeat).toBeUndefined();
	});

	describe("retained-mode geometry contract (issue #1507)", () => {
		const makeQuad = () => {
			return new Mesh(0, 0, {
				vertices: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
				uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
				indices: [0, 1, 2, 0, 2, 3],
				width: 2,
				height: 2,
				normalize: false,
			});
		};

		it("needsUpdate advances the geometry version", () => {
			const m = makeQuad();
			const start = m._geometryVersion;
			m.needsUpdate = true;
			expect(m._geometryVersion).toBe(start + 1);
			// repeated signals each invalidate — the batcher compares versions
			// rather than clearing a flag, so a second edit in the same frame
			// must not be swallowed
			m.needsUpdate = true;
			expect(m._geometryVersion).toBe(start + 2);
		});

		it("needsUpdate = false is not a signal", () => {
			const m = makeQuad();
			const start = m._geometryVersion;
			m.needsUpdate = false;
			expect(m._geometryVersion).toBe(start);
		});

		it("getBounds3d() is correct before the mesh is ever drawn", () => {
			const m = makeQuad();
			m.pos.set(10, 20, 5);
			const bounds = m.getBounds3d();
			// placement is a matrix now, so bounds no longer depend on a draw
			// having happened to populate `vertices`
			expect(bounds.min.x).toBeCloseTo(8, 5);
			expect(bounds.max.x).toBeCloseTo(12, 5);
			expect(bounds.min.y).toBeCloseTo(18, 5);
			expect(bounds.max.y).toBeCloseTo(22, 5);
			expect(bounds.min.z).toBeCloseTo(5, 5);
			expect(bounds.max.z).toBeCloseTo(5, 5);
		});

		it("getBounds3d() tracks a transform change with no redraw", () => {
			const m = makeQuad();
			m.pos.set(10, 20, 5);
			m.getBounds3d();
			m.pos.set(-10, 0, 0);
			m.currentTransform.scale(2, 2);
			const bounds = m.getBounds3d();
			expect(bounds.min.x).toBeCloseTo(-14, 5);
			expect(bounds.max.x).toBeCloseTo(-6, 5);
			expect(bounds.min.y).toBeCloseTo(-4, 5);
			expect(bounds.max.y).toBeCloseTo(4, 5);
		});

		describe("getBounds3d() keeps its box until the mesh changes", () => {
			// a mesh with depth, whose extremes are each held by one vertex:
			// x from -3 (the last) to 1, y from -1 to 1, z from 0 to 2
			const makeSolid = () => {
				return new Mesh(0, 0, {
					vertices: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 2, -3, 1, 1]),
					uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
					indices: [0, 1, 2, 0, 2, 3],
					width: 2,
					height: 2,
					normalize: false,
				});
			};
			// the box as getBounds3d() reports it
			const box = (m) => {
				const b = m.getBounds3d();
				return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z];
			};
			// the box measured from scratch: every vertex through the placement
			const measured = (m) => {
				const min = [Infinity, Infinity, Infinity];
				const max = [-Infinity, -Infinity, -Infinity];
				transformedBounds(
					m.originalVertices,
					m.vertexCount,
					m._composeModelMatrix().val,
					min,
					max,
				);
				return [...min, ...max];
			};
			const expectMeasured = (m) => {
				const got = box(m);
				const want = measured(m);
				for (let i = 0; i < 6; i++) {
					expect(got[i]).toBeCloseTo(want[i], 5);
				}
			};
			const walks = () => {
				return vi.spyOn(AABB3d.prototype, "fromVertices");
			};

			it("walks the vertices once while the mesh stands still", () => {
				const m = makeSolid();
				m.pos.set(10, 20, 5);
				const walk = walks();
				try {
					m.getBounds3d();
					m.getBounds3d();
					m.getBounds3d();
					expect(walk).toHaveBeenCalledTimes(1);
				} finally {
					walk.mockRestore();
				}
				expectMeasured(m);
			});

			it("hands back the same box, whatever its holder did to it", () => {
				const m = makeSolid();
				m.pos.set(10, 20, 5);
				const want = box(m);
				const held = m.getBounds3d();
				held.translate(100, 100, 100);
				held.min.x = 555;
				expect(m.getBounds3d()).toBe(held);
				expect(box(m)).toEqual(want);
			});

			it.each([
				[
					"it moves",
					(m) => {
						m.pos.set(-30, 4, 0);
					},
				],
				[
					"it moves in depth",
					(m) => {
						m.depth = 40;
					},
				],
				[
					"it turns",
					(m) => {
						m.currentTransform.rotate(0.7, new Vector3d(0, 1, 0));
					},
				],
				[
					"it is scaled",
					(m) => {
						m.currentTransform.scale(3, 0.5, 2);
					},
				],
				[
					"its mesh scale changes",
					(m) => {
						m.meshScale = 7;
					},
				],
				[
					"it turns right handed",
					(m) => {
						m.rightHanded = true;
					},
				],
				[
					"a vertex is edited, and the mesh told",
					(m) => {
						m.originalVertices[0] = -9;
						m.needsUpdate = true;
					},
				],
				[
					"it is given other vertices",
					(m) => {
						m.originalVertices = new Float32Array([
							-1, -1, 0, 6, -1, 0, 1, 1, 2, -3, 1, 1,
						]);
					},
				],
				[
					"it draws fewer vertices",
					(m) => {
						m.vertexCount = 3;
					},
				],
			])("measures it again once %s", (_, change) => {
				const m = makeSolid();
				m.pos.set(10, 20, 5);
				const before = box(m);
				change(m);
				expectMeasured(m);
				expect(box(m)).not.toEqual(before);
			});

			it("sees an edited vertex once told, as the GPU copy does", () => {
				// the contract of `needsUpdate`: geometry edited in place is a
				// change only once the mesh is told, for the box as for the
				// retained geometry the renderer keeps
				const m = makeSolid();
				const before = box(m);
				m.originalVertices[0] = -9;
				expect(box(m)).toEqual(before);
				m.needsUpdate = true;
				expectMeasured(m);
				expect(box(m)).not.toEqual(before);
			});
		});

		it("toPolygon() projects on demand once the mesh is world-space", () => {
			// retained draws never refresh `vertices`, so a hull read straight
			// out of that array would collapse onto the origin
			const m = makeQuad();
			m.pos.set(30, 40, 0);
			m._setupWorldSpace();
			const poly = m.toPolygon();
			const xs = poly.points.map((p) => {
				return p.x;
			});
			const ys = poly.points.map((p) => {
				return p.y;
			});
			expect(Math.max(...xs)).toBeGreaterThan(0);
			expect(Math.max(...ys)).toBeGreaterThan(0);
			// a degenerate all-zero hull is the failure mode being guarded
			expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0);
			expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0);
		});

		it("toPolygon() builds its points on the first call, then reuses them", () => {
			// one Vector2d per vertex, which a mesh that never asks for a hull
			// should not carry
			const m = makeQuad();
			expect(m._hullPoints).toBeNull();
			m.pos.set(30, 40, 0);
			m._setupWorldSpace();
			const first = m.toPolygon();
			const points = m._hullPoints;
			expect(points.length).toBe(m.vertexCount);
			const snapshot = first.points.map((p) => {
				return [p.x, p.y];
			});
			// the same hull from the same points, nothing rebuilt
			const second = m.toPolygon();
			expect(m._hullPoints).toBe(points);
			expect(second).toBe(first);
			expect(
				second.points.map((p) => {
					return [p.x, p.y];
				}),
			).toEqual(snapshot);
		});

		it("skips the reversed index copy when the renderer is retained", () => {
			// the retained path corrects winding with frontFace, so building the
			// copy duplicates the whole index array for nothing — megabytes on a
			// dense mesh
			const m = makeQuad();
			m._setupWorldSpace(false);
			expect(m._indicesReversed).toBeUndefined();

			const legacy = makeQuad();
			legacy._setupWorldSpace(true);
			expect(legacy._indicesReversed).toBeDefined();
			expect(legacy._indicesReversed.length).toBe(
				legacy._indicesOriginal.length,
			);
		});

		it("composes placement as translate x mesh-scale x transform", () => {
			const m = makeQuad();
			m.pos.set(3, 4, 5);
			const val = m._composeModelMatrix().val;
			// the Y axis is negated by the reflection bridge between the 2D
			// (Y-down) and 3D (Y-up) conventions; z follows handedness
			expect(val[0]).toBeCloseTo(2, 5);
			expect(val[5]).toBeCloseTo(-2, 5);
			expect(val[10]).toBeCloseTo(2, 5);
			expect(val[12]).toBeCloseTo(3, 5);
			expect(val[13]).toBeCloseTo(4, 5);
			expect(val[14]).toBeCloseTo(5, 5);
		});

		it("negates z as well for a right-handed mesh", () => {
			const m = makeQuad();
			m.rightHanded = true;
			const val = m._composeModelMatrix().val;
			// rotation bridge (Y and Z negated) — determinant stays positive,
			// which is why this case needs no winding correction
			expect(val[5]).toBeCloseTo(-2, 5);
			expect(val[10]).toBeCloseTo(-2, 5);
		});
	});
	describe("vertexColors", () => {
		// a 5-vertex pyramid, so a length mismatch is unambiguous
		const geometry = () => {
			return {
				vertices: new Float32Array([
					0, 1, 0, -1, -1, -1, 1, -1, -1, 1, -1, 1, -1, -1, 1,
				]),
				uvs: new Float32Array([0.5, 0, 0, 1, 1, 1, 1, 1, 0, 1]),
				indices: new Uint16Array([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]),
				normalize: false,
				scale: 1,
				width: 2,
				height: 2,
			};
		};

		it("is undefined when nothing supplies it", () => {
			// the batchers fall back to opaque white in this case, so a mesh
			// that never asked for vertex colour costs nothing
			const mesh = new Mesh(0, 0, geometry());
			expect(mesh.vertexColors).toBeUndefined();
		});

		it("takes a packed Uint32Array as-is", () => {
			const packed = new Uint32Array([1, 2, 3, 4, 5]);
			const mesh = new Mesh(0, 0, { ...geometry(), vertexColors: packed });
			// no copy: this is exactly the form the batchers read
			expect(mesh.vertexColors).toBe(packed);
		});

		it("packs a Color per vertex", () => {
			const colors = [
				new Color(255, 0, 0),
				new Color(0, 255, 0),
				new Color(0, 0, 255),
				new Color(255, 255, 255),
				new Color(0, 0, 0),
			];
			const mesh = new Mesh(0, 0, { ...geometry(), vertexColors: colors });

			expect(mesh.vertexColors).toBeInstanceOf(Uint32Array);
			expect(mesh.vertexColors).toHaveLength(5);
			for (let i = 0; i < colors.length; i++) {
				expect(mesh.vertexColors[i]).toBe(colors[i].toUint32(colors[i].alpha));
			}
		});

		it("packs a plain array of already-packed numbers", () => {
			const mesh = new Mesh(0, 0, {
				...geometry(),
				vertexColors: [1, 2, 3, 4, 5],
			});
			expect(mesh.vertexColors).toEqual(new Uint32Array([1, 2, 3, 4, 5]));
		});

		it("throws when the length does not match the vertex count", () => {
			// silently padding would leave the tail of the mesh reading whatever
			// the buffer held, which gets debugged as a lighting bug
			expect(() => {
				return new Mesh(0, 0, {
					...geometry(),
					vertexColors: new Uint32Array([1, 2, 3]),
				});
			}).toThrow(/vertexColors has 3 entries, expected 5/);
		});

		it("names both counts in the error", () => {
			expect(() => {
				return new Mesh(0, 0, {
					...geometry(),
					vertexColors: [new Color(255, 0, 0)],
				});
			}).toThrow(
				/Mesh: vertexColors has 1 entries, expected 5 \(one per vertex\)/,
			);
		});

		describe("setVertexColor", () => {
			it("starts the array on first use, leaving the rest white", () => {
				const mesh = new Mesh(0, 0, geometry());
				mesh.setVertexColor(2, new Color(255, 0, 0));

				expect(mesh.vertexColors).toBeInstanceOf(Uint32Array);
				expect(mesh.vertexColors).toHaveLength(5);
				expect(mesh.vertexColors[2]).toBe(new Color(255, 0, 0).toUint32(1));
				// untouched vertices stay opaque white rather than transparent
				expect(mesh.vertexColors[0]).toBe(0xffffffff);
				expect(mesh.vertexColors[4]).toBe(0xffffffff);
			});

			it("overwrites a colour supplied at construction", () => {
				const mesh = new Mesh(0, 0, {
					...geometry(),
					vertexColors: new Uint32Array([1, 2, 3, 4, 5]),
				});
				mesh.setVertexColor(1, new Color(0, 255, 0));
				expect(mesh.vertexColors[1]).toBe(new Color(0, 255, 0).toUint32(1));
				expect(mesh.vertexColors[0]).toBe(1);
			});

			it("bumps the geometry version so the retained path re-uploads", () => {
				// without this the colour applies on the immediate path and
				// silently does not on the retained Camera3d one
				const mesh = new Mesh(0, 0, geometry());
				const before = mesh._geometryVersion;
				mesh.setVertexColor(0, new Color(255, 0, 0));
				expect(mesh._geometryVersion).toBeGreaterThan(before);
			});

			it("ignores an out-of-range index instead of throwing", () => {
				const mesh = new Mesh(0, 0, geometry());
				expect(() => {
					mesh.setVertexColor(99, new Color(255, 0, 0));
					mesh.setVertexColor(-1, new Color(255, 0, 0));
				}).not.toThrow();
				// and does not allocate the array for a write that never lands
				expect(mesh.vertexColors).toBeUndefined();
			});

			it("carries the colour's alpha", () => {
				const mesh = new Mesh(0, 0, geometry());
				const half = new Color(255, 255, 255, 0.5);
				mesh.setVertexColor(0, half);
				expect(mesh.vertexColors[0]).toBe(half.toUint32(0.5));
				expect(mesh.vertexColors[0]).not.toBe(0xffffffff);
			});
		});
	});

	/** unit-length check, plus the direction */
	const expectNormal = (out, index, [x, y, z]) => {
		const at = index * 3;
		expect(out[at]).toBeCloseTo(x, 5);
		expect(out[at + 1]).toBeCloseTo(y, 5);
		expect(out[at + 2]).toBeCloseTo(z, 5);
	};

	describe("generated normals", () => {
		const geometry = (extra) => {
			return {
				vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
				uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
				indices: new Uint16Array([0, 1, 2]),
				normalize: false,
				scale: 1,
				width: 1,
				height: 1,
				...extra,
			};
		};

		it("generates them for a lit mesh built without any", () => {
			const mesh = new Mesh(0, 0, geometry({ lit: true }));
			expect(mesh.originalNormals).toBeInstanceOf(Float32Array);
			expect(mesh.originalNormals).toHaveLength(9);
			expectNormal(mesh.originalNormals, 0, [0, 0, 1]);
		});

		it("leaves an unlit mesh without them", () => {
			// nothing would read them, so the work and the memory are skipped
			const mesh = new Mesh(0, 0, geometry());
			expect(mesh.originalNormals).toBeUndefined();
		});

		it("does not overwrite normals that were supplied", () => {
			const supplied = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
			const mesh = new Mesh(0, 0, geometry({ lit: true, normals: supplied }));
			expect(mesh.originalNormals).toBe(supplied);
		});
	});

	describe("resizing (the Polygon slots it inherits)", () => {
		const tri = () => {
			return new Float32Array([-2, -1, 0, 2, -1, 0, 0, 3, 0]);
		};

		// A `Mesh` is a `Polygon` by inheritance, and it repurposes two of the
		// slots the polygon keeps its 2D collision geometry in: `normals` (per
		// EDGE, `Vector2d[]`) and `indices` (the cached triangulation). A mesh
		// holds per-VERTEX normals and a GPU index buffer under those names,
		// both typed arrays — so `Polygon#recalc` walked them expecting
		// something else and threw, taking `resize` and the `width`/`height`
		// setters down with it on every mesh.

		it("takes a width without throwing", () => {
			const mesh = new Mesh(0, 0, { vertices: tri(), width: 64, height: 64 });
			mesh.width = 20;
			expect(mesh.width).toBe(20);
		});

		it("resizes without throwing", () => {
			const mesh = new Mesh(0, 0, { vertices: tri(), width: 64, height: 64 });
			mesh.resize(10, 30);
			expect([mesh.width, mesh.height]).toEqual([10, 30]);
		});

		it("keeps its own normals and indices through a recalc", () => {
			const mesh = new Mesh(0, 0, {
				vertices: tri(),
				width: 64,
				height: 64,
				lit: true,
				indices: new Uint16Array([0, 1, 2]),
			});

			mesh.recalc();

			expect(mesh.normals).toBeInstanceOf(Float32Array);
			expect(mesh.normals).toHaveLength(9);
			expect(Array.from(mesh.indices)).toEqual([0, 1, 2]);
		});
	});

	describe("sizing itself from its geometry", () => {
		// a 4 x 4 triangle in the XY plane, in real-world coordinates
		const tri = () => {
			return new Float32Array([-2, -1, 0, 2, -1, 0, 0, 3, 0]);
		};

		it("takes its extent from the vertices when no size is declared", () => {
			// `normalize: false` keeps real-world coordinates and `scale` is
			// pixels-per-unit, so the size is knowable exactly — it simply was
			// not being asked for, and the mesh reported a ZERO-size box at its
			// position while drawing at full size. Everything reading
			// `getBounds()` was then wrong about it: culling, pointer picking,
			// and the physics broadphase, which cannot place an item that
			// claims no extent
			const mesh = new Mesh(100, 100, {
				vertices: tri(),
				normalize: false,
				scale: 10,
			});

			expect(mesh.width).toBe(40);
			expect(mesh.height).toBe(40);

			const bounds = mesh.updateBounds(true);
			expect(bounds.isFinite()).toBe(true);
			expect(bounds.centerX).toBe(100);
			expect(bounds.centerY).toBe(100);
		});

		it("keeps a declared size, and does not touch meshScale", () => {
			const mesh = new Mesh(0, 0, {
				vertices: tri(),
				normalize: false,
				scale: 10,
				width: 64,
				height: 48,
			});

			expect(mesh.width).toBe(64);
			expect(mesh.height).toBe(48);
			// the scale the GEOMETRY is drawn at is a separate concern from the
			// extent the renderable reports, and is left exactly as given
			expect(mesh.meshScale).toBe(10);
		});

		it("fills in only the dimension that was left out", () => {
			const mesh = new Mesh(0, 0, {
				vertices: tri(),
				normalize: false,
				scale: 10,
				width: 64,
			});

			expect(mesh.width).toBe(64);
			expect(mesh.height).toBe(40);
		});

		it("leaves a NORMALIZED mesh alone", () => {
			// deliberately out of scope: a normalized mesh is fitted INTO the
			// width it is given, and `height` feeds the projection as well as
			// the bounds — inferring one would change what is drawn, not just
			// what is reported. `width` is documented as required there
			const mesh = new Mesh(0, 0, { vertices: tri(), width: 64 });

			expect(mesh.width).toBe(64);
			expect(mesh.height).toBe(0);
		});

		it("leaves a mesh with no explicit scale alone", () => {
			// `meshScale` falls back to `this.width`, so inventing a width here
			// would silently change the scale the geometry is DRAWN at
			const mesh = new Mesh(0, 0, { vertices: tri(), normalize: false });

			expect(mesh.width).toBe(0);
			expect(mesh.meshScale).toBe(0);
		});

		it("survives a geometry with no extent", () => {
			const mesh = new Mesh(0, 0, {
				vertices: new Float32Array([1, 1, 1]),
				normalize: false,
				scale: 4,
			});

			expect(Number.isFinite(mesh.width)).toBe(true);
			expect(Number.isFinite(mesh.height)).toBe(true);
		});
	});
});

describe("Mesh texture resolution", () => {
	// `resolveTextureAtlas` returns a TextureAtlas it is handed AS IS, and
	// builds one from the renderer cache otherwise. The existing readback
	// spec cannot tell the two apart: its atlas came OUT of the cache, so
	// falling through returns the very same object and the test passes with
	// the branch broken. This one hands over an atlas the cache has never
	// seen, so identity is the whole assertion.
	let app;

	beforeAll(async () => {
		boot();
		app = new Application(64, 64, { parent: "screen", renderer: video.AUTO });
		await app.init();
	});

	afterAll(() => {
		app?.destroy();
	});

	// a local copy: the other fixture is scoped to its own describe
	const pyramid = () => {
		return {
			vertices: new Float32Array([
				0, 1, 0, -1, -1, -1, 1, -1, -1, 1, -1, 1, -1, -1, 1,
			]),
			uvs: new Float32Array([0.5, 0, 0, 1, 1, 1, 1, 1, 0, 1]),
			indices: new Uint16Array([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]),
			width: 60,
			height: 60,
			cullBackFaces: true,
		};
	};

	const namedAtlas = () => {
		return new TextureAtlas(
			{
				meta: {
					app: "https://www.codeandweb.com/texturepacker",
					size: { w: 64, h: 64 },
					image: "default",
				},
				frames: [
					{
						filename: "face.png",
						frame: { x: 0, y: 0, w: 16, h: 16 },
						rotated: false,
						trimmed: false,
						spriteSourceSize: { x: 0, y: 0, w: 16, h: 16 },
						sourceSize: { w: 16, h: 16 },
					},
				],
			},
			Renderer.createCanvas(64, 64),
			// `cache: false`, and that is the whole point of the fixture.
			// A TextureAtlas registers ITSELF in the renderer cache keyed by
			// its source (atlas.js:283), so a cached one is handed back by
			// `cache.get(image)` too — and an identity assertion then passes
			// even with the branch under test disabled. Keeping this one out
			// of the cache is what makes the test able to fail.
			{ cache: false },
		);
	};

	it("keeps the exact TextureAtlas it was given", () => {
		const atlas = namedAtlas();
		const settings = pyramid();
		settings.texture = atlas;
		const mesh = new Mesh(0, 0, settings);
		// identity, not equality: re-resolving through the cache would hand
		// back a DIFFERENT, whole-image atlas and silently lose the regions
		expect(mesh.texture).toBe(atlas);
		expect(mesh.texture.getRegion("face.png")).toBeDefined();
	});

	it("builds an atlas for a plain canvas source", () => {
		const settings = pyramid();
		settings.texture = Renderer.createCanvas(32, 32);
		const mesh = new Mesh(0, 0, settings);
		expect(mesh.texture).toBeInstanceOf(TextureAtlas);
	});
});

describe("baseColorFactor", () => {
	const GEOM = {
		vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
		indices: new Uint16Array([0, 1, 2]),
		normalize: false,
	};

	it("ENCODES the factor rather than scaling it", () => {
		// The whole reason this is a setting. glTF states the factor in
		// LINEAR space (spec 3.9.2) and a tint is sRGB, so linear 0.5 is sRGB
		// 188, not 128. Scaling by 255 is the mistake it exists to prevent,
		// and it renders every untextured material markedly too dark.
		const mesh = new Mesh(0, 0, { ...GEOM, baseColorFactor: [0.5, 0.5, 0.5] });
		const scaled = new Mesh(0, 0, GEOM);
		scaled.tint.setColor(0.5 * 255, 0.5 * 255, 0.5 * 255);

		const encoded = new Color().setLinear(0.5, 0.5, 0.5);
		expect(mesh.tint.toHex()).toEqual(encoded.toHex());
		expect(mesh.tint.toHex()).not.toEqual(scaled.tint.toHex());
		// and it really is the brighter of the two, which is the symptom
		expect(mesh.tint.r).toBeGreaterThan(scaled.tint.r);
	});

	it("leaves the tint alone when omitted", () => {
		const mesh = new Mesh(0, 0, GEOM);
		expect(mesh.tint.toHex()).toEqual("#FFFFFF");
	});
});

describe("Renderable#setTint", () => {
	const GEOM = {
		vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
		indices: new Uint16Array([0, 1, 2]),
		normalize: false,
	};

	it("takes a CSS string or a Color, and chains", () => {
		const mesh = new Mesh(0, 0, GEOM);
		expect(mesh.setTint("#ff8800")).toBe(mesh);
		expect(mesh.tint.toHex()).toEqual("#FF8800");
		mesh.setTint(new Color(18, 52, 86));
		expect(mesh.tint.toHex()).toEqual("#123456");
	});

	it("copies the Color rather than holding it", () => {
		// the same rule `tint`'s own setter follows: a caller that goes on
		// mutating what it passed must not steer this renderable
		const mesh = new Mesh(0, 0, GEOM);
		const shared = new Color(255, 0, 0);
		mesh.setTint(shared);
		shared.setColor(0, 255, 0);
		expect(mesh.tint.toHex()).toEqual("#FF0000");
	});

	it("is the tint setter, which now takes a string too", () => {
		// `setTint` delegates rather than repeating the setter's body, so the
		// two cannot drift; the property itself accepts both forms.
		const a = new Mesh(0, 0, GEOM);
		const b = new Mesh(0, 0, GEOM);
		a.setTint("#ff8800");
		b.tint = "#ff8800";
		expect(a.tint.toHex()).toEqual(b.tint.toHex());
		b.tint = new Color(1, 2, 3);
		expect(b.tint.toHex()).toEqual("#010203");
	});

	it("is inherited by every renderable, Mesh and Sprite3d included", () => {
		// `setTint` lives on `Renderable` and nothing overrides it, so every
		// subclass gets the one implementation. No glTF node ever reaches it:
		// that is `baseColorFactor`'s job, at construction or through
		// `setBaseColorFactor`.
		const mesh = new Mesh(0, 0, GEOM);
		const sprite3d = new Sprite3d(0, 0, {
			image: Renderer.createCanvas(8, 8),
			width: 8,
			height: 8,
		});
		for (const r of [mesh, sprite3d]) {
			expect(typeof r.setTint).toBe("function");
			expect(r.setTint("#336699")).toBe(r);
			expect(r.tint.toHex()).toEqual("#336699");
		}
	});

	it("setBaseColorFactor is the linear counterpart, after construction", () => {
		// the one material value that used to be construction-only, while
		// emissive, specular and shininess were all settable afterwards
		const built = new Mesh(0, 0, {
			...GEOM,
			baseColorFactor: [0.5, 0.25, 0.75],
		});
		const later = new Mesh(0, 0, GEOM);
		expect(later.setBaseColorFactor([0.5, 0.25, 0.75])).toBe(later);
		expect(later.tint.toHex()).toEqual(built.tint.toHex());
	});

	it("Sprite3d forwards baseColorFactor instead of dropping it", () => {
		// its constructor hands `Mesh` a built settings object, so anything
		// not named in that list is silently lost
		const lit = new Sprite3d(0, 0, {
			image: Renderer.createCanvas(8, 8),
			width: 8,
			height: 8,
			baseColorFactor: [0.5, 0.5, 0.5],
		});
		const plain = new Sprite3d(0, 0, {
			image: Renderer.createCanvas(8, 8),
			width: 8,
			height: 8,
		});
		expect(lit.tint.toHex()).toEqual(
			new Color().setLinear(0.5, 0.5, 0.5).toHex(),
		);
		expect(plain.tint.toHex()).toEqual("#FFFFFF");
	});

	it("marks the renderable dirty", () => {
		const mesh = new Mesh(0, 0, GEOM);
		mesh.isDirty = false;
		mesh.setTint("#123456");
		expect(mesh.isDirty).toBe(true);
	});
});
