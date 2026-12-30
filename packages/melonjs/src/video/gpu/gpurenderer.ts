import type { Box3d } from "../../geometries/box3d.ts";
import type { Ellipse } from "../../geometries/ellipse.ts";
import type { Line } from "../../geometries/line.ts";
import type { Polygon } from "../../geometries/polygon.ts";
import type { Rect } from "../../geometries/rectangle.ts";
import type { RoundRect } from "../../geometries/roundrect.ts";
import type { Sphere } from "../../geometries/sphere.ts";
import type { Bounds } from "../../physics/bounds.ts";
import type { Gradient } from "../gradient.js";
import Renderer from "../renderer.js";
import type { Batcher } from "./batcher.js";
import Shapes from "./shapes.ts";

type Shape =
	Rect | RoundRect | Polygon | Line | Ellipse | Bounds | Box3d | Sphere;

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
	 * the shape of the corners where two lines meet, as the HTML standard defines
	 * it for a 2D context:
	 * - `"miter"`: pointed, the outer edges go on until they cross. A corner so
	 *   sharp that its tip would be more than 10 times half the line width away
	 *   is drawn as a bevel.
	 * - `"round"`: an arc as wide as the line
	 * - `"bevel"`: cut flat
	 *
	 * An outline is joined to its own start only once it is closed, as a
	 * rectangle and a polygon are, or by `closePath()`.
	 * @see {@link https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-linejoin}
	 * @default "miter"
	 */
	lineJoin = "miter";

	/**
	 * The gradient that fills are drawn with, `null` for a plain color
	 * @ignore
	 * @internal
	 */
	currentGradient: Gradient | null = null;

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
	 * Fill a shape with the current gradient: mark its pixels, then draw the
	 * gradient over them, through `fillRect`.
	 * @param drawShape - draws the shape in a plain color, called once or twice
	 * @param x - left edge of the area the gradient covers
	 * @param y - top edge of that area
	 * @param width - its width
	 * @param height - its height
	 * @ignore
	 * @internal
	 */
	abstract gradientMask(
		drawShape: () => void,
		x: number,
		y: number,
		width: number,
		height: number,
	): void;

	/**
	 * stroke the given shape or the current defined path
	 * @param shape - a shape object to stroke
	 * @param fill - fill the shape with the current color if true
	 */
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

	/**
	 * fill the given shape or the current defined path
	 * @param shape - a shape object to fill
	 */
	override fill(shape?: Shape) {
		this.stroke(shape, true);
	}

	/**
	 * starts a new path by emptying the list of sub-paths. Call this method when you want to create a new path
	 * @example
	 * // First path
	 * renderer.beginPath();
	 * renderer.setColor("blue");
	 * renderer.moveTo(20, 20);
	 * renderer.lineTo(200, 20);
	 * renderer.stroke();
	 * // Second path
	 * renderer.beginPath();
	 * renderer.setColor("green");
	 * renderer.moveTo(20, 20);
	 * renderer.lineTo(120, 120);
	 * renderer.stroke();
	 */
	beginPath() {
		this.path2D.beginPath();
	}

	/**
	 * begins a new sub-path at the point specified by the given (x, y) coordinates.
	 * @param x - The x axis of the point.
	 * @param y - The y axis of the point.
	 */
	moveTo(x: number, y: number) {
		this.path2D.moveTo(x, y);
	}

	/**
	 * adds a straight line to the current sub-path by connecting the sub-path's last point to the specified (x, y) coordinates.
	 * @param x - x axis of the coordinate for the end point.
	 * @param y - y axis of the coordinate for the end point.
	 */
	lineTo(x: number, y: number) {
		this.path2D.lineTo(x, y);
	}

	/**
	 * Adds a quadratic Bezier curve to the current sub-path.
	 * The curve is tessellated into line segments.
	 * @param cpx - The x-axis coordinate of the control point.
	 * @param cpy - The y-axis coordinate of the control point.
	 * @param x - The x-axis coordinate of the end point.
	 * @param y - The y-axis coordinate of the end point.
	 */
	quadraticCurveTo(cpx: number, cpy: number, x: number, y: number) {
		this.path2D.quadraticCurveTo(cpx, cpy, x, y);
	}

	/**
	 * Adds a cubic Bezier curve to the current sub-path.
	 * The curve is tessellated into line segments.
	 * @param cp1x - The x-axis coordinate of the first control point.
	 * @param cp1y - The y-axis coordinate of the first control point.
	 * @param cp2x - The x-axis coordinate of the second control point.
	 * @param cp2y - The y-axis coordinate of the second control point.
	 * @param x - The x-axis coordinate of the end point.
	 * @param y - The y-axis coordinate of the end point.
	 */
	bezierCurveTo(
		cp1x: number,
		cp1y: number,
		cp2x: number,
		cp2y: number,
		x: number,
		y: number,
	) {
		this.path2D.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
	}

	/**
	 * Adds a circular arc to the current sub-path, using the given control points and radius.
	 * The arc is tessellated into line segments.
	 * @param x1 - The x-axis coordinate of the first control point.
	 * @param y1 - The y-axis coordinate of the first control point.
	 * @param x2 - The x-axis coordinate of the second control point.
	 * @param y2 - The y-axis coordinate of the second control point.
	 * @param radius - The arc's radius. Must be non-negative.
	 */
	arcTo(x1: number, y1: number, x2: number, y2: number, radius: number) {
		this.path2D.arcTo(x1, y1, x2, y2, radius);
	}

	/**
	 * creates a rectangular path whose starting point is at (x, y) and whose size is specified by width and height.
	 * @param x - The x axis of the coordinate for the rectangle starting point.
	 * @param y - The y axis of the coordinate for the rectangle starting point.
	 * @param width - The rectangle's width.
	 * @param height - The rectangle's height.
	 */
	rect(x: number, y: number, width: number, height: number) {
		this.path2D.rect(x, y, width, height);
	}

	/**
	 * adds a rounded rectangle to the current path.
	 * @param x - The x axis of the coordinate for the rectangle starting point.
	 * @param y - The y axis of the coordinate for the rectangle starting point.
	 * @param width - The rectangle's width.
	 * @param height - The rectangle's height.
	 * @param radii - The corner radius.
	 */
	roundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radii: number,
	) {
		this.path2D.roundRect(x, y, width, height, radii);
	}

	/**
	 * add a straight line from the current point to the start of the current sub-path, and close it: the two ends are then joined, see {@link lineJoin}. If the shape has only one point, this function does nothing
	 */
	closePath() {
		this.path2D.closePath();
	}

	/**
	 * Stroke a line of the given two points
	 * @param startX - the start x coordinate
	 * @param startY - the start y coordinate
	 * @param endX - the end x coordinate
	 * @param endY - the end y coordinate
	 */
	override strokeLine(
		startX: number,
		startY: number,
		endX: number,
		endY: number,
	) {
		this._shapes.strokeLine(startX, startY, endX, endY);
	}

	/**
	 * Fill a line of the given two points
	 * @param startX - the start x coordinate
	 * @param startY - the start y coordinate
	 * @param endX - the end x coordinate
	 * @param endY - the end y coordinate
	 */
	fillLine(startX: number, startY: number, endX: number, endY: number) {
		this.strokeLine(startX, startY, endX, endY);
	}

	/**
	 * Draw a stroke rectangle at the specified coordinates
	 * @param x - x axis of the coordinate for the rectangle starting point.
	 * @param y - y axis of the coordinate for the rectangle starting point.
	 * @param width - The rectangle's width.
	 * @param height - The rectangle's height.
	 * @param fill - also fill the shape with the current color if true
	 */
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

	/**
	 * Draw a filled rectangle at the specified coordinates
	 * @param x - x axis of the coordinate for the rectangle starting point.
	 * @param y - y axis of the coordinate for the rectangle starting point.
	 * @param width - The rectangle's width.
	 * @param height - The rectangle's height.
	 */
	override fillRect(x: number, y: number, width: number, height: number) {
		this._shapes.fillRect(x, y, width, height);
	}

	/**
	 * Stroke a rounded rectangle at the specified coordinates
	 * @param x - x axis of the coordinate for the rounded rectangle starting point.
	 * @param y - y axis of the coordinate for the rounded rectangle starting point.
	 * @param width - The rounded rectangle's width.
	 * @param height - The rounded rectangle's height.
	 * @param radius - The rounded corner's radius.
	 * @param fill - also fill the shape with the current color if true
	 */
	strokeRoundRect(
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

	/**
	 * Draw a rounded filled rectangle at the specified coordinates
	 * @param x - x axis of the coordinate for the rounded rectangle starting point.
	 * @param y - y axis of the coordinate for the rounded rectangle starting point.
	 * @param width - The rounded rectangle's width.
	 * @param height - The rounded rectangle's height.
	 * @param radius - The rounded corner's radius.
	 */
	fillRoundRect(
		x: number,
		y: number,
		width: number,
		height: number,
		radius: number,
	) {
		this._shapes.fillRoundRect(x, y, width, height, radius);
	}

	/**
	 * Stroke an arc at the specified coordinates with given radius, start and end points
	 * @param x - arc center point x-axis
	 * @param y - arc center point y-axis
	 * @param radius - arc radius
	 * @param start - start angle in radians
	 * @param end - end angle in radians
	 * @param antiClockwise - draw arc anti-clockwise
	 * @param fill - also fill the shape with the current color if true
	 */
	strokeArc(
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

	/**
	 * Fill an arc at the specified coordinates with given radius, start and end points.
	 * The angles are read like `CanvasRenderingContext2D.arc`: an end before
	 * the start wraps round, and a span of 2π or more is the whole circle.
	 * @param x - arc center point x-axis
	 * @param y - arc center point y-axis
	 * @param radius - arc radius
	 * @param start - start angle in radians
	 * @param end - end angle in radians
	 * @param antiClockwise - draw arc anti-clockwise
	 */
	fillArc(
		x: number,
		y: number,
		radius: number,
		start: number,
		end: number,
		antiClockwise = false,
	) {
		this._shapes.fillArc(x, y, radius, start, end, antiClockwise);
	}

	/**
	 * Stroke an ellipse at the specified coordinates with given radius
	 * @param x - ellipse center point x-axis
	 * @param y - ellipse center point y-axis
	 * @param w - horizontal radius of the ellipse
	 * @param h - vertical radius of the ellipse
	 * @param fill - also fill the shape with the current color if true
	 */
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

	/**
	 * Fill an ellipse at the specified coordinates with given radius
	 * @param x - ellipse center point x-axis
	 * @param y - ellipse center point y-axis
	 * @param w - horizontal radius of the ellipse
	 * @param h - vertical radius of the ellipse
	 */
	override fillEllipse(x: number, y: number, w: number, h: number) {
		this._shapes.fillEllipse(x, y, w, h);
	}

	/**
	 * Stroke a Polygon on the screen with a specified color
	 * @param poly - the shape to draw
	 * @param fill - also fill the shape with the current color if true
	 */
	strokePolygon(poly: Polygon, fill = false) {
		if (fill) {
			this.fillPolygon(poly);
		} else {
			this._shapes.strokePolygon(poly);
		}
	}

	/**
	 * Fill a Polygon on the screen
	 * @param poly - the shape to draw
	 */
	fillPolygon(poly: Polygon) {
		this._shapes.fillPolygon(poly);
	}

	/**
	 * Stroke a Point at the specified coordinates
	 * @param x - x axis of the coordinate for the point.
	 * @param y - y axis of the coordinate for the point.
	 */
	strokePoint(x: number, y: number) {
		this.strokeLine(x, y, x + 1, y + 1);
	}

	/**
	 * Draw a point at the specified coordinates
	 * @param x - x axis of the coordinate for the point.
	 * @param y - y axis of the coordinate for the point.
	 */
	fillPoint(x: number, y: number) {
		this.strokePoint(x, y);
	}
}
