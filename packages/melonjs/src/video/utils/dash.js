// pre-allocated scratch arrays to avoid per-frame allocations
const _dashPathResult = [];
const _dashPathClosed = [];

/**
 * Apply a dash pattern across an entire path (multiple connected segments).
 * Carries the dash state across segment boundaries for continuous dashing, and
 * starts the pattern again with each sub-path, as a 2D context does.
 * @param {Array<{x: number, y: number}>} pts - pairs of start/end points
 * @param {number[]} pattern - dash pattern [on, off, on, off, ...]
 * @param {number[]} [subPaths] - index of the first point of each sub-path after the first
 * @param {number[]} [closed] - the closed ones: pairs of indices, of the first point and past the last
 * @returns {{points: Array<{x: number, y: number}>, closed: number[]}} dashed segment pairs, and those that are still a closed outline (internal scratch arrays — consume immediately, do not store)
 */
export function dashPath(pts, pattern, subPaths = [], closed = []) {
	if (
		!pattern.some((v) => {
			return v > 0;
		})
	) {
		return { points: pts, closed };
	}

	const result = _dashPathResult;
	const resultClosed = _dashPathClosed;
	resultClosed.length = 0;
	let resultLen = 0;
	let patIdx = 0;
	let drawing = true;
	let remaining = Math.max(0, pattern[0]);
	// where the current outline starts, and whether a gap was left in it
	let outline = 0;
	let gap = false;
	let nextSubPath = 0;
	let nextClosed = 0;

	for (let i = 0; i < pts.length - 1; i += 2) {
		if (
			i === subPaths[nextSubPath] ||
			(i > 0 && i === closed[nextClosed - 1])
		) {
			if (i === subPaths[nextSubPath]) {
				nextSubPath++;
			}
			patIdx = 0;
			drawing = true;
			remaining = Math.max(0, pattern[0]);
			outline = resultLen;
			gap = false;
		}
		const x0 = pts[i].x;
		const y0 = pts[i].y;
		const x1 = pts[i + 1].x;
		const y1 = pts[i + 1].y;
		const dx = x1 - x0;
		const dy = y1 - y0;
		const segLen = Math.sqrt(dx * dx + dy * dy);
		const nx = dx / segLen;
		const ny = dy / segLen;
		let dist = 0;

		while (dist < segLen) {
			const step = Math.min(remaining, segLen - dist);
			if (drawing && step > 0) {
				// grow array if needed, reuse existing objects
				while (result.length <= resultLen + 1) {
					result.push({ x: 0, y: 0 });
				}
				result[resultLen].x = x0 + nx * dist;
				result[resultLen].y = y0 + ny * dist;
				result[resultLen + 1].x = x0 + nx * (dist + step);
				result[resultLen + 1].y = y0 + ny * (dist + step);
				resultLen += 2;
			} else if (step > 0) {
				gap = true;
			}
			dist += step;
			remaining -= step;
			if (remaining <= 0) {
				drawing = !drawing;
				patIdx = (patIdx + 1) % pattern.length;
				remaining = Math.max(0, pattern[patIdx]);
				// skip zero-length entries (bounded to avoid infinite loop)
				let skipped = 0;
				while (remaining <= 0 && skipped < pattern.length) {
					drawing = !drawing;
					patIdx = (patIdx + 1) % pattern.length;
					remaining = Math.max(0, pattern[patIdx]);
					skipped++;
				}
			}
		}

		if (i + 2 === closed[nextClosed + 1]) {
			nextClosed += 2;
			if (!gap) {
				// a single dash: the outline is still closed
				resultClosed.push(outline, resultLen);
			} else if (
				resultLen > outline &&
				meet(result[resultLen - 1], pts[i + 1])
			) {
				// the last dash goes on into the first, round the corner where
				// the outline starts: list it right before
				let first = resultLen - 2;
				while (first > outline && meet(result[first - 1], result[first])) {
					first -= 2;
				}
				const dash = result.splice(first, resultLen - first);
				result.splice(outline, 0, ...dash);
			}
		}
	}
	result.length = resultLen;
	return { points: result, closed: resultClosed };
}

/**
 * Whether two points are the same one, give or take a rounding error.
 * @param {{x: number, y: number}} a - a point
 * @param {{x: number, y: number}} b - another one
 * @returns {boolean} true if they are
 */
export function meet(a, b) {
	const dx = a.x - b.x;
	const dy = a.y - b.y;
	return dx * dx + dy * dy < 1e-6;
}

/**
 * Split a single line segment into dashed sub-segments.
 * @param {number} x0 - start x
 * @param {number} y0 - start y
 * @param {number} x1 - end x
 * @param {number} y1 - end y
 * @param {number[]} pattern - dash pattern [on, off, on, off, ...]
 * @returns {Array<{x: number, y: number}>} pairs of start/end points for visible segments
 */
export function dashSegments(x0, y0, x1, y1, pattern) {
	const dx = x1 - x0;
	const dy = y1 - y0;
	const lineLen = Math.sqrt(dx * dx + dy * dy);
	if (lineLen === 0 || pattern.length === 0) {
		return [
			{ x: x0, y: y0 },
			{ x: x1, y: y1 },
		];
	}

	const nx = dx / lineLen;
	const ny = dy / lineLen;
	// bail out if pattern has no positive values (would loop forever)
	if (
		!pattern.some((v) => {
			return v > 0;
		})
	) {
		return [
			{ x: x0, y: y0 },
			{ x: x1, y: y1 },
		];
	}

	const segments = [];
	let dist = 0;
	let patIdx = 0;
	let drawing = true;

	while (dist < lineLen) {
		const dashLen = pattern[patIdx % pattern.length];
		if (dashLen <= 0) {
			patIdx++;
			drawing = !drawing;
			continue;
		}
		const segEnd = Math.min(dist + dashLen, lineLen);

		if (drawing) {
			segments.push(
				{ x: x0 + nx * dist, y: y0 + ny * dist },
				{ x: x0 + nx * segEnd, y: y0 + ny * segEnd },
			);
		}

		dist = segEnd;
		drawing = !drawing;
		patIdx++;
	}

	return segments;
}
