import { isSamePoint } from "../../geometries/point.ts";

/**
 * Primitive-batcher geometry assembly shared by both backends — pure CPU
 * code, no GPU references (the `meshchunk.ts` / `meshvertex.ts`
 * precedent). The vertex layout is the primitive tier's 6-float
 * `x, y, z, nx, ny, packed-color` stream on both backends.
 * @ignore
 * @internal
 */

/** the minimal vertex-buffer surface this module writes — `@ignore` */
interface PrimitiveVertexData {
	push(
		x: number,
		y: number,
		z: number,
		nx: number,
		ny: number,
		color: number,
	): void;
	isFull(count: number): boolean;
}

/** a 4×4 column-major transform (Matrix3d-shaped) — `@ignore` */
interface MatrixLike {
	val: Float32Array;
	isIdentity(): boolean;
}

interface PointLike {
	x: number;
	y: number;
}

/**
 * Push `verts[start..end)` into the vertex buffer, transformed by the
 * given view matrix. The caller guarantees the range fits.
 *
 * The transform includes the z column (m[8] / m[9] / m[10] / m[14]) so
 * Camera3d's view matrix (X/Y-axis rotation) actually rotates the
 * primitive in 3D. For 2D matrices those slots are identity, so output
 * (x, y, z) is bit-identical to the legacy 2D-only multiply.
 * @ignore
 * @internal
 */
export function pushPrimitiveRange(
	vertexData: PrimitiveVertexData,
	viewMatrix: MatrixLike,
	verts: PointLike[],
	start: number,
	end: number,
	colorUint32: number,
	z: number,
): void {
	if (!viewMatrix.isIdentity()) {
		const m = viewMatrix.val;
		for (let i = start; i < end; i++) {
			const vert = verts[i];
			const x = vert.x;
			const y = vert.y;
			vertexData.push(
				x * m[0] + y * m[4] + z * m[8] + m[12],
				x * m[1] + y * m[5] + z * m[9] + m[13],
				x * m[2] + y * m[6] + z * m[10] + m[14],
				0,
				0,
				colorUint32,
			);
		}
	} else {
		for (let i = start; i < end; i++) {
			const vert = verts[i];
			vertexData.push(vert.x, vert.y, z, 0, 0, colorUint32);
		}
	}
}

/** how far a round join may be from a true arc, in pixels */
const ROUND_ERROR = 0.1;

/**
 * A segment of a thick line, in view space. Each of its four corners is an end
 * of the segment, and a normal that the vertex shader multiplies by half the
 * line width: straight across, unless a join trims the corner.
 */
class Segment {
	fromX = 0;
	fromY = 0;
	fromZ = 0;
	toX = 0;
	toY = 0;
	toZ = 0;
	length = 0;
	// the normal
	nx = 0;
	ny = 0;
	// the corners where it starts, on the side of the normal and the other
	startX = 0;
	startY = 0;
	startOtherX = 0;
	startOtherY = 0;
	// the corners where it ends
	endX = 0;
	endY = 0;
	endOtherX = 0;
	endOtherY = 0;

	/**
	 * Place it between two points, its ends cut square.
	 * @param from - where it starts
	 * @param to - where it ends
	 * @param z - the depth of both
	 * @param m - the view matrix, `null` for none
	 * @returns false when it has no length: there is nothing to draw
	 */
	set(
		from: PointLike,
		to: PointLike,
		z: number,
		m: Float32Array | null,
	): boolean {
		if (m !== null) {
			this.fromX = from.x * m[0] + from.y * m[4] + z * m[8] + m[12];
			this.fromY = from.x * m[1] + from.y * m[5] + z * m[9] + m[13];
			this.fromZ = from.x * m[2] + from.y * m[6] + z * m[10] + m[14];
			this.toX = to.x * m[0] + to.y * m[4] + z * m[8] + m[12];
			this.toY = to.x * m[1] + to.y * m[5] + z * m[9] + m[13];
			this.toZ = to.x * m[2] + to.y * m[6] + z * m[10] + m[14];
		} else {
			this.fromX = from.x;
			this.fromY = from.y;
			this.fromZ = z;
			this.toX = to.x;
			this.toY = to.y;
			this.toZ = z;
		}
		const dx = this.toX - this.fromX;
		const dy = this.toY - this.fromY;
		const length = Math.sqrt(dx * dx + dy * dy);
		if (length === 0) {
			return false;
		}
		const nx = -dy / length;
		const ny = dx / length;
		this.length = length;
		this.nx = this.startX = this.endX = nx;
		this.ny = this.startY = this.endY = ny;
		this.startOtherX = this.endOtherX = -nx;
		this.startOtherY = this.endOtherY = -ny;
		return true;
	}
}

