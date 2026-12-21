import {
	type Camera2d,
	Camera3d,
	type Container,
	type Renderable,
} from "melonjs";
import type { Axis, Orientation } from "../geometry/orientation.ts";
import type { ScreenFrustum, ScreenRect } from "../geometry/screenBounds.ts";
import { OrbitView } from "./orbitView.ts";
import { PanZoomView } from "./panZoomView.ts";

/** where a view stands and which way it looks, in world units */
export interface ViewPlace {
	/** in 3D, the camera's eye; in 2D, the middle of what it shows */
	at: { x: number; y: number; z?: number };
	/**
	 * in 3D, the way it looks, of length 1 (`y` grows downward, as on the
	 * screen); `null` in 2D, which looks one way only
	 */
	looking: { x: number; y: number; z: number } | null;
}

/**
 * Moves the game's own camera while the inspector is open, and puts it back
 * as it was. One kind for each kind of camera: a 2D view slides and zooms,
 * a 3D one orbits. Whoever holds one does not need to know which.
 */
export interface ViewControl {
	/** how far in the view is, as the toolbar prints it */
	readonly readout: string;
	/**
	 * Where the view stands and which way it looks.
	 * @returns the place, in world units
	 */
	place: () => ViewPlace;
	/**
	 * Where the world's three axes point in the view, for an orientation
	 * gizmo.
	 * @returns the orientation, or `null` for a view that cannot turn (2D)
	 */
	orientation: () => Orientation | null;
	/**
	 * Look at the scene from one end of a world axis, keeping the point
	 * looked at and the distance. Does nothing in a view that cannot turn.
	 * @param axis - the axis to stand on
	 * @param positive - its positive end, or its negative one
	 */
	lookAlong: (axis: Axis, positive: boolean) => void;
	/**
	 * One notch closer or further, about the middle of the view: a button,
	 * or a key.
	 * @param closer - true to go closer
	 */
	step: (closer: boolean) => void;
	/**
	 * What the game's own camera shows, as a rectangle of the view now: the
	 * frame of the game inside a view that moved away from it.
	 * @returns the rectangle, in screen pixels, or `null` when it cannot be
	 * drawn as one (a 3D view)
	 */
	gameFrame: () => ScreenRect | null;
	/**
	 * The game's own camera, as this view sees it from elsewhere: where it
	 * stands and what it looks at.
	 * @returns the camera, in screen pixels, or `null` when it is not in
	 * front of this view, or is drawn as a frame instead (a 2D view)
	 */
	gameCamera: () => ScreenFrustum | null;
	/**
	 * A drag on the game.
	 * @param dx - how far the pointer moved, in screen pixels
	 * @param dy - how far the pointer moved, in screen pixels
	 * @param secondary - with the right or middle button, or Shift held
	 */
	drag: (dx: number, dy: number, secondary: boolean) => void;
	/**
	 * The wheel: closer or further.
	 * @param factor - above 1 to go closer, below to go further
	 * @param screenX - the pointer, in screen pixels
	 * @param screenY - the pointer, in screen pixels
	 */
	zoomAt: (factor: number, screenX: number, screenY: number) => void;
	/**
	 * Bring a renderable to the middle of the view, at a distance that
	 * shows it whole. Does nothing for one without a size.
	 * @param target - the renderable
	 */
	frame: (target: Renderable) => void;
	/** back to the view the game had, the camera still held */
	reset: () => void;
	/** give the camera back, as it was when it was taken */
	release: () => void;
	/**
	 * Give the camera back to the game for as long as a call takes, then
	 * take it again: a frame the game is stepped by is run with the game's
	 * own camera, which it may move. A view that was moved away from the
	 * game's is back where it was after the call; one that was not follows
	 * the game's camera.
	 * @param run - what runs with the game's camera
	 */
	lend: (run: () => void) => void;
	/**
	 * The stage changed, and reset the camera: give back only what a reset
	 * leaves alone.
	 * @param next - the camera of the new stage, which may be the same one
	 */
	abandon: (next: Camera2d) => void;
}

/**
 * Take over a camera.
 * @param camera - the game's camera, of either kind
 * @param world - the root container the camera looks at
 * @returns the control that suits the camera
 */
export function createView(camera: Camera2d, world: Container): ViewControl {
	return camera instanceof Camera3d
		? new OrbitView(camera, world)
		: new PanZoomView(camera, world);
}
