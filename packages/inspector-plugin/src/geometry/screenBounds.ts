import {
	type Camera2d,
	Camera3d,
	type Container,
	type Renderable,
	Vector2d,
	Vector3d,
} from "melonjs";
import { worldBoxOf } from "./bounds3d.ts";

/** a rectangle on the game's screen, in renderer pixels */
export interface ScreenRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** a point on the game's screen, in renderer pixels */
export interface ScreenPoint {
	x: number;
	y: number;
}

/** a camera drawn in a view: where it stands, and the four corners it sees */
export interface ScreenFrustum {
	apex: ScreenPoint;
	corners: ScreenPoint[];
}

const corner = new Vector2d();
const corner3d = new Vector3d();

// the box around a renderable's 3D box, as a `Camera3d` projects its corners
function projectedBounds(
	target: Renderable,
	camera: Camera3d,
): ScreenRect | null {
	const box = worldBoxOf(target);
	if (box === null) {
		return null;
	}
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (let i = 0; i < 8; i++) {
		corner3d.set(
			(i & 1) === 0 ? box.minX : box.maxX,
			(i & 2) === 0 ? box.minY : box.maxY,
			(i & 4) === 0 ? box.minZ : box.maxZ,
		);
		// a corner behind the camera has no place on the screen
		if (camera.worldToScreen(corner3d, corner) === null) {
			return null;
		}
		minX = Math.min(minX, corner.x);
		minY = Math.min(minY, corner.y);
		maxX = Math.max(maxX, corner.x);
		maxY = Math.max(maxY, corner.y);
	}
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Where a renderable's bounds are on the screen, as a camera draws them.
 * @param target - the renderable
 * @param camera - the camera it is seen through
 * @param world - the root container, whose own position bounds include
 * @returns the rectangle, or `null` when there is none to show: bounds
 * without a size (a container of nothing), or, under a `Camera3d`, a box
 * that reaches behind the camera
 */
export function screenBoundsOf(
	target: Renderable,
	camera: Camera2d,
	world: Container,
): ScreenRect | null {
	if (camera instanceof Camera3d && !target.isFloating) {
		return projectedBounds(target, camera);
	}
	const bounds = target.getBounds();
	if (!bounds.isFinite()) {
		return null;
	}
	if (target.isFloating) {
		return {
			x: bounds.left,
			y: bounds.top,
			width: bounds.width,
			height: bounds.height,
		};
	}
	// the four corners, since a rolled camera turns the box
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (let i = 0; i < 4; i++) {
		const x = (i & 1) === 0 ? bounds.left : bounds.right;
		const y = (i & 2) === 0 ? bounds.top : bounds.bottom;
		camera.worldToLocal(x - world.pos.x, y - world.pos.y, corner);
		minX = Math.min(minX, corner.x);
		minY = Math.min(minY, corner.y);
		maxX = Math.max(maxX, corner.x);
		maxY = Math.max(maxY, corner.y);
	}
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
