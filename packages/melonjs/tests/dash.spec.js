import { describe, expect, it } from "vitest";
import { dashPath } from "../src/video/utils/dash.js";

/** a line from one point to another, dashed */
const dashLine = (x0, y0, x1, y1, pattern) => {
	const pts = [
		{ x: x0, y: y0 },
		{ x: x1, y: y1 },
	];
	// the points are only valid until the next call
	return dashPath(pts, pattern).points.map(({ x, y }) => {
		return { x, y };
	});
};

describe("dash utilities", () => {
	describe("a single line", () => {
		it("should return the full line for empty pattern", () => {
			const result = dashLine(0, 0, 100, 0, []);
			expect(result.length).toEqual(2);
			expect(result[0].x).toEqual(0);
			expect(result[1].x).toEqual(100);
		});

		it("should split a horizontal line into dash segments", () => {
			const result = dashLine(0, 0, 100, 0, [20, 10]);
			// 0-20 on, 20-30 off, 30-50 on, 50-60 off, 60-80 on, 80-90 off, 90-100 on
			// = 4 visible segments * 2 points = 8 points
			expect(result.length).toEqual(8);
		});

		it("should draw nothing for a zero-length line, as a canvas does", () => {
			const result = dashLine(50, 50, 50, 50, [10, 5]);
			expect(result.length).toEqual(0);
		});

		it("should return full line for all-zero pattern", () => {
			const result = dashLine(0, 0, 100, 0, [0, 0]);
			expect(result.length).toEqual(2);
		});

		it("should handle diagonal line", () => {
			const result = dashLine(0, 0, 100, 100, [20, 10]);
			expect(result.length).toBeGreaterThan(0);
			// all points should have matching x and y (45 degree line)
			for (const pt of result) {
				expect(pt.x).toBeCloseTo(pt.y, 5);
			}
		});

		it("should handle single dash longer than line", () => {
			const result = dashLine(0, 0, 50, 0, [100, 10]);
			// dash is longer than line, so entire line is visible
			expect(result.length).toEqual(2);
			expect(result[0].x).toEqual(0);
			expect(result[1].x).toEqual(50);
		});

		it("should handle gap longer than remaining line", () => {
			const result = dashLine(0, 0, 30, 0, [10, 100]);
			// 0-10 on, then gap covers rest
			expect(result.length).toEqual(2);
			expect(result[0].x).toEqual(0);
			expect(result[1].x).toEqual(10);
		});
	});

	describe("dashPath", () => {
		it("should carry dash state across connected segments", () => {
			// two segments: (0,0)-(50,0) and (50,0)-(100,0) = one continuous 100px line
			const pts = [
				{ x: 0, y: 0 },
				{ x: 50, y: 0 },
				{ x: 50, y: 0 },
				{ x: 100, y: 0 },
			];
			const result = dashPath(pts, [30, 20]).points;
			// 0-30 on, 30-50 off, 50-60 still off (10 remaining), 60-90 on, 90-100 off partial
			// = 2 visible segments * 2 points = 4 points
			expect(result.length).toEqual(4);
		});

		it("should produce same result as single segment for continuous line", () => {
			const singleSeg = dashLine(0, 0, 100, 0, [30, 20]);
			// split into two halves
			const pts = [
				{ x: 0, y: 0 },
				{ x: 50, y: 0 },
				{ x: 50, y: 0 },
				{ x: 100, y: 0 },
			];
			const multiSeg = dashPath(pts, [30, 20]).points;
			expect(multiSeg.length).toEqual(singleSeg.length);
		});

		it("should return original points for all-zero pattern", () => {
			const pts = [
				{ x: 0, y: 0 },
				{ x: 100, y: 0 },
			];
			const result = dashPath(pts, [0, 0]).points;
			expect(result.length).toEqual(2);
		});

		it("should handle empty points array", () => {
			const result = dashPath([], [10, 5]).points;
			expect(result.length).toEqual(0);
		});

		it("should not emit zero-length segments with zero dash values", () => {
			const pts = [
				{ x: 0, y: 0 },
				{ x: 100, y: 0 },
			];
			const result = dashPath(pts, [0, 10, 5, 10]).points;
			// verify no zero-length segments (start === end)
			for (let i = 0; i < result.length - 1; i += 2) {
				const dx = result[i + 1].x - result[i].x;
				const dy = result[i + 1].y - result[i].y;
				const len = Math.sqrt(dx * dx + dy * dy);
				expect(len).toBeGreaterThan(0);
			}
		});
		it("should handle negative values in pattern defensively", () => {
			const pts = [
				{ x: 0, y: 0 },
				{ x: 100, y: 0 },
			];
			// negative values should not cause backward movement
			const result = dashPath(pts, [-5, 10, 5, 10]).points;
			for (let i = 0; i < result.length - 1; i += 2) {
				// all x coordinates should be within [0, 100]
				expect(result[i].x).toBeGreaterThanOrEqual(0);
				expect(result[i + 1].x).toBeLessThanOrEqual(100);
				// end should be >= start (no backward segments)
				expect(result[i + 1].x).toBeGreaterThanOrEqual(result[i].x);
			}
		});

		it("should not infinite loop when skipping consecutive zero entries", () => {
			const pts = [
				{ x: 0, y: 0 },
				{ x: 100, y: 0 },
			];
			// pattern with multiple consecutive zeros followed by a visible dash
			expect(() => {
				dashPath(pts, [10, 0, 0, 5]);
			}).not.toThrow();
			const result = dashPath(pts, [10, 0, 0, 5]).points;
			// should produce segments without hanging
			expect(result.length).toBeGreaterThan(0);
		});

		const SQUARE = [
			[0, 0],
			[10, 0],
			[10, 10],
			[0, 10],
			[0, 0],
		];
		/** the pairs of points of a line through these */
		const line = (points, dx = 0) => {
			return points.slice(1).flatMap(([x, y], i) => {
				return [
					{ x: points[i][0] + dx, y: points[i][1] },
					{ x: x + dx, y },
				];
			});
		};
		const lengthOf = (a, b) => {
			return Math.hypot(b.x - a.x, b.y - a.y);
		};

		it("starts again with each sub-path", () => {
			const pts = [...line(SQUARE), ...line(SQUARE, 50)];
			// 40 around, and the pattern is 15: the second would start in a gap
			const { points } = dashPath(pts, [9, 6], [8]);
			const half = points.length / 2;
			expect(Number.isInteger(half)).toBe(true);
			for (let i = 0; i < half; i++) {
				expect(points[half + i].x).toBeCloseTo(points[i].x + 50);
				expect(points[half + i].y).toBeCloseTo(points[i].y);
			}
		});

		it("starts again after an outline that was closed", () => {
			const pts = [...line(SQUARE), { x: 0, y: 0 }, { x: -20, y: 0 }];
			const { points } = dashPath(pts, [9, 6], [], [0, 8]);
			expect(points.at(-4)).toEqual({ x: 0, y: 0 });
			expect(points.at(-3).x).toBeCloseTo(-9);
		});

		it("the last dash of a closed outline goes on into the first", () => {
			// 40 around: dashes over 0-6, 12-18, 24-30 and 36-40
			const { points, closed } = dashPath(line(SQUARE), [6, 6], [], [0, 8]);
			expect(closed).toEqual([]);
			expect(points[0]).toEqual({ x: 0, y: 4 });
			expect(points[1]).toEqual({ x: 0, y: 0 });
			expect(points[2]).toEqual({ x: 0, y: 0 });
			expect(points[3]).toEqual({ x: 6, y: 0 });
			let length = 0;
			for (let i = 0; i < points.length; i += 2) {
				length += lengthOf(points[i], points[i + 1]);
			}
			expect(length).toBeCloseTo(6 + 6 + 6 + 4);
			// one that was not closed starts with its first dash
			expect(dashPath(line(SQUARE), [6, 6]).points[0]).toEqual({ x: 0, y: 0 });
		});

		it("an outline shorter than a dash is still closed", () => {
			const pts = [
				...line([
					[0, 0],
					[5, 0],
				]),
				...line(SQUARE, 20),
			];
			const { points, closed } = dashPath(pts, [100, 5], [2], [2, 10]);
			expect(points).toHaveLength(10);
			expect(closed).toEqual([2, 10]);
		});

		it("gives back what it is given with an empty pattern", () => {
			const pts = line(SQUARE);
			expect(dashPath(pts, [0, 0], [], [0, 8])).toEqual({
				points: pts,
				closed: [0, 8],
			});
		});
	});
});
