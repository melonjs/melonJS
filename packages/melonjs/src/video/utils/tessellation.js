const TAU = Math.PI * 2;

/**
 * The angle an arc from `start` to `end` turns through, read the way
 * `CanvasRenderingContext2D.arc` reads its angles: an end before the start
 * wraps round (`end + 2π`), and a span of 2π or more in the arc's own direction
 * is the whole circle, never more.
 * @param {number} start - start angle in radians
 * @param {number} end - end angle in radians
 * @param {boolean} [antiClockwise=false] - the arc runs anticlockwise
 * @returns {number} the angle covered, in `[0, 2π]` (0 when nothing is drawn)
 */
export function arcSweep(start, end, antiClockwise = false) {
	// the span in the arc's own direction
	const span = antiClockwise ? start - end : end - start;
	if (span >= TAU) {
		return TAU;
	}
	if (span < 0) {
		// wraps round: a whole number of turns back is the whole circle
		return TAU - (-span % TAU);
	}
	return span;
}

/**
 * Generate triangle fan vertices for arcs, ellipses, and rounded rect corners.
 * @param {number} cx - center x
 * @param {number} cy - center y
 * @param {number} rx - horizontal radius
 * @param {number} ry - vertical radius
 * @param {number} startAngle - start angle in radians
 * @param {number} endAngle - end angle in radians
 * @param {number} segments - number of segments
 * @returns {Array<{x: number, y: number}>} triangle vertices
 */
export function generateTriangleFan(
	cx,
	cy,
	rx,
	ry,
	startAngle,
	endAngle,
	segments,
) {
	if (segments <= 0) {
		return [];
	}
	const angleStep = (endAngle - startAngle) / segments;
	const verts = [];
	for (let i = 0; i < segments; i++) {
		const a1 = startAngle + i * angleStep;
		const a2 = a1 + angleStep;
		verts.push(
			{ x: cx, y: cy },
			{ x: cx + Math.cos(a1) * rx, y: cy + Math.sin(a1) * ry },
			{ x: cx + Math.cos(a2) * rx, y: cy + Math.sin(a2) * ry },
		);
	}
	return verts;
}

/**
 * Generate the triangles of a filled rounded rectangle: a cross of three
 * rectangles, and a quarter disc in each corner.
 * @param {number} x - left edge
 * @param {number} y - top edge
 * @param {number} width - width of the rectangle
 * @param {number} height - height of the rectangle
 * @param {number} radius - radius of the corners, at most half the smaller side
 * @param {number} segments - number of segments in each corner
 * @returns {Array<{x: number, y: number}>} triangle vertices
 */
export function generateRoundRect(x, y, width, height, radius, segments) {
	const right = x + width;
	const bottom = y + height;
	const PI = Math.PI;
	const corner = (cx, cy, start) => {
		return generateTriangleFan(
			cx,
			cy,
			radius,
			radius,
			start,
			start + PI * 0.5,
			segments,
		);
	};
	return [
		// the middle: full width, without the corners' height
		...rectangle(x, y + radius, right, bottom - radius),
		// above and below it, between the corners
		...rectangle(x + radius, y, right - radius, y + radius),
		...rectangle(x + radius, bottom - radius, right - radius, bottom),
		...corner(x + radius, y + radius, PI),
		...corner(right - radius, y + radius, PI * 1.5),
		...corner(right - radius, bottom - radius, 0),
		...corner(x + radius, bottom - radius, PI * 0.5),
	];
}

/**
 * The two triangles of a rectangle, given by its edges.
 * @ignore
 */
function rectangle(left, top, right, bottom) {
	return [
		{ x: left, y: top },
		{ x: right, y: top },
		{ x: left, y: bottom },
		{ x: right, y: top },
		{ x: right, y: bottom },
		{ x: left, y: bottom },
	];
}
