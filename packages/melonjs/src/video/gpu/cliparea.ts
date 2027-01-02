import type { Matrix3d } from "../../math/matrix3d.ts";
import type GPURenderer from "./gpurenderer.ts";

/** how far from a whole pixel an edge still is on it, once projected */
const NEAR = 1e-3;

/** the edges of the rectangle being placed: left, top, right, bottom */
const edges = new Float64Array(4);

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

/** start over, with no point in the edges */
function empty() {
	edges[0] = edges[1] = Infinity;
	edges[2] = edges[3] = -Infinity;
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
function isPixels(projection: Matrix3d, width: number, height: number) {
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
		Math.abs((p[0] * width) / 2 - 1) * width < NEAR &&
		Math.abs((p[5] * height) / 2 + 1) * height < NEAR &&
		Math.abs(p[12] + 1) * width < NEAR &&
		Math.abs(p[13] - 1) * height < NEAR
	);
}

/**
 * Where a rectangle is on the screen, as anything drawn in its place would be:
 * through the current transform, then the projection and the viewport of the
 * camera. Turned, or leaning in a 3D view, it is the box around it, as the GPU
 * clips to a box.
 * @param out - filled with its left, top, width and height, in pixels from the
 * top-left corner of what is drawn into
 * @param renderer - the renderer
 * @param x - the left of the rectangle
 * @param y - the top of the rectangle
 * @param width - its width
 * @param height - its height
 * @param snap - whether its edges go to the nearest pixel, as those of what is
 * drawn do; otherwise it covers every pixel it touches
 * @param isScreen - whether it is given on the screen, and not to a camera
 * @returns `false` when that is nowhere: the transform is not finite, or a
 * corner of it is behind the camera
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
	isScreen: boolean,
) {
	const m = renderer.currentTransform.val;
	if (!Number.isFinite(m[12]) || !Number.isFinite(m[13])) {
		return false;
	}
	const surface = renderer.getCanvas();
	const p = renderer.projectionMatrix.val;
	const rect = renderer.viewportRect;
	const projects =
		!isScreen &&
		(rect !== null ||
			!isPixels(renderer.projectionMatrix, surface.width, surface.height));

	empty();
	if (!projects || snap) {
		for (let i = 0; i < 4; i++) {
			const cx = (i & 1) === 0 ? x : x + width;
			const cy = (i & 2) === 0 ? y : y + height;
			include(m[0] * cx + m[4] * cy + m[12], m[1] * cx + m[5] * cy + m[13]);
		}
		if (snap) {
			// what is drawn is on whole pixels before the camera zooms it
			for (let i = 0; i < 4; i++) {
				edges[i] = Math.round(edges[i]);
			}
		}
	}

	if (projects) {
		const left = rect?.x ?? 0;
		const w = rect?.width ?? surface.width;
		const h = rect?.height ?? surface.height;
		// a viewport is measured from the bottom
		const top = rect === null ? 0 : surface.height - rect.y - h;
		const [x0, y0, x1, y1] = snap ? edges : [x, y, x + width, y + height];
		empty();
		for (let i = 0; i < 4; i++) {
			let vx = (i & 1) === 0 ? x0 : x1;
			let vy = (i & 2) === 0 ? y0 : y1;
			let vz = 0;
			if (!snap) {
				const cx = vx;
				const cy = vy;
				vx = m[0] * cx + m[4] * cy + m[12];
				vy = m[1] * cx + m[5] * cy + m[13];
				vz = m[2] * cx + m[6] * cy + m[14];
			}
			const d = p[3] * vx + p[7] * vy + p[11] * vz + p[15];
			if (d <= 0) {
				return false;
			}
			const px = (p[0] * vx + p[4] * vy + p[8] * vz + p[12]) / d;
			const py = (p[1] * vx + p[5] * vy + p[9] * vz + p[13]) / d;
			include(left + ((px + 1) / 2) * w, top + ((1 - py) / 2) * h);
		}
		// what a fraction of a pixel too much would add is not touched
		if (!snap) {
			edges[0] += NEAR;
			edges[1] += NEAR;
			edges[2] -= NEAR;
			edges[3] -= NEAR;
		}
	}

	if (Number.isNaN(edges[0] + edges[1])) {
		return false;
	}
	const before = snap ? Math.round : Math.floor;
	const after = snap ? Math.round : Math.ceil;
	out[0] = before(edges[0]);
	out[1] = before(edges[1]);
	out[2] = after(edges[2]) - out[0];
	out[3] = after(edges[3]) - out[1];
	return true;
}