/** what the corners of a line depend on */
interface Style {
	color: number;
	/** half the line width */
	radius: number;
	lineJoin: string;
	/** how far the tip of a miter join may be, in half line widths */
	miterLimit: number;
	/** the largest angle between two points of a round join, and its cosine */
	step: number;
	cosStep: number;
}

// used again by every line
const style: Style = {
	color: 0,
	radius: 0,
	lineJoin: "round",
	miterLimit: 10,
	step: 0,
	cosStep: 0,
};
const segments = [new Segment(), new Segment(), new Segment()];

/**
 * Draw a segment as two triangles.
 * @param vertexData - destination vertex stream
 * @param s - the segment
 * @param color - packed line color
 * @param flush - drains the vertex buffer when it no longer fits
 */
function pushSegment(
	vertexData: PrimitiveVertexData,
	s: Segment,
	color: number,
	flush: () => void,
) {
	if (vertexData.isFull(6)) {
		flush();
	}
	const { fromX, fromY, fromZ, toX, toY, toZ } = s;
	vertexData.push(fromX, fromY, fromZ, s.startX, s.startY, color);
	vertexData.push(fromX, fromY, fromZ, s.startOtherX, s.startOtherY, color);
	vertexData.push(toX, toY, toZ, s.endOtherX, s.endOtherY, color);

	vertexData.push(fromX, fromY, fromZ, s.startX, s.startY, color);
	vertexData.push(toX, toY, toZ, s.endOtherX, s.endOtherY, color);
	vertexData.push(toX, toY, toZ, s.endX, s.endY, color);
}

/**
 * Join two segments, `b` starting where `a` ends. Cut square, they overlap on
 * the inside of the corner and leave a gap on the outside.
 *
 * On the inside, both are trimmed to where their edges cross: a translucent
 * line is not darker in its corners. On the outside, a miter takes both to
 * where their edges cross too, and so does a turn too slight for the shape of
 * its corner to show, as all those of a curve: this adds no triangle. Any other
 * corner is filled, by one wedge for a bevel and a fan of them for a round one.
 * @param vertexData - destination vertex stream
 * @param a - the segment that ends there
 * @param b - the segment that starts there
 * @param line - what the corner depends on
 * @param flush - drains the vertex buffer when a triangle no longer fits
 */
function pushJoin(
	vertexData: PrimitiveVertexData,
	a: Segment,
	b: Segment,
	line: Style,
	flush: () => void,
) {
	const { color, radius, lineJoin, miterLimit, step, cosStep } = line;
	const cos = a.nx * b.nx + a.ny * b.ny;
	const sin = a.nx * b.ny - a.ny * b.nx;
	// the edges do not cross when the line turns back on itself
	const turnsBack = cos < -0.9999;
	const crossX = turnsBack ? 0 : (a.nx + b.nx) / (1 + cos);
	const crossY = turnsBack ? 0 : (a.ny + b.ny) / (1 + cos);

	// the inner edges have to cross on both segments, in the half next to the
	// corner as there may be another corner at their other end
	const shorter = Math.min(a.length, b.length);
	const trim = !turnsBack && 2 * radius * Math.abs(sin) <= shorter * (1 + cos);
	const pointed =
		!turnsBack &&
		(cos >= cosStep ||
			(lineJoin === "miter" &&
				crossX * crossX + crossY * crossY <= miterLimit * miterLimit));

	// the normals are on the outside of a turn one way, and on the inside of a
	// turn the other way
	const outside = sin < 0;
	if (outside ? pointed : trim) {
		a.endX = b.startX = crossX;
		a.endY = b.startY = crossY;
	}
	if (outside ? trim : pointed) {
		a.endOtherX = b.startOtherX = -crossX;
		a.endOtherY = b.startOtherY = -crossY;
	}
	if (pointed) {
		return;
	}

	const side = outside ? 1 : -1;
	const innerX = trim ? -side * crossX : 0;
	const innerY = trim ? -side * crossY : 0;
	let x = side * a.nx;
	let y = side * a.ny;
	let wedges = 1;
	let c = 1;
	let s = 0;
	if (lineJoin === "round") {
		const turn = Math.acos(Math.max(-1, cos));
		wedges = Math.ceil(turn / step);
		c = Math.cos(turn / wedges);
		s = -side * Math.sin(turn / wedges);
	}
	const { fromX, fromY, fromZ } = b;
	for (let i = 1; i <= wedges; i++) {
		const nextX = i === wedges ? side * b.nx : x * c - y * s;
		const nextY = i === wedges ? side * b.ny : x * s + y * c;
		if (vertexData.isFull(3)) {
			flush();
		}
		vertexData.push(fromX, fromY, fromZ, innerX, innerY, color);
		vertexData.push(fromX, fromY, fromZ, x, y, color);
		vertexData.push(fromX, fromY, fromZ, nextX, nextY, color);
		x = nextX;
		y = nextY;
	}
}

/**
 * Whether an outline ends where it starts, and in the same direction.
 * @param first - its first segment
 * @param last - its last segment
 * @returns true if it does
 */
