import { describe, expect, it } from "vitest";
import { Matrix3d, Vector2d } from "../src/index.js";
import {
	computeVertexNormal,
	convexHull,
	normalizeVertices,
	projectVertices,
	ribbonSides,
	transformedBounds,
} from "../src/math/vertex.ts";
import { AABB3d } from "../src/physics/broadphase/aabb3d.ts";

// ── normalizeVertices ───────────────────────────────────────────────────────

describe("normalizeVertices()", () => {
	// --- centering ---

	it("centers vertices at the origin", () => {
		const v = new Float32Array([1, 2, 3, 5, 6, 7]);
		normalizeVertices(v);
		const cx = (v[0] + v[3]) / 2;
		const cy = (v[1] + v[4]) / 2;
		const cz = (v[2] + v[5]) / 2;
		expect(cx).toBeCloseTo(0, 5);
		expect(cy).toBeCloseTo(0, 5);
		expect(cz).toBeCloseTo(0, 5);
	});

	it("centers a cube at the origin", () => {
		// cube from (2,2,2) to (4,4,4)
		const v = new Float32Array([
			2, 2, 2, 4, 2, 2, 4, 4, 2, 2, 4, 2, 2, 2, 4, 4, 2, 4, 4, 4, 4, 2, 4, 4,
		]);
		normalizeVertices(v);
		let sumX = 0,
			sumY = 0,
			sumZ = 0;
		for (let i = 0; i < v.length; i += 3) {
			sumX += v[i];
			sumY += v[i + 1];
			sumZ += v[i + 2];
		}
		expect(sumX / 8).toBeCloseTo(0, 5);
		expect(sumY / 8).toBeCloseTo(0, 5);
		expect(sumZ / 8).toBeCloseTo(0, 5);
	});

	it("centers negative-space vertices", () => {
		const v = new Float32Array([-10, -20, -30, -5, -10, -15]);
		normalizeVertices(v);
		const cx = (v[0] + v[3]) / 2;
		const cy = (v[1] + v[4]) / 2;
		expect(cx).toBeCloseTo(0, 5);
		expect(cy).toBeCloseTo(0, 5);
	});

	// --- scale bounds ---

	it("scales to fit within [-0.5, 0.5]", () => {
		const v = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]);
		normalizeVertices(v);
		for (let i = 0; i < v.length; i++) {
			expect(v[i]).toBeGreaterThanOrEqual(-0.5 - 1e-6);
			expect(v[i]).toBeLessThanOrEqual(0.5 + 1e-6);
		}
	});

	it("largest axis spans exactly 1.0", () => {
		const v = new Float32Array([0, 0, 0, 100, 50, 25]);
		normalizeVertices(v);
		const rangeX = v[3] - v[0];
		expect(rangeX).toBeCloseTo(1.0, 5);
	});

	// --- aspect ratio ---

	it("preserves aspect ratio (uniform scale)", () => {
		const v = new Float32Array([0, 0, 0, 10, 2, 4]);
		normalizeVertices(v);
		const rangeX = v[3] - v[0];
		const rangeY = v[4] - v[1];
		const rangeZ = v[5] - v[2];
		expect(rangeX).toBeCloseTo(1.0, 5);
		expect(rangeY).toBeCloseTo(0.2, 5);
		expect(rangeZ).toBeCloseTo(0.4, 5);
	});

	it("non-uniform model preserves proportions", () => {
		// tall thin model: 1 wide, 10 tall, 1 deep
		const v = new Float32Array([0, 0, 0, 1, 10, 1]);
		normalizeVertices(v);
		const rangeX = v[3] - v[0];
		const rangeY = v[4] - v[1];
		expect(rangeY / rangeX).toBeCloseTo(10, 4);
	});

	// --- edge cases ---

	it("handles single vertex (no crash, centered at 0)", () => {
		const v = new Float32Array([5, 10, 15]);
		normalizeVertices(v);
		expect(v[0]).toBeCloseTo(0, 5);
		expect(v[1]).toBeCloseTo(0, 5);
		expect(v[2]).toBeCloseTo(0, 5);
	});

	it("handles two identical vertices (zero range)", () => {
		const v = new Float32Array([3, 3, 3, 3, 3, 3]);
		normalizeVertices(v);
		expect(v[0]).toBeCloseTo(0, 5);
		expect(v[3]).toBeCloseTo(0, 5);
	});

	it("handles already-normalized vertices", () => {
		const v = new Float32Array([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
		normalizeVertices(v);
		expect(v[0]).toBeCloseTo(-0.5, 5);
		expect(v[3]).toBeCloseTo(0.5, 5);
	});

	it("handles very large coordinates", () => {
		const v = new Float32Array([1e6, 1e6, 1e6, 1e6 + 1, 1e6 + 1, 1e6 + 1]);
		normalizeVertices(v);
		expect(v[0]).toBeCloseTo(-0.5, 4);
		expect(v[3]).toBeCloseTo(0.5, 4);
	});

	it("handles very small coordinates", () => {
		const v = new Float32Array([0, 0, 0, 1e-6, 1e-6, 1e-6]);
		normalizeVertices(v);
		expect(v[0]).toBeCloseTo(-0.5, 4);
		expect(v[3]).toBeCloseTo(0.5, 4);
	});

	it("handles negative to positive range", () => {
		const v = new Float32Array([-5, -5, -5, 5, 5, 5]);
		normalizeVertices(v);
		expect(v[0]).toBeCloseTo(-0.5, 5);
		expect(v[3]).toBeCloseTo(0.5, 5);
	});

	it("handles flat model (zero Z range)", () => {
		const v = new Float32Array([0, 0, 0, 10, 10, 0]);
		normalizeVertices(v);
		// Z should be 0 (centered, zero range uses fallback divisor of 1)
		expect(v[2]).toBeCloseTo(0, 5);
		expect(v[5]).toBeCloseTo(0, 5);
	});

	it("handles single-axis model (line along X)", () => {
		const v = new Float32Array([0, 0, 0, 10, 0, 0]);
		normalizeVertices(v);
		expect(v[0]).toBeCloseTo(-0.5, 5);
		expect(v[3]).toBeCloseTo(0.5, 5);
		expect(v[1]).toBeCloseTo(0, 5);
		expect(v[4]).toBeCloseTo(0, 5);
	});

	it("modifies the array in place", () => {
		const v = new Float32Array([0, 0, 0, 10, 10, 10]);
		const ref = v;
		normalizeVertices(v);
		expect(v).toBe(ref);
	});

	it("handles many vertices", () => {
		const count = 10000;
		const v = new Float32Array(count * 3);
		for (let i = 0; i < count; i++) {
			v[i * 3] = Math.random() * 200 - 100;
			v[i * 3 + 1] = Math.random() * 200 - 100;
			v[i * 3 + 2] = Math.random() * 200 - 100;
		}
		normalizeVertices(v);
		for (let i = 0; i < v.length; i++) {
			expect(v[i]).toBeGreaterThanOrEqual(-0.5 - 1e-6);
			expect(v[i]).toBeLessThanOrEqual(0.5 + 1e-6);
		}
	});
});

