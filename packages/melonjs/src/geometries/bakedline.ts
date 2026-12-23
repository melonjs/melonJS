import { clamp, wrap } from "../math/math.ts";

/** straight pieces one smoothed stretch between two points is made of */
const SUBDIVISIONS = 16;

/** Settings of a {@link Curve2d} or a {@link Curve3d}. */
export interface CurveSettings {
	/**
	 * `true` when the last point leads back to the first: a race track, a
	 * patrol. An offset past the end then goes round again.
	 * @default false
	 */
	closed?: boolean;
	/**
	 * `true` to bend smoothly through the points, `false` to go straight from
	 * each to the next.
	 * @default false
	 */
	smooth?: boolean;
}

/** x, y and z of a place or a direction */
type Triple = [number, number, number];

/**
 * A line through points, measured: what `Curve2d` and `Curve3d` share. It
 * works in three dimensions, with a z of 0 for the 2D one.
 * @ignore
 */
export class BakedLine {
	readonly closed: boolean;
	/** the points the line is drawn through, x, y and z in turn */
	private readonly coords: Float64Array;
	/** how far each of them is from the start, along the line */
	private readonly offsets: Float64Array;

	constructor(
		points: Triple[],
		{ closed = false, smooth = false }: CurveSettings,
	) {
		// the same point twice in a row is a stretch with no length or direction
		const distinct = points.filter((point, i) => {
			return i === 0 || distance(point, points[i - 1]) > 0;
		});
		if (
			closed &&
			distinct.length > 1 &&
			distance(distinct[0], distinct[distinct.length - 1]) === 0
		) {
			distinct.pop();
		}
		if (distinct.length < 2) {
			throw new Error("A curve needs at least 2 different points");
		}
		this.closed = closed;
		const line = smooth ? smoothLine(distinct, closed) : distinct;
		if (closed) {
			line.push(line[0]);
		}
		this.coords = new Float64Array(line.flat());
		this.offsets = new Float64Array(line.length);
		for (let i = 1; i < line.length; i++) {
			this.offsets[i] = this.offsets[i - 1] + distance(line[i - 1], line[i]);
		}
	}

	get length() {
		return this.offsets[this.offsets.length - 1];
	}

	/** The stretch an offset is on, as the index of the point it starts at. */
	private stretchAt(offset: number) {
		const { offsets } = this;
		let low = 0;
		let high = offsets.length - 2;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (offsets[middle] <= offset) {
				low = middle;
			} else {
				high = middle - 1;
			}
		}
		return low;
	}

	private bring(offset: number) {
		return this.closed
			? wrap(offset, 0, this.length)
			: clamp(offset, 0, this.length);
	}

	sample(offset: number, out: Triple) {
		const { coords, offsets } = this;
		const at = this.bring(offset);
		const i = this.stretchAt(at);
		const share = (at - offsets[i]) / (offsets[i + 1] - offsets[i]);
		for (let axis = 0; axis < 3; axis++) {
			const from = coords[i * 3 + axis];
			out[axis] = from + (coords[i * 3 + 3 + axis] - from) * share;
		}
		return out;
	}

	direction(offset: number, out: Triple) {
		const { coords, offsets } = this;
		const i = this.stretchAt(this.bring(offset));
		const length = offsets[i + 1] - offsets[i];
		for (let axis = 0; axis < 3; axis++) {
			out[axis] = (coords[i * 3 + 3 + axis] - coords[i * 3 + axis]) / length;
		}
		return out;
	}

	/**
	 * The offset nearest a point: anywhere on the line, or no further than
	 * `reach` from `near`, and then counted on from it, lap after lap.
	 */
	closest(x: number, y: number, z: number, near?: number, reach = Infinity) {
		const { coords, offsets, closed, length } = this;
		let from = 0;
		let to = length;
		if (near !== undefined) {
			// once round a closed line is all of it
			const around = Math.max(0, closed ? Math.min(reach, length / 2) : reach);
			from = closed ? near - around : clamp(near - around, 0, length);
			to = closed ? near + around : clamp(near + around, 0, length);
		}
		let i = this.stretchAt(this.bring(from));
		// where the stretch starts, on the lap being looked at
		let start = from - (this.bring(from) - offsets[i]);
		let best = from;
		let nearest = Infinity;
		do {
			const p = i * 3;
			const size = offsets[i + 1] - offsets[i];
			const dx = (coords[p + 3] - coords[p]) / size;
			const dy = (coords[p + 4] - coords[p + 1]) / size;
			const dz = (coords[p + 5] - coords[p + 2]) / size;
			const fx = x - coords[p];
			const fy = y - coords[p + 1];
			const fz = z - coords[p + 2];
			const along = clamp(
				fx * dx + fy * dy + fz * dz,
				Math.max(0, from - start),
				Math.min(size, to - start),
			);
			const away =
				(fx - dx * along) ** 2 +
				(fy - dy * along) ** 2 +
				(fz - dz * along) ** 2;
			if (away < nearest) {
				nearest = away;
				best = start + along;
			}
			start += size;
			i = (i + 1) % (offsets.length - 1);
		} while (start < to);
		// the end of a closed line is its start
		return near === undefined ? this.bring(best) : best;
	}
}

const distance = (a: Triple, b: Triple) => {
	return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
};

// A line that bends through every point: a centripetal Catmull-Rom spline,
// the kind that makes no loop where two points are close together.
const smoothLine = (points: Triple[], closed: boolean) => {
	const count = points.length;
	const at = (i: number): Triple => {
		if (closed) {
			return points[wrap(i, 0, count)];
		}
		if (i >= 0 && i < count) {
			return points[i];
		}
		// past an end, carry straight on
		const [end, inner] =
			i < 0 ? [points[0], points[1]] : [points[count - 1], points[count - 2]];
		return [
			2 * end[0] - inner[0],
			2 * end[1] - inner[1],
			2 * end[2] - inner[2],
		];
	};
	const line: Triple[] = [];
	const stretches = closed ? count : count - 1;
	for (let i = 0; i < stretches; i++) {
		const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
		const t1 = Math.sqrt(distance(p0, p1));
		const t2 = t1 + Math.sqrt(distance(p1, p2));
		const t3 = t2 + Math.sqrt(distance(p2, p3));
		for (let step = 0; step < SUBDIVISIONS; step++) {
			const t = t1 + ((t2 - t1) * step) / SUBDIVISIONS;
			const point: Triple = [0, 0, 0];
			for (let axis = 0; axis < 3; axis++) {
				const a1 = mix(p0[axis], p1[axis], 0, t1, t);
				const a2 = mix(p1[axis], p2[axis], t1, t2, t);
				const a3 = mix(p2[axis], p3[axis], t2, t3, t);
				const b1 = mix(a1, a2, 0, t2, t);
				const b2 = mix(a2, a3, t1, t3, t);
				point[axis] = mix(b1, b2, t1, t2, t);
			}
			line.push(point);
		}
	}
	if (!closed) {
		line.push(points[count - 1]);
	}
	return line;
};

// The value at `t` on the line that is `a` at `from` and `b` at `to`.
const mix = (a: number, b: number, from: number, to: number, t: number) => {
	return a + ((b - a) * (t - from)) / (to - from);
};
