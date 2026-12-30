import type { Polygon } from "../../geometries/polygon.ts";
import type { Gradient } from "../gradient.js";
import { dashPath } from "../utils/dash.js";
import { pointsBox } from "../utils/pixel_snap.js";
import {
	arcSweep,
	generateRoundRect,
	generateTriangleFan,
} from "../utils/tessellation.js";
import type { Batcher } from "./batcher.js";
import type GPURenderer from "./gpurenderer.ts";
import type { Topology } from "./topology.ts";

interface Vertex {
	x: number;
	y: number;
}

/**
 * The batcher that shapes are drawn with, which each renderer has its own of.
 */
interface PrimitiveBatcher extends Batcher {
	drawVertices(
		topology: Topology,
		verts: Vertex[],
		vertexCount?: number,
		closed?: number[],
	): void;
}

/**
 * Draws the shapes and the current path, for both GPU renderers.
 *
 * It works out the triangles and lines a shape is made of, and hands them to
 * the renderer's `"primitive"` batcher: nothing here depends on the graphics
 * API behind it. The public methods, with their documentation, are those of
 * {@link GPURenderer}.
 *
 * A shape selects its batcher ONCE, however many times it draws: to a blend
 * mode that needs a shader, each selection is another draw to mix.
 * @ignore
 */
export default class Shapes {
	#renderer: GPURenderer;

