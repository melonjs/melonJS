import type { Matrix3d } from "../../math/matrix3d.ts";
import type GPURenderer from "./gpurenderer.ts";

/** how far from a whole pixel an edge still is on it, once projected */
const PIXEL_EPSILON = 1e-3;

/** how near the eye of a camera a point is still in front of it */
const EYE_EPSILON = 1e-5;

/** the edges of the clip being placed: left, top, right, bottom */
const edges = new Float64Array(4);

/** the corners of it, in turn, through a projection: x, y and w of each */
const corners = new Float64Array(12);

/** start over, with no point in the edges */
function empty() {
	edges[0] = edges[1] = Infinity;
	edges[2] = edges[3] = -Infinity;
}

/**
 * Take a point into the edges
 * @param x - its position
 * @param y - its position
 */
function include(x: number, y: number) {
	edges[0] = Math.min(edges[0], x);
	edges[1] = Math.min(edges[1], y);
	edges[2] = Math.max(edges[2], x);
	edges[3] = Math.max(edges[3], y);
}

/**
 * Whether a projection leaves a position in pixels as it is, as that of a
 * camera that is not zoomed and covers the screen does, or before any camera
 * has set one.
 * @param projection - the projection
 * @param width - the width of what is drawn into, in pixels
 * @param height - its height
 * @returns true when it does
 */
function isPixelProjection(
	projection: Matrix3d,
	width: number,
	height: number,
) {
	const p = projection.val;
	if (projection.isIdentity()) {
		return true;
	}
	return (
		p[1] === 0 &&
		p[3] === 0 &&
		p[4] === 0 &&
		p[7] === 0 &&
		p[8] === 0 &&
		p[9] === 0 &&
		p[11] === 0 &&
		Math.abs((p[0] * width) / 2 - 1) * width < PIXEL_EPSILON &&
		Math.abs((p[5] * height) / 2 + 1) * height < PIXEL_EPSILON &&
		Math.abs(p[12] + 1) * width < PIXEL_EPSILON &&
		Math.abs(p[13] - 1) * height < PIXEL_EPSILON
	);
}

/**
 * Take a rectangle into the edges, through the current transform alone
 * @param renderer - the renderer
 * @param x - the left of the rectangle
 * @param y - the top of the rectangle
 * @param width - its width
 * @param height - its height
 */
function transformRect(
	renderer: GPURenderer,
	x: number,
	y: number,
	width: number,
	height: number,
) {
	const m = renderer.currentTransform.val;
	empty();
	for (let i = 0; i < 4; i++) {
		const cx = (i & 1) === 0 ? x : x + width;
		const cy = (i & 2) === 0 ? y : y + height;
		include(m[0] * cx + m[4] * cy + m[12], m[1] * cx + m[5] * cy + m[13]);
	}
}

/** put the edges on whole pixels */
function snapEdges() {
	for (let i = 0; i < 4; i++) {
		edges[i] = Math.round(edges[i]);
	}
}

/**
 * Take the four `corners` into the edges, where a camera sees them. What is
 * behind it is cut off first: its projection is nowhere near it.
 * @param renderer - the renderer
 */
function projectCorners(renderer: GPURenderer) {
	const surface = renderer._surface;
	const viewport = renderer.viewportRect;
	const width = viewport?.width ?? surface.width;
	const height = viewport?.height ?? surface.height;
	const left = viewport?.x ?? 0;
	// a viewport is measured from the bottom
	const top = viewport === null ? 0 : surface.height - viewport.y - height;
	const see = (x: number, y: number, w: number) => {
		include(left + ((x / w + 1) / 2) * width, top + ((1 - y / w) / 2) * height);
	};

	empty();
	for (let i = 0; i < 12; i += 3) {
		const next = (i + 3) % 12;
		const w = corners[i + 2];
		const nextW = corners[next + 2];
		if (w > EYE_EPSILON) {
			see(corners[i], corners[i + 1], w);
		}
		if (w > EYE_EPSILON !== nextW > EYE_EPSILON) {
			// where the side to the next corner goes behind
			const t = (EYE_EPSILON - w) / (nextW - w);
			see(
				corners[i] + (corners[next] - corners[i]) * t,
				corners[i + 1] + (corners[next + 1] - corners[i + 1]) * t,
				EYE_EPSILON,
			);
		}
	}
	if (edges[0] > edges[2]) {
		// all of it is behind: nothing is in it
		edges.fill(0);
	}
}

/**
 * Write the edges, inside what is drawn into
 * @param out - where to
 * @param renderer - the renderer
 * @param snap - whether they go to the nearest pixel, or around every pixel
 * touched
 * @returns `false` when they are nowhere: what was placed is not finite
 */
