import type { Polygon } from "../../geometries/polygon.ts";
import { dashPath, dashSegments } from "../utils/dash.js";
import { pointsBox } from "../utils/pixel_snap.js";
import {
	arcSweep,
	generateJoinCircles,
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
	drawVertices(topology: Topology, verts: Vertex[], vertexCount?: number): void;
}

/**
 * The corners of a rectangle.
 */
function cornersOf(
	x: number,
	y: number,
	width: number,
	height: number,
): Vertex[] {
	return [
		{ x, y },
		{ x: x + width, y },
		{ x: x + width, y: y + height },
		{ x, y: y + height },
	];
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
		this.#selectBatcher().drawVertices(
			"triangle-list",
			this.#renderer.path2D.triangulatePath(),
		);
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
		const dash = renderer.renderState.lineDash;
		if (dash.length > 0) {
			const segments = dashSegments(startX, startY, endX, endY, dash);
			if (segments.length > 0) {
				batcher.drawVertices("line-list", segments);
			}
		} else {
			path.beginPath();
			path.moveTo(startX, startY);
			path.lineTo(endX, endY);
			batcher.drawVertices("line-list", path.points);
		}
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
		batcher.drawVertices("line-list", path.points);
		if (renderer.lineWidth > 1) {
			this.#drawJoins(batcher, cornersOf(x, y, width, height));
		}
		renderer._pixelSnapEnd(snapped);
	}

	fillRect(x: number, y: number, width: number, height: number) {
		const renderer = this.#renderer;
		if (renderer.currentGradient) {
			// the gradient is baked at a fixed resolution: `baked` tells which
			// part of the shared canvas it takes, stretched over the rectangle
			const baked = renderer.currentGradient.toCanvas(
				renderer,
				x,
				y,
				width,
				height,
			);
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
		batcher.drawVertices("line-list", path.points);
		renderer._pixelSnapEnd(snapped);
	}

	fillRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
	) {
		const renderer = this.#renderer;
		if (renderer.currentGradient) {
			const drawShape = () => {
				renderer.fillRoundRect(x, y, width, height, radius);
			};
			renderer.gradientMask(drawShape, x, y, width, height);
			return;
		}
		const snapped = renderer._pixelSnapBegin(x, y, width, height);
		const batcher = this.#selectBatcher();
		const r = Math.min(radius, width / 2, height / 2);
		const segments = Math.max(
			4,
			Math.round((Math.PI * r) / 2 / renderer.path2D.arcResolution),
		);
		batcher.drawVertices(
			"triangle-list",
			generateRoundRect(x, y, width, height, r, segments),
		);
		renderer._pixelSnapEnd(snapped);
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
		batcher.drawVertices("line-list", path.points);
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
		const renderer = this.#renderer;
		const left = x - radius;
		const top = y - radius;
		const size = radius * 2;
		if (renderer.currentGradient) {
			const drawShape = () => {
				renderer.fillArc(x, y, radius, start, end, antiClockwise);
			};
			renderer.gradientMask(drawShape, left, top, size, size);
			return;
		}
		const snapped = renderer._pixelSnapBegin(left, top, size, size);
		const batcher = this.#selectBatcher();
		const sweep = arcSweep(start, end, antiClockwise);
		if (sweep > 0) {
			const segments = Math.max(
				4,
				Math.round((sweep * radius) / renderer.path2D.arcResolution),
			);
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
		batcher.drawVertices("line-list", path.points);
		renderer._pixelSnapEnd(snapped);
	}

	fillEllipse(x: number, y: number, w: number, h: number) {
		const renderer = this.#renderer;
		if (renderer.currentGradient) {
			const drawShape = () => {
				renderer.fillEllipse(x, y, w, h);
			};
			renderer.gradientMask(drawShape, x - w, y - h, w * 2, h * 2);
			return;
		}
		const snapped = renderer._pixelSnapBegin(x - w, y - h, w * 2, h * 2);
		const batcher = this.#selectBatcher();
		const segments = Math.max(
			8,
			Math.round((Math.PI * (w + h)) / renderer.path2D.arcResolution),
		);
		batcher.drawVertices(
			"triangle-list",
			generateTriangleFan(x, y, w, h, 0, Math.PI * 2, segments),
		);
		renderer._pixelSnapEnd(snapped);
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
		if (renderer.lineWidth > 1) {
			const joins = points.slice(1);
			if (!points[len - 1].equals(points[0])) {
				joins.push(points[0]);
			}
			this.#drawJoins(batcher, joins);
		}
		renderer._pixelSnapEnd(snapped);
		renderer.translate(-poly.pos.x, -poly.pos.y);
	}

	fillPolygon(poly: Polygon) {
		const renderer = this.#renderer;
		const gradient = renderer.currentGradient;
		// a gradient selects its batchers itself, for the mask and the fill
		const batcher = gradient ? undefined : this.#selectBatcher();

		renderer.translate(poly.pos.x, poly.pos.y);
		// the box the points drawn cover, local to the polygon
		const box = pointsBox(poly.points);
		// with a gradient, the mask and the fill over it move alike
		const snapped = renderer._pixelSnapBegin(box[0], box[1], box[2], box[3]);
		if (batcher === undefined) {
			const bounds = poly.getBounds();
			renderer.gradientMask(
				() => {
					this.#drawTriangles(this.#selectBatcher(), poly);
				},
				// the bounds include the position, already in the transform
				bounds.x - poly.pos.x,
				bounds.y - poly.pos.y,
				bounds.width,
				bounds.height,
			);
		} else {
			this.#drawTriangles(batcher, poly);
		}
		renderer._pixelSnapEnd(snapped);
		renderer.translate(-poly.pos.x, -poly.pos.y);
	}

	/**
	 * Make the batcher that draws shapes the active one.
	 */
	#selectBatcher() {
		return this.#renderer.setBatcher("primitive") as PrimitiveBatcher;
	}

	/**
	 * Draw the lines of the current path, dashed when the renderer asks for it.
	 */
	#drawOutline(batcher: PrimitiveBatcher) {
		const { path2D, renderState } = this.#renderer;
		const dash = renderState.lineDash;
		if (dash.length === 0) {
			batcher.drawVertices("line-list", path2D.points);
			return;
		}
		const dashed = dashPath(path2D.points, dash);
		if (dashed.length > 0) {
			batcher.drawVertices("line-list", dashed);
		}
	}

	/**
	 * Draw the round joins of a thick outline, over the points given.
	 */
	#drawJoins(batcher: PrimitiveBatcher, points: Vertex[]) {
		batcher.drawVertices(
			"triangle-list",
			generateJoinCircles(points, this.#renderer.lineWidth / 2),
		);
	}

	/**
	 * Draw the triangles a polygon is cut into.
	 */
	#drawTriangles(batcher: PrimitiveBatcher, poly: Polygon) {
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
