import { type Camera2d, Container } from "melonjs";
import { type ScreenRect, screenBoundsOf } from "./screenBounds.ts";

/** no more boxes than this are drawn: past it a scene is a blur of lines */
const MAX_BOXES = 2000;

/**
 * The bounding box of everything a camera shows, as rectangles on the
 * screen: every renderable that is not a container, where it is drawn.
 * Those that are off the screen, or that have no size, are left out.
 * @param world - the root container
 * @param camera - the camera they are seen through
 * @param width - the width of the screen, in renderer pixels
 * @param height - the height of the screen, in renderer pixels
 * @returns the rectangles, in renderer pixels
 */
export function allBounds(
	world: Container,
	camera: Camera2d,
	width: number,
	height: number,
): ScreenRect[] {
	const boxes: ScreenRect[] = [];
	const visit = (container: Container): void => {
		for (const child of container.getChildren()) {
			if (boxes.length >= MAX_BOXES) {
				return;
			}
			if (child instanceof Container) {
				visit(child);
				continue;
			}
			const box = screenBoundsOf(child, camera, world);
			if (
				box !== null &&
				box.x < width &&
				box.y < height &&
				box.x + box.width > 0 &&
				box.y + box.height > 0
			) {
				boxes.push(box);
			}
		}
	};
	visit(world);
	return boxes;
}