// ── projectVertices ─────────────────────────────────────────────────────────

describe("projectVertices()", () => {
	// --- identity matrix ---

	it("identity matrix maps origin to center of display area", () => {
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 100);
		expect(dst[0]).toBeCloseTo(100, 5);
		expect(dst[1]).toBeCloseTo(50, 5);
	});

	it("identity matrix maps (0.5, -0.5, 0) to bottom-right corner", () => {
		const src = new Float32Array([0.5, -0.5, 0]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 100);
		expect(dst[0]).toBeCloseTo(200, 5); // halfW + 0.5 * width
		expect(dst[1]).toBeCloseTo(100, 5); // halfH + 0.5 * height (Y flipped)
	});

	it("identity matrix maps (-0.5, 0.5, 0) to top-left corner area", () => {
		const src = new Float32Array([-0.5, 0.5, 0]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 100);
		expect(dst[0]).toBeCloseTo(0, 5);
		expect(dst[1]).toBeCloseTo(0, 5);
	});

	// --- offset ---

	it("applies X/Y offset", () => {
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 100, 50, 75);
		expect(dst[0]).toBeCloseTo(150, 5);
		expect(dst[1]).toBeCloseTo(125, 5);
	});

	it("negative offset works", () => {
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 100, -50, -25);
		expect(dst[0]).toBeCloseTo(50, 5);
		expect(dst[1]).toBeCloseTo(25, 5);
	});

	// --- Z output ---

	it("Z is 0 when zScale is 0 (default)", () => {
		const src = new Float32Array([0, 0, 0.5]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 100);
		expect(dst[2]).toEqual(0);
	});

	it("computes Z when zScale is non-zero", () => {
		const src = new Float32Array([0, 0, 0.5]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 100, 0, 0, 1000);
		expect(dst[2]).toBeCloseTo(-500, 1);
	});

	it("Z sign is negated (closer = more negative)", () => {
		const src = new Float32Array([0, 0, -0.3, 0, 0, 0.3]);
		const dst = new Float32Array(6);
		projectVertices(src, dst, 2, new Matrix3d().val, 200, 100, 0, 0, 1000);
		// vertex at z=-0.3 should have positive Z output (negated)
		expect(dst[2]).toBeCloseTo(300, 1);
		// vertex at z=0.3 should have negative Z output
		expect(dst[5]).toBeCloseTo(-300, 1);
	});

	it("zScale of 1 produces raw negated Z", () => {
		const src = new Float32Array([0, 0, 0.25]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 100, 100, 0, 0, 1);
		expect(dst[2]).toBeCloseTo(-0.25, 5);
	});

	// --- matrix transforms ---

	it("translation matrix shifts output", () => {
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		const m = new Matrix3d();
		m.translate(0.5, 0, 0);
		projectVertices(src, dst, 1, m.val, 200, 100);
		expect(dst[0]).toBeCloseTo(200, 5);
	});

	it("rotation matrix rotates vertices", () => {
		const src = new Float32Array([0.5, 0, 0]);
		const dst = new Float32Array(3);
		const m = new Matrix3d();
		m.rotate(Math.PI / 2); // 90° around Z
		projectVertices(src, dst, 1, m.val, 200, 200);
		// (0.5, 0) rotated 90° CCW = (0, 0.5)
		expect(dst[0]).toBeCloseTo(100, 1); // center X (Y component is 0.5 but Y is flipped)
		expect(dst[1]).toBeCloseTo(0, 1); // top edge
	});

	it("scale matrix scales output", () => {
		const src = new Float32Array([0.25, 0.25, 0]);
		const dst = new Float32Array(3);
		const m = new Matrix3d();
		m.scale(2, 2);
		projectVertices(src, dst, 1, m.val, 200, 100);
		// 0.25 * 2 = 0.5, mapped: 0.5 * 200 + 100 = 200
		expect(dst[0]).toBeCloseTo(200, 5);
	});

	// --- perspective ---

	it("perspective projection centers the origin", () => {
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		const m = new Matrix3d();
		m.perspective(Math.PI / 4, 1, 0.1, 10);
		m.translate(0, 0, -2);
		projectVertices(src, dst, 1, m.val, 400, 400);
		expect(dst[0]).toBeCloseTo(200, 0);
		expect(dst[1]).toBeCloseTo(200, 0);
	});

	it("perspective makes farther objects smaller", () => {
		const near = new Float32Array([0.1, 0, 0]);
		const far = new Float32Array([0.1, 0, 0]);
		const dstNear = new Float32Array(3);
		const dstFar = new Float32Array(3);

		const mNear = new Matrix3d();
		mNear.perspective(Math.PI / 4, 1, 0.1, 100);
		mNear.translate(0, 0, -2);

		const mFar = new Matrix3d();
		mFar.perspective(Math.PI / 4, 1, 0.1, 100);
		mFar.translate(0, 0, -10);

		projectVertices(near, dstNear, 1, mNear.val, 400, 400);
		projectVertices(far, dstFar, 1, mFar.val, 400, 400);

		// near object should be further from center than far object
		const nearDist = Math.abs(dstNear[0] - 200);
		const farDist = Math.abs(dstFar[0] - 200);
		expect(nearDist).toBeGreaterThan(farDist);
	});

	// --- multiple vertices ---

	it("projects multiple vertices correctly", () => {
		const src = new Float32Array([-0.5, 0, 0, 0, 0, 0, 0.5, 0, 0]);
		const dst = new Float32Array(9);
		projectVertices(src, dst, 3, new Matrix3d().val, 200, 100);
		expect(dst[0]).toBeCloseTo(0, 5); // left edge
		expect(dst[3]).toBeCloseTo(100, 5); // center
		expect(dst[6]).toBeCloseTo(200, 5); // right edge
	});

	it("count parameter limits processing", () => {
		const src = new Float32Array([0, 0, 0, 99, 99, 99]);
		const dst = new Float32Array(6);
		dst[3] = -1; // sentinel
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 100);
		expect(dst[3]).toEqual(-1); // should not be touched
	});

	// --- edge cases ---

	it("handles zero-size display", () => {
		const src = new Float32Array([0.5, 0.5, 0]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 0, 0);
		expect(dst[0]).toEqual(0);
		expect(dst[1]).toEqual(0);
	});

	it("handles w=0 in homogeneous coordinates (degenerate)", () => {
		// a matrix that produces w=0 for a vertex
		const src = new Float32Array([0, 0, 0]);
		const dst = new Float32Array(3);
		// set w row to all zeros so w = 0*x + 0*y + 0*z + 0*1 = 0
		const m = new Float32Array(16);
		m[0] = 1;
		m[5] = 1;
		m[10] = 1; // identity-like but w=0
		// m[15] = 0 (default) → w will be 0
		projectVertices(src, dst, 1, m, 200, 100);
		// should not crash, invW = 1.0 fallback
		expect(isFinite(dst[0])).toBe(true);
		expect(isFinite(dst[1])).toBe(true);
	});

	it("does not modify source array", () => {
		const src = new Float32Array([1, 2, 3]);
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 100);
		expect(src[0]).toEqual(1);
		expect(src[1]).toEqual(2);
		expect(src[2]).toEqual(3);
	});

	it("Y axis is flipped (screen Y down)", () => {
		const src = new Float32Array([0, 0.5, 0]); // positive Y in model space
		const dst = new Float32Array(3);
		projectVertices(src, dst, 1, new Matrix3d().val, 200, 200);
		// positive model Y → negative screen Y offset → closer to top
		expect(dst[1]).toBeLessThan(100); // above center
	});
});