	/** the two triangles of `fillRect`, reused from one call to the next */
	#rectangle: Vertex[] = Array.from({ length: 6 }, () => {
		return { x: 0, y: 0 };
	});

	/** the triangles of `fillPolygon`, reused and only ever longer */
	#polygon: Vertex[] = [];

	/**
	 * @param renderer - the renderer this belongs to
	 */
	constructor(renderer: GPURenderer) {
		this.#renderer = renderer;
	}

	strokePath() {
		this.#drawOutline(this.#selectBatcher());
	}

	fillPath() {
		const { path2D, renderState } = this.#renderer;
		const gradient = renderState.currentGradient;
		if (gradient === null || path2D.points.length === 0) {
			this.#drawPath();
			return;
		}
		const [x, y, width, height] = pointsBox(path2D.points);
		const drawShape = () => {
			this.#drawPath();
		};
		this.#drawInside(drawShape, gradient, x, y, width, height);
	}

	strokeLine(startX: number, startY: number, endX: number, endY: number) {
		const renderer = this.#renderer;
		const path = renderer.path2D;
		const snapped = renderer._pixelSnapBegin(
			Math.min(startX, endX),
			Math.min(startY, endY),
			Math.abs(endX - startX),
			Math.abs(endY - startY),
			renderer.lineWidth / 2,
		);
		const batcher = this.#selectBatcher();
		path.beginPath();
		path.moveTo(startX, startY);
		path.lineTo(endX, endY);
		this.#drawOutline(batcher);
		renderer._pixelSnapEnd(snapped);
	}

	strokeRect(x: number, y: number, width: number, height: number) {
		const renderer = this.#renderer;
		const path = renderer.path2D;
		const radius = renderer.lineWidth / 2;
		const snapped = renderer._pixelSnapBegin(x, y, width, height, radius);
		const batcher = this.#selectBatcher();
		path.beginPath();
		path.rect(x, y, width, height);
		this.#drawOutline(batcher);
		renderer._pixelSnapEnd(snapped);
	}

	fillRect(x: number, y: number, width: number, height: number) {
		const renderer = this.#renderer;
		const gradient = renderer.renderState.currentGradient;
		if (gradient !== null) {
			this.#drawGradient(gradient, x, y, width, height);
			return;
		}
		const snapped = renderer._pixelSnapBegin(x, y, width, height);
		const batcher = this.#selectBatcher();
		// written in place, the most common shape by far allocates nothing
		const right = x + width;
		const bottom = y + height;
		const verts = this.#rectangle;
		verts[0].x = x;
		verts[0].y = y;
		verts[1].x = right;
		verts[1].y = y;
		verts[2].x = x;
		verts[2].y = bottom;
		verts[3].x = right;
		verts[3].y = y;
		verts[4].x = right;
		verts[4].y = bottom;
		verts[5].x = x;
		verts[5].y = bottom;
		batcher.drawVertices("triangle-list", verts);
		renderer._pixelSnapEnd(snapped);
	}

	strokeRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
	) {
		const renderer = this.#renderer;
		const path = renderer.path2D;
		const snapped = renderer._pixelSnapBegin(
			x,
			y,
			width,
			height,
			renderer.lineWidth / 2,
		);
		const batcher = this.#selectBatcher();
		path.beginPath();
		path.roundRect(x, y, width, height, radius);
		this.#drawOutline(batcher);
		renderer._pixelSnapEnd(snapped);
	}

	fillRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
	) {
		const gradient = this.#renderer.renderState.currentGradient;
		if (gradient === null) {
			this.#drawRoundRect(x, y, width, height, radius);
			return;
		}
		const drawShape = () => {
			this.#drawRoundRect(x, y, width, height, radius);
		};
		this.#drawInside(drawShape, gradient, x, y, width, height);
	}

	strokeArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise: boolean,
	) {
		const renderer = this.#renderer;
		const path = renderer.path2D;
		const snapped = renderer._pixelSnapBegin(
			x - radius,
			y - radius,
			radius * 2,
			radius * 2,
			renderer.lineWidth / 2,
		);
		const batcher = this.#selectBatcher();
		path.beginPath();
		path.arc(x, y, radius, start, end, antiClockwise);
		this.#drawOutline(batcher);
		renderer._pixelSnapEnd(snapped);
	}

	fillArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise: boolean,
	) {
		const gradient = this.#renderer.renderState.currentGradient;
		if (gradient === null) {
			this.#drawArc(x, y, radius, start, end, antiClockwise);
			return;
		}
		const drawShape = () => {
			this.#drawArc(x, y, radius, start, end, antiClockwise);
		};
		this.#drawInside(
			drawShape,
			gradient,
			x - radius,
			y - radius,
			radius * 2,
			radius * 2,
		);
	}

	strokeEllipse(x: number, y: number, w: number, h: number) {
		const renderer = this.#renderer;
		const path = renderer.path2D;
		const snapped = renderer._pixelSnapBegin(
			x - w,
			y - h,
			w * 2,
			h * 2,
			renderer.lineWidth / 2,
		);
		const batcher = this.#selectBatcher();
		path.beginPath();
		path.ellipse(x, y, w, h, 0, 0, 360);
		this.#drawOutline(batcher);
		renderer._pixelSnapEnd(snapped);
	}

	fillEllipse(x: number, y: number, w: number, h: number) {
		const gradient = this.#renderer.renderState.currentGradient;
		if (gradient === null) {
			this.#drawEllipse(x, y, w, h);
			return;
		}
		const drawShape = () => {
			this.#drawEllipse(x, y, w, h);
		};
		this.#drawInside(drawShape, gradient, x - w, y - h, w * 2, h * 2);
	}

	strokePolygon(poly: Polygon) {
		const renderer = this.#renderer;
		const path = renderer.path2D;
		const points = poly.points;
		const len = points.length;
		const radius = renderer.lineWidth / 2;

		renderer.translate(poly.pos.x, poly.pos.y);
		// the box the points drawn cover, local to the polygon
		const box = pointsBox(points);
		const snapped = renderer._pixelSnapBegin(
			box[0],
			box[1],
			box[2],
			box[3],
			radius,
		);
		const batcher = this.#selectBatcher();
		path.beginPath();
		for (let i = 0; i < len - 1; i++) {
			path.moveTo(points[i].x, points[i].y);
			path.lineTo(points[i + 1].x, points[i + 1].y);
		}
		path.closePath();
		this.#drawOutline(batcher);
		renderer._pixelSnapEnd(snapped);
		renderer.translate(-poly.pos.x, -poly.pos.y);
	}

	fillPolygon(poly: Polygon) {
		const renderer = this.#renderer;
		const gradient = renderer.renderState.currentGradient;

		renderer.translate(poly.pos.x, poly.pos.y);
		// the box the points drawn cover, local to the polygon
		const [x, y, width, height] = pointsBox(poly.points);
		// with a gradient, the shape and what is inside move alike
		const snapped = renderer._pixelSnapBegin(x, y, width, height);
		if (gradient === null) {
			this.#drawPolygon(poly);
		} else {
			const drawShape = () => {
				this.#drawPolygon(poly);
			};
			this.#drawInside(drawShape, gradient, x, y, width, height);
		}
		renderer._pixelSnapEnd(snapped);
		renderer.translate(-poly.pos.x, -poly.pos.y);
	}

	/**
	 * Make the batcher that draws shapes the active one. It does not read the
	 * effect that a renderable is drawn with: the renderer is told so.
	 */
	#selectBatcher() {
		const renderer = this.#renderer;
		if (renderer.customShader) {
			renderer._effectMissed = renderer.customShader;
		}
		return renderer.setBatcher("primitive") as PrimitiveBatcher;
	}

	/**
	 * Draw the lines of the current path, dashed when the renderer asks for it.
	 */
	#drawOutline(batcher: PrimitiveBatcher) {
		const { path2D, renderState } = this.#renderer;
		const { points, closed, subPaths } = path2D;
		const dash = renderState.lineDash;
		if (dash.length === 0) {
			batcher.drawVertices("line-list", points, points.length, closed);
			return;
		}
		const dashes = dashPath(points, dash, subPaths, closed);
		if (dashes.points.length > 0) {
			batcher.drawVertices(
				"line-list",
				dashes.points,
				dashes.points.length,
				dashes.closed,
			);
		}
	}

	/**
	 * Draw a gradient where a shape is, and nowhere else.
	 * @param drawShape - draws the shape in a plain color
	 * @param gradient - the gradient
	 * @param x - left edge of the area it covers
	 * @param y - top edge of that area
	 * @param width - its width
	 * @param height - its height
	 */
	#drawInside(
		drawShape: () => void,
		gradient: Gradient,
		x: number,
		y: number,
		width: number,
		height: number,
	) {
		const renderer = this.#renderer;
		renderer.gradientMask(
			() => {
				renderer.drawMaskShape(drawShape);
			},
			() => {
				this.#drawGradient(gradient, x, y, width, height);
			},
		);
	}

	/**
	 * Draw a gradient over a rectangle: it is painted on a canvas, of a fixed
	 * size, that is drawn as an image stretched over the rectangle.
	 */
	#drawGradient(
		gradient: Gradient,
		x: number,
		y: number,
		width: number,
		height: number,
	) {
		const renderer = this.#renderer;
		const baked = gradient.toCanvas(renderer, x, y, width, height);
		renderer.drawImage(
			baked.canvas,
			0,
			0,
			baked.width,
			baked.height,
			x,
			y,
			width,
			height,
		);
	}

	/**
	 * How many lines to draw a filled curve with.
	 * @param length - its length
	 * @param least - the fewest it may have, however small
	 */
	#countSegments(length: number, least: number) {
		const count = this.#renderer.path2D._countSegments(length);
		return Math.max(least, Math.round(count));
	}

	/**
	 * Draw the triangles the current path is cut into.
	 */
	#drawPath() {
		this.#selectBatcher().drawVertices(
			"triangle-list",
			this.#renderer.path2D.triangulatePath(),
		);
	}

	#drawRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
	) {
		const renderer = this.#renderer;
		const snapped = renderer._pixelSnapBegin(x, y, width, height);
		const batcher = this.#selectBatcher();
		const r = Math.min(radius, width / 2, height / 2);
		const segments = this.#countSegments((Math.PI * r) / 2, 4);
		batcher.drawVertices(
			"triangle-list",
			generateRoundRect(x, y, width, height, r, segments),
		);
		renderer._pixelSnapEnd(snapped);
	}

	#drawArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise: boolean,
	) {
		const renderer = this.#renderer;
		const left = x - radius;
		const top = y - radius;
		const size = radius * 2;
		const snapped = renderer._pixelSnapBegin(left, top, size, size);
		const batcher = this.#selectBatcher();
		const sweep = arcSweep(start, end, antiClockwise);
		if (sweep > 0) {
			const segments = this.#countSegments(sweep * radius, 4);
			// the fan always runs clockwise: an anticlockwise arc from `start`
			// covers the same angles as a clockwise one ending at `start`
			const from = antiClockwise ? start - sweep : start;
			batcher.drawVertices(
				"triangle-list",
				generateTriangleFan(x, y, radius, radius, from, from + sweep, segments),
			);
		}
		renderer._pixelSnapEnd(snapped);
	}

	#drawEllipse(x: number, y: number, w: number, h: number) {
		const renderer = this.#renderer;
		const snapped = renderer._pixelSnapBegin(x - w, y - h, w * 2, h * 2);
		const batcher = this.#selectBatcher();
		const segments = this.#countSegments(Math.PI * (w + h), 8);
		batcher.drawVertices(
			"triangle-list",
			generateTriangleFan(x, y, w, h, 0, Math.PI * 2, segments),
		);
		renderer._pixelSnapEnd(snapped);
	}

	/**
	 * Draw the triangles a polygon is cut into.
	 */
	#drawPolygon(poly: Polygon) {
		const batcher = this.#selectBatcher();
		const indices = poly.getIndices();
		const points = poly.points;
		const verts = this.#polygon;
		const len = indices.length;
		while (verts.length < len) {
			verts.push({ x: 0, y: 0 });
		}
		for (let i = 0; i < len; i++) {
			const point = points[indices[i]];
			verts[i].x = point.x;
			verts[i].y = point.y;
		}
		batcher.drawVertices("triangle-list", verts, len);
	}
}
