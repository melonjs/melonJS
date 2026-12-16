/** a canvas ready to be drawn on, in CSS pixels */
export interface Surface {
	context: CanvasRenderingContext2D;
	/** its size, in CSS pixels */
	width: number;
	height: number;
	/** how many of the screen's pixels one CSS pixel takes */
	ratio: number;
}

/**
 * Get a canvas ready to draw on: as many pixels as the screen has for the
 * room it takes, cleared, and scaled so that what is drawn is measured in
 * CSS pixels.
 * @param canvas - the canvas
 * @param size - the room to give it, in CSS pixels; the room it has in the
 * page when left out
 * @param size.width - its width
 * @param size.height - its height
 * @returns what to draw with, or `null` for a canvas with no room (hidden)
 * or no context
 */
export function prepareSurface(
	canvas: HTMLCanvasElement,
	size?: { width: number; height: number },
): Surface | null {
	if (size !== undefined) {
		canvas.style.width = `${String(size.width)}px`;
		canvas.style.height = `${String(size.height)}px`;
	}
	const width = size?.width ?? canvas.clientWidth;
	const height = size?.height ?? canvas.clientHeight;
	const context = canvas.getContext("2d");
	if (width <= 0 || height <= 0 || context === null) {
		return null;
	}
	// of the screen the canvas is on: a pane moved to a window of its own
	// may be on another one
	const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio || 1;
	const pixelWidth = Math.round(width * ratio);
	const pixelHeight = Math.round(height * ratio);
	if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
		canvas.width = pixelWidth;
		canvas.height = pixelHeight;
	}
	context.setTransform(ratio, 0, 0, ratio, 0, 0);
	context.clearRect(0, 0, width, height);
	return { context, width, height, ratio };
}