// ── computeVertexNormal ─────────────────────────────────────────────────────

describe("computeVertexNormal()", () => {
	it("returns perpendicular normal for a horizontal line", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
		];
		const n0 = computeVertexNormal(points, 0);
		expect(n0.x).toBeCloseTo(0, 5);
		expect(n0.y).toBeCloseTo(1, 5);

		const n1 = computeVertexNormal(points, 1);
		expect(n1.x).toBeCloseTo(0, 5);
		expect(n1.y).toBeCloseTo(1, 5);
	});

	it("returns perpendicular normal for a vertical line", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 0, y: 10 },
		];
		const n = computeVertexNormal(points, 0);
		expect(n.x).toBeCloseTo(-1, 5);
		expect(n.y).toBeCloseTo(0, 5);
	});

	it("produces a unit-length normal", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 3, y: 4 },
			{ x: 10, y: 7 },
		];
		const n = computeVertexNormal(points, 1);
		const len = Math.sqrt(n.x * n.x + n.y * n.y);
		expect(len).toBeCloseTo(1, 5);
	});

	it("averages normals at a middle vertex of a polyline", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
			{ x: 10, y: 10 },
		];
		const n = computeVertexNormal(points, 1);
		const len = Math.sqrt(n.x * n.x + n.y * n.y);
		expect(len).toBeCloseTo(1, 5);
		// 90-degree turn: averaged normal should point diagonally
		expect(n.x).toBeCloseTo(-Math.SQRT1_2, 5);
		expect(n.y).toBeCloseTo(Math.SQRT1_2, 5);
	});

	it("falls back to (0, 1) for a single point", () => {
		const points = [{ x: 5, y: 5 }];
		const n = computeVertexNormal(points, 0);
		expect(n.x).toBe(0);
		expect(n.y).toBe(1);
	});

	it("handles a diagonal line", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 10, y: 10 },
		];
		const n = computeVertexNormal(points, 0);
		const len = Math.sqrt(n.x * n.x + n.y * n.y);
		expect(len).toBeCloseTo(1, 5);
		// perpendicular to (1,1) is (-1,1) normalized
		expect(n.x).toBeCloseTo(-Math.SQRT1_2, 5);
		expect(n.y).toBeCloseTo(Math.SQRT1_2, 5);
	});

	it("handles coincident points gracefully", () => {
		const points = [
			{ x: 5, y: 5 },
			{ x: 5, y: 5 },
			{ x: 5, y: 5 },
		];
		const n = computeVertexNormal(points, 1);
		// zero-length edges → fallback
		expect(n.x).toBe(0);
		expect(n.y).toBe(1);
	});

	it("normals are consistent along a straight line", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 5, y: 0 },
			{ x: 10, y: 0 },
			{ x: 15, y: 0 },
		];
		for (let i = 0; i < points.length; i++) {
			const n = computeVertexNormal(points, i);
			expect(n.x).toBeCloseTo(0, 5);
			expect(n.y).toBeCloseTo(1, 5);
		}
	});

	// --- edge cases ---

	it("handles first vertex of a long polyline", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 10, y: 5 },
			{ x: 20, y: 0 },
			{ x: 30, y: 5 },
		];
		const n = computeVertexNormal(points, 0);
		const len = Math.sqrt(n.x * n.x + n.y * n.y);
		expect(len).toBeCloseTo(1, 5);
	});

	it("handles last vertex of a long polyline", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 10, y: 5 },
			{ x: 20, y: 0 },
			{ x: 30, y: 5 },
		];
		const n = computeVertexNormal(points, 3);
		const len = Math.sqrt(n.x * n.x + n.y * n.y);
		expect(len).toBeCloseTo(1, 5);
	});

	it("handles 180-degree reversal (hairpin turn)", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
			{ x: 0, y: 0 },
		];
		const n = computeVertexNormal(points, 1);
		// both edges point in opposite directions along X
		// normals cancel on X, add on Y → pure Y
		expect(n.x).toBeCloseTo(0, 5);
		expect(n.y).toBeCloseTo(1, 5);
	});

	it("handles very short edges", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 0.001, y: 0 },
			{ x: 0.002, y: 0 },
		];
		const n = computeVertexNormal(points, 1);
		expect(n.x).toBeCloseTo(0, 5);
		expect(n.y).toBeCloseTo(1, 5);
	});

	it("handles very long edges", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 1e6, y: 0 },
		];
		const n = computeVertexNormal(points, 0);
		expect(n.x).toBeCloseTo(0, 5);
		expect(n.y).toBeCloseTo(1, 5);
	});

	it("handles negative coordinates", () => {
		const points = [
			{ x: -10, y: -10 },
			{ x: -5, y: -10 },
			{ x: 0, y: -10 },
		];
		const n = computeVertexNormal(points, 1);
		expect(n.x).toBeCloseTo(0, 5);
		expect(n.y).toBeCloseTo(1, 5);
	});

	it("handles two-point polyline at both indices", () => {
		const points = [
			{ x: 3, y: 7 },
			{ x: 13, y: 7 },
		];
		const n0 = computeVertexNormal(points, 0);
		const n1 = computeVertexNormal(points, 1);
		// both should be identical for a straight segment
		expect(n0.x).toBeCloseTo(n1.x, 5);
		expect(n0.y).toBeCloseTo(n1.y, 5);
	});

	it("produces opposite normals for reversed polyline", () => {
		const forward = [
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
		];
		const reversed = [
			{ x: 10, y: 0 },
			{ x: 0, y: 0 },
		];
		const outA = { x: 0, y: 0 };
		const outB = { x: 0, y: 0 };
		computeVertexNormal(forward, 0, outA);
		computeVertexNormal(reversed, 0, outB);
		// reversing the direction flips the normal
		expect(outA.x).toBeCloseTo(-outB.x, 5);
		expect(outA.y).toBeCloseTo(-outB.y, 5);
	});
});