function write(out: Int32Array, renderer: GPURenderer, snap: boolean) {
	for (let i = 0; i < 4; i++) {
		if (!Number.isFinite(edges[i])) {
			return false;
		}
	}
	const { width, height } = renderer._surface;
	const left = snap ? Math.round(edges[0]) : Math.floor(edges[0]);
	const top = snap ? Math.round(edges[1]) : Math.floor(edges[1]);
	const right = snap ? Math.round(edges[2]) : Math.ceil(edges[2]);
	const bottom = snap ? Math.round(edges[3]) : Math.ceil(edges[3]);
	// past it, WebGPU refuses the whole pass
	out[0] = Math.min(Math.max(left, 0), width);
	out[1] = Math.min(Math.max(top, 0), height);
	out[2] = Math.max(Math.min(right, width) - out[0], 0);
	out[3] = Math.max(Math.min(bottom, height) - out[1], 0);
	return true;
}

/**
 * Where a rectangle of the screen is in what is drawn into, which shows the
 * whole of it: through the current transform, and no camera.
 * @param out - filled with its left, top, width and height, in pixels from the
 * top-left corner of what is drawn into, none of it outside
 * @param renderer - the renderer
 * @param x - the left of the rectangle
 * @param y - the top of the rectangle
 * @param width - its width
 * @param height - its height
 * @returns `false` when that is nowhere: a size or the transform is not finite
 * @ignore
 */
export function placeScreenClip(
	out: Int32Array,
	renderer: GPURenderer,
	x: number,
	y: number,
	width: number,
	height: number,
) {
	const surface = renderer._surface;
	const screen = renderer.getCanvas();
	transformRect(renderer, x, y, width, height);
	edges[0] *= surface.width / screen.width;
	edges[1] *= surface.height / screen.height;
	edges[2] *= surface.width / screen.width;
	edges[3] *= surface.height / screen.height;
	return write(out, renderer, renderer._snapsToPixels());
}

/**
 * Where a rectangle is in what is drawn into, as anything drawn in its place
 * would be: through the current transform, then the projection and the
 * viewport of the camera. Turned, or leaning in a 3D view, it is the box around
 * it, as the GPU clips to a box. Behind the camera, it is empty.
 * @param out - filled with its left, top, width and height, in pixels from the
 * top-left corner of what is drawn into, none of it outside
 * @param renderer - the renderer
 * @param x - the left of the rectangle
 * @param y - the top of the rectangle
 * @param width - its width
 * @param height - its height
 * @param snap - whether its edges go to the nearest pixel, as those of what is
 * drawn do; otherwise it covers every pixel it touches
 * @returns `false` when that is nowhere: a size or the transform is not finite
 * @ignore
 */
export function placeClip(
	out: Int32Array,
	renderer: GPURenderer,
	x: number,
	y: number,
	width: number,
	height: number,
	snap: boolean,
) {
	const surface = renderer._surface;
	const projection = renderer.projectionMatrix;
	const isProjected =
		renderer.viewportRect !== null ||
		!isPixelProjection(projection, surface.width, surface.height);

	if (!isProjected || snap) {
		transformRect(renderer, x, y, width, height);
	}
	if (!isProjected) {
		return write(out, renderer, snap);
	}

	const m = renderer.currentTransform.val;
	const p = projection.val;
	if (snap) {
		// what is drawn is on whole pixels before the camera zooms it
		snapEdges();
	}
	for (let i = 0; i < 4; i++) {
		// one after the other, around it
		const isRight = i === 1 || i === 2;
		const isBottom = i > 1;
		let vx: number;
		let vy: number;
		let vz = 0;
		if (snap) {
			vx = edges[isRight ? 2 : 0];
			vy = edges[isBottom ? 3 : 1];
		} else {
			const cx = isRight ? x + width : x;
			const cy = isBottom ? y + height : y;
			vx = m[0] * cx + m[4] * cy + m[12];
			vy = m[1] * cx + m[5] * cy + m[13];
			vz = m[2] * cx + m[6] * cy + m[14];
		}
		corners[i * 3] = p[0] * vx + p[4] * vy + p[8] * vz + p[12];
		corners[i * 3 + 1] = p[1] * vx + p[5] * vy + p[9] * vz + p[13];
		corners[i * 3 + 2] = p[3] * vx + p[7] * vy + p[11] * vz + p[15];
		if (
			!Number.isFinite(corners[i * 3] + corners[i * 3 + 1] + corners[i * 3 + 2])
		) {
			return false;
		}
	}
	projectCorners(renderer);
	if (!snap) {
		// what a rounding error would add is not touched
		edges[0] += PIXEL_EPSILON;
		edges[1] += PIXEL_EPSILON;
		edges[2] -= PIXEL_EPSILON;
		edges[3] -= PIXEL_EPSILON;
	}
	return write(out, renderer, snap);
}