function isCircle(first: Segment, last: Segment) {
	return (
		Math.abs(last.toX - first.fromX) < 1e-3 &&
		Math.abs(last.toY - first.fromY) < 1e-3 &&
		last.nx * first.nx + last.ny * first.ny >= style.cosStep
	);
}

/**
 * Draw what is left of an outline: its last segment, and its first, which waits
 * for the last as they may be joined.
 * @param vertexData - destination vertex stream
 * @param first - the first segment
 * @param last - the last segment, which may be the first
 * @param closed - whether the outline is closed
 * @param flush - drains the vertex buffer when a triangle no longer fits
 */
function pushEnds(
	vertexData: PrimitiveVertexData,
	first: Segment,
	last: Segment,
	closed: boolean,
	flush: () => void,
) {
	if (last !== first) {
		// a circle that was not closed goes on into its start all the same: no
		// gap is left there, as there is none in a true curve
		if (closed || isCircle(first, last)) {
			pushJoin(vertexData, last, first, style, flush);
		}
		pushSegment(vertexData, last, style.color, flush);
	}
	pushSegment(vertexData, first, style.color, flush);
}

/**
 * Expand line pairs into triangles with perpendicular normals. The vertex
 * shader offsets each vertex by `aNormal * uLineWidth * 0.5`, producing
 * thick lines without manual geometry expansion in the renderer. The
 * caller has already switched its draw mode to triangles.
 *
 * Each line pair expands to 2 triangles (6 vertices). A segment that starts at
 * the point the one before it ended is joined to it, as is the last one of a
 * closed outline to the first. Capacity is checked for each piece
 * through the `flush` callback, so a line larger than the whole buffer flushes
 * mid-shape instead of silently dropping the out-of-range writes (the pieces
 * are independent, so a mid-shape flush is invisible).
 *
 * The view matrix is applied (z column included) without mutating the
 * inputs. Note: the perpendicular normal is computed in pre-projection
 * world space, which appears non-perpendicular under perspective — a
 * known limitation shared by both backends.
 * @param vertexData - destination vertex stream
 * @param viewMatrix - the current view matrix
 * @param verts - line vertices in pairs [from, to, from, to, ...]
 * @param vertexCount - number of vertices to consume
 * @param colorUint32 - packed line color
 * @param z - the current renderer depth
 * @param lineWidth - the width of the lines
 * @param lineJoin - the shape of the corners: "round", "bevel" or "miter"
 * @param miterLimit - how far the tip of a miter may be, in half line widths,
 * before the corner is cut flat
 * @param closed - the outlines to join to their own start: pairs of indices, of
 * the first vertex and past the last
 * @param flush - drains the vertex buffer when a piece no longer fits
 * @ignore
 * @internal
 */
export function expandLinesToTriangles(
	vertexData: PrimitiveVertexData,
	viewMatrix: MatrixLike,
	verts: PointLike[],
	vertexCount: number,
	colorUint32: number,
	z: number,
	lineWidth: number,
	lineJoin: string,
	miterLimit: number,
	closed: number[],
	flush: () => void,
): void {
	const m = viewMatrix.isIdentity() ? null : viewMatrix.val;
	const radius = lineWidth / 2;
	if (radius !== style.radius) {
		style.radius = radius;
		style.step = 2 * Math.acos(1 - ROUND_ERROR / Math.max(radius, 0.5));
		style.cosStep = Math.cos(style.step);
	}
	style.color = colorUint32;
	style.lineJoin = lineJoin;
	style.miterLimit = miterLimit;

	// of the outline being drawn: its first segment, kept until the last one is
	// known as they may be joined, the last one so far, and where that ends
	const first = segments[0];
	let last = first;
	let next = segments[1];
	let end: PointLike | null = null;
	// the next closed outline
	let c = 0;

	for (let i = 0; i < vertexCount; i += 2) {
		const from = verts[i];
		const to = verts[i + 1];
		if (end !== null && isSamePoint(end, from)) {
			if (next.set(from, to, z, m)) {
				pushJoin(vertexData, last, next, style, flush);
				if (last === first) {
					last = next;
					next = segments[2];
				} else {
					pushSegment(vertexData, last, colorUint32, flush);
					const drawn = last;
					last = next;
					next = drawn;
				}
				end = to;
			}
		} else {
			// another outline: the one before is done
			if (end !== null) {
				pushEnds(vertexData, first, last, false, flush);
			}
			last = first;
			next = segments[1];
			end = first.set(from, to, z, m) ? to : null;
		}
		if (i + 2 === closed[c + 1]) {
			c += 2;
			if (end !== null) {
				pushEnds(vertexData, first, last, true, flush);
				end = null;
			}
		}
	}
	if (end !== null) {
		pushEnds(vertexData, first, last, false, flush);
	}
}