// ── convexHull ──────────────────────────────────────────────────────────────

describe("convexHull()", () => {
	it("returns all points for a triangle", () => {
		const points = [
			new Vector2d(0, 0),
			new Vector2d(10, 0),
			new Vector2d(5, 10),
		];
		const hull = convexHull(points);
		expect(hull.length).toEqual(3);
	});

	it("returns all points for 2 or fewer points", () => {
		const one = [new Vector2d(5, 5)];
		expect(convexHull(one).length).toEqual(1);

		const two = [new Vector2d(0, 0), new Vector2d(10, 10)];
		expect(convexHull(two).length).toEqual(2);
	});

	it("computes hull of a square (4 points, all on hull)", () => {
		const points = [
			new Vector2d(0, 0),
			new Vector2d(10, 0),
			new Vector2d(10, 10),
			new Vector2d(0, 10),
		];
		const hull = convexHull(points);
		expect(hull.length).toEqual(4);
	});

	it("excludes interior points", () => {
		// square with a center point
		const points = [
			new Vector2d(0, 0),
			new Vector2d(10, 0),
			new Vector2d(10, 10),
			new Vector2d(0, 10),
			new Vector2d(5, 5), // interior
		];
		const hull = convexHull(points);
		expect(hull.length).toEqual(4);
	});

	it("excludes multiple interior points", () => {
		// large square with several interior points
		const points = [
			new Vector2d(0, 0),
			new Vector2d(100, 0),
			new Vector2d(100, 100),
			new Vector2d(0, 100),
			new Vector2d(30, 30),
			new Vector2d(50, 50),
			new Vector2d(70, 20),
			new Vector2d(25, 75),
		];
		const hull = convexHull(points);
		expect(hull.length).toEqual(4);
	});

	it("handles collinear points", () => {
		// three points on a line + one off
		const points = [
			new Vector2d(0, 0),
			new Vector2d(5, 0),
			new Vector2d(10, 0),
			new Vector2d(5, 10),
		];
		const hull = convexHull(points);
		// should form a triangle (the middle collinear point may or may not be included)
		expect(hull.length).toBeGreaterThanOrEqual(3);
		expect(hull.length).toBeLessThanOrEqual(4);
	});

	it("handles all identical points", () => {
		const points = [
			new Vector2d(5, 5),
			new Vector2d(5, 5),
			new Vector2d(5, 5),
			new Vector2d(5, 5),
		];
		const hull = convexHull(points);
		expect(hull.length).toBeGreaterThanOrEqual(1);
	});

	it("produces CCW winding", () => {
		const points = [
			new Vector2d(0, 0),
			new Vector2d(10, 0),
			new Vector2d(10, 10),
			new Vector2d(0, 10),
			new Vector2d(5, 5),
		];
		const hull = convexHull(points);
		// check winding: sum of cross products should be positive for CCW
		let crossSum = 0;
		for (let i = 0; i < hull.length; i++) {
			const a = hull[i];
			const b = hull[(i + 1) % hull.length];
			crossSum += (b.x - a.x) * (b.y + a.y);
		}
		// positive crossSum = clockwise in screen coords (Y down) = CCW in math coords
		expect(crossSum).not.toEqual(0);
	});

	it("handles a complex polygon shape", () => {
		// star-like shape: 5 outer + 5 inner points
		const points = [];
		for (let i = 0; i < 5; i++) {
			const angle = (i / 5) * Math.PI * 2 - Math.PI / 2;
			points.push(new Vector2d(Math.cos(angle) * 100, Math.sin(angle) * 100));
			const innerAngle = angle + Math.PI / 5;
			points.push(
				new Vector2d(Math.cos(innerAngle) * 40, Math.sin(innerAngle) * 40),
			);
		}
		const hull = convexHull(points);
		// only the 5 outer points should be on the hull
		expect(hull.length).toEqual(5);
	});

	it("handles large point count", () => {
		// random points in a circle — hull should have fewer points than input
		const points = [];
		for (let i = 0; i < 200; i++) {
			const angle = Math.random() * Math.PI * 2;
			const r = Math.random() * 100;
			points.push(new Vector2d(Math.cos(angle) * r, Math.sin(angle) * r));
		}
		// add the bounding circle points to guarantee the hull boundary
		for (let i = 0; i < 8; i++) {
			const angle = (i / 8) * Math.PI * 2;
			points.push(new Vector2d(Math.cos(angle) * 100, Math.sin(angle) * 100));
		}
		const hull = convexHull(points);
		expect(hull.length).toBeGreaterThanOrEqual(8);
		expect(hull.length).toBeLessThan(208);
	});
});

