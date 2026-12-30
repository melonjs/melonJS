import type { Box3d } from "../../geometries/box3d.ts";
import type { Ellipse } from "../../geometries/ellipse.ts";
import type { Line } from "../../geometries/line.ts";
import type { Polygon } from "../../geometries/polygon.ts";
import type { Rect } from "../../geometries/rectangle.ts";
import type { RoundRect } from "../../geometries/roundrect.ts";
import type { Sphere } from "../../geometries/sphere.ts";
import type { Bounds } from "../../physics/bounds.ts";
import GradientBakes from "../gradientbakes.ts";
import Renderer from "../renderer.js";
import type { Batcher } from "./batcher.js";
import Shapes from "./shapes.ts";

type Shape =
	Rect | RoundRect | Polygon | Line | Ellipse | Bounds | Box3d | Sphere;

/** how many gradients that do not change are kept, 256 by 256 pixels each */
const MAX_GRADIENTS = 64;

/**
 * What the WebGL and WebGPU renderers have in common: they draw by handing
 * triangles and lines to batchers, where the Canvas renderer leaves the shapes
 * to the browser. What they draw follows the HTML standard for a 2D context.
 *
 * Not created directly: see {@link WebGLRenderer} and {@link WebGPURenderer}.
 * @category Rendering
 */
// It stays thin: the public methods and the state they share. The work is left to
// a part of its own, such as Shapes.
export default abstract class GPURenderer extends Renderer {
	/**
	 * The number of the current frame, one more each time it is cleared
	 * @ignore
	 * @internal
	 */
	frameId = 0;

	/**
	 * The canvases gradients are painted on, to be drawn as images
	 * @ignore
	 * @internal
	 */
	override _gradientBakes: GradientBakes = new GradientBakes(
		this,
		MAX_GRADIENTS,
		() => {
			return this.frameId;
		},
	);

	/**
	 * Draws the shapes and the current path
	 * @ignore
	 * @internal
	 */
	_shapes: Shapes = new Shapes(this);

	/**
	 * Set the active batcher for this renderer
	 * @param name - a batcher name
	 * @returns the batcher, now the active one
	 */
	abstract setBatcher(name?: string): Batcher;

	/**
	 * Draw something where a shape is, and nowhere else: mark the pixels of the
	 * shape, then draw over them. How to mark them is up to the graphics API.
	 * @param drawShape - draws the shape, in any color, called once or twice
	 * @param drawInside - draws what shows through it
	 * @ignore
	 * @internal
	 */
	abstract gradientMask(drawShape: () => void, drawInside: () => void): void;

	/**
	 * Draw a shape that only marks pixels, for a mask: it is not seen, so the
	 * effect of the renderable being drawn has nothing to do with it.
	 * @param drawShape - draws the shape
	 * @ignore
	 * @internal
	 */
	drawMaskShape(drawShape: () => void) {
		const effect = this.customShader;
		this.customShader = undefined;
		drawShape();
		this.customShader = effect;
	}

	override stroke(shape?: Shape, fill?: boolean) {
		if (shape !== undefined) {
			// calls the method of that shape, `strokeRect`, `fillPolygon`…
			super.stroke(shape, fill);
		} else if (fill === true) {
			this._shapes.fillPath();
		} else {
			this._shapes.strokePath();
		}
	}

	override beginPath() {
		this.path2D.beginPath();
	}

	override moveTo(x: number, y: number) {
		this.path2D.moveTo(x, y);
	}

	override lineTo(x: number, y: number) {
		this.path2D.lineTo(x, y);
	}

	override quadraticCurveTo(cpx: number, cpy: number, x: number, y: number) {
		this.path2D.quadraticCurveTo(cpx, cpy, x, y);
	}

	override bezierCurveTo(
		cp1x: number,
		cp1y: number,
		cp2x: number,
		cp2y: number,
		x: number,
		y: number,
	) {
		this.path2D.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
	}

	override arcTo(
		x1: number,
		y1: number,
		x2: number,
		y2: number,
		radius: number,
	) {
		this.path2D.arcTo(x1, y1, x2, y2, radius);
	}

	override arc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this.path2D.arc(x, y, radius, start, end, antiClockwise);
	}

	override ellipse(
		x: number,
		y: number,
		w: number,
		h: number,
		rotation: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this.path2D.ellipse(x, y, w, h, rotation, start, end, antiClockwise);
	}

	override rect(x: number, y: number, width: number, height: number) {
		this.path2D.rect(x, y, width, height);
	}

	override roundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radii: number,
	) {
		this.path2D.roundRect(x, y, width, height, radii);
	}

	override closePath() {
		this.path2D.closePath();
	}

	override strokeLine(
		startX: number,
		startY: number,
		endX: number,
		endY: number,
	) {
		this._shapes.strokeLine(startX, startY, endX, endY);
	}

	override strokeRect(
		x: number,
		y: number,
		width: number,
		height: number,
		fill = false,
	) {
		if (fill) {
			this.fillRect(x, y, width, height);
		} else {
			this._shapes.strokeRect(x, y, width, height);
		}
	}

	override fillRect(x: number, y: number, width: number, height: number) {
		this._shapes.fillRect(x, y, width, height);
	}

	override strokeRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
		fill = false,
	) {
		if (fill) {
			this.fillRoundRect(x, y, width, height, radius);
		} else {
			this._shapes.strokeRoundRect(x, y, width, height, radius);
		}
	}

	override fillRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
	) {
		this._shapes.fillRoundRect(x, y, width, height, radius);
	}

	override strokeArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
		fill = false,
	) {
		if (fill) {
			this.fillArc(x, y, radius, start, end, antiClockwise);
		} else {
			this._shapes.strokeArc(x, y, radius, start, end, antiClockwise);
		}
	}

	override fillArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this._shapes.fillArc(x, y, radius, start, end, antiClockwise);
	}

	override strokeEllipse(
		x: number,
		y: number,
		w: number,
		h: number,
		fill = false,
	) {
		if (fill) {
			this.fillEllipse(x, y, w, h);
		} else {
			this._shapes.strokeEllipse(x, y, w, h);
		}
	}

	override fillEllipse(x: number, y: number, w: number, h: number) {
		this._shapes.fillEllipse(x, y, w, h);
	}

	override strokePolygon(poly: Polygon, fill = false) {
		if (fill) {
			this.fillPolygon(poly);
		} else {
			this._shapes.strokePolygon(poly);
		}
	}

	override fillPolygon(poly: Polygon) {
		this._shapes.fillPolygon(poly);
	}
}
