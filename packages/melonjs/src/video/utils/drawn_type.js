/**
 * How a renderer draws a shape: as its type says, or as the polygon its points
 * make for a turned one, whose position and size do not tell where it is.
 * @ignore
 * @param {Rect|RoundRect|Polygon|Line|Ellipse|Bounds} shape - the shape
 * @returns {string} the type to draw it as
 */
export function drawnType(shape) {
	return shape._isReshaped?.() === true ? "Polygon" : shape.type;
}