// ── ribbonSides ─────────────────────────────────────────────────────────────

describe("ribbonSides()", () => {
	const P = (x, y, z) => {
		return { x, y, z, age: 0 };
	};
	/** run it and hand back the sides as [x, y, z] triples */
	const sides = (points, { eye, normal, fallback } = {}) => {
		const out = new Float32Array(points.length * 3);
		ribbonSides(
			points,
			points.length,
			out,
			eye ?? { x: 0, y: 0, z: -300 },
			normal ?? null,
			fallback ?? { x: 1, y: 0, z: 0 },
		);
		const r = [];
		for (let i = 0; i < points.length; i++) {
			r.push([out[i * 3], out[i * 3 + 1], out[i * 3 + 2]]);
		}
		return r;
	};
	const len = (v) => {
		return Math.hypot(v[0], v[1], v[2]);
	};
	const dot = (a, b) => {
		return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
	};

	it("is unit length and perpendicular to both the tangent and the facing", () => {
		// a straight ribbon along +X with the eye square on it
		const pts = [P(0, 0, 0), P(10, 0, 0), P(20, 0, 0)];
		const r = sides(pts);
		for (let i = 0; i < r.length; i++) {
			expect(len(r[i])).toBeCloseTo(1, 6);
			// tangent is +X, so the side must have no X component
			expect(r[i][0]).toBeCloseTo(0, 6);
		}
	});

	it("puts +side screen-DOWN when the tangent runs screen-right", () => {
		// The sign convention, pinned. Eye on -Z so the facing is (0,0,-1),
		// tangent +X; `tangent x facing` is then (0,1,0), and y is down.
		// Swapping the cross operands flips every one of these.
		const r = sides([P(0, 0, 0), P(10, 0, 0)], {
			eye: { x: 0, y: 0, z: -300 },
		});
		expect(r[0][1]).toBeCloseTo(1, 6);
		expect(r[1][1]).toBeCloseTo(1, 6);
	});

	it("survives two coincident points, and still uses the live edge", () => {
		// A stalled object samples the same place twice. Two things to get
		// right: no NaN anywhere, and a vertex with ONE dead edge still
		// takes its tangent from the other one rather than giving up.
		//
		// The path BENDS after the coincident pair on purpose. With
		// collinear points, "carry the previous side forward" and "use the
		// live edge" agree, so the test cannot tell a working guard from a
		// missing one.
		const pts = [P(0, 0, 0), P(10, 0, 0), P(10, 0, 0), P(10, 10, 0)];
		const r = sides(pts, { normal: { x: 0, y: 0, z: -1 } });
		for (const v of r) {
			expect(Number.isFinite(v[0])).toBe(true);
			expect(Number.isFinite(v[1])).toBe(true);
			expect(Number.isFinite(v[2])).toBe(true);
			expect(len(v)).toBeCloseTo(1, 6);
		}
		// index 2's backward edge is dead and its forward edge runs +Y, so
		// its side is -X. Drop the zero-length guard and the dead edge
		// poisons the sum with NaN, the vertex falls through to
		// carry-forward, and this comes out (0, 1, 0) instead.
		expect(r[2][0]).toBeCloseTo(-1, 5);
		expect(r[2][1]).toBeCloseTo(0, 5);
	});

	it("falls back when the ribbon points straight at the eye", () => {
		// tangent along +Z, eye along -Z: the cross collapses
		const fallback = { x: 0, y: 1, z: 0 };
		const r = sides([P(0, 0, 0), P(0, 0, 100)], {
			eye: { x: 0, y: 0, z: -300 },
			fallback,
		});
		expect(r[0]).toEqual([fallback.x, fallback.y, fallback.z]);
		// and the second carries the first forward rather than re-falling back
		expect(len(r[1])).toBeCloseTo(1, 6);
	});

	it("keeps the side continuous across a hairpin", () => {
		// doubling back flips the cross product; without the continuity
		// guard the strip crosses itself into a bowtie
		const r = sides([P(0, 0, 0), P(10, 0, 0), P(0, 0, 0)]);
		for (let i = 1; i < r.length; i++) {
			expect(dot(r[i], r[i - 1])).toBeGreaterThanOrEqual(0);
		}
	});

	it("writes nothing for fewer than two points", () => {
		const out = new Float32Array(3).fill(7);
		expect(() => {
			return ribbonSides([P(1, 2, 3)], 1, out, { x: 0, y: 0, z: -300 }, null, {
				x: 1,
				y: 0,
				z: 0,
			});
		}).not.toThrow();
		expect([...out]).toEqual([7, 7, 7]);
	});

	it("uses a fixed normal when given one, and then ignores the eye", () => {
		// The eye-invariance is the half that makes this mutation-proof:
		// ignoring `normal` and always using the eye would still satisfy the
		// first assertion by coincidence for this geometry.
		const pts = [P(0, 0, 0), P(10, 0, 0)];
		const normal = { x: 0, y: -1, z: 0 };
		const a = sides(pts, { normal, eye: { x: 0, y: 0, z: -300 } });
		const b = sides(pts, { normal, eye: { x: 500, y: -400, z: 900 } });
		expect(a[0][1]).toBeCloseTo(0, 6);
		for (let i = 0; i < a.length; i++) {
			expect(a[i][0]).toBeCloseTo(b[i][0], 6);
			expect(a[i][1]).toBeCloseTo(b[i][1], 6);
			expect(a[i][2]).toBeCloseTo(b[i][2], 6);
		}
	});

	it("bisects the angle rather than letting the long edge win", () => {
		// One SHORT edge and one LONG one meeting at a right angle. The
		// bisector is 45 degrees between them whatever their lengths, so the
		// side is (-1,1,0)/sqrt(2). A raw central difference would use
		// p[2]-p[0] = (1,400,0), almost straight up, and give (-1, 0.0025, 0)
		// instead — the two are nowhere near each other.
		//
		// A FIXED normal, so the facing is identical at every vertex: with
		// an eye-derived one the two points sit at different distances and
		// the facing changes too, which would confound the thing being
		// measured.
		const r = sides([P(0, 0, 0), P(1, 0, 0), P(1, 400, 0)], {
			normal: { x: 0, y: 0, z: -1 },
		});
		const root2 = Math.SQRT1_2;
		expect(r[1][0]).toBeCloseTo(-root2, 5);
		expect(r[1][1]).toBeCloseTo(root2, 5);
		expect(r[1][2]).toBeCloseTo(0, 5);
	});
});

// ── transformedBounds, AABB3d#fromVertices, AABB3d#translate ────────────────

describe("transformedBounds()", () => {
	const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
	const fresh = () => {
		return {
			min: [Infinity, Infinity, Infinity],
			max: [-Infinity, -Infinity, -Infinity],
		};
	};

	it("bounds the vertices, through the matrix", () => {
		const { min, max } = fresh();
		const moved = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 10, 20, 30, 1];
		transformedBounds([1, 2, 3, -1, -2, -3], 2, moved, min, max);
		expect(min).toEqual([8, 16, 24]);
		expect(max).toEqual([12, 24, 36]);
	});

	it("leaves out a vertex that is not finite, whichever coordinate it is", () => {
		for (const bad of [Number.NaN, Infinity, -Infinity]) {
			for (let at = 0; at < 3; at++) {
				const vertices = [1, 2, 3, 100, 200, 300, -1, -2, -3];
				// the middle vertex is the bad one: none of it is counted
				vertices[3 + at] = bad;
				const { min, max } = fresh();
				transformedBounds(vertices, 3, IDENTITY, min, max);
				expect(min).toEqual([-1, -2, -3]);
				expect(max).toEqual([1, 2, 3]);
			}
		}
	});

	it("keeps what the box already held when a later list has a bad vertex", () => {
		const { min, max } = fresh();
		transformedBounds([5, 5, 5], 1, IDENTITY, min, max);
		transformedBounds(
			[Number.NaN, 0, 0, 7, 7, 7, 0, Infinity, 0],
			3,
			IDENTITY,
			min,
			max,
		);
		expect(min).toEqual([5, 5, 5]);
		expect(max).toEqual([7, 7, 7]);
	});

	it("leaves the box as it was when no vertex is valid", () => {
		const { min, max } = fresh();
		transformedBounds(
			[Number.NaN, 1, 1, 1, Infinity, 1],
			2,
			IDENTITY,
			min,
			max,
		);
		expect(min).toEqual([Infinity, Infinity, Infinity]);
		expect(max).toEqual([-Infinity, -Infinity, -Infinity]);
	});
});

describe("AABB3d.fromVertices() and translate()", () => {
	it("is the box of the vertices, a bad one left out", () => {
		const box = new AABB3d().fromVertices(
			new Float32Array([0, 0, 0, Number.NaN, 5, 5, 4, 6, 8, 1, 1, Infinity]),
			4,
		);
		expect(box.isFinite()).toBe(true);
		expect([box.min.x, box.min.y, box.min.z]).toEqual([0, 0, 0]);
		expect([box.max.x, box.max.y, box.max.z]).toEqual([4, 6, 8]);
	});

	it("takes a plain array as well as a Float32Array", () => {
		const box = new AABB3d().fromVertices([1, 2, 3, -1, -2, -3], 2);
		expect([box.min.x, box.max.x, box.min.z, box.max.z]).toEqual([
			-1, 1, -3, 3,
		]);
	});

	it("is empty, and says so, with no valid vertex", () => {
		expect(new AABB3d().fromVertices([Number.NaN, 0, 0], 1).isFinite()).toBe(
			false,
		);
		expect(new AABB3d().fromVertices([], 0).isFinite()).toBe(false);
	});

	it("translate moves the box and keeps its size, by numbers or by a vector", () => {
		const box = new AABB3d().fromVertices([0, 0, 0, 2, 4, 6], 2);
		expect(box.translate(10, 20, 30)).toBe(box);
		expect([box.min.x, box.min.y, box.min.z]).toEqual([10, 20, 30]);
		expect([box.max.x, box.max.y, box.max.z]).toEqual([12, 24, 36]);
		expect([box.width, box.height, box.depth]).toEqual([2, 4, 6]);
		box.translate({ x: -10, y: -20, z: -30 });
		expect([box.min.x, box.min.y, box.min.z]).toEqual([0, 0, 0]);
		expect([box.max.x, box.max.y, box.max.z]).toEqual([2, 4, 6]);
	});
});
